// Rechenlogik – reine Funktionen, kein DOM, kein Speicher.
//
// Einträge (siehe store.js):
//   m = Messwert      {type:'m', param:'kh'|'ca', date, value}
//   x = Einzelgabe    {type:'x', param:'kh'|'ca', date, value: ml}   gilt als NACH der Messung des Tages
//   d = Pumpendosis   {type:'d', param:'both'|'kh'|'ca', date, value: ml/Tag}   gilt ab diesem Tag
//
// Grundsatz Oceamo Duo: KH- und Ca-Lösung werden in GLEICHER Menge dosiert,
// sonst droht auf Dauer eine Ionenverschiebung.
import { lang, t } from './i18n.js';

export const PARAMS = {
  kh: { name: 'KH', unit: 'dKH', digits: 1, step: 0.1, tol: 0.2, maxStep: 1, range: [6, 10] },
  ca: { name: 'Ca', unit: 'mg/l', digits: 0, step: 5, tol: 10, maxStep: 30, range: [360, 480] },
};
export const DEVIATION_WARN = 0.15; // relative Abweichung KH-/Ca-Verbrauch
export const BALANCE_WARN = 0.05;   // relative Abweichung der dosierten Mengen
export const BALANCE_DAYS = 30;

export const round1 = (n) => Math.round((n + Number.EPSILON) * 10) / 10;

// --- Datum als 'JJJJ-MM-TT'; gerechnet wird in UTC, damit die Sommerzeit nicht stört ---
const DAY = 86400000;
const toMs = (iso) => Date.parse(iso + 'T00:00:00Z');
export const addDays = (iso, n) => new Date(toMs(iso) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((toMs(b) - toMs(a)) / DAY);
export function isIsoDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
    && !Number.isNaN(toMs(s)) && new Date(toMs(s)).toISOString().slice(0, 10) === s;
}
/** Der heutige Tag in der Zeitzone des Geräts. */
export function today(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.updatedAt || 0) - (b.updatedAt || 0));
const sum = (list) => list.reduce((s, e) => s + e.value, 0);

export const measurements = (entries, param) =>
  entries.filter((e) => e.type === 'm' && e.param === param).sort(byDate);
export const extras = (entries, param) =>
  entries.filter((e) => e.type === 'x' && e.param === param).sort(byDate);

/** ml Lösung für +1 Einheit (1 dKH bzw. 1 mg/l) im ganzen Becken. */
export function mlPerUnit(param, s) {
  // KH-Faktor: ml für +1 dKH / 100 L.  Ca-Faktor: ml für +10 mg/l / 100 L.
  return (s.volume / 100) * (param === 'ca' ? s.caFactor / 10 : s.khFactor);
}

/** Pumpendosis an einem Tag. Vor dem ersten Eintrag gilt die erste bekannte Dosis; ohne Eintrag null. */
export function doseOn(entries, param, date) {
  const list = entries.filter((e) => e.type === 'd' && (e.param === 'both' || e.param === param)).sort(byDate);
  if (!list.length) return null;
  let dose = list[0].value;
  for (const e of list) {
    if (e.date > date) break;
    dose = e.value;
  }
  return dose;
}

/**
 * Einträge für eine neue gemeinsame Dosis ab `date`. Wird dabei die allererste Dosis am selben Tag
 * ersetzt, bleibt sie für die Tage davor erhalten – sonst änderte sich der Verbrauch rückwirkend.
 */
export function newDose(entries, date, value) {
  const out = [{ type: 'd', param: 'both', date, value }];
  const doses = entries.filter((e) => e.type === 'd').sort(byDate);
  // Nur KH, Ca und Dosen zählen, nicht z. B. ältere Magnesiumwerte oder Tiere
  const start = entries.filter((e) => e.param === 'both' || PARAMS[e.param]).map((e) => e.date).sort()[0];
  if (doses[0]?.date === date && start < date) {
    const kh = doseOn(entries, 'kh', start) ?? value;
    const ca = doseOn(entries, 'ca', start) ?? value;
    if (kh === ca) out.unshift({ type: 'd', param: 'both', date: start, value: kh });
    else out.unshift({ type: 'd', param: 'kh', date: start, value: kh }, { type: 'd', param: 'ca', date: start, value: ca });
  }
  return out;
}

function pumped(entries, param, from, to) {
  let total = 0;
  for (let d = from; d < to; d = addDays(d, 1)) total += doseOn(entries, param, d) ?? 0;
  return total;
}

/**
 * Verbrauch aus den letzten zwei Messtagen.
 *   Verbrauch (ml) = Pumpe + Einzelgaben − Wertänderung × ml pro Einheit
 * Pumpe: Starttag bis Tag vor dem Endtag. Einzelgaben: ab Starttag bis vor dem Endtag.
 */
export function consumption(entries, param, s) {
  const meas = measurements(entries, param);
  if (meas.length < 2 || !(s.volume > 0)) return null;
  if (doseOn(entries, param, meas.at(-1).date) === null) return null;
  const [prev, last] = meas.slice(-2);
  const days = daysBetween(prev.date, last.date);
  if (days <= 0) return null;

  const mpe = mlPerUnit(param, s);
  const extra = sum(extras(entries, param).filter((e) => e.date >= prev.date && e.date < last.date));
  const pump = pumped(entries, param, prev.date, last.date);
  const change = last.value - prev.value;
  const total = pump + extra - change * mpe;
  return {
    prev, last, days, mpe, extra, pump, change, total,
    need: Math.max(0, total / days),
    negative: total < 0,
    err: (PARAMS[param].tol * mpe) / days, // ml/Tag bei typischem Messfehler
  };
}

/** Geschätzter Ist-Wert und Einmalgabe Richtung Wunschwert, höchstens maxStep pro Tag. */
export function boost(entries, param, s, date) {
  const last = measurements(entries, param).at(-1);
  if (!last) return null;
  const mpe = mlPerUnit(param, s);
  const { maxStep, unit } = PARAMS[param];
  const given = extras(entries, param);
  const pending = sum(given.filter((e) => e.date >= last.date));
  const now = last.value + pending / mpe;
  const target = param === 'ca' ? s.caTarget : s.khTarget;
  const missing = target - now;
  // Was heute schon gegeben wurde, zählt aufs Tageslimit.
  const left = Math.max(0, maxStep - sum(given.filter((e) => e.date === date)) / mpe);
  const step = Math.max(0, Math.min(missing, left));
  const ml = round1(step * mpe);
  return {
    last, now, pending, target, missing, ml, maxStep, unit,
    limited: missing > left + 1e-9,
    dayLimitReached: missing > 1e-9 && left < 1e-9,
    daysNeeded: missing > 0 ? Math.ceil(missing / maxStep - 1e-9) : 0,
  };
}

/** Gemeinsame Tagesdosis für beide Lösungen. */
export function recommend(entries, s, date) {
  const r = { kh: consumption(entries, 'kh', s), ca: consumption(entries, 'ca', s) };
  const have = ['kh', 'ca'].filter((p) => r[p]);
  if (!have.length) return null;

  let basis;
  let err;
  if (have.length === 1) {
    basis = r[have[0]].need; err = r[have[0]].err;
  } else if (s.strategy === 'kh' || s.strategy === 'ca') {
    basis = r[s.strategy].need; err = r[s.strategy].err;
  } else {
    basis = (r.kh.need + r.ca.need) / 2; err = (r.kh.err + r.ca.err) / 2;
  }
  const dose = round1(basis);
  const current = { kh: doseOn(entries, 'kh', date), ca: doseOn(entries, 'ca', date) };
  const delta = round1(dose - current.kh);
  const out = {
    ...r, have, dose, err, current, delta,
    changed: delta !== 0 || current.kh !== current.ca,
    withinNoise: Math.abs(dose - current.kh) <= err,
    drift: {},
    mismatch: null,
  };
  for (const p of have) out.drift[p] = (dose - r[p].need) / r[p].mpe; // Einheiten pro Tag
  if (have.length === 2) {
    const diff = Math.abs(r.kh.need - r.ca.need);
    const mean = (r.kh.need + r.ca.need) / 2;
    const noise = r.kh.err + r.ca.err;
    out.mismatch = {
      diff, noise, higher: r.kh.need > r.ca.need ? 'kh' : 'ca',
      warn: mean > 0 && diff / mean > DEVIATION_WARN && diff > noise,
    };
  }
  return out;
}

/** Dosierte Gesamtmengen der letzten 30 Tage (Pumpe bis gestern + alle Einzelgaben). */
export function balance(entries, date) {
  const first = (p) => entries.filter((e) => e.param === p || e.param === 'both').map((e) => e.date).sort()[0];
  const fk = first('kh');
  const fc = first('ca');
  if (!fk || !fc) return null;
  const start = [addDays(date, -BALANCE_DAYS), fk, fc].sort().at(-1);
  const out = { start, days: Math.max(0, daysBetween(start, date)) };
  for (const p of ['kh', 'ca']) {
    const pump = pumped(entries, p, start, date);
    const extra = sum(extras(entries, p).filter((e) => e.date >= start && e.date <= date));
    out[p] = { pump, extra, total: pump + extra };
  }
  out.diff = out.kh.total - out.ca.total;
  const mean = (out.kh.total + out.ca.total) / 2;
  if (mean <= 0) return null;
  out.warn = Math.abs(out.diff) / mean > BALANCE_WARN;
  out.less = out.diff > 0 ? 'ca' : 'kh';
  return out;
}

export function setupWarnings(s) {
  const w = [];
  if (!(s.volume >= 50 && s.volume <= 3000)) w.push(t`Beckenvolumen wirkt unplausibel (üblich 50–3000 L).`);
  if (!(s.khFactor >= 2 && s.khFactor <= 40)) w.push(t`KH-Faktor wirkt unplausibel (typisch 5–25).`);
  if (!(s.caFactor >= 2 && s.caFactor <= 40)) w.push(t`Ca-Faktor wirkt unplausibel (typisch 5–25).`);
  return w;
}

/**
 * '1.234,5' → 1234.5 | '7,5' → 7.5 | '7.5' → 7.5 | '' → NaN
 * Auf Englisch zusätzlich '1,234.5' → 1234.5 und '1,320' → 1320, aber '0,035' → 0.035.
 */
export function parseNumber(v, l = lang) {
  if (typeof v === 'number') return v;
  let s = String(v ?? '').trim();
  if (l === 'en' && /^[+-]?[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/.test(s)) s = s.replaceAll(',', '');
  else if (s.includes(',')) s = s.replaceAll('.', '').replace(',', '.');
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
}
