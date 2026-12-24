// Fotos liegen verkleinert in der IndexedDB dieses Geräts. Beim Abgleich reisen die Bilder einzeln über
// Google Drive (sync.js), die Angaben dazu im Sheet. Es gewinnt die neuere Fassung (updatedAt).
// Gelöschte Fotos bleiben als Markierung ohne Bild erhalten, damit der Abgleich sie nicht zurückholt.
import { isIsoDate } from './calc.js';
import { MAIN } from './tanks.js';

const MAX_SIDE = 1600;
const wait = (req) => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });

async function openDb() {
  const req = indexedDB.open('aquacalc', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('photos', { keyPath: 'id' });
  return wait(req);
}

/** Verkleinert ein Bild und entfernt dabei Aufnahmeort und andere Metadaten. */
export async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const f = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * f); c.height = Math.round(img.naturalHeight * f);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.82));
    if (!blob) throw new Error('Bild nicht lesbar');
    return blob;
  } finally { URL.revokeObjectURL(url); }
}

const toBase64 = (blob) => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(r.error);
  r.readAsDataURL(blob);
});
const isJpeg = (s) => typeof s === 'string' && s.startsWith('/9j/');
const fromBase64 = (s) => new Blob([Uint8Array.from(atob(s), (c) => c.charCodeAt(0))], { type: 'image/jpeg' });

/** Prüft Angaben von außen (Sicherung, Abgleich). Null, wenn unbrauchbar. */
function cleanPhoto(p) {
  if (typeof p?.id !== 'string' || !p.id || p.id.length > 80 || !isIsoDate(p.date)) return null;
  return { id: p.id, owner: String(p.owner ?? '').slice(0, 80), date: p.date, text: String(p.text ?? '').slice(0, 300),
    added: Number(p.added) || 0, updatedAt: Number(p.updatedAt) || 1 };
}

/** memory: nur für die Demo, nichts wird gespeichert. */
export function createPhotos({ memory = false } = {}) {
  const urls = new Map();
  const blobs = new Map(); // nur im Demo-Modus
  let all = []; // Fotos aller Aquarien
  let gone = []; // Markierungen gelöschter Fotos
  let tank = MAIN;
  let db;
  const table = async (mode) => { db ??= openDb(); return (await db).transaction('photos', mode).objectStore('photos'); };
  // Auf das Ende der Transaktion warten: Erst dann ist sicher gespeichert, auch bei fast vollem Speicher.
  const write = async (fn) => {
    const t = await table('readwrite');
    fn(t);
    await new Promise((ok, no) => { t.transaction.oncomplete = ok; t.transaction.onabort = t.transaction.onerror = () => no(t.transaction.error); });
  };
  const sort = () => all.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.added - a.added));
  const meta = ({ id, tank: t = MAIN, owner, date, text, added, updatedAt = 1 }) => ({ id, tank: t, owner, date, text, added, updatedAt }); // ohne tank: aus der Zeit mit nur einem Aquarium

  const stampAfter = (p) => Math.max(Date.now(), (p?.updatedAt ?? 0) + 1);
  const forget = (id) => { if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); } };
  /** Übernimmt einen gespeicherten Stand in die Listen. */
  const note = (p) => {
    all = all.filter((x) => x.id !== p.id); gone = gone.filter((x) => x.id !== p.id);
    if (p.deleted) { gone.push({ ...meta(p), deleted: true }); forget(p.id); } else { all.push(meta(p)); sort(); }
  };
  /** Liest und schreibt in einem Schritt, damit sich Abgleich und eigene Änderung nicht überholen.
      fn bekommt den gespeicherten Stand und liefert den neuen oder null für „nichts ändern“. */
  const modify = async (id, fn) => {
    let next = null;
    if (memory) {
      const p = [...all, ...gone].find((x) => x.id === id);
      next = fn(p && { ...p, blob: blobs.get(id) });
      if (next) { if (next.blob) blobs.set(id, next.blob); else blobs.delete(id); }
    } else {
      await write((t) => {
        const req = t.get(id);
        req.onsuccess = () => { next = fn(req.result) ?? null; if (next) t.put(next); };
      });
    }
    if (next) note(next);
    return !!next;
  };
  const tombstone = (p, updatedAt) => ({ ...meta(p), deleted: true, updatedAt });
  const drop = async (list) => {
    const ids = list.map((p) => p.id);
    if (memory) ids.forEach((id) => blobs.delete(id)); else if (ids.length) await write((t) => ids.forEach((id) => t.delete(id)));
    ids.forEach(forget);
    all = all.filter((p) => !ids.includes(p.id)); gone = gone.filter((p) => !ids.includes(p.id));
  };

  const api = {
    /** Fotos des gewählten Aquariums */
    get items() { return all.filter((p) => p.tank === tank); },
    get count() { return all.length; },
    use(id) { tank = id; },
    of: (owner) => api.items.filter((p) => p.owner === owner),
    async load() {
      if (memory) return;
      // Per Cursor, damit nicht alle Bilder gleichzeitig im Speicher liegen
      const t = await table('readonly');
      const list = [];
      const marks = [];
      await new Promise((ok, no) => {
        const req = t.openCursor();
        req.onerror = () => no(req.error);
        req.onsuccess = () => { const c = req.result; if (!c) return ok(); if (c.value.deleted) marks.push({ ...meta(c.value), deleted: true }); else list.push(meta(c.value)); c.continue(); };
      });
      all = list; gone = marks; sort();
    },
    async put(photo) {
      if (memory) blobs.set(photo.id, photo.blob); else await write((t) => t.put(photo));
      note(photo);
    },
    add: (blob, { owner, date, text = '', tank: t = tank }) => api.put({ id: crypto.randomUUID(), tank: t, owner, date, text, added: Date.now(), updatedAt: Date.now(), blob }),
    async blob(id) { return memory ? blobs.get(id) : (await wait((await table('readonly')).get(id)))?.blob; },
    async update(id, patch) {
      const ok = await modify(id, (p) => (p && !p.deleted ? { ...p, ...patch, updatedAt: stampAfter(p) } : null));
      if (!ok) throw new Error('Foto nicht mehr vorhanden');
    },
    /** Löscht ein Foto. Der Abgleich gibt das an die anderen Geräte weiter. */
    remove: (id) => modify(id, (p) => (p ? tombstone(p, stampAfter(p)) : null)),
    async url(id) {
      if (!urls.has(id)) { const b = await api.blob(id); if (!b) return ''; if (!urls.has(id)) urls.set(id, URL.createObjectURL(b)); }
      return urls.get(id);
    },
    async clear() {
      if (memory) blobs.clear(); else await write((t) => t.clear());
      urls.forEach((u) => URL.revokeObjectURL(u)); urls.clear(); all = []; gone = [];
    },
    /** Entfernt ein Aquarium nur von diesem Gerät, also ohne Markierungen für den Abgleich. */
    clearTank: (id) => drop([...all, ...gone].filter((p) => p.tank === id)),

    // --- Abgleich ---
    /** Angaben aller Fotos eines Aquariums samt Markierungen, ohne Bilder */
    payload: (id) => [...all, ...gone].filter((p) => p.tank === id).map(({ tank: _, ...p }) => p),
    /** Übernimmt neuere Angaben und Löschungen. Neue Fotos kommen erst mit ihrem Bild dazu (receive). */
    async merge(list, id) {
      for (const raw of list) {
        const r = cleanPhoto(raw);
        const known = r && [...all, ...gone].find((p) => p.id === r.id);
        if (!known || known.tank !== id) continue;
        const same = !!known.deleted === (raw.deleted === true) && ['owner', 'date', 'text', 'updatedAt'].every((k) => known[k] === r[k]);
        // Bei gleichem Stand gilt das Sheet, sonst blieben zwei Geräte dauerhaft verschieden
        if (same || r.updatedAt < known.updatedAt) continue;
        await modify(r.id, (p) => {
          if (!p || p.updatedAt > r.updatedAt) return null;
          if (raw.deleted === true) return tombstone(p, r.updatedAt);
          return p.deleted ? null : { ...p, ...r }; // ohne Bild erst über receive
        });
      }
    },
    /** Welche Bilder fehlen im Drive (up), welche hier (down)? */
    missing(list, id) {
      const remote = new Map(list.map((p) => [p?.id, p]));
      const here = new Map([...all, ...gone].map((p) => [p.id, p]));
      return {
        up: all.filter((p) => p.tank === id && remote.has(p.id) && !remote.get(p.id).deleted && !remote.get(p.id).file).map((p) => p.id),
        down: list.filter((p) => {
          const own = here.get(p?.id);
          return p?.file && !p.deleted && cleanPhoto(p) && (!own || (own.deleted && own.tank === id && own.updatedAt < p.updatedAt));
        }).map((p) => p.id),
      };
    },
    async jpeg(id) { const b = await api.blob(id); return b ? toBase64(b) : ''; },
    /** Speichert ein heruntergeladenes Foto (Base64 oder Blob), außer es wurde inzwischen hier gelöscht oder ist schon da. */
    async receive(raw, jpeg, id) {
      const r = cleanPhoto(raw);
      if (!r || !(jpeg instanceof Blob || isJpeg(jpeg))) return;
      const blob = jpeg instanceof Blob ? jpeg : fromBase64(jpeg);
      await modify(r.id, (p) => (p && (!p.deleted || p.updatedAt >= r.updatedAt) ? null : { ...r, tank: id, blob }));
    },

    async export() {
      const out = [];
      for (const p of all) { const b = await api.blob(p.id); if (b) out.push({ ...p, jpeg: await toBase64(b) }); }
      return out;
    },
    /** Übernimmt Fotos aus einer Sicherung; vorhandene bleiben unverändert. */
    async import(list, target = tank) {
      let n = 0;
      for (const p of Array.isArray(list) ? list : []) {
        const c = cleanPhoto(p);
        if (!c || !isJpeg(p.jpeg)) continue;
        // Dieselbe Sicherung in ein zweites Aquarium eingelesen: eigene, aber wiedererkennbare Kennung
        const taken = [...all, ...gone].find((x) => x.id === p.id);
        const id = taken && taken.tank !== target ? `${p.id.slice(0, 60)}@${target}` : p.id;
        if (all.some((x) => x.id === id)) continue;
        // Hier gelöscht und jetzt bewusst wieder eingelesen: gilt als neuer als die Löschung
        const mark = gone.find((x) => x.id === id);
        await api.put({ ...c, id, tank: target, ...(mark && { updatedAt: stampAfter(mark) }), blob: fromBase64(p.jpeg) });
        n++;
      }
      return n;
    },
  };
  return api;
}
