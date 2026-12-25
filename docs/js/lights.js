// Leuchteneinstellungen: Exportdateien lesen und Tagesverläufe auswerten – reine Funktionen, kein DOM.
// Ein Kanal ist {k, p}: k = Kennung aus CHANNELS oder der Name aus der Datei, p = [[Minute des Tages, Prozent], …].
import { t } from './i18n.js';

export const DAY = 1440;
export const MAX_FILE = 48000; // Bytes je Datei, damit die Sicherung im Profil klein bleibt
const MAX_POINTS = 200;

/** Kennung: [Name, Farbe]. Reihenfolge nach Wellenlänge, danach Weiß und Mondlicht. */
export const CHANNELS = {
  uv: [t`UV`, '#7a3fc4'],
  violet: [t`Violett`, '#8b4be0'],
  indigo: [t`Indigo`, '#4a4fd8'],
  royal: [t`Königsblau`, '#2f5fe0'],
  blue: [t`Blau`, '#1f8fe8'],
  green: [t`Grün`, '#2fa35a'],
  red: [t`Rot`, '#d8433b'],
  white: [t`Weiß`, '#8fa3ad'],
  warm: [t`Warmweiß`, '#d99a3a'],
  moon: [t`Mondlicht`, '#6f86a8'],
};
/** Seltenere Kanäle: kommen nur aus Dateien, nicht im Formular vor. */
const MORE = {
  power: [t`Helligkeit`, 'var(--ink)'], // regelt alle Kanäle gemeinsam im Tagesverlauf
  deepblue: [t`Tiefblau`, '#2947c9'],
  cyan: [t`Cyan`, '#1fa9b8'],
  lime: [t`Limette`, '#7fae2a'],
  yellow: [t`Gelb`, '#c9a51f'],
  amber: [t`Bernstein`, '#d98a1f'],
  deepred: [t`Tiefrot`, '#b3262a'],
  farred: [t`Dunkelrot`, '#8f1f2a'],
  neutral: [t`Neutralweiß`, '#a89f8a'],
  moonwhite: [t`Mond weiß`, '#8f9aa8'],
  moonblue: [t`Mond blau`, '#5676b8'],
};
const known = (k) => (Object.hasOwn(CHANNELS, k) ? CHANNELS[k] : Object.hasOwn(MORE, k) ? MORE[k] : null);
export const channelName = (k) => known(k)?.[0] ?? k;
export const channelColor = (k) => known(k)?.[1] ?? 'var(--accent)';

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const round = (v) => Math.round(v * 10) / 10;

/** Prüft Stützpunkte: Zeiten aufsteigend innerhalb eines Tages, Werte ab 0. */
function cleanPoints(list) {
  if (!Array.isArray(list) || !list.length || list.length > MAX_POINTS) return null;
  const out = [];
  for (const x of list) {
    if (!Array.isArray(x) || !num(x[0]) || !num(x[1])) return null;
    const [at, v] = x;
    if (at < 0 || at > DAY || v < 0 || v > 1000 || at < (out.at(-1)?.[0] ?? 0)) return null;
    out.push([at, round(v)]);
  }
  return out;
}

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Prüft die Angaben eines Eintrags, auch aus fremden Sicherungen. */
export function cleanLight(d) {
  const channels = [];
  for (const c of Array.isArray(d.channels) ? d.channels.slice(0, 16) : []) {
    const k = text(c?.k, 30);
    const p = cleanPoints(c?.p);
    if (k && p && !channels.some((x) => x.k === k)) channels.push({ k, p });
  }
  const data = text(d.file?.data, 1e6);
  const file = data && data.length <= Math.ceil(MAX_FILE / 3) * 4 && /^[A-Za-z0-9+/]+={0,2}$/.test(data)
    ? { name: text(d.file.name, 100) || 'export', data } : null;
  const [name = '', ...also] = uniqueNames([d.name, ...(Array.isArray(d.also) ? d.also.slice(0, 20) : [])]);
  return { name, ...(also.length && { also }), note: text(d.note, 500), channels, file,
    hand: d.hand === true && channels.every((c) => c.p.length === 4), // von Hand eingetragen, siehe ramp
    level: num(d.level) && d.level >= 0 && d.level <= 1000 ? round(d.level) : null }; // Gesamtstärke in Prozent
}

// --- Dateien ------------------------------------------------------------

// Reef Factory Reef Flare Pro, JSON. Programm: {"Points":[{"t":Minute,"l":[7 Anteile 0–1]}],"intensity":Prozent},
// Zeitprogramm mit festem Licht: {"n":Name,"s":…,"l":[7 Anteile],"intensity":Prozent}
export const FLARE = ['uv', 'violet', 'indigo', 'blue', 'green', 'red', 'white'];
function readFlare(d) {
  const points = Array.isArray(d?.Points) ? d.Points : Array.isArray(d?.l) ? [{ t: 0, l: d.l }, { t: DAY, l: d.l }] : null;
  if (!points?.length || !points.every((x) => num(x?.t) && Array.isArray(x.l) && x.l.length === FLARE.length && x.l.every(num))) return null;
  return { model: 'Reef Flare Pro', note: text(d.n, 60), level: num(d.intensity) ? d.intensity : null,
    channels: FLARE.map((k, i) => ({ k, p: points.map((x) => [x.t, x.l[i] * 100]) })) };
}

// AquaIllumination (.aip), XML: <ramp><colors><blue><point><intensity>0–1000</intensity><time>Minute</time></point>…
const AIP = { uv: 'uv', violet: 'violet', deep_blue: 'royal', royal: 'royal', royal_blue: 'royal', blue: 'blue', green: 'green',
  deep_red: 'red', red: 'red', cool_white: 'white', white: 'white', warm_white: 'warm', moon: 'moon', moonlight: 'moon' };
function readAip(xml) {
  const body = xml.match(/<ramp\b[\s\S]*?<colors>([\s\S]*?)<\/colors>/i)?.[1];
  if (!body) return null;
  const channels = [...body.matchAll(/<(\w+)>([\s\S]*?)<\/\1>/g)].map(([, tag, inner]) => ({
    k: Object.hasOwn(AIP, tag.toLowerCase()) ? AIP[tag.toLowerCase()] : tag.replaceAll('_', ' '),
    p: [...inner.matchAll(/<point>([\s\S]*?)<\/point>/g)].map(([, x]) => ['time', 'intensity']
      .map((name) => Number(x.match(new RegExp(`<${name}>\\s*([\\d.]+)\\s*</${name}>`))?.[1] ?? NaN)))
      .map(([at, v]) => [at, v / 10]).sort((a, b) => a[0] - b[0]),
  })).filter((c) => c.p.length);
  return { model: 'AquaIllumination', note: '', level: null, channels };
}

// EcoTech und AquaIllumination aus der App Mobius (.mob), JSON. data ist Base64 mit je drei Bytes:
// Kennung des Kanals und Stärke in Promille (Little Endian). Kennungen wie in python-mobius (VisualID).
const MOB = { 1: 'power', 16: 'white', 17: 'blue', 18: 'royal', 19: 'green', 20: 'red', 21: 'uv', 22: 'warm', 23: 'violet', 24: 'deepblue', 25: 'deepred',
  26: 'neutral', 27: 'yellow', 28: 'amber', 29: 'farred', 30: 'moon', 31: 'moonwhite', 32: 'moonblue', 33: 'cyan', 34: 'lime' };
const LIGHT = 1; // primitiveType; andere Zahlen sind Pumpen und Dosierer
const noLight = (id) => id >= 50; // Statusanzeigen, Gewitter und Wolken
function readMob(d) {
  const list = d.schedules.filter((x) => x?.primitiveType === LIGHT && Array.isArray(x.points));
  if (list.length !== 1) return null;
  const byId = new Map();
  for (const x of list[0].points) {
    const b = Uint8Array.from(atob(x.data), (c) => c.charCodeAt(0));
    if (!b.length || b.length % 3) return null;
    for (let i = 0; i < b.length; i += 3) {
      if (noLight(b[i])) continue;
      if (!byId.has(b[i])) byId.set(b[i], []);
      byId.get(b[i]).push([x.time, (b[i + 1] + b[i + 2] * 256) / 10]);
    }
  }
  const order = [...Object.keys(MORE).slice(0, 1), ...Object.keys(CHANNELS), ...Object.keys(MORE).slice(1)];
  const channels = [...byId].map(([id, p]) => ({ k: MOB[id] ?? `Nr. ${id}`, p: p.sort((a, b) => a[0] - b[0]) }))
    .filter(({ k, p }) => k !== 'power' || p.some((x) => x[1] !== 100)) // durchgehend 100 % sagt nichts aus
    .sort((a, b) => order.indexOf(a.k) - order.indexOf(b.k));
  return { model: 'Mobius', note: d.name === 'My Template' ? '' : text(d.name, 60), level: num(list[0].intensity) ? list[0].intensity / 10 : null, channels };
}

/** Liest eine Exportdatei. Liefert {model, note, level, channels} oder null, wenn das Format unbekannt ist. */
export function parseLight(raw) {
  const s = raw.replace(/^\uFEFF/, '').trim();
  let r = null;
  if (s.startsWith('{')) { try { const d = JSON.parse(s); r = Array.isArray(d.schedules) ? readMob(d) : readFlare(d); } catch { return null; } } else if (s.startsWith('<')) r = readAip(s);
  // Lieber gar nichts anzeigen als einen halben Verlauf
  if (!r?.channels.length || !r.channels.every((c) => cleanPoints(c.p))) return null;
  const { channels, level } = cleanLight(r);
  return channels.length === r.channels.length ? { ...r, channels, level } : null;
}

// --- Auswertung ---------------------------------------------------------

/** Wert eines Kanals zu einer Minute. Vor dem ersten und nach dem letzten Punkt läuft er über Mitternacht weiter. */
export function valueAt(p, at) {
  if (p.length === 1) return p[0][1];
  const next = p.findIndex((x) => x[0] >= at);
  const [a, b] = next > 0 ? [p[next - 1], p[next]]
    : [[p.at(-1)[0] - (next === 0 ? DAY : 0), p.at(-1)[1]], [p[0][0] + (next === 0 ? 0 : DAY), p[0][1]]];
  return b[0] === a[0] ? b[1] : a[1] + (b[1] - a[1]) * ((at - a[0]) / (b[0] - a[0]));
}
export const peak = (p) => Math.max(...p.map((x) => x[1]));

/** Punkte von 0 bis 24 Uhr, zum Zeichnen. */
export const wholeDay = (p) => [[0, valueAt(p, 0)], ...p.filter((x) => x[0] > 0 && x[0] < DAY), [DAY, valueAt(p, DAY)]];

/** Beleuchtungszeit {from, to} in Minuten; null, wenn nie Licht an ist. */
export function litSpan(channels) {
  let from = DAY; let to = 0;
  for (const { p } of channels.filter((c) => c.k !== 'power')) {
    const all = wholeDay(p);
    all.forEach(([, v], i) => {
      if (!(v > 0)) return;
      from = Math.min(from, all[Math.max(0, i - 1)][0]);
      to = Math.max(to, all[Math.min(all.length - 1, i + 1)][0]);
    });
  }
  return from < to ? { from, to } : null;
}

/** Lichtmenge eines Tages: Fläche unter allen Kanälen mal Gesamtstärke, nur zum Vergleichen */
export const daySum = (channels, level) => channels.reduce((sum, { p }) => sum + wholeDay(p).reduce((a, [x, v], i, all) => (i ? a + ((v + all[i - 1][1]) / 2) * (x - all[i - 1][0]) : 0), 0), 0) * ((level ?? 100) / 100);

/** Hinterlegte Einstellung als Punkte der Reef Flare [[Minute, 7 × Prozent]]; null, wenn sie nicht genau dazu passt */
export function flarePoints(channels) {
  const own = FLARE.map((k) => channels.find((c) => c.k === k)?.p);
  if (channels.length !== FLARE.length || own.some((p) => !p || p.length !== own[0].length || p.some((x, i) => x[0] !== own[0][i][0]))) return null;
  return own[0].map(([at], i) => [at, ...own.map((p) => Math.round(p[i][1]))]);
}

/** Punkte der Reef Flare mit neuem Höchstwert für Kanal n (0 bis 6). Ein Kanal, der bisher aus ist, folgt dem Verlauf des stärksten. */
export function scaleFlare(points, n, to) {
  const top = (i) => Math.max(...points.map((x) => x[i + 1]));
  const best = FLARE.reduce((a, _, i) => (top(i) > top(a) ? i : a), 0);
  const like = top(n) ? n : best;
  const max = top(like);
  return max ? points.map((x) => x.map((v, i) => (i === n + 1 ? Math.round((x[like + 1] / max) * to) : v))) : points;
}

/** Von Hand: Anstieg von a bis b, volle Stärke bis c, aus um d. */
export const ramp = ([a, b, c, d], v) => [[a, 0], [b, v], [c, v], [d, 0]];

const lampKey = (name) => name.toLowerCase();
/** Alle Leuchten, für die eine Einstellung gilt. */
export const lampNames = (d) => [d.name, ...(d.also ?? [])];
export const isFor = (d, name) => lampNames(d).some((x) => lampKey(x) === lampKey(name));
/** Namen ohne Leerstellen und ohne Doppelte, Groß- und Kleinschreibung zählt nicht. */
export const uniqueNames = (list) => list.map((x) => text(x, 60)).filter((x, i, all) => x && all.findIndex((y) => lampKey(y) === lampKey(x)) === i);
/** Einstellungen einer Leuchte, neueste zuerst; ohne Namen die aller Leuchten. */
export const history = (entries, name) => entries.filter((x) => x.type === 'l' && (name === undefined || isFor(x.data, name)))
  .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.updatedAt - a.updatedAt));
/** Leuchten nach ihrer aktuellen Einstellung: [{ entry, names }]. Mehrere Namen heißt, sie laufen gemeinsam. */
export function lamps(entries) {
  const seen = new Set();
  const out = [];
  for (const entry of history(entries)) {
    const names = lampNames(entry.data).filter((x) => !seen.has(lampKey(x)));
    names.forEach((x) => seen.add(lampKey(x)));
    if (names.length) out.push({ entry, names });
  }
  return out.sort((a, b) => a.names[0].localeCompare(b.names[0]));
}
/** Andere Einstellungen desselben Tages den Leuchten names wegnehmen: { list: geänderte Einträge, gone: überflüssige } */
export function release(entries, names, date, id) {
  const list = []; const gone = [];
  for (const x of entries) {
    if (x.type !== 'l' || x.id === id || x.date !== date || !names.some((n) => isFor(x.data, n))) continue;
    const [name, ...also] = lampNames(x.data).filter((n) => !names.some((y) => lampKey(y) === lampKey(n)));
    if (name) list.push({ ...x, data: { ...x.data, name, also } }); else gone.push(x.id);
  }
  return { list, gone };
}
