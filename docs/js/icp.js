// ICP-Analysen: Berichte verschiedener Labore lesen und bewerten – reine Funktionen, kein DOM.
// Gelesen wird Text (aus PDF, CSV oder Zwischenablage). Weil jedes Labor anders aufbaut, zeigt die App
// das Ergebnis vor dem Speichern zur Kontrolle an.
import { isIsoDate } from './calc.js';
import { parseCsv } from './legacy.js';
import { EXTRA, rangeOf } from './reef.js';
import { t, tr } from './i18n.js';

// [Name, Symbol, Einheit, von, bis, weitere Schreibweisen]; Bereiche sind übliche Richtwerte bei 35 PSU
const E = (name, sym, unit, lo, hi, ...also) => ({ name: tr(name), sym, unit, range: [lo, hi], words: [name, ...also] });
export const ELEMENTS = {
  sal: E('Salinität', '', 'PSU', 34, 36, 'Salinity'),
  kh: E('Karbonathärte', 'KH', 'dKH', 6.5, 8.5, 'Alkalinität', 'Alkalinity', 'Carbonate hardness'),
  ca: E('Calcium', 'Ca', 'mg/l', 400, 440, 'Kalzium'),
  mg: E('Magnesium', 'Mg', 'mg/l', 1250, 1400),
  k: E('Kalium', 'K', 'mg/l', 380, 420, 'Potassium'),
  na: E('Natrium', 'Na', 'mg/l', 9500, 11500, 'Sodium'),
  cl: E('Chlorid', 'Cl', 'mg/l', 18700, 20300, 'Chloride', 'Chlor', 'Chlorine'),
  s: E('Schwefel', 'S', 'mg/l', 850, 950, 'Sulfur', 'Sulphur'),
  so4: E('Sulfat', 'SO4', 'mg/l', 2550, 2850, 'Sulfate', 'Sulphate'),
  sr: E('Strontium', 'Sr', 'mg/l', 7, 9),
  b: E('Bor', 'B', 'mg/l', 4, 5.5, 'Boron'),
  br: E('Brom', 'Br', 'mg/l', 55, 75, 'Bromid', 'Bromide', 'Bromine'),
  f: E('Fluor', 'F', 'mg/l', 0.9, 1.6, 'Fluorid', 'Fluoride', 'Fluorine'),
  no3: E('Nitrat', 'NO3', 'mg/l', 1, 10, 'Nitrate'),
  no2: E('Nitrit', 'NO2', 'mg/l', 0, 0.1, 'Nitrite'),
  po4: E('Phosphat', 'PO4', 'mg/l', 0.02, 0.1, 'Phosphate', 'Orthophosphat', 'Orthophosphate', 'Gesamtphosphat'),
  p: E('Phosphor', 'P', 'µg/l', 6, 35, 'Phosphorus'),
  i: E('Jod', 'I', 'µg/l', 50, 80, 'Iod', 'Iodine'),
  li: E('Lithium', 'Li', 'µg/l', 150, 350),
  si: E('Silicium', 'Si', 'µg/l', 0, 300, 'Silizium', 'Silicon'),
  ba: E('Barium', 'Ba', 'µg/l', 5, 50),
  mo: E('Molybdän', 'Mo', 'µg/l', 8, 20, 'Molybdenum', 'Molybdaen'),
  v: E('Vanadium', 'V', 'µg/l', 1, 10, 'Vanadin'),
  zn: E('Zink', 'Zn', 'µg/l', 2, 10, 'Zinc'),
  ni: E('Nickel', 'Ni', 'µg/l', 0, 6),
  mn: E('Mangan', 'Mn', 'µg/l', 0, 2, 'Manganese'),
  fe: E('Eisen', 'Fe', 'µg/l', 0, 5, 'Iron'),
  cu: E('Kupfer', 'Cu', 'µg/l', 0, 6, 'Copper'),
  co: E('Cobalt', 'Co', 'µg/l', 0, 2, 'Kobalt'),
  cr: E('Chrom', 'Cr', 'µg/l', 0, 2.5, 'Chromium'),
  se: E('Selen', 'Se', 'µg/l', 0, 6, 'Selenium'),
  al: E('Aluminium', 'Al', 'µg/l', 0, 30, 'Aluminum'),
  as: E('Arsen', 'As', 'µg/l', 0, 3, 'Arsenic'),
  sc: E('Scandium', 'Sc', 'µg/l', 0, 5),
  rb: E('Rubidium', 'Rb', 'µg/l', 80, 150),
  sb: E('Antimon', 'Sb', 'µg/l', 0, 5, 'Antimony'),
  sn: E('Zinn', 'Sn', 'µg/l', 0, 5, 'Tin'),
  pb: E('Blei', 'Pb', 'µg/l', 0, 1, 'Lead'),
  cd: E('Cadmium', 'Cd', 'µg/l', 0, 1),
  hg: E('Quecksilber', 'Hg', 'µg/l', 0, 0.5, 'Mercury'),
  ag: E('Silber', 'Ag', 'µg/l', 0, 1, 'Silver'),
  be: E('Beryllium', 'Be', 'µg/l', 0, 1.4),
  bi: E('Bismut', 'Bi', 'µg/l', 0, 5, 'Bismuth', 'Wismut'),
  la: E('Lanthan', 'La', 'µg/l', 0, 10, 'Lanthanum'),
  ti: E('Titan', 'Ti', 'µg/l', 0, 3.5, 'Titanium'),
  tl: E('Thallium', 'Tl', 'µg/l', 0, 1),
  w: E('Wolfram', 'W', 'µg/l', 0, 10, 'Tungsten'),
  zr: E('Zirkonium', 'Zr', 'µg/l', 0, 2.2, 'Zirconium'),
};
export const KEYS = Object.keys(ELEMENTS);
export const GROUPS = [
  [t`Grundwerte`, ['sal', 'kh']],
  [t`Mengenelemente`, ['ca', 'mg', 'k', 'na', 'cl', 's', 'so4', 'sr', 'b', 'br', 'f']],
  [t`Nährstoffe`, ['no3', 'no2', 'po4', 'p', 'si']],
  [t`Spurenelemente`, ['i', 'li', 'ba', 'mo', 'v', 'zn', 'ni', 'mn', 'fe', 'cu', 'co', 'cr', 'se', 'rb', 'sc']],
  [t`Mögliche Schadstoffe`, ['al', 'as', 'sb', 'sn', 'pb', 'cd', 'hg', 'ag', 'be', 'bi', 'la', 'ti', 'tl', 'w', 'zr']],
];
export const icpRange = (key, s) => (EXTRA[key] && EXTRA[key].unit === ELEMENTS[key].unit ? rangeOf(key, s) : ELEMENTS[key].range);

/** -1 zu niedrig, 0 im Bereich, 1 zu hoch, 2 mehr als das Doppelte der Obergrenze */
export function rate(key, value, s) {
  const [lo, hi] = icpRange(key, s);
  return value < lo ? -1 : value > hi * 2 ? 2 : value > hi ? 1 : 0;
}

// Diese Werte dürfen in den Verlauf der eigenen Messungen. KH und Calcium bewusst nicht: Sie steuern die
// Dosierempfehlung, und ein Laborwert zwischen zwei Heimtests würde sie verfälschen.
// Labore geben Silicium (Si) in µg/l an, der Verlauf führt Silikat (SiO2) in mg/l: Molmassen 60,084 / 28,086.
const TO_LOG = { mg: 1, k: 1, sr: 1, b: 1, i: 1, si: 0.0021393 };
export const asMeasurements = (values, date, entries) => Object.entries(TO_LOG)
  .filter(([k]) => values[k] !== undefined && !entries.some((e) => e.type === 'm' && e.param === k && e.date === date))
  .map(([k, f]) => ({ type: 'm', param: k, date, value: Number((values[k] * f).toPrecision(6)) }));

const LABS = [['Oceamo', /oceamo/i], ['Fauna Marin', /fauna\s?marin/i], ['ATI', /\bATI\b|atiaquaristik/], ['Triton', /triton/i],
  ['Aquaforest', /aquaforest/i], ['Reef Zlements', /reef\s?zlements/i], ['Tropic Marin', /tropic\s?marin/i], ['ICP-Analysis', /icp-analysis/i]];

export const LAB_NAMES = LABS.map(([name]) => name);

const NUM = String.raw`\d+(?:[.,]\d+)?`;
const UNIT = String.raw`(?:mg|[µμu]g|ng|g)\s?\/\s?(?:[lL]|kg)\b|ppm\b|ppb\b|°?\s?dKH|psu\b|‰`;
const NONE = String.raw`n\.\s?n\.?|n\.\s?d\.?|\bnn\b|\bnd\b|nicht nachweisbar|not detect\w*|< ?LOD|unter der Nachweis\w*|below detection\w*`;
const UNMEASURED = 'nicht gemessen|nicht bestimmt|not measured|not analy[sz]ed';
const SUB = { '₀': 0, '₁': 1, '₂': 2, '₃': 3, '₄': 4 };
const quote = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const LABELS = KEYS.map((key) => {
  const { sym, words } = ELEMENTS[key];
  return {
    key,
    word: new RegExp(`(?<![\\p{L}\\d])(?:${words.map(quote).join('|')})(?![\\p{L}])`, 'giu'),
    // Kürzel nur, wenn gleich eine Zahl, Einheit oder „n.n.“ folgt – sonst träfe z. B. „I“ oder „As“ normalen Text
    sym: sym && new RegExp(`(?<![\\p{L}\\d°/])${sym}(?=[\\s)|:;¶\\]]*(?:[<≤]?\\s*\\d|${UNIT}|${NONE}))`, 'gu'),
  };
});

// Zwischenüberschrift mit der Einheit für alle Zeilen darunter, z. B. „MAKRONÄHRSTOFFE in mg/Liter“
const HEADING = /(?<=^|¶ )[^¶\d]*\bin ((?:mg|[µμu]g|ng) ?\/ ?l|ppm|ppb)(?:iter|itre)?(?= ¶|\s*$)/giu;

const unitIn = (s) => s.match(new RegExp(UNIT, 'iu'))?.[0].toLowerCase().replaceAll(' ', '').replace('μ', 'µ').replace(/^ug/, 'µg');

/** Hoch- und tiefgestellte Ziffern gehören zur Formel, nicht zum Messwert: „SO 4 2 2700“, „PO43-tot.“ */
const joinFormulas = (s) => s
  .replace(/\b(SO ?4 ?2|PO ?4 ?3) ?[-–]/g, (m) => `${m.slice(0, 2)}4 `)
  .replace(/\bSO 4 2(?= \d)/g, 'SO4').replace(/\bPO 4 3(?= \d)/g, 'PO4')
  .replace(/\b(SO|PO|NO|SiO) ([234])(?= )/g, '$1$2');

const toNumber = (s) => Number(s.replace(',', '.'));

function readValue(segment, key, refFirst, sectionUnit) {
  const el = ELEMENTS[key];
  let s = segment.slice(0, 160);
  // Unter einer Überschrift mit Einheit zählt nur die eigene Zeile, sonst gälte die Einheit späterer Zeilen
  const unit = sectionUnit ? unitIn(s.split('¶')[0]) ?? sectionUnit : unitIn(s);
  s = s.replace(/\b(?:SO4|PO4|NO3|NO2|SiO2)\b/g, ' ');
  s = s.replace(new RegExp(UNIT, 'giu'), ' ');
  if (refFirst) { // zuerst steht der Sollbereich
    s = s.replace(new RegExp(`${NUM}(?:\\s*[-–]\\s*${NUM})+|[<≤]\\s*${NUM}|${NUM}`, 'u'), ' ');
  }
  const hit = s.match(new RegExp(`(${NONE})|([<≤]?)\\s*(${NUM})|${UNMEASURED}`, 'iu'));
  if (!hit || hit.index > 60 || !(hit[1] || hit[3])) return null;
  if (/^\s*ml\b/i.test(s.slice(hit.index + hit[0].length))) return null; // Dosiermenge, kein Messwert
  if (hit[1] || hit[2]) return 0; // nicht nachweisbar oder unter der Nachweisgrenze
  let v = toNumber(hit[3]);
  if (el.unit === 'µg/l') {
    if (unit?.startsWith('mg') || unit === 'ppm') v *= 1000;
    else if (unit?.startsWith('ng')) v /= 1000;
  } else if (el.unit === 'mg/l') {
    if (unit?.startsWith('µg') || unit === 'ppb') v /= 1000;
    else if (unit?.startsWith('g/')) v *= 1000;
  }
  // „1.388 mg/l“ mit Tausenderpunkt, oder Jod ohne Einheit in mg/l
  const [lo, hi] = el.range;
  const thousands = el.unit === 'mg/l' ? /^\d{1,2}[.,]\d{3}$/.test(hit[3]) : !unit;
  if (thousands && lo > 0 && v > 0 && v < lo / 20 && v * 1000 >= lo * 0.4 && v * 1000 <= hi * 2.5) v *= 1000;
  return Number(v.toPrecision(6));
}

function findDate(text, today) {
  const re = /(?<!\d)(?:(\d{4})-(\d{2})-(\d{2})|(\d{1,2})[./](\d{1,2})[./](\d{4}))(?!\d)/g;
  const found = [...text.matchAll(re)].map((m) => ({
    at: m.index,
    iso: m[1] ? `${m[1]}-${m[2]}-${m[3]}` : `${m[6]}-${m[5].padStart(2, '0')}-${m[4].padStart(2, '0')}`,
  })).filter((d) => isIsoDate(d.iso) && d.iso <= today && d.iso > '2000');
  // Das Datum der Probenahme ist wichtiger als Eingang oder Druck
  const sampled = found.find((d) => /entnahme|entnommen|probe(n|nahme)?datum|sampl|taken/i.test(text.slice(Math.max(0, d.at - 45), d.at)));
  return (sampled ?? found[0])?.iso ?? null;
}

/** Tabelle mit Elementen als Spalten (eine Zeile je Analyse) in Zeilen umwandeln; sonst Zellen trennen. */
function tableToText(rows) {
  const isLabel = (c) => LABELS.some(({ key, word }) => new RegExp(word.source, 'iu').test(c) || (ELEMENTS[key].sym && c.trim() === ELEMENTS[key].sym));
  const head = rows.find((r) => r.filter((c) => isLabel(String(c))).length >= 6);
  if (!head) return rows.map((r) => r.join(' | ')).join('\n');
  const last = rows.at(-1);
  return head.map((h, i) => `${h} | ${last[i] ?? ''}`).join('\n');
}

/** Liest einen Bericht. Liefert {date, lab, values} mit den Einheiten aus ELEMENTS. */
export function parseReport(raw, { today, csv = false } = {}) {
  let text = csv ? tableToText(parseCsv(raw)) : raw;
  text = text.replace(/[₀-₄]/g, (c) => SUB[c]).replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, ' ¶ ');
  text = joinFormulas(text);
  const refFirst = /(soll|referenz|reference|setpoint|target|optimal)\S*[\s|¶]+(?:\S+[\s|¶]+){0,2}(messwert|gemessen|ergebnis|measured|result|ihr wert|your value)/i.test(text)
    && !/(messwert|gemessen|ergebnis|measured|result|ihr wert|your value)\S*[\s|¶]+(?:\S+[\s|¶]+){0,3}(soll|referenz|reference|setpoint|target|optimal)/i.test(text);
  const marks = LABELS.flatMap(({ key, word, sym }) => [word, sym].filter(Boolean)
    .flatMap((re) => [...text.matchAll(re)].map((m) => ({ key, at: m.index, end: m.index + m[0].length }))))
    .sort((a, b) => a.at - b.at);
  const headings = [...text.matchAll(HEADING)].map((m) => ({ at: m.index, end: m.index + m[0].length, unit: unitIn(m[1]) }))
    .filter((h) => !marks.some((m) => m.at >= h.at && m.at < h.end));
  const values = {};
  marks.forEach((m, i) => {
    if (values[m.key] !== undefined) return; // der erste Treffer zählt, danach folgt oft Osmosewasser
    const next = marks.slice(i + 1).find((n) => n.key !== m.key);
    const heading = headings.find((h) => h.at >= m.end);
    const section = headings.findLast((h) => h.end <= m.at);
    const v = readValue(text.slice(m.end, Math.min(next?.at ?? text.length, heading?.at ?? text.length)), m.key, refFirst, section?.unit);
    if (v !== null) values[m.key] = v;
  });
  return { date: findDate(text, today), lab: LABS.find(([, re]) => re.test(raw))?.[0] ?? '', values };
}

/** Text aus einem PDF, Zeile für Zeile. pdf.js wird erst hier geladen. */
export async function pdfText(data) {
  const base = new URL('../vendor/pdfjs/', import.meta.url);
  const pdfjs = await import(new URL('pdf.js', base).href);
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.js', base).href;
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  const lines = [];
  for (let n = 1; n <= Math.min(doc.numPages, 30); n++) {
    const { items } = await (await doc.getPage(n)).getTextContent();
    const rows = [];
    for (const it of items) {
      if (!it.str.trim()) continue;
      const y = it.transform[5];
      const row = rows.find((r) => Math.abs(r.y - y) < 3) ?? rows[rows.push({ y, items: [] }) - 1];
      row.items.push({ x: it.transform[4], s: it.str });
    }
    rows.sort((a, b) => b.y - a.y);
    lines.push(...rows.map((r) => r.items.sort((a, b) => a.x - b.x).map((i) => i.s).join(' ')));
  }
  return lines.join('\n');
}
