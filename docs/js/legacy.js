// Übernahme der Daten aus der alten Streamlit-App (Google-Sheet-Tabs KH, CA, Setup
// bzw. deren CSV-Export). Die Tabs bleiben unverändert.
import { daysBetween, isIsoDate, measurements, parseNumber as parse } from './calc.js';

const parseNumber = (v) => parse(v, 'de'); // die alten Tabellen sind immer deutsch

export function parseCsv(text) {
  const src = text.replace(/^\uFEFF/, '');
  const head = src.split(/\r?\n/, 1)[0];
  const sep = [',', ';', '\t'].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; } else if (c === '\n') {
      row.push(cell); rows.push(row); row = []; cell = '';
    } else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => String(x).trim()));
}

function toIso(v) {
  const s = String(v ?? '').trim();
  const de = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  const iso = de ? `${de[3]}-${de[2].padStart(2, '0')}-${de[1].padStart(2, '0')}` : s.slice(0, 10);
  return isIsoDate(iso) ? iso : null;
}

function records(rows) {
  const head = (rows[0] ?? []).map((h) => String(h).trim());
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

/** Erkennt am Inhalt, welcher Tab vorliegt: 'setup' | 'kh' | 'ca' | null */
export function detectTable(rows, filename = '') {
  const head = (rows[0] ?? []).map((h) => String(h).trim());
  if (head.includes('Parameter')) return 'setup';
  if (!head.includes('Wert') && !head.includes('Zugabe')) return null;
  const vals = records(rows).map((r) => parseNumber(r.Wert)).filter(Number.isFinite).sort((a, b) => a - b);
  if (vals.length) return vals[vals.length >> 1] > 100 ? 'ca' : 'kh';
  if (/(^|[^a-z])ca([^a-z]|$)/i.test(filename)) return 'ca';
  return /(^|[^a-z])kh([^a-z]|$)/i.test(filename) ? 'kh' : null;
}

function convertTable(rows, param) {
  const entries = [];
  const doses = [];
  const perDay = {};
  let skipped = 0;
  const list = records(rows)
    .filter((r) => Object.values(r).some((v) => String(v ?? '').trim()))
    .map((r, i) => ({ r, i, date: toIso(r.Datum ?? r.DataFrame) }));
  for (const { r, date } of list) {
    if (!date) { skipped++; continue; }
    const value = parseNumber(r.Wert);
    if (value >= 0) entries.push({ id: `m:${param}:${date}`, type: 'm', param, date, value, updatedAt: 1 });
    const ml = parseNumber(r.Zugabe);
    if (ml > 0) {
      perDay[date] = (perDay[date] ?? 0) + 1;
      entries.push({ id: `x:${param}:${date}:alt${perDay[date]}`, type: 'x', param, date, value: ml, updatedAt: 1 });
    }
  }
  // Die alte App schrieb die Pumpendosis an jede Zeile – hier zählen nur Änderungen.
  let current = null;
  const byDay = new Map();
  for (const { r, date } of list.filter((l) => l.date).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.i - b.i))) {
    const dose = parseNumber(r.IntervallDosis);
    if (dose > 0) byDay.set(date, dose);
  }
  for (const [date, value] of byDay) {
    if (value !== current) doses.push({ date, value });
    current = value;
  }
  // Pro Tag gilt der letzte Messwert.
  const unique = new Map(entries.map((e) => [e.id, e]));
  return { entries: [...unique.values()], doses, current, skipped };
}

/** tables: {kh?: rows, ca?: rows, setup?: rows} → {entries, settings, skipped, doseConflict} */
export function convertLegacy(tables, date) {
  const kh = convertTable(tables.kh ?? [], 'kh');
  const ca = convertTable(tables.ca ?? [], 'ca');
  const entries = [...kh.entries, ...ca.entries];
  const dose = (param, d) => entries.push({ id: `d:${param}:${d.date}`, type: 'd', param, ...d, updatedAt: 1 });
  const same = (a, b) => a.date === b.date && a.value === b.value;
  for (const d of kh.doses) dose(ca.doses.some((o) => same(o, d)) ? 'both' : 'kh', d);
  for (const d of ca.doses) if (!kh.doses.some((o) => same(o, d))) dose('ca', d);

  let settings = null;
  let doseConflict = null;
  if (tables.setup?.length) {
    const raw = Object.fromEntries(records(tables.setup).map((r) => [String(r.Parameter ?? '').trim(), r.Wert]));
    settings = {};
    const numeric = { Volumen: 'volume', KH_Faktor: 'khFactor', CA_Faktor: 'caFactor', KH_Ziel: 'khTarget', CA_Ziel: 'caTarget' };
    for (const [from, to] of Object.entries(numeric)) {
      const n = parseNumber(raw[from]);
      if (n > 0) settings[to] = n;
    }
    if (raw.KH_Brand) settings.khBrand = String(raw.KH_Brand);
    if (raw.CA_Brand) settings.caBrand = String(raw.CA_Brand);
    settings.strategy = { 'KH führt': 'kh', 'Ca führt': 'ca' }[raw.Strategie] ?? 'mean';

    // Aktuelle Pumpendosis laut Setup, falls sie von der letzten Zeile abweicht.
    const sk = parseNumber(raw.KH_Dosis);
    const sc = parseNumber(raw.CA_Dosis);
    if (sk > 0 && sc > 0 && Math.abs(sk - sc) > 0.05) doseConflict = [sk, sc];
    if (sk > 0 && (kh.current !== sk || ca.current !== sk)) {
      // ersetzt etwaige Dosen desselben Tages
      for (let i = entries.length - 1; i >= 0; i--) if (entries[i].type === 'd' && entries[i].date === date) entries.splice(i, 1);
      dose('both', { date, value: sk });
    }
  }
  return { entries, settings, skipped: kh.skipped + ca.skipped, doseConflict };
}

// --- Übernahme aus AquaCalculator ---
/**
 * KH und Ca stehen meist schon in AquaCalc. Der Verbrauch entsteht aus den letzten zwei Messtagen,
 * daher darf eine Übernahme dort nichts dazwischenschieben: Nur Werte davor kommen dazu, und keine
 * direkt neben einer vorhandenen Messung (dieselbe Messung, einen Tag versetzt eingetragen).
 * Ohne vorhandene Messungen bleiben KH und Ca ganz draußen, bis die eigenen Daten da sind.
 */
export function withoutOverlap(existing, incoming) {
  const known = Object.fromEntries(['kh', 'ca'].map((p) => [p, measurements(existing, p).map((e) => e.date)]));
  const ids = new Set(existing.map((e) => e.id));
  let skipped = 0;
  const entries = incoming.filter((e) => {
    const dates = e?.type === 'm' && known[e.param];
    if (!dates || ids.has(e.id) || !isIsoDate(e.date)) return true;
    const ok = dates.length > 0 && e.date < dates.at(dates.length < 2 ? -1 : -2)
      && !dates.some((d) => Math.abs(daysBetween(d, e.date)) <= 1);
    if (!ok) skipped++;
    return ok;
  });
  return { entries, skipped, waiting: ['kh', 'ca'].filter((p) => !known[p].length && incoming.some((e) => e?.type === 'm' && e.param === p)) };
}
