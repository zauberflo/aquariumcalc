// Fragt Geräte im eigenen WLAN direkt ab. Verstellt werden nur Programme der Reef Flare, siehe writeProgram. Der Browser muss das können und der Nutzer es erlauben:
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
// Namensliste: Anzahl, dann je Name UTF-16 bis NUL und ein Byte, das beim laufenden Programm 1 ist. Freie Plätze haben keinen Namen.
/** Stand der Leuchte: {mode, slots: [Name], slot, pointer, points: [[Minute, 7 × Prozent]], level} oder null */
export function flareState(data) {
  const v = new DataView(data.buffer, data.byteOffset, data.length);
  try {
    const end = 4 + v.getUint16(2);
    let at = 5;
    let slot = -1;
    const slots = [];
    for (let i = v.getUint8(4); i > 0; i--) {
      let s = '';
      for (let c = v.getUint16(at); c; c = v.getUint16(at)) { s += String.fromCharCode(c); at += 2; }
      if (v.getUint8(at + 2) === 1) slot = slots.length;
      slots.push(s);
      at += 3;
    }
    if (at !== end || slot < 0) return null;
    const pointer = v.getUint32(at);
    at += 4;
    const points = [];
    for (let i = v.getUint8(at++); i > 0; i--, at += 9) points.push([v.getUint16(at), ...Array.from({ length: 7 }, (_, k) => v.getUint8(at + 2 + k))]);
    return { mode: v.getUint8(1), slots, slot, pointer, points, level: v.getUint8(at) };
  } catch { return null; } // zu kurz
}
/** Laufendes Programm in der Form der Exportdatei, siehe readFlare in lights.js; null, wenn etwas nicht passt */
export function parseFlare(data) {
  const s = flareState(data);
  const ok = s?.mode === 3 && s.points.length && s.level <= 100
    && s.points.every(([at, ...l], i) => at <= 1440 && at >= (s.points[i - 1]?.[0] ?? 0) && l.every((y) => y <= 100));
  return ok ? toExport(s) : null;
}
export const toExport = ({ slots, slot, points, level }) => ({ n: slots[slot], Points: points.map(([at, ...l]) => ({ t: at, l: l.map((y) => y / 100) })), intensity: level });

const pickState = (raw) => { const f = parseFrame(raw); return f?.topic === 'rfRefresh/preciseData' ? flareState(f.data) : null; };
/** Anmelden: liefert Seriennummer und die erste Nachricht zum Stand */
async function flareJoin(link) {
  link.send(enc.encode('0000000000000000\0get\0config\0\0\0'));
  const { serial } = await link.next((raw) => { const f = parseFrame(raw); return f?.topic === 'refresh/config' && f; });
  if (!serial.startsWith('RFRF')) throw fail(t`Unter dieser IP-Adresse antwortet ein anderes Gerät von Reef Factory.`);
  link.send(enc.encode(`${serial}\0rfConnect\0join\0aquacalc\0${serial}\0\0`));
  const { data } = await link.next((raw) => { const f = parseFrame(raw); return f?.topic.startsWith('rfRefresh/') && f; });
  return { serial, data };
}
const NO_PROGRAM = t`AquaCalc kann nur das laufende Programm lesen. Steht die Leuchte auf „Programme“?`;
async function reefFlare(link) {
  const got = parseFlare((await flareJoin(link)).data);
  if (!got) throw fail(NO_PROGRAM);
  return got;
}

// Verstellen: so, wie es die Webseite der Leuchte macht (mitgelesen, während das Senden gesperrt war).
//   rfPrecise/select   Platz, 0
//   rfPrecise/update   Platz, Zeiger (4 Bytes), Punkte, Gesamtstärke, 0 – gilt für das laufende Programm
//   rfPrecise/restore  Platz, Beginn und Ende des Lichts als Stunde und Minute, Gesamtstärke, Punkte, Gesamtstärke, Name, 0
// Die Leuchte speichert jede Änderung dauerhaft. Deshalb geht nichts ohne Tippen und Rückfrage hinaus.
export const MAX_NAME = 16;
/** Grenzen der Leuchte: 2 bis 31 Punkte von 0 bis 24 Uhr, Zeiten streng aufsteigend, ganze Prozent */
export const isProgram = ({ points, level }) => {
  const share = (v) => Number.isInteger(v) && v >= 0 && v <= 100;
  return share(level) && Array.isArray(points) && points.length >= 2 && points.length <= 31 && points[0][0] === 0 && points.at(-1)[0] === 1440
    && points.every((x, i) => x.length === 8 && Number.isInteger(x[0]) && (i === 0 || x[0] > points[i - 1][0]) && x.slice(1).every(share));
};
export const isProgramName = (s) => typeof s === 'string' && s.trim() === s && s.length > 0 && s.length <= MAX_NAME && !/[\u0000-\u001f]/.test(s);
export const sameProgram = (a, b) => a.level === b.level && JSON.stringify(a.points) === JSON.stringify(b.points);
const sameState = (a, b) => a.slot === b.slot && a.mode === b.mode && JSON.stringify(a.slots) === JSON.stringify(b.slots) && sameProgram(a, b);

const u16 = (n) => [n >> 8, n & 255];
const curve = (points) => [points.length, ...points.flatMap(([at, ...l]) => [...u16(at), ...l])];
const hourMinute = (min) => [Math.floor(min / 60), min % 60];
function restoreData(slot, { name, points, level }) {
  const lit = points.map((x) => x.slice(1).some((v) => v > 0));
  const from = points[Math.max(0, lit.indexOf(true) - 1)][0];
  const to = points[Math.min(points.length - 1, lit.lastIndexOf(true) + 1)][0];
  return [slot, ...hourMinute(from), ...hourMinute(to), level, ...curve(points), level, ...[...Array(name.length).keys()].flatMap((i) => u16(name.charCodeAt(i))), 0, 0, 0];
}

/** Stand vor dem Ändern. Ein leerer Platz darf laufen, sonst käme man dort nicht mehr weg. */
async function flarePrograms(link) {
  const s = flareState((await flareJoin(link)).data);
  if (s?.mode !== 3) throw fail(NO_PROGRAM);
  return s;
}
const UNSURE = t`Die Leuchte hat die Änderung nicht bestätigt. Sieh auf der Seite der Leuchte nach, welches Programm läuft.`;
/** op: {kind: 'select', slot} | {kind: 'update', points, level} | {kind: 'create', name, points, level}; before = Stand, den der Nutzer gesehen hat */
async function flareWrite(link, before, op) {
  if (op.kind !== 'select' && !(isProgram(op) && (op.kind === 'update' || isProgramName(op.name)))) throw fail(t`Dieses Programm passt nicht zu den Grenzen der Leuchte.`);
  const { serial, data } = await flareJoin(link);
  const now = flareState(data);
  if (now?.mode !== 3) throw fail(NO_PROGRAM);
  if (!sameState(now, before)) throw fail(t`Die Leuchte wurde inzwischen anders eingestellt. Es wurde nichts geändert. Öffne die Programme noch einmal.`);
  const id = String(Date.now());
  const send = (sub, body) => link.send(new Uint8Array([...enc.encode(`${serial}\0rfPrecise\0${sub}\0${id}\0`), ...body]));
  /** Wartet, bis die Leuchte den gewünschten Stand selbst meldet, und fragt dazwischen nach */
  const until = async (want) => {
    for (let i = 0; i < 4; i++) {
      try { return await link.next((raw) => { const s = pickState(raw); return s && want(s) && s; }, 3000); } catch { /* noch einmal fragen */ }
      try { link.send(enc.encode(`${serial}\0rfConnect\0join\0${id}\0${serial}\0\0`)); } catch { break; }
    }
    throw fail(UNSURE);
  };
  const select = (slot) => { send('select', [slot, 0]); return until((s) => s.slot === slot); };
  if (op.kind === 'select') {
    if (!now.slots[op.slot]) throw fail(t`Auf diesem Platz liegt kein Programm.`);
    return select(op.slot);
  }
  if (op.kind === 'update') {
    if (!now.slots[now.slot]) throw fail(t`Auf diesem Platz liegt kein Programm.`);
    send('update', [now.slot, ...u16(now.pointer >>> 16), ...u16(now.pointer & 65535), ...curve(op.points), op.level, 0]);
    return until((s) => s.slot === now.slot && sameProgram(s, op));
  }
  const free = now.slots.indexOf('');
  if (free < 0) throw fail(FULL);
  try {
    await select(free); // wie auf der Webseite: erst den leeren Platz wählen, dann füllen
    send('restore', restoreData(free, op));
    return await until((s) => s.slot === free && s.slots[free] === op.name && sameProgram(s, op));
  } catch (e) {
    // Auf einem leeren Platz bliebe das Becken dunkel: zurück zum bisherigen Programm
    if (now.slot !== free) {
      let back = false;
      try { await select(now.slot); back = true; } catch { /* unten gemeldet */ }
      if (back) throw fail(t`Das neue Programm ließ sich nicht anlegen. Es läuft wieder das bisherige.`);
    }
    throw e;
  }
}
export const FULL = t`Alle Plätze der Leuchte sind belegt. Lösche zuerst ein Programm auf der Seite der Leuchte.`;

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
        next: (pick, ms = 6000) => new Promise((ok, no) => {
          if (ws.readyState !== 1 && !queue.length) { no(fail(SILENT)); return; }
          const end = (f) => (v) => { clearTimeout(limit); waiting = null; f(v); };
          const limit = setTimeout(() => waiting?.fail(fail(SILENT)), ms);
          waiting = { pick, done: end(ok), fail: end(no) };
          check();
        }),
      });
    };
  });
}
const SILENT = t`Das Gerät antwortet nicht. Bist du im selben WLAN, und stimmt die IP-Adresse? Es kann auch sein, dass gerade eine andere App damit verbunden ist. Eine geänderte Adresse findest du unter „Becken“ bei „Technik“ mit „Geräte im WLAN suchen“.`;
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
// --- Geräte suchen ---
/** Netz aus den ersten drei Zahlen einer Adresse, null außerhalb des Heimnetzes */
export function netOf(s) {
  const m = String(s ?? '').trim().match(/^(\d{1,3}\.\d{1,3}\.\d{1,3})(?:\.(?:\d{1,3}|x|\*)?)?(?::\d+)?$/i);
  return m && isLan(`${m[1]}.1`) ? m[1].split('.').map(Number).join('.') : null;
}
/** Art eines angelegten Geräts, passend zu scan(); null = lässt sich nicht suchen */
export function kindOf(d) {
  const name = `${d.model} ${d.name}`;
  if (d.maker === 'ghl') return /profilux\s*4/i.test(name) ? 'profilux' : null;
  if (d.maker !== 'reeffactory') return null;
  return /thermo/i.test(name) ? 'thermo' : /flare/i.test(d.model || d.name) ? 'flare' : 'reef';
}
/** Fragt nur, wer dort ist, und trennt wieder: {host, kind, serial} oder null */
async function identify(host, ghl, openMs) {
  let link;
  try {
    link = await connect(ghl ? `ws://${host}/ghl-api/` : `ws://${host}/controler`, ghl ? undefined : 'arduino', openMs);
    if (ghl) {
      link.send('GET SENSOR[0] ACTVALUE');
      return (await link.next(parseGhl, 3000)) && { host, kind: 'profilux', serial: '' };
    }
    link.send(enc.encode('0000000000000000\0get\0config\0\0\0'));
    const { serial } = await link.next((raw) => { const f = parseFrame(raw); return f?.topic === 'refresh/config' && f; }, 3000);
    return serial.startsWith('RF') ? { host, serial, kind: { RFTC: 'thermo', RFRF: 'flare' }[serial.slice(0, 4)] ?? 'reef' } : null;
  } catch { return null; } finally { link?.close(); }
}
/**
 * Probiert alle 254 Adressen eines Netzes. step(geprüft, gesamt, gefunden) meldet den Fortschritt und bricht mit false ab.
 * Chrome bremst viele Verbindungen auf einmal um bis zu fünf Sekunden, deshalb die lange Frist je Adresse.
 */
export async function scan(net, { ghl = false, step = () => true } = {}) {
  const allowed = await permission();
  if (allowed === null) throw fail(BLOCKED);
  if (allowed === 'prompt') await identify(`${net}.1`, false, 6e4); // eine Verbindung, bis die Frage beantwortet ist
  if ((await permission()) !== 'granted') throw fail(DENIED);
  const jobs = [false, ...(ghl ? [true] : [])].flatMap((g) => Array.from({ length: 254 }, (_, i) => [`${net}.${i + 1}`, g]));
  const total = jobs.length;
  const found = [];
  let done = 0;
  let on = true;
  const work = async () => {
    for (let job = jobs.shift(); job && on; job = jobs.shift()) {
      const got = await identify(...job, 8000);
      if (got) found.push(got);
      done += 1;
      if (step(done, total, found) === false) on = false;
    }
  };
  await Promise.all(Array.from({ length: 100 }, work));
  return found.sort((a, b) => a.host.localeCompare(b.host, 'en', { numeric: true }));
}
/**
 * Schlägt je gefundenem Gerät den passenden Eintrag vor: [Kennung | '']. Sicher ist nur die Seriennummer, danach dieselbe
 * Adresse. Sonst nur, wenn es genau einen Eintrag und ein Gerät dieser Art gibt.
 */
export function matchFound(found, entries) {
  const own = entries.filter((e) => e.type === 'g');
  const out = found.map(() => '');
  const free = (e) => !out.includes(e.id);
  const give = (pick) => found.forEach((f, i) => { if (!out[i]) out[i] = pick(f)?.id ?? ''; });
  give((f) => f.serial && own.find((e) => free(e) && e.data.serial === f.serial));
  give((f) => own.find((e) => free(e) && kindOf(e.data) === f.kind && e.data.host === f.host && !e.data.serial));
  const open = found.filter((_, i) => !out[i]);
  give((f) => {
    const fits = own.filter((e) => free(e) && kindOf(e.data) === f.kind && !(f.serial && e.data.serial));
    return fits.length === 1 && open.filter((x) => x.kind === f.kind).length === 1 && fits[0];
  });
  return out;
}

/** Laufendes Programm einer Leuchte, für parseLight in lights.js */
export const readLight = async (d) => JSON.stringify(await ask(lightWayOf(d), d));
/** Programme einer Leuchte, siehe flareState */
export const readPrograms = (d) => ask({ ...lightWayOf(d), read: flarePrograms }, d);
/** Verstellt die Leuchte und liefert den Stand, den sie danach selbst meldet. Nur nach Rückfrage beim Nutzer aufrufen. */
export const writeProgram = (d, before, op) => ask({ ...lightWayOf(d), read: (link) => flareWrite(link, before, op) }, d);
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
