// Fotos liegen verkleinert in der IndexedDB dieses Geräts. Sie sind zu groß für localStorage und fürs
// Google Sheet, deshalb gehen sie nur in die Sicherungsdatei und nicht in den Abgleich.
import { isIsoDate } from './calc.js';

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
const fromBase64 = (s) => new Blob([Uint8Array.from(atob(s), (c) => c.charCodeAt(0))], { type: 'image/jpeg' });

/** memory: nur für die Demo, nichts wird gespeichert. */
export function createPhotos({ memory = false } = {}) {
  const urls = new Map();
  const blobs = new Map(); // nur im Demo-Modus
  let items = [];
  let db;
  const table = async (mode) => { db ??= openDb(); return (await db).transaction('photos', mode).objectStore('photos'); };
  // Auf das Ende der Transaktion warten: Erst dann ist sicher gespeichert, auch bei fast vollem Speicher.
  const write = async (fn) => {
    const t = await table('readwrite');
    fn(t);
    await new Promise((ok, no) => { t.transaction.oncomplete = ok; t.transaction.onabort = t.transaction.onerror = () => no(t.transaction.error); });
  };
  const sort = () => items.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.added - a.added));
  const meta = ({ id, owner, date, text, added }) => ({ id, owner, date, text, added });

  const api = {
    get items() { return items; },
    of: (owner) => items.filter((p) => p.owner === owner),
    async load() {
      if (memory) return;
      // Per Cursor, damit nicht alle Bilder gleichzeitig im Speicher liegen
      const t = await table('readonly');
      const list = [];
      await new Promise((ok, no) => {
        const req = t.openCursor();
        req.onerror = () => no(req.error);
        req.onsuccess = () => { const c = req.result; if (!c) return ok(); list.push(meta(c.value)); c.continue(); };
      });
      items = list; sort();
    },
    async put(photo) {
      if (memory) blobs.set(photo.id, photo.blob); else await write((t) => t.put(photo));
      items = [...items.filter((p) => p.id !== photo.id), meta(photo)]; sort();
    },
    add: (blob, { owner, date, text = '' }) => api.put({ id: crypto.randomUUID(), owner, date, text, added: Date.now(), blob }),
    async blob(id) { return memory ? blobs.get(id) : (await wait((await table('readonly')).get(id)))?.blob; },
    async update(id, patch) {
      const p = items.find((x) => x.id === id);
      await api.put({ ...p, ...patch, blob: await api.blob(id) });
    },
    async remove(id) {
      if (memory) blobs.delete(id); else await write((t) => t.delete(id));
      items = items.filter((p) => p.id !== id);
      if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); }
    },
    async url(id) {
      if (!urls.has(id)) { const b = await api.blob(id); if (!b) return ''; if (!urls.has(id)) urls.set(id, URL.createObjectURL(b)); }
      return urls.get(id);
    },
    async clear() {
      if (memory) blobs.clear(); else await write((t) => t.clear());
      urls.forEach((u) => URL.revokeObjectURL(u)); urls.clear(); items = [];
    },
    async export() {
      const out = [];
      for (const p of items) { const b = await api.blob(p.id); if (b) out.push({ ...p, jpeg: await toBase64(b) }); }
      return out;
    },
    /** Übernimmt Fotos aus einer Sicherung; vorhandene bleiben unverändert. */
    async import(list) {
      let n = 0;
      for (const p of Array.isArray(list) ? list : []) {
        if (typeof p?.id !== 'string' || !p.id || p.id.length > 80 || typeof p.jpeg !== 'string' || !p.jpeg.startsWith('/9j/') || !isIsoDate(p.date)) continue;
        if (items.some((x) => x.id === p.id)) continue;
        await api.put({ id: p.id, owner: String(p.owner ?? '').slice(0, 80), date: p.date, text: String(p.text ?? '').slice(0, 300),
          added: Number(p.added) || 0, blob: fromBase64(p.jpeg) });
        n++;
      }
      return n;
    },
  };
  return api;
}
