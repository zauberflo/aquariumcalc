// Weitere Wasserwerte, Umrechnungen und Rechner – reine Funktionen, kein DOM, kein Speicher.
// Die Dosierrechnung für KH und Calcium steht in calc.js und bleibt davon unberührt.
import { PARAMS, addDays, daysBetween, parseNumber } from './calc.js';
import { lang, t } from './i18n.js';

// range = üblicher Bereich im Riffbecken (im Setup änderbar), limits = Grenze für die Tippfehler-Rückfrage
export const EXTRA = {
  temp: { name: t`Temperatur`, unit: '°C', digits: 1, step: 0.1, range: [24, 26.5], limits: [15, 35] },
  sal: { name: t`Salinität`, unit: 'PSU', digits: 1, step: 0.1, range: [34, 36], limits: [20, 45] },
  mg: { name: t`Magnesium`, unit: 'mg/l', digits: 0, step: 10, range: [1250, 1400], limits: [800, 2000] },
  no3: { name: t`Nitrat`, unit: 'mg/l', digits: 2, step: 0.5, range: [1, 10], limits: [0, 100] },
  po4: { name: t`Phosphat`, unit: 'mg/l', digits: 3, step: 0.01, range: [0.02, 0.1], limits: [0, 2] },
  ph: { name: 'pH', unit: '', digits: 2, step: 0.1, range: [7.9, 8.4], limits: [7, 9] },
  orp: { name: t`Redox`, unit: 'mV', digits: 0, step: 10, range: [300, 450], limits: [50, 600] },
  k: { name: t`Kalium`, unit: 'mg/l', digits: 0, step: 5, range: [380, 420], limits: [200, 600] },
  no2: { name: t`Nitrit`, unit: 'mg/l', digits: 3, step: 0.01, range: [0, 0.1], limits: [0, 5] },
  nh4: { name: t`Ammonium`, unit: 'mg/l', digits: 2, step: 0.01, range: [0, 0.1], limits: [0, 5] },
  si: { name: t`Silikat`, unit: 'mg/l', digits: 2, step: 0.05, range: [0, 0.3], limits: [0, 10] },
  sr: { name: t`Strontium`, unit: 'mg/l', digits: 1, step: 0.5, range: [7, 9], limits: [0, 30] },
  b: { name: t`Bor`, unit: 'mg/l', digits: 1, step: 0.1, range: [4, 5.5], limits: [0, 20] },
  i: { name: t`Jod`, unit: 'µg/l', digits: 0, step: 5, range: [50, 80], limits: [0, 300] },
  nh3: { name: t`Ammoniak`, unit: 'mg/l', digits: 3, step: 0.01, range: [0, 0.02], limits: [0, 2] },
  f: { name: t`Fluor`, unit: 'mg/l', digits: 2, step: 0.1, range: [0.9, 1.6], limits: [0, 5] },
  br: { name: t`Brom`, unit: 'mg/l', digits: 0, step: 1, range: [55, 75], limits: [0, 150] },
  li: { name: t`Lithium`, unit: 'µg/l', digits: 0, step: 10, range: [150, 350], limits: [0, 2000] },
  ba: { name: t`Barium`, unit: 'µg/l', digits: 1, step: 1, range: [5, 50], limits: [0, 300] },
  mo: { name: t`Molybdän`, unit: 'µg/l', digits: 1, step: 1, range: [8, 20], limits: [0, 200] },
  v: { name: t`Vanadium`, unit: 'µg/l', digits: 2, step: 0.5, range: [1, 10], limits: [0, 100] },
  zn: { name: t`Zink`, unit: 'µg/l', digits: 1, step: 1, range: [2, 10], limits: [0, 300] },
  mn: { name: t`Mangan`, unit: 'µg/l', digits: 2, step: 0.1, range: [0, 2], limits: [0, 50] },
  fe: { name: t`Eisen`, unit: 'µg/l', digits: 1, step: 1, range: [0, 5], limits: [0, 300] },
  ni: { name: t`Nickel`, unit: 'µg/l', digits: 1, step: 1, range: [0, 6], limits: [0, 100] },
  co: { name: t`Cobalt`, unit: 'µg/l', digits: 2, step: 0.1, range: [0, 2], limits: [0, 50] },
  cu: { name: t`Kupfer`, unit: 'µg/l', digits: 1, step: 1, range: [0, 6], limits: [0, 1000] },
  al: { name: t`Aluminium`, unit: 'µg/l', digits: 0, step: 5, range: [0, 30], limits: [0, 1000] },
};
/** Gliederung für Eingabe, Verlauf und Setup. */
export const EXTRA_GROUPS = [
  [t`Grundwerte`, ['temp', 'sal', 'ph', 'orp']],
  [t`Nährstoffe`, ['no3', 'po4', 'no2', 'nh4', 'nh3', 'si']],
  [t`Mengenelemente`, ['mg', 'k', 'sr', 'b', 'br', 'f']],
  [t`Spurenelemente`, ['i', 'li', 'ba', 'mo', 'v', 'zn', 'mn', 'fe', 'ni', 'co', 'cu', 'al']],
];
export const EXTRA_KEYS = Object.keys(EXTRA);
export const info = (p) => PARAMS[p] ?? EXTRA[p];

// Üblicher Bereich für KH und Calcium. Nur zur Anzeige, die Dosierung rechnet mit dem Wunschwert.
export const MAIN_RANGES = { kh: [6.5, 8.5], ca: [360, 450] };
export const RANGE_KEYS = ['kh', 'ca', ...EXTRA_KEYS];
export const rangeOf = (p, s) => s.ranges?.[p] ?? MAIN_RANGES[p] ?? EXTRA[p].range;
/** -1 = zu niedrig, 0 = im Bereich, 1 = zu hoch */
export function rating(p, value, s) {
  const [lo, hi] = rangeOf(p, s);
  return value < lo ? -1 : value > hi ? 1 : 0;
}

/** 0 = im Bereich, 1 = knapp daneben (bis zur halben Breite des Bereichs), 2 = deutlich daneben */
export function level(p, value, s) {
  const [lo, hi] = rangeOf(p, s);
  const near = (hi - lo) / 2;
  return rating(p, value, s) === 0 ? 0 : value >= lo - near - 1e-9 && value <= hi + near + 1e-9 ? 1 : 2;
}
/** Skala mit dem empfohlenen Bereich in der Mitte; Rückgabe in Prozent. zones = [Anfang, Ende, Stufe wie level()] */
export function gauge(p, value, s) {
  const [lo, hi] = rangeOf(p, s);
  const from = Math.max(0, lo - (hi - lo));
  const to = hi + (hi - lo);
  const pos = (v) => Math.min(100, Math.max(0, ((v - from) / (to - from)) * 100));
  const near = (hi - lo) / 2;
  const cuts = [0, pos(lo - near), pos(lo), pos(hi), pos(hi + near), 100];
  const zones = [2, 1, 0, 1, 2].map((l, i) => [cuts[i], cuts[i + 1], l]).filter(([a, b]) => b > a);
  return { from: pos(lo), to: pos(hi), at: pos(value), zones };
}

// --- Salinität --------------------------------------------------------
const poly = (c, x) => c.reduceRight((sum, k) => sum * x + k, 0);

/** Dichte in kg/m³ bei Normaldruck (UNESCO EOS-80). */
export function density(S, T) {
  const w = poly([999.842594, 6.793952e-2, -9.09529e-3, 1.001685e-4, -1.120083e-6, 6.536332e-9], T);
  const a = poly([8.24493e-1, -4.0899e-3, 7.6438e-5, -8.2467e-7, 5.3875e-9], T);
  const b = poly([-5.72466e-3, 1.0227e-4, -1.6546e-6], T);
  return w + a * S + b * S ** 1.5 + 4.8314e-4 * S * S;
}
/** Praktische Salinität aus der Leitfähigkeit in mS/cm (PSS-78). */
export function salinityFromConductivity(C, T) {
  const rt = poly([0.6766097, 2.00564e-2, 1.104259e-4, -6.9698e-7, 1.0031e-9], T);
  const r = Math.sqrt(C / (42.914 * rt));
  return poly([0.008, -0.1692, 25.3851, 14.0941, -7.0261, 2.7081], r)
    + ((T - 15) / (1 + 0.0162 * (T - 15))) * poly([0.0005, -0.0056, -0.0066, -0.0375, 0.0636, -0.0144], r);
}
function solve(fn, goal, lo, hi) { // fn steigt monoton
  if (!(goal >= fn(lo) && goal <= fn(hi))) return NaN;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (fn(mid) < goal) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}
export const conductivity = (S, T) => solve((c) => salinityFromConductivity(c, T), S, 1, 120);
export const relativeDensity = (S) => density(S, 25) / density(0, 25); // 25 °C/25 °C, wie am Refraktometer

/**
 * Skalen der Spindeln (Aräometer). at = Temperatur, für die das Glas geeicht ist, per = Dichte in kg/m³, die als 1 zählt.
 * Ohne weitere Angabe gilt 25 °C, so nennen es Tropic Marin und Aqua Medic. Relative Dichte a/b: bei a gemessen, gegen Wasser mit b.
 */
const F60 = 140 / 9; // 60 °F in °C
const scale = (unit, at, per, digits = 4) => ({ unit, at, per, digits });
export const SPINDLES = {
  dens: scale('g/cm³, g/ml, kg/l', 25, 1000),
  densk: scale('kg/m³, g/l', 25, 1, 1),
  rel25: scale('25/25 °C, 77/77 °F', 25, density(0, 25)),
  rel20: scale('20/20 °C', 20, density(0, 20)),
  rel60: scale('60/60 °F', F60, density(0, F60)),
  rel204: scale('20/4 °C', 20, density(0, 4)),
  rel254: scale('25/4 °C', 25, density(0, 4)),
};
export const SPINDLE_TEMP = [5, 40]; // Wassertemperatur, für die umgerechnet wird
const GLASS = 2.5e-5; // Volumenausdehnung von Glas je °C
/** Skala zuerst, damit sie auch in schmalen Feldern lesbar bleibt */
export const spindleLabel = (k) => (k.startsWith('rel') ? t`Spindel ${SPINDLES[k].unit} (relative Dichte)` : t`Spindel ${SPINDLES[k].unit} (Dichte)`);
/** Was eine Spindel in Wasser mit S PSU und T °C anzeigt */
export const spindleReading = (k, S, T) => density(S, T) / (SPINDLES[k].per * (1 - GLASS * (T - SPINDLES[k].at)));

/** Rechnet eine Salinitätsangabe in alle anderen um. kind: psu | sg | cond | Skala aus SPINDLES; T = Wassertemperatur für die Spindeln */
export function salinity(kind, value, T) {
  const S = kind === 'psu' ? value
    : kind === 'sg' ? solve(relativeDensity, value, 0, 50)
      : SPINDLES[kind] ? solve((s) => spindleReading(kind, s, T), value, 0, 50)
        : salinityFromConductivity(value, 25);
  if (!(S >= 2 && S <= 42)) return null; // Gültigkeitsbereich der Formeln
  return { psu: S, sg: relativeDensity(S), cond: conductivity(S, 25),
    ...Object.fromEntries(Object.keys(SPINDLES).map((k) => [k, spindleReading(k, S, T)])) };
}

// --- Messgeräte -------------------------------------------------------
// Geräte und Tests, die etwas anderes anzeigen als die Einheit der App. how = Rechenweg zum Anzeigen.
// Spindeln (temp) brauchen dazu die Wassertemperatur, to bekommt sie als zweite Angabe.
// Faktoren laut Hanna: Phosphor × 3,066 (HI736), Nitrit-Stickstoff × 3,29 (HI764).
const M = (id, name, unit, to, how, limits) => ({ id, name, unit, to, how, limits });
export const METERS = {
  po4: [M('hi736', 'Hanna HI736', t`ppb Phosphor`, (v) => (v * 3.066) / 1000, t`× 3,066 ÷ 1000`, [0, 200])],
  no2: [M('hi764', 'Hanna HI764', t`ppb Nitrit-Stickstoff`, (v) => (v * 3.29) / 1000, t`× 3,29 ÷ 1000`, [0, 200])],
  no3: [M('no3n', t`Test für Nitrat-Stickstoff`, 'mg/l NO₃-N', (v) => v * 4.4268, t`× 4,427`, [0, 100])],
  kh: [M('hi755', 'Hanna HI755', 'ppm CaCO₃', (v) => v / 17.848, t`÷ 17,85`, [0, 300])],
  sal: [M('sg', t`Refraktometer, relative Dichte`, t`ohne Einheit, z. B. 1,026`, (v) => salinity('sg', v, 25)?.psu ?? NaN, t`bei 25 °C`, [1, 1.04]),
    ...Object.entries(SPINDLES).map(([k, x]) => ({ ...M(k, t`Spindel ${x.unit}`, x.unit,
      (v, T) => salinity(k, v, T)?.psu ?? NaN, '', k === 'densk' ? [1000, 1040] : [1, 1.04]), label: spindleLabel(k), temp: true })),
    M('cond', t`Leitwertmessgerät`, t`mS/cm bei 25 °C`, (v) => salinity('cond', v, 25)?.psu ?? NaN, t`bei 25 °C`, [5, 65])],
  i: [M('mg', t`Test in mg/l`, 'mg/l', (v) => v * 1000, '× 1000', [0, 1])],
};
export const meterFor = (p, s) => METERS[p]?.find((m) => m.id === s.meters?.[p]) ?? null;

/** Abgelesenen Text in die Einheit der App umrechnen, danach gilt die Korrektur mit der Referenzlösung. temp = Wassertemperatur für Spindeln */
export function reading(p, raw, s, temp) {
  const meter = meterFor(p, s);
  const fits = (n) => n >= meter.limits[0] && n <= meter.limits[1];
  let shown = parseNumber(raw);
  // Auf Englisch hieße „1,026“ 1026. Manche Handytastaturen bieten aber nur das Komma an.
  if (meter && !fits(shown) && fits(parseNumber(raw, 'de'))) shown = parseNumber(raw, 'de');
  const outside = !!meter && !fits(shown);
  const needsTemp = !!meter?.temp && !outside && !(temp >= SPINDLE_TEMP[0] && temp <= SPINDLE_TEMP[1]);
  const value = !meter ? shown : outside || needsTemp ? NaN : Number(meter.to(shown, temp).toFixed(info(p).digits + 1));
  return { shown, meter, needsTemp, value, stored: value >= 0 ? corrected(p, value, s) : NaN };
}

/** Umrechnungen mit festem Faktor; to = von der ersten in die zweite Einheit. */
export const UNITS = {
  kh: { name: t`Karbonathärte`, from: 'dKH', out: [['mmol/l', (v) => v / 2.8, 2], ['mg/l CaCO₃', (v) => v * 17.848, 0]] },
  mmol: { name: t`Alkalinität`, from: 'mmol/l', out: [['dKH', (v) => v * 2.8, 1]] },
  no3n: { name: t`Nitrat-Stickstoff`, from: 'mg/l NO₃-N', out: [[t`mg/l Nitrat`, (v) => v * 4.4268, 2]] },
  p: { name: t`Phosphor`, from: 'µg/l P (ppb)', out: [[t`mg/l Phosphat`, (v) => (v * 3.0662) / 1000, 3]] },
  po4: { name: t`Phosphat`, from: 'mg/l PO₄', out: [['µg/l P (ppb)', (v) => (v / 3.0662) * 1000, 0]] },
  f: { name: t`Temperatur`, from: '°F', out: [['°C', (v) => ((v - 32) * 5) / 9, 1]] },
};

// --- Zugaben ----------------------------------------------------------
// perLiter = Gramm Salz für +1 Einheit in 1 Liter, aus den Molmassen.
// maxStep = vorsichtige Obergrenze für die Änderung pro Tag.
export const SALTS = {
  kh: [{ id: 'nahco3', name: t`Natriumhydrogencarbonat (Natron)`, perLiter: 0.084007 / 2.8 }],
  ca: [{ id: 'cacl2', name: t`Calciumchlorid-Dihydrat`, perLiter: 0.147014 / 40.078 }],
  mg: [{ id: 'mgcl2', name: t`Magnesiumchlorid-Hexahydrat`, perLiter: 0.203302 / 24.305 }],
  no3: [{ id: 'nano3', name: t`Natriumnitrat`, perLiter: 0.084995 / 62.005, stock: 50 },
    { id: 'kno3', name: t`Kaliumnitrat`, perLiter: 0.101103 / 62.005, stock: 50 }],
  po4: [{ id: 'kh2po4', name: t`Kaliumdihydrogenphosphat`, perLiter: 0.136086 / 94.971, stock: 5 }],
};
export const MAX_STEP = { kh: PARAMS.kh.maxStep, ca: PARAMS.ca.maxStep, mg: 50, no3: 2, po4: 0.02, sal: 1 };

const daysFor = (diff, p) => Math.max(1, Math.ceil(diff / MAX_STEP[p] - 1e-9));

/** Gramm Reinsalz, um einen Wert anzuheben; bei Nährstoffen zusätzlich ml einer Stammlösung. */
export function raise(p, saltId, from, to, volume) {
  const salt = SALTS[p].find((x) => x.id === saltId) ?? SALTS[p][0];
  const grams = (to - from) * volume * salt.perLiter;
  return { salt, grams, days: daysFor(to - from, p), ml: salt.stock ? (grams / salt.stock) * 1000 : null };
}

/** Wasserwechsel, um einen Nährstoff zu senken (neues Wasser enthält nichts davon). */
export function dilute(from, to, share = 0.2) {
  if (!(to > 0 && to < from)) return null;
  return { once: 1 - to / from, share, times: Math.ceil(Math.log(to / from) / Math.log(1 - share) - 1e-9) };
}

/** Salzmenge in Gramm; saltPer = Gramm je Liter für 35 PSU laut Packung. */
export const saltFor = (liters, psu, saltPer) => (liters * saltPer * psu) / 35;

/**
 * Salinität des neuen Wassers, damit das Becken nach dem Wechsel den Wunschwert hat.
 * null, wenn die Menge dafür nicht reicht (neues Wasser müsste unter 0 oder über 45 PSU liegen).
 */
export function changeWater(liters, volume, now, goal) {
  const psu = now + ((goal - now) * volume) / liters;
  return psu >= -1e-9 && psu <= 45 ? Math.max(0, psu) : null;
}
/** Wert nach einem Wasserwechsel, wenn das neue Wasser den Gehalt fresh hat. */
export const mixed = (value, fresh, share) => value * (1 - share) + fresh * share;

// --- Referenzlösung ---------------------------------------------------
// Der eigene Test wird an einer Lösung mit bekanntem Gehalt geprüft: Faktor = Sollwert / eigener Messwert.
export const REF_KEYS = ['kh', 'ca', 'mg', 'no3', 'po4'];
export function refFactor(p, s) {
  const r = s.refs?.[p];
  return r ? r[1] / r[0] : 1;
}
export const corrected = (p, value, s) => {
  const f = refFactor(p, s);
  return f === 1 ? value : Number((value * f).toFixed(info(p).digits + 1));
};

export function adjustSalinity(from, to, volume, saltPer) {
  const days = daysFor(Math.abs(to - from), 'sal');
  return to >= from
    ? { up: true, grams: saltFor(volume, to - from, saltPer), days }
    : { up: false, liters: volume * (1 - to / from), days };
}

// --- Aufgaben ---------------------------------------------------------
// Eintrag {type:'r', date: nächster Termin, value: Abstand in Tagen (0 = einmalig), data:{text}}
export const tasks = (entries, today) => entries.filter((e) => e.type === 'r')
  .map((e) => ({ ...e, left: daysBetween(today, e.date) }))
  .sort((a, b) => a.left - b.left || a.data.text.localeCompare(b.data.text, lang));
/** Nächster Termin zählt ab heute, damit sich Verspätetes nicht aufstaut. */
export const nextTask = (e, today) => (e.value > 0 ? { id: e.id, type: 'r', param: 'doc', date: addDays(today, e.value), value: e.value, data: e.data } : null);
