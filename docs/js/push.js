// Mitteilungen auf diesem Gerät. Verschickt werden sie von einem kleinen Dienst (push-service/), auch wenn die
// App geschlossen ist. Er bekommt die Mitteilungen der nächsten Zeit fertig verschlüsselt und kann sie nicht lesen.
// Geräte desselben Profils teilen sich einen Raum und schreiben füreinander: „Erledigt“ am Mac gilt so auch am iPhone.
import { openBox, fromB64, isSecret, newSecret, toB64 } from './crypt.js';
import { pushUrl } from './firebase-config.js';
import { lang, t } from './i18n.js';
import { b64url, encryptor, forecast, testMessage, unb64url, wrap } from './webpush.js';

const KEY = 'aquacalc.push';
export const DEFAULT_HOUR = 9;

/** {on, hour, id, own: Schlüssel ohne Profil, secret: Schlüssel des Raums, in dem das Gerät steht, sheet, old} */
function read() {
  let p;
  try { p = JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { p = {}; }
  // Bis Dezember 2026 verschickte das Skript im Google Sheet. Dort bleibt es, bis jemand hier neu einschaltet.
  if (p.id && !p.v) p = { v: 2, on: false, hour: p.hour, sheet: p.id, old: p.on === true };
  return p;
}
const write = (patch) => { const next = { ...read(), v: 2, ...patch }; localStorage.setItem(KEY, JSON.stringify(next)); return next; };

export const hour = () => read().hour ?? DEFAULT_HOUR;
export const isOn = () => read().on === true;
export const isOld = () => read().old === true;
export const isBlocked = () => globalThis.Notification?.permission === 'denied';

/** 'ok', 'install' (iPhone und iPad: erst zum Home-Bildschirm) oder 'none' */
export function support() {
  if (!pushUrl) return 'none';
  if ('serviceWorker' in navigator && 'PushManager' in globalThis && 'Notification' in globalThis) return 'ok';
  const apple = /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  return apple && !navigator.standalone ? 'install' : 'none';
}
/** Für das Skript im Sheet: Dieses Gerät braucht es nicht mehr. undefined, solange es noch darüber läuft. */
export const sheetOff = (force = false) => { const p = read(); return p.sheet && (force || !p.old) ? { id: p.sheet, off: true } : undefined; };

// --- Dienst -----------------------------------------------------------
async function api(path, method = 'GET', body) {
  let res;
  try {
    const json = body && JSON.stringify(body);
    // keepalive: Auch wer gleich nach „Erledigt“ die App schließt, bekommt keine Erinnerung mehr
    res = await fetch(`${pushUrl}/v1/${path}`, { method, body: json, credentials: 'omit', keepalive: (json?.length ?? 0) < 60000,
      headers: json ? { 'Content-Type': 'application/json' } : undefined, signal: AbortSignal.timeout(20000) });
  } catch (e) { throw Object.assign(new Error(t`Keine Verbindung. Prüfe dein Internet und versuch es noch einmal.`), { code: 'offline', cause: e }); }
  if (!res.ok) throw Object.assign(new Error(t`Der Mitteilungsdienst antwortet nicht wie erwartet. Versuch es später noch einmal.`), { code: res.status });
  return res.json();
}
// Eigene Ableitung: Die Kennung der Sicherung in Firestore darf dieser Dienst nicht kennen.
const openRoom = (secret) => openBox(`push:${secret}`);
const digest = async (s) => b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

async function subscription(fresh) {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  const { pub } = read();
  if (!fresh && sub && pub) return sub;
  const { key } = fresh || !pub ? await api('key') : { key: pub };
  if (sub && b64url(sub.options?.applicationServerKey ?? new ArrayBuffer(0)) !== key) { await sub.unsubscribe(); sub = null; }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64url(key) });
  write({ pub: key });
  return sub;
}

let deps = { tasks: () => [], secret: () => null, ready: () => true, status: () => {} };
let problem = ''; // '', 'offline' oder 'error'
export const trouble = () => problem;
/**
 * tasks: offene Aufgaben aller Aquarien; secret: Schlüssel des Profils oder null; ready: Ist der Stand der anderen
 * Geräte schon da? Vorher würde ein altes Gerät deren Mitteilungen überschreiben. status: nach jedem Durchgang.
 */
export const setup = (d) => { deps = d; };
const base = () => new URL('./', location.href.split(/[?#]/)[0]).href;

/** Bringt die Pläne aller Geräte im Raum auf den neuen Stand. */
async function round() {
  let p = read();
  if (!p.on || support() !== 'ok' || Notification.permission !== 'granted' || !deps.ready()) return;
  const secret = deps.secret() ?? p.own;
  const sub = await subscription(false);
  const me = { endpoint: sub.endpoint, p256dh: b64url(sub.getKey('p256dh')), auth: b64url(sub.getKey('auth')), hour: p.hour,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone, lang };
  if (isSecret(p.secret) && p.secret !== secret) await api(`${(await openRoom(p.secret)).room}/${p.id}`, 'DELETE'); // Profil gewechselt
  const box = await openRoom(secret);
  const { devices } = await api(box.room);
  const tasks = deps.tasks();
  const others = devices.filter((d) => d.id !== p.id);
  for (const d of [{ id: p.id, tag: devices.find((x) => x.id === p.id)?.tag, info: me }, ...others]) {
    let { info } = d;
    if (!info) { try { info = await box.unseal(d.id, fromB64(d.box)); } catch (e) { console.warn(e); continue; } }
    const plan = forecast(tasks, info, base());
    const tag = await digest(JSON.stringify([secret, info, plan])); // mit Schlüssel, sonst ließen sich Texte erraten
    if (tag === d.tag) continue;
    const seal = await encryptor(info);
    const body = { tag, plan: await Promise.all(plan.map(async ([at, note]) => [at, await seal(wrap(note, info.lang))])) };
    p = read();
    if (!p.on) return; // inzwischen ausgeschaltet
    if (info === me) Object.assign(body, { endpoint: me.endpoint, box: toB64(await box.seal(p.id, me)) });
    try { await api(`${box.room}/${d.id}`, 'PUT', body); } catch (e) { if (info === me || e.code !== 404) throw e; } // anderes Gerät eben abgemeldet
    if (info === me) write({ secret });
  }
}

let running = null;
let again = false;
let timer = null;
export function sync() {
  clearTimeout(timer);
  timer = null;
  if (running) { again = true; return running; }
  running = (async () => {
    try {
      do { again = false; await round(); } while (again);
      problem = '';
    } catch (e) { console.warn(e); problem = e.code === 'offline' ? 'offline' : 'error'; }
  })().finally(() => { running = null; deps.status(); });
  return running;
}
/** Nach einer Änderung: kurz sammeln */
export function soon(ms = 800) { if (isOn()) { clearTimeout(timer); timer = setTimeout(sync, ms); } }
/** Beim Verlassen der App nicht mehr warten */
export function flush() { if (timer) sync(); }

/** Schaltet ein und schickt eine Testmitteilung. Muss direkt aus einem Tipp heraus laufen, sonst fragt iOS nicht. */
export async function enable(at) {
  if (await Notification.requestPermission() !== 'granted') {
    throw new Error(t`Mitteilungen sind für AquaCalc nicht erlaubt. Erlaube sie in den Einstellungen des Geräts oder Browsers.`);
  }
  let sub;
  try { sub = await subscription(true); } catch (e) {
    if (e.code) throw e;
    throw new Error(t`Die Anmeldung für Mitteilungen hat nicht geklappt. Prüfe das Internet und versuche es noch einmal.`);
  }
  const p = read();
  write({ on: true, old: false, hour: at, id: p.id ?? crypto.randomUUID(), own: p.own ?? newSecret() });
  if (!deps.ready()) throw new Error(t`Dein Profil ist noch nicht abgeglichen. Die Mitteilungen starten, sobald das geklappt hat.`);
  await sync();
  if (problem) throw new Error(problem === 'offline' ? t`Keine Verbindung. Prüfe dein Internet und versuch es noch einmal.` : t`Der Mitteilungsdienst antwortet nicht wie erwartet. Versuch es später noch einmal.`);
  const seal = await encryptor({ p256dh: b64url(sub.getKey('p256dh')), auth: b64url(sub.getKey('auth')) });
  const { room } = await openRoom(read().secret);
  await api(`${room}/${read().id}/test`, 'POST', { body: await seal(wrap(testMessage({ lang }, base()), lang)) });
}

export async function disable() {
  const p = read();
  if (!p.on && !p.old) return;
  clearTimeout(timer);
  write({ on: false, old: false });
  problem = '';
  await running; // sonst meldet ein laufender Durchgang das Gerät gleich wieder an
  if (p.id && p.secret) await api(`${(await openRoom(p.secret)).room}/${p.id}`, 'DELETE').catch(() => {});
  // Ohne Anmeldung beim Browser läuft auch ein nicht erreichter Dienst ins Leere und löscht das Gerät dann selbst.
  try { await (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription())?.unsubscribe(); } catch { /* siehe oben */ }
}
