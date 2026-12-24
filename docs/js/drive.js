// Fotos im eigenen Google Drive, ohne Skript und ohne Server dazwischen. Die Berechtigung drive.file reicht nur
// für Dateien, die AquaCalc selbst angelegt hat. Google gibt Apps ohne Server nur einen Zugang für etwa eine
// Stunde; danach holt ein Tipp einen neuen. Die Angaben zu jedem Foto stehen in der Beschreibung der Datei.
import { newSecret } from './crypt.js';

const KEY = 'aquacalc.drive';
const STATE = 'aquacalc.drive.state';
const API = 'https://www.googleapis.com/';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER = 'AquaCalc Fotos';

/** `code`: `expired`, `full`, `gone`, `denied` oder `offline`. */
export class DriveError extends Error { constructor(code, detail = code) { super(detail); this.code = code; } }

const describe = (p, tank) => JSON.stringify({ tank, owner: p.owner, date: p.date, text: p.text, added: p.added, updatedAt: p.updatedAt, ...(p.deleted && { deleted: true }) });
function toPhoto(f) {
  const id = f.appProperties?.photo;
  if (!id) return null;
  let d = {};
  try { d = JSON.parse(f.description) ?? {}; } catch { /* in Google Drive verändert: gilt als älter als der Stand hier */ }
  return { ...d, updatedAt: Number(d.updatedAt) || 0, id, ref: f.id, deleted: d.deleted === true, file: !f.trashed && d.deleted !== true };
}

export function createDrive({ clientId, storage = globalThis.localStorage, fetchFn = (...a) => fetch(...a), now = Date.now }) {
  let data = null; // { token, until, mail, done: {Foto: updatedAt} }
  try {
    const d = JSON.parse(storage?.getItem(KEY));
    if (d) data = { token: String(d.token ?? ''), until: Number(d.until) || 0, mail: String(d.mail ?? ''), done: d.done ?? {} };
  } catch { /* unlesbar: neu verbinden */ }
  const save = () => {
    try { if (data) storage?.setItem(KEY, JSON.stringify(data)); else storage?.removeItem(KEY); } catch (e) { console.warn(e); }
  };

  async function request(path, { method = 'GET', body, headers } = {}) {
    if (!api.ready) throw new DriveError('expired');
    let res;
    try {
      res = await fetchFn(API + path, { method, body, headers: { Authorization: `Bearer ${data.token}`, ...headers }, signal: AbortSignal.timeout(120000) });
    } catch (e) { throw new DriveError('offline', String(e)); }
    if (res.ok) return res;
    const reason = (await res.json().catch(() => ({}))).error?.errors?.[0]?.reason ?? '';
    if (res.status === 401) { if (data) { data.token = ''; save(); } throw new DriveError('expired'); }
    if (res.status === 404) throw new DriveError('gone');
    if (reason === 'storageQuotaExceeded') throw new DriveError('full');
    if (res.status === 403 && !/rateLimit/i.test(reason)) throw new DriveError('denied', reason);
    throw new DriveError('offline', `${res.status} ${reason}`);
  }
  const json = async (path, opt) => (await request(path, opt)).json();
  const patch = (ref, body) => json(`drive/v3/files/${encodeURIComponent(ref)}?fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  /** Alle von AquaCalc angelegten Dateien, auch die im Papierkorb. */
  async function list() {
    const files = [];
    let next = '';
    do {
      const page = await json(`drive/v3/files?${new URLSearchParams({ q: "appProperties has { key='app' and value='aquacalc' }", pageSize: '1000', spaces: 'drive',
        fields: 'nextPageToken,files(id,description,trashed,appProperties)', ...(next && { pageToken: next }) })}`);
      files.push(...(page.files ?? []));
      next = page.nextPageToken ?? '';
    } while (next);
    return files;
  }
  async function upload(photo, blob, tank, folder) {
    const line = `aquacalc${newSecret()}`;
    const meta = { name: `${photo.date} ${photo.id}.jpg`, parents: [folder], description: describe(photo, tank), appProperties: { app: 'aquacalc', photo: photo.id } };
    const body = new Blob([`--${line}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${line}\r\nContent-Type: image/jpeg\r\n\r\n`, blob, `\r\n--${line}--`]);
    await json('upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${line}` }, body });
  }
  async function download(ref) {
    const res = await request(`drive/v3/files/${encodeURIComponent(ref)}?alt=media`);
    let bytes;
    try { bytes = new Uint8Array(await res.arrayBuffer()); } catch (e) { throw new DriveError('offline', String(e)); }
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new DriveError('gone'); // kein JPEG
    return new Blob([bytes], { type: 'image/jpeg' });
  }

  const api = {
    get connected() { return !!data; },
    /** Darf die App gerade zugreifen, ohne bei Google nachzufragen? */
    get ready() { return !!data?.token && data.until > now(); },
    get mail() { return data?.mail ?? ''; },
    /** Zahl der Fotos und Löschungen, die noch nicht im Google Drive sind */
    pending: (items) => (data ? items.filter((p) => (p.deleted ? data.done[p.id] !== undefined : true) && data.done[p.id] !== p.updatedAt).length : 0),

    /** Adresse der Anmeldung bei Google. Danach kommt man mit dem Zugang hinter dem # zurück. */
    loginUrl(redirect) {
      const state = newSecret();
      storage.setItem(STATE, state);
      return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: clientId, redirect_uri: redirect, response_type: 'token', scope: SCOPE, state, ...(data?.mail && { login_hint: data.mail }) })}`;
    },
    /** Liest die Rückkehr von Google aus der Adresse: '' (keine), 'ok', 'cancelled', 'scope' oder 'invalid'. */
    finish(hash) {
      const p = new URLSearchParams(hash.replace(/^#/, ''));
      if (!p.has('state') || !(p.has('access_token') || p.has('error'))) return '';
      const mine = storage.getItem(STATE);
      storage.removeItem(STATE);
      if (!mine || p.get('state') !== mine) return 'invalid';
      if (p.has('error')) return 'cancelled';
      if (!(p.get('scope') ?? '').split(' ').includes(SCOPE)) return 'scope';
      data = { mail: '', done: {}, ...data, token: p.get('access_token'), until: now() + (Number(p.get('expires_in')) || 3600) * 1000 - 60000 };
      save();
      return 'ok';
    },
    /** Trennt nur dieses Gerät. Die Dateien bleiben im Google Drive. */
    disconnect() { data = null; save(); },

    /**
     * Gleicht die Fotos aller Aquarien ab. tanks: [{id, uid}]. retag: Die uid hier gilt für alle Geräte
     * (Profil), Dateien mit einer früheren bekommen sie neu.
     */
    async sync({ tanks, photos, retag = false, onProgress = () => {} }) {
      const session = data;
      const alive = () => data === session;
      // Die Adresse dient nur der Anzeige und erspart beim nächsten Mal die Kontoauswahl
      const { user } = await json('drive/v3/about?fields=user(emailAddress)').catch((e) => { if (e.code === 'denied') return {}; throw e; });
      if (!alive()) return;
      if (data.mail && user?.emailAddress && data.mail !== user.emailAddress) data.done = {}; // anderes Google-Konto: alles neu übertragen
      data.mail = user?.emailAddress ?? data.mail;
      save();
      const files = await list();
      const remote = new Map();
      for (const f of files) {
        const p = toPhoto(f);
        const old = p && remote.get(p.id); // zwei Geräte können dasselbe Foto gleichzeitig hochladen
        if (p && (!old || p.updatedAt > old.updatedAt || (p.updatedAt === old.updatedAt && p.file && !old.file))) remote.set(p.id, p);
      }
      const mine = new Map(tanks.flatMap((t) => photos.payload(t.id).map((p) => [p.id, t.id])));
      const byUid = new Map(tanks.map((t) => [t.uid, t.id]));
      const jobs = [];
      let folder = files.find((f) => f.appProperties?.folder && !f.trashed)?.id;
      for (const t of tanks) {
        const theirs = [...remote.values()].filter((p) => (mine.get(p.id) ?? byUid.get(p.tank)) === t.id);
        await photos.merge(theirs, t.id);
        if (!alive()) return;
        for (const p of photos.payload(t.id)) {
          const r = remote.get(p.id);
          if (!r) {
            if (p.deleted) continue;
            jobs.push(async () => {
              const blob = await photos.blob(p.id);
              if (!blob) return;
              folder ??= (await json('drive/v3/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: FOLDER, mimeType: 'application/vnd.google-apps.folder', appProperties: { app: 'aquacalc', folder: '1' } }) })).id;
              await upload(p, blob, t.uid, folder);
              data.done[p.id] = p.updatedAt;
            });
          } else if (p.updatedAt > r.updatedAt || (retag && r.tank !== t.uid)) {
            jobs.push(async () => {
              await patch(r.ref, { description: describe(p, t.uid), ...(!!p.deleted !== r.deleted && { trashed: !!p.deleted }) });
              data.done[p.id] = p.updatedAt;
            });
          } else data.done[p.id] = p.updatedAt;
        }
        for (const id of photos.missing(theirs, t.id).down) {
          const r = remote.get(id);
          jobs.push(async () => { await photos.receive(r, await download(r.ref), t.id); data.done[id] = r.updatedAt; });
        }
      }
      let failed = 0;
      onProgress(jobs.length);
      for (let left = jobs.length; left; left--) {
        if (!alive()) return;
        // Einzeln nicht mehr vorhanden: mit den übrigen weitermachen
        try { await jobs[jobs.length - left](); } catch (e) { if (!(e.code === 'gone')) throw e; failed++; }
        if (!alive()) return;
        save();
        onProgress(left - 1);
      }
      save();
      return failed;
    },
  };
  return api;
}
