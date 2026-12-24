// Mitteilungen auf diesem Gerät: Anmeldung beim Mitteilungsdienst des Browsers (Web Push).
// Verschickt werden sie vom Skript im Google Sheet, auch wenn die App geschlossen ist.
// Alle Aquarien eines Geräts teilen sich eine Anmeldung, jedes Sheet bekommt eine Kopie.
import { lang, t } from './i18n.js';
const KEY = 'aquacalc.push';
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

function read() {
  try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; }
}
const write = (patch) => { const next = { ...read(), ...patch }; localStorage.setItem(KEY, JSON.stringify(next)); return next; };

export const DEFAULT_HOUR = 9;
export const hour = () => read().hour ?? DEFAULT_HOUR;
export const isOn = () => read().on === true;
export const isBlocked = () => globalThis.Notification?.permission === 'denied';

/** 'ok', 'install' (iPhone und iPad: erst zum Home-Bildschirm) oder 'none' */
export function support() {
  if ('serviceWorker' in navigator && 'PushManager' in globalThis && 'Notification' in globalThis) return 'ok';
  const apple = /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  return apple && !navigator.standalone ? 'install' : 'none';
}

/** Was das Skript im Sheet dieses Aquariums wissen muss. undefined, wenn hier nie eingeschaltet wurde. */
export function payload(tank) {
  const p = read();
  if (!p.id) return undefined;
  if (!p.on) return { id: p.id, off: true };
  const url = new URL('./', location.href);
  url.search = new URLSearchParams({ aquarium: tank });
  return { id: p.id, endpoint: p.endpoint, p256dh: p.p256dh, auth: p.auth, pub: p.pub, priv: p.priv, hour: p.hour,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone, url: url.href,
    lang: lang === 'de' ? undefined : lang }; // Deutsch bleibt ohne Angabe, so gilt eine bestehende Anmeldung unverändert weiter
}
export const offPayload = () => (read().id ? { id: read().id, off: true } : null);

async function subscribe() {
  let { pub, priv } = read();
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!priv || (sub && sub.options?.applicationServerKey && b64(sub.options.applicationServerKey) !== pub)) {
    await sub?.unsubscribe();
    sub = null;
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    pub = b64(await crypto.subtle.exportKey('raw', pair.publicKey));
    priv = (await crypto.subtle.exportKey('jwk', pair.privateKey)).d;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64(pub) });
  return { pub, priv, endpoint: sub.endpoint, p256dh: b64(sub.getKey('p256dh')), auth: b64(sub.getKey('auth')) };
}

/** Muss direkt aus einem Tipp heraus laufen, sonst fragt iOS nicht. */
export async function enable(at) {
  if (await Notification.requestPermission() !== 'granted') {
    throw new Error(t`Mitteilungen sind für AquaCalc nicht erlaubt. Erlaube sie in den Einstellungen des Geräts oder Browsers.`);
  }
  let sub;
  try { sub = await subscribe(); } catch { throw new Error(t`Die Anmeldung für Mitteilungen hat nicht geklappt. Prüfe das Internet und versuche es noch einmal.`); }
  write({ ...sub, id: read().id ?? crypto.randomUUID(), hour: at, on: true });
}

export async function disable() {
  if (!read().id) return;
  write({ on: false });
  try { await (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription())?.unsubscribe(); } catch { /* das Skript löscht die Anmeldung ohnehin */ }
}

/** Beim Start: Der Browser kann die Anmeldung verworfen oder erneuert haben. */
export async function refresh() {
  if (!isOn() || support() !== 'ok' || Notification.permission !== 'granted') return;
  try { write(await subscribe()); } catch { /* offline: beim nächsten Start */ }
}
