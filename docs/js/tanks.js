// Mehrere Aquarien: Jedes hat einen eigenen Speicherstand mit eigenen Einstellungen, Einträgen und
// eigenem Abgleich. Das erste liegt unverändert unter aquacalc.v1, weitere unter aquacalc.v1.<Kennung>.
import { withoutOverlap } from './legacy.js';
import { createStore } from './store.js';

const BASE = 'aquacalc.v1';
const INDEX = 'aquacalc.tanks';
export const MAIN = 'main';
const ID = /^(main|[0-9a-f]{8})$/;
const UID = /^[0-9a-f-]{8,40}$/;
const keyOf = (id) => (id === MAIN ? BASE : `${BASE}.${id}`);

/** Speicher ohne Browser: für Demo und Tests. */
export function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); },
    key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } };
}

/** Liest eine Sicherung: Fassung 1 enthält ein Aquarium, Fassung 2 mehrere. Null, wenn unbrauchbar. */
export function readBackup(d) {
  const transfer = d?.app === 'aquacalc-import'; // aus AquaCalculator, siehe withoutOverlap
  if (d?.app !== 'aquacalc' && !transfer) return null;
  const parts = Array.isArray(d.tanks) ? d.tanks : [d];
  if (!parts.length || !parts.every((p) => Array.isArray(p?.entries))) return null;
  return parts.map(({ uid, settings, entries, photos }) => ({ transfer, uid: UID.test(uid) ? uid : '', settings: transfer ? undefined : settings, entries, photos: Array.isArray(photos) ? photos : [] }));
}

export function createTanks({ storage = globalThis.localStorage } = {}) {
  const stores = new Map(); // je Aquarium genau ein Objekt, sonst überschreiben sich zwei Stände
  let index = load();

  function load() {
    try {
      const d = JSON.parse(storage?.getItem(INDEX));
      const list = d.list.filter((t) => ID.test(t?.id) && UID.test(t?.uid)).map(({ id, uid }) => ({ id, uid }));
      if (list.length) return { active: list.some((t) => t.id === d.active) ? d.active : list[0].id, list };
    } catch { /* noch keine oder eine unlesbare Liste: aus den Speicherständen aufbauen */ }
    const ids = [];
    for (let i = 0; i < (storage?.length ?? 0); i++) {
      const id = storage.key(i)?.startsWith(BASE + '.') ? storage.key(i).slice(BASE.length + 1) : '';
      if (id !== MAIN && ID.test(id)) ids.push({ id, uid: id });
    }
    const next = { active: MAIN, list: [{ id: MAIN, uid: crypto.randomUUID() }, ...ids] };
    try { save(next); } catch { /* voller Speicher: läuft weiter, die Liste entsteht beim nächsten Start neu */ }
    return next;
  }
  function save(next) { storage?.setItem(INDEX, JSON.stringify(next)); index = next; }
  function storeOf(id) {
    if (!stores.has(id)) stores.set(id, createStore({ storage, key: keyOf(id) }));
    return stores.get(id);
  }
  const isBlank = (store) => !store.entries.length && store.settings.updatedAt === 0 && !store.sync?.url;

  const api = {
    get active() { return index.active; },
    get store() { return storeOf(index.active); },
    get list() { return index.list.map((t) => ({ ...t, get store() { return storeOf(t.id); } })); },
    open(id) {
      if (!index.list.some((t) => t.id === id)) return;
      save({ ...index, active: id });
    },
    /** Legt ein Aquarium an und liefert seine Kennung. Wirft bei vollem Speicher, ohne Reste zu hinterlassen. */
    create(settings = {}, uid = '') {
      const id = crypto.randomUUID().slice(0, 8);
      try {
        storeOf(id).saveSettings(settings);
        save({ ...index, list: [...index.list, { id, uid: uid || id }] });
      } catch (err) { stores.delete(id); storage?.removeItem(keyOf(id)); throw err; }
      return id;
    },
    remove(id) {
      const list = index.list.filter((t) => t.id !== id);
      if (!list.length || list.length === index.list.length) return;
      save({ active: index.active === id ? list[0].id : index.active, list });
      stores.delete(id);
      storage?.removeItem(keyOf(id));
    },
    /** Alles löschen: übrig bleibt ein leeres Aquarium. */
    clear() {
      for (const t of index.list) storage?.removeItem(keyOf(t.id));
      stores.clear();
      save({ active: MAIN, list: [{ id: MAIN, uid: crypto.randomUUID() }] });
    },

    /** photos: Liste mit Feld tank. Ein einzelnes Aquarium bleibt in Fassung 1, die auch ältere Stände lesen. */
    backup(photos = []) {
      const parts = api.list.map(({ id, uid, store }) => ({ uid, ...store.payload(),
        photos: photos.filter((p) => p.tank === id).map(({ tank, ...p }) => p) }));
      return JSON.stringify(parts.length === 1 ? { app: 'aquacalc', version: 1, ...parts[0] } : { app: 'aquacalc', version: 2, tanks: parts }, null, 1);
    },
    /** Ziel je Teil einer Sicherung: Kennung, 'new' oder 'ask', wenn es nicht eindeutig ist. Das leere
        erste Aquarium nimmt nur einen Teil auf, damit sich verschiedene Aquarien nie mischen. */
    plan(parts) {
      let free = index.list.length === 1 && isBlank(api.store);
      return parts.map((part) => {
        const known = part.uid && index.list.find((t) => t.uid === part.uid);
        let target = known ? known.id : part.uid && parts.length > 1 ? 'new' : 'ask';
        if (!known && free) { target = index.active; free = false; } else if (target === 'ask' && !part.uid && index.list.length === 1) target = index.active;
        return { part, target };
      });
    },
    /** Übernimmt ein über das Profil gesichertes Aquarium in das genannte (id) oder in ein neues (null).
        Danach trägt es überall dieselbe uid. */
    receive(uid, data, id) {
      const fresh = !id;
      if (fresh) id = crypto.randomUUID().slice(0, 8);
      try {
        storeOf(id).merge(data, 'cloud');
        if (fresh) save({ ...index, list: [...index.list, { id, uid }] });
        else if (index.list.find((t) => t.id === id)?.uid !== uid) save({ ...index, list: index.list.map((t) => (t.id === id ? { ...t, uid } : t)) });
      } catch (err) {
        if (fresh) { stores.delete(id); storage?.removeItem(keyOf(id)); }
        throw err;
      }
      return id;
    },
    /** Liest einen Teil ein. Liefert Kennung und Zahl geänderter Einträge. Bei Übernahmen zählt skipped
        ausgelassene KH- und Calciumwerte; waiting heißt, es gibt noch keine eigenen zum Abgleichen. */
    restore(part, target) {
      let id = target;
      if (id === 'new') id = api.create({}, index.list.some((t) => t.uid === part.uid) ? '' : part.uid);
      const store = storeOf(id);
      const blank = target === 'new' || isBlank(store);
      const own = part.transfer ? withoutOverlap(store.entries, part.entries) : null;
      const changed = store.merge(own ? { entries: own.entries } : part);
      if (blank) {
        // Leeres Aquarium: Einstellungen der Sicherung gelten, und die Herkunft wird gemerkt
        if (part.settings) store.saveSettings(part.settings);
        if (part.uid && !index.list.some((t) => t.uid === part.uid)) save({ ...index, list: index.list.map((t) => (t.id === id ? { ...t, uid: part.uid } : t)) });
      }
      return { id, changed, skipped: own?.skipped ?? 0, waiting: !!own?.waiting.length };
    },
  };
  return api;
}
