// Rechenlogik – reine Funktionen, kein DOM, kein Speicher.
//
// Einträge (siehe store.js):
//   m = Messwert      {type:'m', param:'kh'|'ca', date, value}
//   x = Einzelgabe    {type:'x', param:'kh'|'ca'|'mg'|'both', date, value: ml}   gilt als NACH der Messung des Tages
//   d = Pumpendosis   {type:'d', param:'both'|'kh'|'ca'|'mg', date, value: ml/Tag}   gilt ab diesem Tag
//
// 'both' meint KH und Ca zusammen, nie Magnesium.
//
// Dosiersystem (s.system):
//   duo       KH- und Ca-Lösung in gleicher Menge, z. B. Oceamo Duo
//   separate  jede Lösung mit eigener Menge, z. B. Balling Light
//   single    eine Lösung für KH und Ca, z. B. All-For-Reef; Einzelgaben tragen 'both'
//   none      keine Pumpe
// Kalkreaktor oder Kalkwasser (s.base) laufen als Grundversorgung mit: Der berechnete Bedarf ist das, was
// daneben noch fehlt. Wird dort etwas verstellt, zählen nur noch Messungen ab diesem Tag (siehe since).
import { lang, t } from './i18n.js';

export const PARAMS = {
  kh: { name: 'KH', unit: 'dKH', digits: 1, step: 0.1, tol: 0.2, maxStep: 1, range: [6, 10] },
  ca: { name: 'Ca', unit: 'mg/l', digits: 0, step: 5, tol: 10, maxStep: 30, range: [360, 480] },
};
// Alles, was sich dosieren lässt. Magnesium bleibt aus PARAMS heraus, dort stehen nur die beiden Hauptwerte.
export const DOSED = { ...PARAMS, mg: { name: 'Mg', unit: 'mg/l', digits: 0, step: 10, tol: 30, maxStep: 50, range: [1150, 1450] } };
export const CA_PER_DKH = 40.078 / 2 / 2.8; // mg/l Calcium, die beim Auflösen von Kalk mit 1 dKH kommen
export const MG_DAYS = 28; // Magnesium ändert sich langsam: über einen längeren Zeitraum rechnen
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
export function today(tz = 'Europe/Vienna') {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date());
}

const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.updatedAt || 0) - (b.updatedAt || 0));
const covers = (e, param) => e.param === param || (e.param === 'both' && param !== 'mg');
const sum = (list) => list.reduce((s, e) => s + e.value, 0);

export const measurements = (entries, param) =>
  entries.filter((e) => e.type === 'm' && e.param === param).sort(byDate);
export const extras = (entries, param) =>
  entries.filter((e) => e.type === 'x' && covers(e, param)).sort(byDate);

/**
 * Was die Anpassungen eines Tages gebracht haben: je betroffenem Messwert dieses Tages die nächste eigene Messung.
 * Ein Wasserwechsel betrifft alle Werte, eine Umstellung des Reaktors KH und Ca, eine Notiz keinen.
 */
export function outcome(entries, date) {
  const acts = entries.filter((e) => e.date === date && (e.type === 'x' || e.type === 'd' || (e.type === 'n' && e.data.kind !== 'note')));
  const hit = (p) => acts.some((a) => (a.type === 'n' ? a.data.kind === 'ww' || PARAMS[p] : DOSED[p] && covers(a, p)));
  return entries.filter((e) => e.type === 'm' && e.date === date && !e.auto && hit(e.param))
    .map((from) => ({ param: from.param, from, to: measurements(entries, from.param).find((e) => e.date > date && !e.auto) ?? null }));
}

// Tausch gegen Osmosewasser verdünnt alles im Becken um den getauschten Anteil. Gilt wie Einzelgaben als nach der Messung des Tages.
const swaps = (entries) => entries.filter((e) => e.type === 'n' && e.data?.kind === 'ww' && e.data.water === 'ro');
const share = (e, s) => (s.volume > 0 ? Math.min(1, e.value / s.volume) : 0);
/** Was nach diesen Tauschen vom Gehalt übrig ist, 1 = alles. */
const kept = (list, s) => list.reduce((k, e) => k * (1 - share(e, s)), 1);

/** Rechnerischer Wert an einem Tag nach dem Tausch gegen Osmosewasser seit der letzten Messung; null ohne Tausch oder Messung. */
export function diluted(entries, param, s, date) {
  const from = measurements(entries, param).findLast((e) => e.date <= date);
  if (!from) return null;
  // Das Tagesmittel eines Geräts enthält den Tausch des Tages schon
  const list = swaps(entries).filter((e) => (from.auto ? e.date > from.date : e.date >= from.date) && e.date <= date);
  return list.length ? { from, value: from.value * kept(list, s) } : null;
}

/** ml Lösung für +1 Einheit (1 dKH bzw. 1 mg/l) im ganzen Becken. */
export function mlPerUnit(param, s) {
  // KH-Faktor: ml für +1 dKH / 100 L.  Ca- und Mg-Faktor: ml für +10 mg/l / 100 L.
  return (s.volume / 100) * (param === 'kh' ? s.khFactor : s[`${param}Factor`] / 10);
}

/** Pumpendosis an einem Tag. Vor dem ersten Eintrag gilt die erste bekannte Dosis; ohne Eintrag null. */
export function doseOn(entries, param, date) {
  const list = entries.filter((e) => e.type === 'd' && covers(e, param)).sort(byDate);
  if (!list.length) return null;
  let dose = list[0].value;
  for (const e of list) {
    if (e.date > date) break;
    dose = e.value;
  }
  return dose;
}

/** Eigene Dosis für eine einzelne Lösung; die allererste Dosis bleibt wie bei newDose für die Tage davor. */
export function newSingleDose(entries, date, param, value) {
  const out = [{ type: 'd', param, date, value }];
  const own = entries.filter((e) => ['m', 'x', 'd'].includes(e.type) && covers(e, param)).sort(byDate);
  const first = own.find((e) => e.type === 'd');
  const start = own[0]?.date;
  if (first?.date === date && start < date) out.unshift({ type: 'd', param, date: start, value: doseOn(entries, param, start) });
  return out;
}

/**
 * Einträge für eine neue gemeinsame Dosis ab `date`. Wird dabei die allererste Dosis am selben Tag
 * ersetzt, bleibt sie für die Tage davor erhalten – sonst änderte sich der Verbrauch rückwirkend.
 */
export function newDose(entries, date, value) {
  const out = [{ type: 'd', param: 'both', date, value }];
  const doses = entries.filter((e) => e.type === 'd' && e.param !== 'mg').sort(byDate);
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

/** Ab wann Messungen für den Verbrauch zählen: letzter Wechsel des Systems oder letzte Umstellung des Reaktors. */
export const since = (entries, s) => entries.filter((e) => e.type === 'n' && e.data?.kind === 'set')
  .reduce((d, e) => (e.date > d ? e.date : d), s.since ?? '');

/**
 * Verbrauch aus den letzten zwei Messtagen, bei Magnesium über bis zu MG_DAYS Tage.
 *   Verbrauch (ml) = Pumpe + Einzelgaben − (Wertänderung + Verdünnung durch Osmosewasser) × ml pro Einheit
 * Pumpe: Starttag bis Tag vor dem Endtag. Einzelgaben: ab Starttag bis vor dem Endtag.
 */
export function consumption(entries, param, s) {
  const from = since(entries, s);
  const meas = measurements(entries, param).filter((e) => e.date >= from);
  const mpe = mlPerUnit(param, s);
  if (meas.length < 2 || !(mpe > 0)) return null;
  if (s.system !== 'none' && doseOn(entries, param, meas.at(-1).date) === null) return null;
  const last = meas.at(-1);
  const near = param === 'mg' && meas.find((e) => daysBetween(e.date, last.date) <= MG_DAYS);
  const prev = near && near !== last ? near : meas.at(-2);
  const days = daysBetween(prev.date, last.date);
  if (days <= 0) return null;

  const extra = sum(extras(entries, param).filter((e) => e.date >= prev.date && e.date < last.date));
  const pump = pumped(entries, param, prev.date, last.date);
  const change = last.value - prev.value;
  // Was der Tausch gegen Osmosewasser entfernt hat, haben die Tiere nicht verbraucht
  const loss = prev.value * (1 - kept(swaps(entries).filter((e) => e.date >= prev.date && e.date < last.date), s));
  const total = pump + extra - (change + loss) * mpe;
  return {
    prev, last, days, mpe, extra, pump, change, loss, total,
    need: Math.max(0, total / days),
    negative: total < 0,
    err: (DOSED[param].tol * mpe) / days, // ml/Tag bei typischem Messfehler
    drift: -total / mpe / days, // Einheiten pro Tag ohne Pumpe und Einzelgaben
    tol: DOSED[param].tol / days,
  };
}

/** Geschätzter Ist-Wert und Einmalgabe Richtung Wunschwert, höchstens maxStep pro Tag. */
export function boost(entries, param, s, date) {
  const last = measurements(entries, param).at(-1);
  if (!last) return null;
  const mpe = mlPerUnit(param, s);
  if (!(mpe > 0)) return null;
  const { maxStep, unit } = DOSED[param];
  const given = extras(entries, param);
  const pending = sum(given.filter((e) => e.date >= last.date));
  const keep = kept(swaps(entries).filter((e) => e.date >= last.date), s);
  const now = last.value * keep + pending / mpe;
  const target = s[`${param}Target`];
  const missing = target - now;
  // Was heute schon gegeben wurde, zählt aufs Tageslimit.
  const left = Math.max(0, maxStep - sum(given.filter((e) => e.date === date)) / mpe);
  const step = Math.max(0, Math.min(missing, left));
  const ml = round1(step * mpe);
  return {
    last, now, pending, diluted: keep < 1, target, missing, ml, maxStep, unit,
    limited: missing > left + 1e-9,
    dayLimitReached: missing > 1e-9 && left < 1e-9,
    daysNeeded: missing > 0 ? Math.ceil(missing / maxStep - 1e-9) : 0,
  };
}

/**
 * Tagesdosis für eine einzelne Lösung. Magnesium lässt sich nur grob messen, deshalb bleibt seine Dosis,
 * solange der Unterschied im Messfehler liegt.
 */
export function plan(entries, param, s, date) {
  if (s.system === 'none') return null;
  const use = consumption(entries, param, s);
  if (!use) return null;
  const current = doseOn(entries, param, date);
  const withinNoise = Math.abs(use.need - current) <= use.err;
  const dose = param === 'mg' && withinNoise ? current : round1(use.need);
  const delta = round1(dose - current);
  return { param, use, dose, current, delta, changed: delta !== 0, withinNoise };
}

/** Was ein Kalkreaktor liefert: Auslauf in ml/min, KH im Auslauf und im Becken. */
export function reactorSupply({ flow, kh }, tankKh, volume) {
  if (!(flow > 0 && kh > tankKh && tankKh > 0 && volume > 0)) return null;
  const perDay = (flow * 1.44 * (kh - tankKh)) / volume;
  return { kh: perDay, ca: perDay * CA_PER_DKH };
}
/** Auslauf in ml/min, mit dem KH stabil bliebe. drift = gemessene Änderung in dKH pro Tag. */
export const reactorFlow = (flow, supply, drift) => Math.max(0, (flow * (supply - drift)) / supply);

// Was nach dem Kalkaufbau vom Dosieren im Wasser bleibt, in mg/l: Natrium je dKH, Chlorid je mg/l Ca bzw. Mg
const LEFT = { kh: 22.99 / 2.8, ca: (2 * 35.453) / 40.078, mg: (2 * 35.453) / 24.305 };
// Aufschlag, wenn die übrigen Meersalze mitdosiert werden. Meersalz besteht zu etwa 70 % aus Kochsalz; mit 1,5 ergibt
// sich die Angabe von Oceamo: je Liter Duo rund 8,7 Liter Beckenwasser durch Osmosewasser ersetzen.
const FULL_SALT = 1.5;
const SEAWATER = 1.023; // kg je Liter

/**
 * Wie stark die laufende Pumpendosis die Salinität hebt, in PSU pro Tag, und wie viel Beckenwasser pro Woche gegen
 * Osmosewasser zu tauschen ist, damit sie gleich bleibt. Setzt voraus, dass KH, Ca und Mg dabei stabil bleiben.
 */
export function saltRise(entries, s, date, psu = 35) {
  if (s.system === 'none' || s.salt === 'none' || !(s.volume > 0 && psu > 0)) return null;
  const left = (p) => {
    const mpe = mlPerUnit(p, s);
    return mpe > 0 ? ((doseOn(entries, p, date) ?? 0) / mpe) * LEFT[p] : 0;
  };
  const mgPerLiter = (left('kh') + left('ca')) * (s.salt === 'full' ? FULL_SALT : 1) + left('mg');
  if (!(mgPerLiter > 0)) return null;
  const perDay = mgPerLiter / 1000 / SEAWATER;
  return { perDay, perMonth: perDay * 30, liters: (perDay * 7 * s.volume) / psu };
}

/** Dosierte Mengen je Lösung von `from` bis heute (Pumpe bis gestern + alle Einzelgaben). */
function dosed(entries, p, from, date) {
  const pump = pumped(entries, p, from, date);
  const extra = sum(extras(entries, p).filter((e) => e.date >= from && e.date <= date));
  return { pump, extra, total: pump + extra };
}

/** Gemeinsame Tagesdosis für beide Lösungen. */
export function recommend(entries, s, date) {
  if (s.system === 'none' || s.system === 'separate') return null;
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

/** Dosierte Mengen aller Lösungen im selben Zeitraum, ohne Vergleich: beim Dosieren mit eigenen Mengen. */
export function amounts(entries, params, date, from = '') {
  const have = params.map((p) => [p, entries.filter((e) => ['x', 'd'].includes(e.type) && covers(e, p)).map((e) => e.date).sort()[0]]).filter(([, d]) => d);
  if (!have.length) return null;
  const start = [addDays(date, -BALANCE_DAYS), from, have.map(([, d]) => d).sort()[0]].sort().at(-1);
  const list = have.map(([param]) => ({ param, ...dosed(entries, param, start, date) }));
  return list.some((x) => x.total > 0) ? { start, list } : null;
}

/** Ab wann der Vergleich der Mengen zählt: letzter Wechsel des Systems oder Tag nach dem Zurücksetzen. */
export const balanceFrom = (s) => (s.balanceSince > s.since ? s.balanceSince : s.since);

/** Dosierte Gesamtmengen der letzten 30 Tage; `from` = nicht weiter zurück als bis zu diesem Tag. */
export function balance(entries, date, from = '') {
  if (from > date) return null; // zurückgesetzt, der Vergleich beginnt erst
  const first = (p) => entries.filter((e) => e.param === p || e.param === 'both').map((e) => e.date).sort()[0];
  const fk = first('kh');
  const fc = first('ca');
  if (!fk || !fc) return null;
  const start = [addDays(date, -BALANCE_DAYS), from, fk, fc].sort().at(-1);
  const out = { start, days: Math.max(0, daysBetween(start, date)) };
  for (const p of ['kh', 'ca']) out[p] = dosed(entries, p, start, date);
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
  if (!(s.khFactor >= 2 && s.khFactor <= 100)) w.push(t`KH-Faktor wirkt unplausibel (typisch 5–60).`);
  if (!(s.caFactor >= 2 && s.caFactor <= 100)) w.push(t`Ca-Faktor wirkt unplausibel (typisch 5–60).`);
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
