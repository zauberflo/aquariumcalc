// Datenhaltung: alles liegt lokal im Browser. Jeder Eintrag trägt updatedAt; beim
// Zusammenführen (Sync, Import) gewinnt die neuere Fassung. Gelöschtes bleibt als
// Markierung (deleted) erhalten, damit es beim Sync nicht zurückkommt.
import { isIsoDate } from './calc.js';
import { EXTRA_KEYS, RANGE_KEYS, METERS, REF_KEYS } from './reef.js';
import { KEYS as ICP_KEYS } from './icp.js';
import { cleanDevice } from './devices.js';
import { cleanLight } from './lights.js';
import { SALT_NAMES, saltOf } from './dosing.js';
import { cleanLayout } from './layout.js';
import { t } from './i18n.js';

const KEY = 'aquacalc.v1';

export const DEFAULTS = {
  name: '',
  volume: 572, khBrand: 'Oceamo Duo KH', caBrand: 'Oceamo Duo Ca',
  khFactor: 10, caFactor: 14.2, khTarget: 7.5, caTarget: 420,
  strategy: 'mean', updatedAt: 0,
  // Dosiersystem und Grundversorgung (siehe calc.js); since = Tag des letzten Wechsels; balanceSince = erster Tag im Vergleich der Mengen nach dem Zurücksetzen; reactor = letzte Einstellung
  system: 'duo', base: '', since: '', balanceSince: '', reactor: { flow: 0, kh: 0 }, mgBrand: '', mgTarget: 1320,
  salt: 'full', // Wirkung der Lösungen auf die Salinität, siehe SALT_NAMES in dosing.js
  // Weitere Werte: welche gemessen werden, eigene Bereiche, Salz laut Packung, optionale Mg-Lösung
  active: ['temp', 'sal', 'mg', 'no3', 'po4', 'ph'], ranges: {}, saltPer: 38, mgFactor: 0,
  // Gehalt der Salzmischung bei 35 PSU (0 = unbekannt); refs = {param: [eigener Messwert, Sollwert der Referenzlösung]}
  saltKh: 0, saltCa: 0, saltMg: 0, refs: {},
  meters: {}, // Messgerät je Wert, wenn es in einer anderen Einheit anzeigt, z. B. {po4: 'hi736'}
  layout: {}, // Reihenfolge und Sichtbarkeit der Abschnitte, siehe layout.js
};

const num = (v, min = 0) => typeof v === 'number' && Number.isFinite(v) && v >= min;

// Einträge mit Text (param ist immer 'doc'):
//   n = Ereignis  {date, value: Liter beim Wasserwechsel, data:{kind:'ww'|'set'|'note', text}}, 'set' = Reaktor oder Kalkwasser umgestellt; water:'ro' = gegen Osmosewasser getauscht
//   a = Tier      {date: eingesetzt am, value: Anzahl, data:{name, art, group, note, gone}}, art = Kennung im Artenkatalog
//   r = Aufgabe   {date: nächster Termin, value: Abstand in Tagen, data:{text}}
//   i = ICP       {date: Probenahme, value: Zahl der Werte, data:{lab, values}}, Einheiten siehe icp.js
//   l = Leuchte   {date: eingestellt am, value: Zahl der Kanäle, data:{name, note, channels, level, hand, file}}, siehe lights.js
//   g = Gerät     {date: eingetragen am, value: 0, data:{maker, name, model, host, note, key, sensors, serial}}, siehe devices.js
// Messungen mit auto: true sind Tagesmittel eines Geräts; im Logbuch stehen sie nicht.
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
export const GROUPS = { fish: t`Fische`, coral: t`Korallen`, other: t`Wirbellose und andere` };
const DOCS = {
  n: (d) => ({ kind: ['ww', 'set'].includes(d.kind) ? d.kind : 'note', text: text(d.text, 500), ...(d.kind === 'ww' && d.water === 'ro' && { water: 'ro' }) }),
  a: (d) => ({ name: text(d.name, 80), art: text(d.art, 60), group: d.group in GROUPS ? d.group : 'other', note: text(d.note, 500), gone: isIsoDate(d.gone) ? d.gone : '' }),
  r: (d) => ({ text: text(d.text, 80) }),
  i: (d) => ({ lab: text(d.lab, 60), values: Object.fromEntries(ICP_KEYS.filter((k) => num(d.values?.[k])).map((k) => [k, d.values[k]])) }),
  l: cleanLight,
  g: cleanDevice,
};

/** Prüft fremde Daten (Backup, Sync). Liefert null, wenn unbrauchbar. */
export function cleanEntry(e) {
  if (!e || typeof e.id !== 'string' || !e.id || e.id.length > 80) return null;
  const params = { m: ['kh', 'ca', ...EXTRA_KEYS], x: ['both', 'kh', 'ca', 'mg'], d: ['both', 'kh', 'ca', 'mg'], n: ['doc'], a: ['doc'], r: ['doc'], i: ['doc'], l: ['doc'], g: ['doc'] }[e.type];
  if (!params?.includes(e.param) || !isIsoDate(e.date) || !num(e.value)) return null;
  const out = { id: e.id, type: e.type, param: e.param, date: e.date, value: e.value,
    updatedAt: num(e.updatedAt) ? e.updatedAt : 1 };
  if (DOCS[e.type]) out.data = DOCS[e.type](e.data && typeof e.data === 'object' ? e.data : {});
  if (e.type === 'm' && e.auto === true) out.auto = true;
  if (e.deleted === true) out.deleted = true;
  return out;
}

export function cleanSettings(s) {
  const out = { ...DEFAULTS };
  if (!s || typeof s !== 'object') return out;
  out.name = text(s.name, 40);
  for (const k of ['volume', 'khFactor', 'caFactor', 'khTarget', 'caTarget', 'mgTarget']) if (num(s[k], 0.01)) out[k] = s[k];
  for (const k of ['khBrand', 'caBrand']) if (typeof s[k] === 'string' && s[k].trim()) out[k] = s[k].trim().slice(0, 60);
  if (['mean', 'kh', 'ca'].includes(s.strategy)) out.strategy = s.strategy;
  if (['duo', 'separate', 'single', 'none'].includes(s.system)) out.system = s.system;
  if (['reactor', 'kalk'].includes(s.base)) out.base = s.base;
  out.salt = Object.hasOwn(SALT_NAMES, s.salt ?? '') ? s.salt : saltOf(out);
  if (isIsoDate(s.since)) out.since = s.since;
  if (isIsoDate(s.balanceSince)) out.balanceSince = s.balanceSince;
  out.mgBrand = text(s.mgBrand, 60);
  out.reactor = { flow: num(s.reactor?.flow) ? s.reactor.flow : 0, kh: num(s.reactor?.kh) ? s.reactor.kh : 0 };
  for (const k of ['saltPer', 'mgFactor', 'saltKh', 'saltCa', 'saltMg']) if (num(s[k], 0.01)) out[k] = s[k];
  if (Array.isArray(s.active)) out.active = EXTRA_KEYS.filter((k) => s.active.includes(k));
  out.ranges = {};
  for (const k of RANGE_KEYS) {
    const r = s.ranges?.[k];
    if (Array.isArray(r) && num(r[0]) && num(r[1]) && r[0] < r[1]) out.ranges[k] = [r[0], r[1]];
  }
  out.meters = Object.fromEntries(Object.keys(METERS).filter((k) => METERS[k].some((m) => m.id === s.meters?.[k])).map((k) => [k, s.meters[k]]));
  out.refs = {};
  for (const k of REF_KEYS) {
    const r = s.refs?.[k];
    // Mehr als 50 % Abweichung ist kein Korrekturfall, sondern ein Tippfehler oder ein defekter Test
    if (Array.isArray(r) && num(r[0], 1e-6) && num(r[1], 1e-6) && r[1] / r[0] >= 0.5 && r[1] / r[0] <= 1.5) out.refs[k] = [r[0], r[1]];
  }
  out.layout = cleanLayout(s.layout);
  if (num(s.updatedAt)) out.updatedAt = s.updatedAt;
  return out;
}

export function mergeEntries(a, b) {
  const map = new Map(a.map((e) => [e.id, e]));
  for (const raw of b) {
    const e = cleanEntry(raw);
    if (!e) continue;
    const old = map.get(e.id);
    if (!old || e.updatedAt > old.updatedAt) map.set(e.id, e);
  }
  return [...map.values()];
}

// Pro Tag und Parameter gibt es genau einen Messwert und eine Pumpendosis –
// der Schlüssel sorgt dafür, dass ein zweiter Eintrag den ersten ersetzt.
export const entryId = (type, param, date) =>
  type === 'x' ? `x:${param}:${date}:${crypto.randomUUID().slice(0, 8)}`
    : param === 'doc' ? `${type}:${crypto.randomUUID()}` : `${type}:${param}:${date}`;

const fresh = () => ({ settings: { ...DEFAULTS }, entries: [], sync: null });

export function createStore({ storage = globalThis.localStorage, key = KEY } = {}) {
  let state = fresh();
  let broken = false;
  const listeners = new Set();

  const raw = storage?.getItem(key);
  if (raw) {
    try {
      const d = JSON.parse(raw);
      state = { settings: cleanSettings(d.settings), entries: mergeEntries([], d.entries ?? []), sync: d.sync ?? null };
    } catch {
      broken = true; // Rohdaten beiseitelegen statt überschreiben
      storage.setItem(key + '.defekt', raw);
    }
  }

  const persist = () => {
    storage?.setItem(key, JSON.stringify(state)); // wirft bei vollem Speicher
  };
  const commit = (next, source) => {
    const before = state;
    state = next;
    try { persist(); } catch (err) { state = before; throw err; }
    listeners.forEach((fn) => fn(source));
  };
  const stamp = (id) => Math.max(Date.now(), (state.entries.find((e) => e.id === id)?.updatedAt ?? 0) + 1);

  return {
    broken,
    get settings() { return state.settings; },
    get entries() { return state.entries.filter((e) => !e.deleted); },
    get sync() { return state.sync; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },

    /** Speichert mehrere Einträge auf einmal; removeIds werden im selben Schritt gelöscht. */
    save(list, removeIds = []) {
      const removed = state.entries.filter((e) => removeIds.includes(e.id))
        .map((e) => ({ ...e, deleted: true, updatedAt: stamp(e.id) }));
      let entries = mergeEntries(state.entries, removed);
      const put = list.map((e) => {
        const id = e.id ?? entryId(e.type, e.param, e.date);
        const old = entries.find((o) => o.id === id);
        return { ...e, id, updatedAt: Math.max(Date.now(), (old?.updatedAt ?? 0) + 1) };
      });
      // Eine gemeinsame Dosis ersetzt getrennte Dosen desselben Tages.
      for (const p of put) {
        if (p.type === 'd' && p.param === 'both') { // Magnesium läuft getrennt
          entries = entries.map((e) => (e.type === 'd' && ['kh', 'ca'].includes(e.param) && e.date === p.date && !e.deleted
            ? { ...e, deleted: true, updatedAt: stamp(e.id) } : e));
        }
      }
      commit({ ...state, entries: mergeEntries(entries, put) }, 'local');
    },
    remove(ids) { this.save([], ids); },
    saveSettings(patch) {
      commit({ ...state, settings: cleanSettings({ ...state.settings, ...patch, updatedAt: Date.now() }) }, 'local');
    },
    setSync(sync) { commit({ ...state, sync }, 'sync'); },

    /** Führt fremde Daten zusammen. Liefert die Zahl neuer oder geänderter Einträge. */
    merge({ settings, entries = [] }, source = 'local') {
      const next = mergeEntries(state.entries, entries);
      const old = new Set(state.entries);
      const changed = next.filter((e) => !old.has(e)).length;
      const s = settings && cleanSettings(settings);
      const newer = s && s.updatedAt > state.settings.updatedAt;
      if (changed || newer) commit({ ...state, entries: next, settings: newer ? s : state.settings }, source);
      return changed;
    },
    payload: () => ({ settings: state.settings, entries: state.entries }),
  };
}
