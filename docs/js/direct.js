// Fragt Geräte im eigenen WLAN direkt ab, nur lesend. Der Browser muss das können und der Nutzer es erlauben:
// Chrome fragt einmal nach („Local Network Access“), Safari nach allem, was bekannt ist, nicht (Stand Dezember 2026).
// Die Werte bleiben im Browser. Gemerkt werden sie nur, solange die App offen ist.
import { t } from './i18n.js';

/** Nur Adressen im Heimnetz: private IPv4-Adressen und Namen auf .local, auf Wunsch mit Port */
export function isLan(host) {
  const [name, port] = String(host ?? '').toLowerCase().split(':');
  if (port !== undefined && !(Number(port) > 0 && Number(port) < 65536)) return false;
  if (/^[a-z0-9-]+\.local$/.test(name)) return true;
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(name)) return false;
  const ip = name.split('.').map(Number);
  return ip.every((n) => n < 256) && (ip[0] === 10 || (ip[0] === 192 && ip[1] === 168) || (ip[0] === 172 && ip[1] >= 16 && ip[1] < 32) || (ip[0] === 169 && ip[1] === 254));
}

/** Unplausibles übergehen; Fahrenheit umrechnen (45 °C hat kein Becken, 45 °F auch nicht) */
export function plausible(param, v) {
  if (!Number.isFinite(v)) return null;
  if (param === 'temp') { const c = v > 45 ? (v - 32) / 1.8 : v; return c >= 5 && c <= 45 ? Number(c.toFixed(2)) : null; }
  return v >= 4 && v <= 12 ? v : null; // pH
}

const fail = (message) => Object.assign(new Error(message), { shown: true });
const enc = new TextEncoder();
const dec = new TextDecoder();

// --- Reef Factory Thermo Control ---
// Felder durch NUL getrennt: Seriennummer, Thema, Unterthema, Kennung der Anfrage, Daten. An einem echten Gerät
// (Firmware 1.0.0) mitgelesen: Auf „tcConnect/join“ folgt „tcRefresh/settings“, die Daten beginnen mit der Temperatur
// in Tausendstel Grad (4 Bytes, höchstes zuerst), dahinter Status, Grenzwerte und Schalter.
export function parseFrame(buffer) {
  const bytes = new Uint8Array(buffer);
  const head = [];
  let from = 0;
  while (head.length < 4) {
    const end = bytes.indexOf(0, from);
    if (end < 0) return null;
    head.push(dec.decode(bytes.subarray(from, end)));
    from = end + 1;
  }
  return { serial: head[0], topic: `${head[1]}/${head[2]}`, data: bytes.slice(from) };
}
async function thermoControl(link) {
  link.send(enc.encode('0000000000000000\0get\0config\0\0\0'));
  const { serial } = await link.next((raw) => { const f = parseFrame(raw); return f?.topic === 'refresh/config' && f; });
  if (!serial.startsWith('RFTC')) throw fail(t`Unter dieser IP-Adresse antwortet ein anderes Gerät von Reef Factory.`);
  link.send(enc.encode(`${serial}\0tcConnect\0join\0aquacalc\0${serial}\0\0`));
  const { data } = await link.next((raw) => { const f = parseFrame(raw); return f?.topic === 'tcRefresh/settings' && f.data.length >= 4 && f; });
  return { temp: new DataView(data.buffer).getInt32(0) / 1000 };
}

// --- Reef Factory Reef Flare ---
// An zwei echten Leuchten (Reef Flare Pro L, Firmware 1.0.0) mitgelesen: Auf „rfConnect/join“ folgt „rfRefresh/preciseData“.
// Daten: Gehäusetemperatur, Betriebsart (3 = Programme), Länge der Namensliste (2 Bytes), Namensliste, Uhrzeit des Zeigers
// auf der Webseite (4 Bytes), Zahl der Punkte, je Punkt Minute (2 Bytes) und sieben Kanäle in Prozent, Gesamtstärke.
// Namensliste: Anzahl, dann je Name UTF-16 bis NUL und ein Byte, das beim laufenden Programm 1 ist.
/** Laufendes Programm in der Form der Exportdatei, siehe readFlare in lights.js; null, wenn etwas nicht passt */
export function parseFlare(data) {
  const v = new DataView(data.buffer, data.byteOffset, data.length);
  try {
    if (v.getUint8(1) !== 3) return null;
    const end = 4 + v.getUint16(2);
    let at = 5;
    let name = '';
    for (let i = v.getUint8(4); i > 0; i--) {
      let s = '';
      for (let c = v.getUint16(at); c; c = v.getUint16(at)) { s += String.fromCharCode(c); at += 2; }
      if (v.getUint8(at + 2) === 1) name = s;
      at += 3;
    }
    if (at !== end) return null;
    at += 4;
    const points = [];
    for (let i = v.getUint8(at++); i > 0; i--, at += 9) points.push({ t: v.getUint16(at), l: Array.from({ length: 7 }, (_, k) => v.getUint8(at + 2 + k) / 100) });
    const intensity = v.getUint8(at);
    const ok = points.length && intensity <= 100 && points.every((x, i) => x.t <= 1440 && x.t >= (points[i - 1]?.t ?? 0) && x.l.every((y) => y <= 1));
    return ok ? { n: name, Points: points, intensity } : null;
  } catch { return null; } // zu kurz
}
async function reefFlare(link) {
  link.send(enc.encode('0000000000000000\0get\0config\0\0\0'));
  const { serial } = await link.next((raw) => { const f = parseFrame(raw); return f?.topic === 'refresh/config' && f; });
  if (!serial.startsWith('RFRF')) throw fail(t`Unter dieser IP-Adresse antwortet ein anderes Gerät von Reef Factory.`);
  link.send(enc.encode(`${serial}\0rfConnect\0join\0aquacalc\0${serial}\0\0`));
  const { data } = await link.next((raw) => { const f = parseFrame(raw); return f?.topic.startsWith('rfRefresh/') && f; });
  const got = parseFlare(data);
  if (!got) throw fail(t`AquaCalc kann nur das laufende Programm lesen. Steht die Leuchte auf „Programme“?`);
  return got;
}

// --- GHL ProfiLux 4 ---
// GHL API: „GET SENSOR[0] ACTVALUE“ → „ACK <24.412>“, Fehler als „NACK (-105)“. Nach der Beschreibung gebaut, an keinem
// echten Gerät geprüft. Welcher Messfühler was misst, trägt der Nutzer ein (ab 1, die Schnittstelle zählt ab 0).
export function parseGhl(raw) {
  const s = typeof raw === 'string' ? raw : dec.decode(raw);
  const ok = s.match(/^\s*ACK\s*<\s*(-?\d+(?:\.\d+)?)\s*>/);
  if (ok) return { value: Number(ok[1]) };
  const no = s.match(/^\s*NACK\s*\(?\s*(-?\d+)/);
  return no ? { error: Number(no[1]) } : null;
}
async function profilux(link, { probes }) {
  const out = {};
  for (const [param, n] of Object.entries(probes ?? {})) {
    link.send(`GET SENSOR[${n - 1}] ACTVALUE`);
    const got = await link.next(parseGhl);
    if (got.error === -105) throw fail(t`Die GHL API ist am ProfiLux ausgeschaltet. Schalte sie dort unter System → GHL API ein, nur Lesen genügt.`);
    if (!got.error) out[param] = got.value;
  }
  return out;
}

const WAYS = {
  reeffactory: { fits: (d) => /thermo/i.test(`${d.model} ${d.name}`), path: '/controler', protocol: 'arduino', read: thermoControl },
  ghl: { fits: (d) => /profilux\s*4/i.test(`${d.model} ${d.name}`), path: '/ghl-api/', read: profilux, probes: ['temp', 'ph'], untested: true },
};
/** Weg für dieses Gerät oder undefined. Mit Verbindung über Home Assistant bleibt es dabei: Reef Factory erlaubt nur einen Zugriff. */
export const wayOf = (d) => { const w = WAYS[d.maker]; return w && !d.key && w.fits(d) ? w : undefined; };
export const probesOf = (maker) => WAYS[maker]?.probes ?? [];

/** Leuchten, deren Programm sich auslesen lässt */
export const lightWayOf = (d) => (d.maker === 'reeffactory' && /flare/i.test(d.model || d.name) ? { path: '/controler', protocol: 'arduino', read: reefFlare, light: true } : undefined);

const states = new Map(); // Kennung des Eintrags → {state: 'ok', at, hours, host}, gleiche Form wie in feed.js
export const stateOf = (id, d) => { const s = states.get(id); return s?.host === d.host ? s : undefined; };

/** 'granted' | 'prompt' | 'denied', null = der Browser kennt diese Erlaubnis nicht */
export async function permission() {
  for (const name of ['local-network', 'local-network-access']) {
    try { return (await navigator.permissions.query({ name })).state; } catch { /* Name unbekannt */ }
  }
  return null;
}

/** Verbindung mit Warteschlange: next(pick) liefert die erste Nachricht, aus der pick etwas macht. */
function connect(url, protocol, openMs) {
  return new Promise((resolve, reject) => {
    let ws;
    try { ws = protocol ? new WebSocket(url, protocol) : new WebSocket(url); } catch { reject(fail(BLOCKED)); return; }
    ws.binaryType = 'arraybuffer';
    const queue = [];
    let waiting = null;
    const check = () => {
      while (waiting && queue.length) { const got = waiting.pick(queue.shift()); if (got) waiting.done(got); }
    };
    const gone = () => { clearTimeout(timer); reject(fail(SILENT)); waiting?.fail(fail(SILENT)); };
    const timer = setTimeout(() => { gone(); ws.close(); }, openMs);
    ws.onmessage = (e) => { if (queue.length < 50) queue.push(e.data); check(); };
    ws.onerror = gone;
    ws.onclose = gone;
    ws.onopen = () => {
      clearTimeout(timer);
      resolve({
        send: (data) => ws.send(data),
        close: () => ws.close(),
        next: (pick) => new Promise((ok, no) => {
          if (ws.readyState !== 1 && !queue.length) { no(fail(SILENT)); return; }
          const end = (f) => (v) => { clearTimeout(limit); waiting = null; f(v); };
          const limit = setTimeout(() => waiting?.fail(fail(SILENT)), 6000);
          waiting = { pick, done: end(ok), fail: end(no) };
          check();
        }),
      });
    };
  });
}
const SILENT = t`Das Gerät antwortet nicht. Bist du im selben WLAN, und stimmt die IP-Adresse? Es kann auch sein, dass gerade eine andere App damit verbunden ist.`;
const BLOCKED = t`Dieser Browser lässt keine direkte Verbindung zu. Nimm Chrome am Computer oder an Android, oder den Weg über Home Assistant.`;
const BLOCKED_LIGHT = t`Dieser Browser lässt keine direkte Verbindung zu. Nimm Chrome am Computer oder an Android, oder die Exportdatei der Leuchte.`;
const DENIED = t`Der Zugriff auf Geräte im WLAN ist für AquaCalc gesperrt. Erlaube ihn in Chrome in den Einstellungen dieser Website.`;

/** Verbindet sich, liest einmal und trennt wieder. Fehler tragen einen Text für den Nutzer. */
async function ask(way, d) {
  if (!way || !isLan(d.host)) throw fail(t`Dafür braucht das Gerät eine IP-Adresse aus deinem Heimnetz, zum Beispiel 192.168.1.20.`);
  const allowed = await permission();
  if (allowed === 'denied') throw fail(DENIED);
  let link;
  try {
    // Solange Chrome um Erlaubnis fragt, wartet die Verbindung
    link = await connect(`ws://${d.host}${way.path}`, way.protocol, allowed === 'prompt' ? 6e4 : 8000);
    return await way.read(link, d);
  } catch (e) {
    const blocked = way?.light ? BLOCKED_LIGHT : BLOCKED;
    if (e.message === BLOCKED) throw fail(blocked);
    if (e.message === SILENT) throw fail(allowed === null ? `${SILENT} ${blocked}` : (await permission()) === 'denied' ? DENIED : SILENT);
    throw e;
  } finally { link?.close(); }
}
/** Laufendes Programm einer Leuchte, für parseLight in lights.js */
export const readLight = async (d) => JSON.stringify(await ask(lightWayOf(d), d));
/** Liest Messwerte aus und merkt sich den Stand. */
export async function read(id, d) {
  const raw = await ask(wayOf(d), d);
  const at = Date.now();
  // Stunde 0: Aus einzelnen Blicken wird keine Spanne über 24 Stunden
  const hours = Object.entries(raw).map(([param, v]) => [param, plausible(param, v)]).filter(([, v]) => v !== null)
    .map(([param, v]) => ({ param, hour: 0, n: 1, sum: v, lo: v, hi: v, last: v, at }));
  if (!hours.length) throw fail(t`Das Gerät hat geantwortet, aber keinen brauchbaren Messwert geschickt.`);
  states.set(id, { state: 'ok', at, hours, host: d.host });
}
