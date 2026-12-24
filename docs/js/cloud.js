// Sicherung und Abgleich aller Aquarien über ein Profil. Der lokale Speicher bleibt führend; in Firestore
// liegt je Aquarium ein verschlüsselter Datensatz. Läuft über die REST-Schnittstelle: Sie lehnt ein Schreiben
// ab, wenn ein anderes Gerät inzwischen etwas gesichert hat, und braucht kein SDK.
import { fromB64, isSecret, openBox, toB64 } from './crypt.js';

const KEY = 'aquacalc.konto';
const MAX_BYTES = 690000; // knapp unter der Grenze in firestore.rules
const UID = /^[0-9a-f-]{8,40}$/;

/** `code`: `offline`, `conflict`, `denied`, `missing`, `error` oder eine Meldung der Anmeldung. */
export class CloudError extends Error { constructor(code, detail = code) { super(detail); this.code = code; } }

// --- Firestore --------------------------------------------------------
/** config.emulator: Port des Firestore-Emulators, nur für Tests. */
export function createServer({ projectId, apiKey, emulator }, fetchFn = (...a) => fetch(...a)) {
  const root = `projects/${projectId}/databases/(default)/documents`;
  const host = `${emulator ? `http://localhost:${emulator}` : 'https://firestore.googleapis.com'}/v1/`;

  async function rest(path, { method = 'GET', body, token } = {}) {
    let res;
    try {
      res = await fetchFn(`${host}${path}${path.includes('?') ? '&' : '?'}key=${apiKey}`, {
        method, cache: 'no-store', signal: AbortSignal.timeout(20000),
        headers: { ...(body && { 'Content-Type': 'application/json' }), ...(token && { Authorization: `Bearer ${token}` }) },
        body: body && JSON.stringify(body),
      });
      if (res.ok) return await res.json();
    } catch (e) { throw new CloudError('offline', String(e)); }
    const { error } = await res.json().catch(() => ({}));
    const code = { NOT_FOUND: 'missing', FAILED_PRECONDITION: 'conflict', ABORTED: 'conflict', ALREADY_EXISTS: 'conflict', PERMISSION_DENIED: 'denied' }[error?.status] ?? 'error';
    throw new CloudError(code, `${res.status} ${error?.message ?? ''}`);
  }
  const commit = (writes) => rest(`${root}:commit`, { method: 'POST', body: { writes } });

  async function open(secret) {
    const box = await openBox(secret);
    const dir = `${root}/vaults/${box.room}/tanks`;
    return {
      async list() {
        const docs = [];
        let next = '';
        do {
          const page = await rest(`${dir}?pageSize=100${next && `&pageToken=${encodeURIComponent(next)}`}`);
          docs.push(...(page.documents ?? []));
          next = page.nextPageToken ?? '';
        } while (next);
        return docs.map((d) => ({ name: d.name.split('/').at(-1), path: d.name, time: d.updateTime, bytes: d.fields?.d?.bytesValue ?? '' }));
      },
      read: ({ name, bytes }) => box.unseal(name, fromB64(bytes)),
      seal: box.seal,
      write: (name, bytes, currentDocument) => ({
        update: { name: `${dir}/${name}`, fields: { u: { integerValue: String(Date.now()) }, d: { bytesValue: toB64(bytes) } } }, currentDocument,
      }),
    };
  }

  return {
    rest, commit, open,
    docPath: (path) => `${root}/${path}`,
    /** Legt eine leere Sicherung an. Gibt es sie schon, bleibt sie, wie sie ist. */
    async create(secret) {
      const vault = await open(secret);
      try { await commit([vault.write('meta', await vault.seal('meta', { v: 1 }), { exists: false })]); } catch (e) { if (e.code !== 'conflict') throw e; }
    },
    /** Löscht die Sicherung in einem Zug und samt Inhalt. */
    async destroy(secret) {
      const docs = await (await open(secret)).list();
      if (docs.length) await commit(docs.map((d) => ({ delete: d.path })));
    },
  };
}

// --- Vergleichen ------------------------------------------------------
const hash = (s) => { // cyrb53: erkennt Änderungen, schützt nichts
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
};
/** Jede Änderung setzt updatedAt neu, deshalb genügen Kennungen und Zeitstempel. */
export const fingerprint = ({ settings, entries }) =>
  hash(`${settings.updatedAt}|${entries.map((e) => `${e.id} ${e.updatedAt}`).sort().join('|')}`);

/** Kennt das Gerät etwas Neueres als die Sicherung? */
export function hasNews(local, remote) {
  if (local.settings.updatedAt > (remote.settings?.updatedAt ?? 0)) return true;
  const there = new Map(remote.entries.map((e) => [e?.id, e?.updatedAt]));
  return local.entries.some((e) => !there.has(e.id) || e.updatedAt > there.get(e.id));
}

const RANDOM_ID = /[0-9a-f]{8}(-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?$/;
/** Dasselbe Aquarium auf zwei Geräten, etwa schon über ein Google Sheet gekoppelt? Werte tragen den Tag
    als Kennung, deshalb zählen dort nur Einträge mit gleichem Wert und gleicher Uhrzeit der Eingabe. */
export function sameTank(a, b) {
  const known = new Map(b.map((e) => [e?.id, e]));
  return a.some((e) => known.has(e.id) && ((!/\d{4}-\d\d-\d\d$/.test(e.id) && RANDOM_ID.test(e.id)) || (e.updatedAt > 1e12 && e.updatedAt === known.get(e.id).updatedAt && e.value === known.get(e.id).value)));
}

// --- Abgleich ---------------------------------------------------------
/**
 * hooks: changed() nach übernommenen Daten, removed(id) nach einem anderswo gelöschten Aquarium,
 * status() nach jedem Durchgang, closed() wenn das Profil anderswo gelöscht wurde.
 * Der Stand: { wait: {mail, refresh} | null, vault: {secret, mail, at, base: {uid: {h, t}}, gone: [uid]} | null }
 */
export function createCloud({ server, tanks, storage = globalThis.localStorage, hooks }) {
  const state = load();
  let problem = ''; // '', 'offline', 'denied', 'big' oder 'error'
  let fresh = false; // Stand der anderen Geräte seit dem Start der App geholt?

  function load() {
    try {
      const d = JSON.parse(storage?.getItem(KEY));
      const v = d.vault;
      return {
        wait: typeof d.wait?.mail === 'string' ? { mail: d.wait.mail, refresh: String(d.wait.refresh ?? '') } : null,
        vault: isSecret(v?.secret) ? { secret: v.secret, mail: String(v.mail ?? ''), at: Number(v.at) || 0, base: v.base ?? {}, gone: Array.isArray(v.gone) ? v.gone : [] } : null,
      };
    } catch { return { wait: null, vault: null }; }
  }
  const save = () => {
    try {
      if (state.wait || state.vault) storage?.setItem(KEY, JSON.stringify(state)); else storage?.removeItem(KEY);
    } catch (e) { console.warn(e); } // voller Speicher: beim nächsten Start noch einmal anmelden
  };

  const isEmpty = (p) => !p.entries.length && !p.settings.updatedAt;
  /** Alle Aquarien mit Inhalt; ein unberührtes wird nicht gesichert. */
  const locals = () => new Map(tanks.list.map((t) => [t.uid, { id: t.id, uid: t.uid, data: t.store.payload() }]).filter(([, t]) => !isEmpty(t.data)));
  const pending = () => {
    const v = state.vault;
    if (!v) return [];
    return [...new Set([...[...locals()].filter(([uid, t]) => v.base[uid]?.h !== fingerprint(t.data)).map(([uid]) => uid), ...v.gone])];
  };

  /** Zu welchem Aquarium hier gehört ein gesichertes? Kennung oder null für ein neues. */
  function targetOf(uid, data, taken) {
    const known = tanks.list.find((t) => t.uid === uid);
    if (known) return known.id;
    const free = tanks.list.filter((t) => !taken.has(t.uid));
    const same = free.find((t) => sameTank(t.store.payload().entries, data.entries));
    if (same) return same.id;
    return tanks.list.length === 1 && free.length && isEmpty(free[0].store.payload()) && !free[0].store.sync?.url ? free[0].id : null;
  }

  async function round(secret, full) {
    const current = () => state.vault?.secret === secret;
    const vault = await server.open(secret);
    const times = new Map(); // Aquarium → Zeitstempel des Datensatzes auf dem Server
    let uids = pending();
    if (full) {
      const docs = await vault.list();
      if (!current()) return;
      if (!docs.some((d) => d.name === 'meta')) { state.vault = null; save(); hooks.closed(); return; }
      const remote = new Map();
      for (const d of docs) {
        const uid = d.name.slice(2);
        if (d.name === 'meta' || !UID.test(uid)) continue;
        times.set(uid, d.time);
        // Unlesbares nicht überschreiben, es könnte von einer neueren Fassung stammen.
        try {
          const r = await vault.read(d);
          remote.set(uid, r.gone === true || Array.isArray(r.entries) ? r : null);
        } catch (e) { console.warn(d.name, e); remote.set(uid, null); }
      }
      if (!current()) return;
      // Ab hier ohne Unterbrechung, damit keine Eingabe dazwischenkommt.
      const v = state.vault;
      const taken = new Set(remote.keys());
      let changed = false;
      uids = [];
      for (const [uid, r] of remote) {
        if (!r) continue;
        const local = locals().get(uid);
        if (v.gone.includes(uid) && !tanks.list.some((t) => t.uid === uid)) {
          if (r.gone) { v.gone = v.gone.filter((x) => x !== uid); delete v.base[uid]; } else uids.push(uid);
          continue;
        }
        if (r.gone) {
          // Anderswo gelöscht: hier auch, außer es kam seitdem etwas dazu.
          if (local && v.base[uid]?.h === fingerprint(local.data)) { hooks.removed(local.id); changed = true; } else if (local) { uids.push(uid); continue; }
          delete v.base[uid];
          continue;
        }
        const before = local && fingerprint(local.data);
        tanks.receive(uid, r, targetOf(uid, r, taken));
        const now = locals().get(uid);
        if (!now) continue;
        if (fingerprint(now.data) !== before) changed = true;
        if (hasNews(now.data, r)) uids.push(uid); else v.base[uid] = { h: fingerprint(now.data), t: times.get(uid) };
      }
      for (const uid of locals().keys()) if (!remote.has(uid)) uids.push(uid);
      v.gone = v.gone.filter((uid) => remote.has(uid));
      save();
      if (changed) hooks.changed();
      fresh = true;
    }
    let big = false;
    while (uids.length) {
      const jobs = [];
      for (const uid of uids.splice(0, 8)) {
        const local = locals().get(uid);
        const h = local && fingerprint(local.data);
        const bytes = await vault.seal(`g-${uid}`, local ? local.data : { gone: true });
        if (bytes.length > MAX_BYTES) { big = true; continue; }
        const time = full ? times.get(uid) : state.vault?.base[uid]?.t;
        // Gelöscht, bevor es je gesichert war: Dort gibt es nichts zu löschen.
        if (!local && !time) { if (current()) state.vault.gone = state.vault.gone.filter((x) => x !== uid); continue; }
        jobs.push({ uid, h, write: vault.write(`g-${uid}`, bytes, time ? { updateTime: time } : { exists: false }) });
      }
      if (!jobs.length) continue;
      // `meta` muss noch da sein: So lebt eine anderswo gelöschte Sicherung nicht wieder auf.
      const meta = vault.write('meta', await vault.seal('meta', { v: 1 }), { exists: true });
      if (!current()) return;
      const { writeResults } = await server.commit([meta, ...jobs.map((j) => j.write)]);
      if (!current()) return;
      const v = state.vault;
      jobs.forEach(({ uid, h }, i) => {
        if (h) v.base[uid] = { h, t: writeResults[i + 1].updateTime };
        else { delete v.base[uid]; v.gone = v.gone.filter((x) => x !== uid); }
      });
      save();
    }
    if (!current()) return;
    if (!big) state.vault.at = Date.now();
    problem = big ? 'big' : '';
    save();
  }

  let running = null;
  let again = null; // höchstens ein Durchgang gleichzeitig
  /** Sichert Geändertes; mit `full` holt es vorher den Stand der anderen Geräte. */
  function sync(full = false) {
    if (!state.vault) return Promise.resolve();
    if (running) { again = { full: full || !!again?.full }; return running; }
    running = (async () => {
      let todo = { full };
      for (let tries = 0; todo && state.vault;) {
        again = null;
        const { secret } = state.vault;
        try {
          await round(secret, todo.full);
          todo = again;
        } catch (e) {
          if (state.vault?.secret !== secret) { todo = again; continue; }
          // Ein anderes Gerät war schneller, oder die Sicherung ist weg: alles neu holen.
          if (['conflict', 'missing'].includes(e.code) && tries++ < 4) { todo = { full: true }; continue; }
          console.warn(e);
          problem = ['offline', 'denied'].includes(e.code) ? e.code : 'error';
          todo = null;
        }
      }
    })().finally(() => { running = null; again = null; hooks.status(); });
    return running;
  }

  let timer;
  return {
    state, save, sync, pending,
    trouble: () => problem,
    get busy() { return !!running; },
    /** Ist hier alles bekannt, was die anderen Geräte gesichert haben? */
    get current() { return fresh && ['', 'big'].includes(problem); },
    /** Nach einer Eingabe: kurz sammeln, dann sichern. */
    soon() {
      if (!state.vault) return;
      clearTimeout(timer);
      timer = setTimeout(() => { if (pending().length) sync(); }, 1500);
    },
    /** Beim Verlassen der App nicht mehr warten. */
    flush() { clearTimeout(timer); if (state.vault && pending().length) sync(); },
    /** Vor dem Löschen eines Aquariums auf diesem Gerät: Die anderen Geräte sollen es erfahren. */
    forget(uid) { if (state.vault?.base[uid] && !state.vault.gone.includes(uid)) { state.vault.gone.push(uid); save(); } },
    /** Startet die Sicherung auf diesem Gerät und führt beide Seiten zusammen. */
    async start(secret, mail) {
      state.wait = null;
      if (state.vault?.secret === secret) state.vault.mail = mail; else { state.vault = { secret, mail, at: 0, base: {}, gone: [] }; fresh = false; }
      problem = '';
      save();
      await sync(true);
    },
    stop() { clearTimeout(timer); state.vault = null; state.wait = null; problem = ''; save(); },
  };
}
