// Nachbau der benutzten Teile von Firestore, Firebase Authentication und Google Drive für die Tests.
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
const fail = (status, code) => reply({ error: { status: code, message: code } }, status);

export function fakeFirebase() {
  const docs = new Map(); // Pfad → { fields, updateTime }
  const users = new Map(); // E-Mail → { password, localId, confirmed }
  let clock = 0;
  const stamp = () => new Date(1e12 + ++clock).toISOString();
  const holds = (path, c = {}) => {
    const d = docs.get(path);
    return c.exists === undefined ? !c.updateTime || d?.updateTime === c.updateTime : c.exists === !!d;
  };
  const byToken = (t) => [...users.values()].find((u) => t === `id-${u.localId}` || t === `refresh-${u.localId}`);

  async function firestore(url, { method = 'GET', body, headers = {} } = {}) {
    const path = url.pathname.replace('/v1/', '');
    const data = body && JSON.parse(body);
    if (path.endsWith(':commit')) {
      if (!data.writes.every((w) => holds(w.delete ?? w.update.name, w.currentDocument))) return fail(400, 'FAILED_PRECONDITION');
      return reply({ writeResults: data.writes.map((w) => {
        if (w.delete) { docs.delete(w.delete); return {}; }
        const doc = { fields: w.update.fields, updateTime: stamp() };
        docs.set(w.update.name, doc);
        return { updateTime: doc.updateTime };
      }) });
    }
    if (path.includes('/profiles/') && headers.Authorization !== `Bearer id-${path.split('/').at(-1)}`) return fail(403, 'PERMISSION_DENIED');
    if (path.includes('/vaults/')) return reply({ documents: [...docs].filter(([k]) => k.startsWith(path + '/')).map(([name, d]) => ({ name, ...d })) });
    if (method === 'DELETE') { docs.delete(path); return reply({}); }
    if (method === 'PATCH') {
      if (docs.has(path)) return fail(409, 'ALREADY_EXISTS');
      docs.set(path, { fields: data.fields, updateTime: stamp() });
    }
    return docs.has(path) ? reply({ name: path, ...docs.get(path) }) : fail(404, 'NOT_FOUND');
  }
  async function auth(url, { body }) {
    const d = JSON.parse(body);
    const bad = (message) => reply({ error: { message } }, 400);
    const tokens = (u) => reply({ localId: u.localId, idToken: `id-${u.localId}`, refreshToken: `refresh-${u.localId}` });
    const method = url.pathname.split(':')[1];
    if (method === 'signUp') {
      if (users.has(d.email)) return bad('EMAIL_EXISTS');
      if (d.password.length < 6) return bad('WEAK_PASSWORD : Password should be at least 6 characters');
      users.set(d.email, { password: d.password, localId: `u${users.size + 1}`, confirmed: false });
      return tokens(users.get(d.email));
    }
    if (method === 'signInWithPassword') { const u = users.get(d.email); return u?.password === d.password ? tokens(u) : bad('INVALID_LOGIN_CREDENTIALS'); }
    if (method === 'sendOobCode') return reply({});
    const u = byToken(d.idToken ?? d.refresh_token);
    if (!u) return bad('TOKEN_EXPIRED');
    if (method === 'lookup') return reply({ users: [{ emailVerified: u.confirmed }] });
    if (method === 'delete') { for (const [k, v] of users) if (v === u) users.delete(k); return reply({}); }
    return reply({ id_token: `id-${u.localId}`, user_id: u.localId });
  }
  return { docs, users, offline: false,
    async fetch(raw, opt) {
      if (this.offline) throw new TypeError('offline');
      const url = new URL(raw);
      return url.host === 'firestore.googleapis.com' ? firestore(url, opt) : auth(url, opt ?? {});
    } };
}

export function fakeDrive(mail = 'riff@example.org') {
  const files = new Map();
  let n = 0;
  return { files, calls: [], full: false,
    async fetch(raw, { method = 'GET', body, headers = {} } = {}) {
      const url = new URL(raw);
      this.calls.push(`${method} ${url.pathname}`);
      if (headers.Authorization !== 'Bearer gut') return reply({ error: { errors: [{ reason: 'authError' }] } }, 401);
      if (url.pathname.endsWith('/about')) return reply({ user: { emailAddress: mail } });
      if (url.pathname.startsWith('/upload/')) {
        if (this.full) return reply({ error: { errors: [{ reason: 'storageQuotaExceeded' }] } }, 403);
        const bytes = Buffer.from(await body.arrayBuffer());
        const parts = bytes.toString('latin1').split(`--${headers['Content-Type'].split('boundary=')[1]}`);
        const content = (p) => Buffer.from(p.slice(p.indexOf('\r\n\r\n') + 4, -2), 'latin1');
        const id = `f${++n}`;
        files.set(id, { id, trashed: false, ...JSON.parse(content(parts[1]).toString('utf8')), content: content(parts[2]) });
        return reply({ id });
      }
      const id = url.pathname.split('/files/')[1];
      if (!id && method === 'POST') { files.set(`f${++n}`, { id: `f${n}`, trashed: false, ...JSON.parse(body) }); return reply({ id: `f${n}` }); }
      if (!id) return reply({ files: [...files.values()].map(({ content, ...f }) => f) });
      if (!files.has(id)) return reply({}, 404);
      if (method === 'PATCH') { Object.assign(files.get(id), JSON.parse(body)); return reply({ id }); }
      return new Response(files.get(id).content);
    } };
}
