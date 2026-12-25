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

/** Mengenelemente schwanken im Riffbecken wenig. Weit daneben liegt eher ein Lesefehler als ein echter Wert. */
export function implausible(key, value) {
  const [lo, hi] = ELEMENTS[key].range;
  return key === 'sal' || (key !== 'f' && GROUPS[1][1].includes(key)) ? value < lo / 2 || value > hi * 2 : value > Math.max(hi, 1) * 50;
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

// Erst Zahlen mit Tausender- und Dezimalzeichen („10.727,5“, „10,727.5“), dann einfache
const NUM = String.raw`(?:\d{1,3}(?:\.\d{3})+,\d+|\d{1,3}(?:,\d{3})+\.\d+|\d+(?:[.,]\d+)?)`;
const UNIT = String.raw`(?:mg|[µμu]g|ng|g)\s?\/\s?(?:[lL](?:iter|itre)?|kg)\b|(?:mmol|meq|mval)\s?\/\s?[lL]\b|ppm\b|ppb\b|°?\s?dKH|psu\b|‰`;
const NONE = String.raw`n\.\s?n\.?|n\.\s?d\.?|\bnn\b|\bnd\b|nicht nachweisbar|not detect\w*|< ?(?:LOD|LOQ|NWG|BG)\b|\bbdl\b|unter der Nachweis\w*|below detection\w*`;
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
  .replace(/\b(?:SO 4 2|SO42)(?= )/g, 'SO4').replace(/\b(?:PO 4 3|PO43)(?= )/g, 'PO4')
  .replace(/\b(SO|PO|NO|SiO) ([234])(?= )/g, '$1$2');

const toNumber = (s) => {
  const dec = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  return dec < 0 ? Number(s) : Number(`${s.slice(0, dec).replace(/[.,]/g, '')}.${s.slice(dec + 1)}`);
};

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
  if (key === 'kh') {
    if (/^(mmol|meq|mval)/.test(unit ?? '')) v *= 2.8;
  } else if (el.unit === 'µg/l') {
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

const MONTHS = ['jan', 'feb', 'm(?:ar|är|rz)', 'apr', 'ma[iy]', 'jun', 'jul', 'aug', 'sep', 'o[ck]t', 'nov', 'de[cz]'];
const MONTH = String.raw`(?:${MONTHS.join('|')})\p{L}*\.?`;
const DATE = new RegExp(String.raw`(?<!\d)(?:(\d{4})-(\d{2})-(\d{2})|(\d{1,2})([./])(\d{1,2})[./](\d{4})|(\d{1,2})\.? (${MONTH}),? (\d{4}))(?!\d)|(?<!\p{L})(${MONTH}) (\d{1,2}),? (\d{4})(?!\d)`, 'giu');
const isoOf = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const monthOf = (name) => MONTHS.findIndex((m) => new RegExp(`^${m}`, 'iu').test(name)) + 1;

function findDate(text, today) {
  const all = [...text.matchAll(DATE)];
  // Steht bei einem Datum mit Schrägstrich ein Tag über 12 an zweiter Stelle, schreibt der Bericht den Monat zuerst
  const us = all.some((m) => m[5] === '/' && Number(m[6]) > 12);
  const found = all.map((m, i) => {
    const iso = m[1] ? m[0]
      : m[7] ? (us && m[5] === '/' ? isoOf(m[7], m[4], m[6]) : isoOf(m[7], m[6], m[4]))
        : m[10] ? isoOf(m[10], monthOf(m[9]), m[8]) : isoOf(m[13], monthOf(m[11]), m[12]);
    const from = i ? all[i - 1].index + all[i - 1][0].length : 0;
    return { iso, label: text.slice(Math.max(from, m.index - 45), m.index) };
  }).filter((d) => isIsoDate(d.iso) && d.iso <= today && d.iso > '2000');
  // Das Datum der Probenahme ist wichtiger als Eingang oder Druck
  const sampled = found.find((d) => /entnahme|entnommen|probe(n|nahme)?datum|sampl|taken/i.test(d.label) && !/eingang|eingegangen|received|arriv/i.test(d.label));
  return (sampled ?? found[0])?.iso ?? null;
}

const isLabel = (c) => LABELS.some(({ key, word }) => new RegExp(word.source, 'iu').test(c) || (ELEMENTS[key].sym && c.trim() === ELEMENTS[key].sym));

/** Tabelle mit Elementen als Spalten (eine Zeile je Analyse) in Zeilen umwandeln; sonst Zellen trennen. */
function tableToText(rows) {
  const head = rows.find((r) => r.filter((c) => isLabel(String(c))).length >= 6);
  if (!head) return rows.map((r) => r.join(' | ')).join('\n');
  const last = rows.at(-1);
  return head.map((h, i) => `${h} | ${last[i] ?? ''}`).join('\n');
}

/** Liest einen Bericht. Liefert {date, lab, values} mit den Einheiten aus ELEMENTS. */
export function parseReport(raw, { today, csv = false } = {}) {
  let text = csv ? tableToText(parseCsv(raw)) : raw;
  text = text.replace(/[₀-₄]/g, (c) => SUB[c]).replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, ' ¶ ');
  text = joinFormulas(text).replace(/ ¶ (?:(?:Seite|Page) ?)?\d+ ?(?:\/|von|of) ?\d+(?= ¶|\s*$)/gi, ''); // Seitenzahlen
  const refFirst = /(soll|referenz|reference|setpoint|target|optimal)\S*[\s|¶]+(?:\S+[\s|¶]+){0,2}(messwert|gemessen|ergebnis|measured|result|ihr wert|your value)/i.test(text)
    && !/(messwert|gemessen|ergebnis|measured|result|ihr wert|your value)\S*[\s|¶]+(?:\S+[\s|¶]+){0,3}(soll|referenz|reference|setpoint|target|optimal)/i.test(text);
  const marks = LABELS.flatMap(({ key, word, sym }) => [word, sym].filter(Boolean)
    .flatMap((re) => [...text.matchAll(re)].map((m) => ({ key, at: m.index, end: m.index + m[0].length }))))
    .sort((a, b) => a.at - b.at);
  const headings = [...text.matchAll(HEADING)].map((m) => ({ at: m.index, end: m.index + m[0].length, unit: unitIn(m[1]) }))
    .filter((h) => !marks.some((m) => m.at >= h.at && m.at < h.end));
  const hits = [];
  marks.forEach((m, i) => {
    const next = marks.slice(i + 1).find((n) => n.key !== m.key);
    const heading = headings.find((h) => h.at >= m.end);
    const section = headings.findLast((h) => h.end <= m.at);
    const value = readValue(text.slice(m.end, Math.min(next?.at ?? text.length, heading?.at ?? text.length)), m.key, refFirst, section?.unit);
    if (value !== null) hits.push({ key: m.key, at: m.at, value, first: /(?:^|[¶|])\s*$/.test(text.slice(Math.max(0, m.at - 3), m.at)) });
  });
  // Osmosewasser steht als eigener Abschnitt hinter dem Beckenwasser und gehört nicht zur Analyse
  const tank = /meerwasser|salzwasser|seawater|saltwater|aquari/i;
  const titles = [...text.matchAll(/(?<=¶ )[^¶\d]{3,60}(?= ¶)/g)];
  const osmosis = titles.find((m) => /osmos|\bRO ?\/ ?DI\b|\bRODI\b|\bRO water/i.test(m[0]) && !tank.test(m[0])
    && new Set(hits.filter((h) => h.at < m.index).map((h) => h.key)).size >= 5)?.index ?? Infinity;
  const back = titles.find((m) => m.index > osmosis && tank.test(m[0]))?.index ?? Infinity;
  const own = hits.filter((h) => h.at < osmosis || h.at > back);
  // Der erste Treffer zählt, und zwar zuerst am Zeilenanfang: Mitten in der Zeile steht oft nur eine Empfehlung
  const values = {};
  for (const h of [...own.filter((x) => x.first), ...own.filter((x) => !x.first)]) values[h.key] ??= h.value;
  return { date: findDate(text, today), lab: LABS.find(([, re]) => re.test(raw))?.[0] ?? '', values };
}

/** Textstücke einer PDF-Seite ({str, transform, width, height}) zu Zeilen ordnen. */
export function pageLines(items) {
  const rows = [];
  for (const it of items) {
    if (!it.str.trim()) continue;
    const [x, y] = it.transform.slice(4);
    const h = it.height || Math.abs(it.transform[3]) || 10;
    const row = rows.find((r) => Math.abs(r.y - y) < Math.max(3, Math.min(r.h, h) * 0.4)) ?? rows[rows.push({ y, h, items: [] }) - 1];
    row.items.push({ x, h, end: x + (it.width || 0), s: it.str });
  }
  const lines = rows.sort((a, b) => b.y - a.y).map((r) => {
    const cells = [];
    for (const i of r.items.sort((a, b) => a.x - b.x)) {
      const cell = cells.at(-1);
      const gap = cell ? i.x - cell.end : Infinity;
      // Manche PDFs zerlegen Wörter und Zahlen in einzelne Zeichen; ohne Lücke gehören sie zusammen
      if (gap < i.h) { cell.s += (gap > i.h * 0.12 ? ' ' : '') + i.s; cell.end = i.end; } else cells.push({ ...i });
    }
    return cells;
  });
  // Kacheln nebeneinander: eine Zeile nur mit Elementnamen, die Werte stehen spaltenweise darunter
  const out = [];
  const isNames = (cells) => cells.length > 1 && cells.every((c) => !/^\d|\s\d/.test(c.s) && isLabel(c.s));
  const below = (cells, names) => cells?.length === names.length && cells.every((c, n) => c.x < (names[n + 1]?.x ?? Infinity) && c.end > names[n].x);
  const valued = new RegExp(`\\d|${NONE}|${UNMEASURED}`, 'i');
  for (let n = 0; n < lines.length; n++) {
    const names = lines[n];
    if (isNames(names) && below(lines[n + 1], names) && lines[n + 1].every((c) => valued.test(c.s))) {
      const block = [names];
      while (below(lines[n + 1], names) && !isNames(lines[n + 1])) block.push(lines[++n]);
      names.forEach((_, col) => out.push(...block.map((cells) => cells[col].s)));
    } else out.push(names.map((c) => c.s).join(' '));
  }
  return out;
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
    lines.push(...pageLines(items));
  }
  return lines.join('\n');
}
