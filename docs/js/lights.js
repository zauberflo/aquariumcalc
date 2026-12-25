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
export const channelName = (k) => (Object.hasOwn(CHANNELS, k) ? CHANNELS[k][0] : k);
export const channelColor = (k) => (Object.hasOwn(CHANNELS, k) ? CHANNELS[k][1] : 'var(--accent)');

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
  return { name: text(d.name, 60), note: text(d.note, 500), channels, file,
    hand: d.hand === true && channels.every((c) => c.p.length === 4), // von Hand eingetragen, siehe ramp
    level: num(d.level) && d.level >= 0 && d.level <= 1000 ? round(d.level) : null }; // Gesamtstärke in Prozent
}

// --- Dateien ------------------------------------------------------------

// Reef Factory Reef Flare Pro, JSON. Programm: {"Points":[{"t":Minute,"l":[7 Anteile 0–1]}],"intensity":Prozent},
// Zeitprogramm mit festem Licht: {"n":Name,"s":…,"l":[7 Anteile],"intensity":Prozent}
const FLARE = ['uv', 'violet', 'indigo', 'blue', 'green', 'red', 'white'];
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

/** Liest eine Exportdatei. Liefert {model, note, level, channels} oder null, wenn das Format unbekannt ist. */
export function parseLight(raw) {
  const s = raw.replace(/^\uFEFF/, '').trim();
  let r = null;
  if (s.startsWith('{')) { try { r = readFlare(JSON.parse(s)); } catch { return null; } } else if (s.startsWith('<')) r = readAip(s);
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
  for (const { p } of channels) {
    const all = wholeDay(p);
    all.forEach(([, v], i) => {
      if (!(v > 0)) return;
      from = Math.min(from, all[Math.max(0, i - 1)][0]);
      to = Math.max(to, all[Math.min(all.length - 1, i + 1)][0]);
    });
  }
  return from < to ? { from, to } : null;
}

/** Von Hand: Anstieg von a bis b, volle Stärke bis c, aus um d. */
export const ramp = ([a, b, c, d], v) => [[a, 0], [b, v], [c, v], [d, 0]];

const lampKey = (e) => e.data.name.toLowerCase();
/** Leuchten mit ihren Einstellungen, neueste zuerst. */
export function lamps(entries) {
  const map = new Map();
  for (const e of entries.filter((x) => x.type === 'l').sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.updatedAt - a.updatedAt))) {
    map.set(lampKey(e), [...(map.get(lampKey(e)) ?? []), e]);
  }
  return [...map.values()].sort((a, b) => a[0].data.name.localeCompare(b[0].data.name));
}
