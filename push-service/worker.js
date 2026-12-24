// Verschickt die Mitteilungen von AquaCalc zur richtigen Zeit. Die Texte verschlüsseln die Geräte im Voraus
// (docs/js/webpush.js); der Dienst kennt nur Empfangsadresse, Sendezeiten und Verschlüsseltes.
// Zugang hat, wer die Kennung des Raums kennt: 64 zufällige Zeichen, die sich nirgends auflisten lassen.
const MAX_DEVICES = 12;
const MAX_PLAN = 60;
const MAX_BODY = 350000;
const DAY = 864e5;
const PER_RUN = 40; // der kostenlose Tarif erlaubt 50 Aufrufe nach außen je Durchgang
const RETRY = 15 * 6e4;
// Nur echte Mitteilungsdienste, sonst ließe sich der Dienst für beliebige Aufrufe missbrauchen
const SERVICES = /^https:\/\/([\w-]+\.push\.apple\.com|fcm\.googleapis\.com|[\w.-]+\.push\.services\.mozilla\.com|[\w.-]+\.notify\.windows\.com)\/[\x21-\x7e]+$/;

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS config (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
  // plan: [[Zeitpunkt, Mitteilung], …] nach Zeit; next: wann der Dienst wieder dran ist; last: zuletzt verschickter Zeitpunkt
  `CREATE TABLE IF NOT EXISTS devices (room TEXT NOT NULL, id TEXT NOT NULL, endpoint TEXT NOT NULL, box TEXT NOT NULL, tag TEXT NOT NULL,
    plan TEXT NOT NULL, next INTEGER, last INTEGER NOT NULL, tested INTEGER NOT NULL DEFAULT 0, seen INTEGER NOT NULL, PRIMARY KEY (room, id))`,
  'CREATE INDEX IF NOT EXISTS due ON devices (next)',
];
const ready = new WeakMap();
function prepare(db) {
  if (!ready.has(db)) ready.set(db, db.batch(SCHEMA.map((s) => db.prepare(s))).catch((e) => { ready.delete(db); throw e; }));
  return ready.get(db);
}

const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
const text = (s) => new TextEncoder().encode(s);

// --- Ausweis gegenüber den Mitteilungsdiensten (VAPID, RFC 8292) ---
const ALG = { name: 'ECDSA', namedCurve: 'P-256' };
/** Das Schlüsselpaar entsteht beim ersten Aufruf und bleibt in der Datenbank. */
async function keys(db) {
  const read = () => db.prepare("SELECT v FROM config WHERE k = 'vapid'").first('v');
  let v = await read();
  if (!v) {
    const pair = await crypto.subtle.generateKey(ALG, true, ['sign', 'verify']);
    const fresh = { pub: b64(await crypto.subtle.exportKey('raw', pair.publicKey)), jwk: await crypto.subtle.exportKey('jwk', pair.privateKey) };
    await db.prepare("INSERT OR IGNORE INTO config VALUES ('vapid', ?)").bind(JSON.stringify(fresh)).run();
    v = await read(); // ein gleichzeitiger Aufruf kann schneller gewesen sein
  }
  return JSON.parse(v);
}
/** Apple will den Ausweis höchstens stündlich erneuert haben, deshalb liegt er in der Datenbank. */
async function passport(env, aud, now) {
  const kept = JSON.parse(await env.DB.prepare('SELECT v FROM config WHERE k = ?').bind(`jwt ${aud}`).first('v') ?? 'null');
  if (kept?.exp > now + 36e5) return kept.header;
  const { pub, jwk } = await keys(env.DB);
  const exp = now + DAY / 2;
  const head = [{ typ: 'JWT', alg: 'ES256' }, { aud, exp: Math.floor(exp / 1000), sub: env.CONTACT }].map((x) => b64(text(JSON.stringify(x)))).join('.');
  const key = await crypto.subtle.importKey('jwk', jwk, ALG, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text(head));
  const header = `vapid t=${head}.${b64(sig)}, k=${pub}`;
  await env.DB.prepare('INSERT OR REPLACE INTO config VALUES (?, ?)').bind(`jwt ${aud}`, JSON.stringify({ exp, header })).run();
  return header;
}

/** HTTP-Status des Mitteilungsdienstes, 0 ohne Antwort. */
async function push(endpoint, body, authorization) {
  try {
    const res = await fetch(endpoint, {
      method: 'POST', body: unb64(body), signal: AbortSignal.timeout(10000), redirect: 'manual',
      headers: { TTL: '43200', Urgency: 'high', 'Content-Type': 'application/octet-stream', 'Content-Encoding': 'aes128gcm', Authorization: authorization },
    });
    if (res.status >= 300) console.log(res.status, (await res.text()).slice(0, 200)); else await res.body?.cancel();
    return res.status;
  } catch (e) { console.log(String(e)); return 0; }
}
const GONE = [404, 410];

// --- Zeitplan ---
export async function deliver(env, now = Date.now()) {
  const db = env.DB;
  await prepare(db);
  // Vormerken und lesen in einem Zug: Ein zweiter Durchgang fasst sie nicht an, und was scheitert, kommt nach 15 Minuten wieder dran.
  const { results } = await db.prepare(`UPDATE devices SET next = ?1 WHERE rowid IN (SELECT rowid FROM devices WHERE next <= ?2 ORDER BY next LIMIT ${PER_RUN})
    RETURNING room, id, endpoint, json_extract(plan, '$[0][0]') AS at, json_extract(plan, '$[0][1]') AS body`).bind(now + RETRY, now).all();
  if (!results.length) return;
  const late = (r) => r.at < now - DAY / 2;
  const auth = {};
  for (const aud of new Set(results.filter((r) => !late(r)).map((r) => new URL(r.endpoint).origin))) auth[aud] = await passport(env, aud, now);
  const done = await Promise.all(results.map(async (r) => {
    const status = late(r) ? 200 : await push(r.endpoint, r.body, auth[new URL(r.endpoint).origin]);
    if (GONE.includes(status)) return db.prepare('DELETE FROM devices WHERE room = ? AND id = ? AND endpoint = ?').bind(r.room, r.id, r.endpoint);
    if (!status || status === 429 || status >= 500) return null;
    return db.prepare(`UPDATE devices SET last = ?1, next = json_extract(plan, '$[1][0]'), plan = json_remove(plan, '$[0]')
      WHERE room = ?2 AND id = ?3 AND json_extract(plan, '$[0][0]') = ?1`).bind(r.at, r.room, r.id);
  }));
  const jobs = done.filter(Boolean);
  if (jobs.length) await db.batch(jobs);
}

/** Geräte, die sich 13 Monate nicht gemeldet haben */
export const tidy = async (env, now = Date.now()) => {
  await prepare(env.DB);
  await env.DB.prepare('DELETE FROM devices WHERE seen < ?').bind(now - 400 * DAY).run();
};

// --- Schnittstelle für die App ---
class Refusal extends Error { constructor(status) { super(String(status)); this.status = status; } }
const need = (ok, status = 400) => { if (!ok) throw new Refusal(status); };
const isText = (s, max) => typeof s === 'string' && s.length > 0 && s.length <= max;
const isBody = (s) => isText(s, 5400) && /^[\w-]+$/.test(s);

async function handle(req, env, now) {
  const db = env.DB;
  const { pathname } = new URL(req.url);
  await prepare(db);
  if (pathname === '/v1/key' && req.method === 'GET') return { key: (await keys(db)).pub };
  const [, room, id, test] = pathname.match(/^\/v1\/([0-9a-f]{64})(?:\/([0-9a-f-]{36})(\/test)?)?$/) ?? [];
  need(room, 404);

  if (!id) {
    need(req.method === 'GET', 405);
    return { devices: (await db.prepare('SELECT id, box, tag FROM devices WHERE room = ?').bind(room).all()).results };
  }
  if (req.method === 'DELETE' && !test) {
    await db.prepare('DELETE FROM devices WHERE room = ? AND id = ?').bind(room, id).run();
    return {};
  }
  need(req.method === (test ? 'POST' : 'PUT'), 405);
  const raw = await req.text();
  need(raw.length <= MAX_BODY, 413);
  let d;
  try { d = JSON.parse(raw); } catch { throw new Refusal(400); }
  need(d && typeof d === 'object');
  const old = await db.prepare('SELECT endpoint, last, tested FROM devices WHERE room = ? AND id = ?').bind(room, id).first();

  if (test) {
    need(old, 404);
    need(isBody(d.body));
    need(old.tested < now - 5000, 429);
    await db.prepare('UPDATE devices SET tested = ? WHERE room = ? AND id = ?').bind(now, room, id).run();
    const status = await push(old.endpoint, d.body, await passport(env, new URL(old.endpoint).origin, now));
    need(status >= 200 && status < 300, 502);
    return {};
  }

  need(isText(d.tag, 64) && Array.isArray(d.plan) && d.plan.length <= MAX_PLAN);
  need(d.plan.every((m, i) => Array.isArray(m) && m.length === 2 && Number.isSafeInteger(m[0]) && m[0] < now + 500 * DAY && (!i || m[0] > d.plan[i - 1][0]) && isBody(m[1])));
  // Wer sich gerade erst anmeldet, bekommt nichts Vergangenes nachgereicht; sonst zählt, was schon verschickt ist
  const last = old?.last ?? now;
  const plan = d.plan.filter((m) => m[0] > last);
  const next = plan[0]?.[0] ?? null;
  if (d.endpoint === undefined) {
    // Ein anderes Gerät desselben Profils bringt den Plan auf den neuen Stand
    need(old, 404);
    await db.prepare('UPDATE devices SET tag = ?, plan = ?, next = ? WHERE room = ? AND id = ?').bind(d.tag, JSON.stringify(plan), next, room, id).run();
    return {};
  }
  need(isText(d.endpoint, 1000) && SERVICES.test(d.endpoint) && isText(d.box, 4000));
  if (!old) need(await db.prepare('SELECT count(*) AS n FROM devices WHERE room = ?').bind(room).first('n') < MAX_DEVICES, 409);
  await db.prepare(`INSERT INTO devices (room, id, endpoint, box, tag, plan, next, last, seen) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
    ON CONFLICT (room, id) DO UPDATE SET endpoint = ?3, box = ?4, tag = ?5, plan = ?6, next = ?7, seen = ?9`)
    .bind(room, id, d.endpoint, d.box, d.tag, JSON.stringify(plan), next, last, now).run();
  return {};
}

export default {
  async fetch(req, env) {
    const headers = { 'Access-Control-Allow-Origin': env.ORIGIN, 'Cache-Control': 'no-store', Vary: 'Origin' };
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { ...headers, 'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' } });
    }
    try { return Response.json(await handle(req, env, Date.now()), { headers }); } catch (e) {
      if (!(e instanceof Refusal)) console.log(String(e));
      return Response.json({ error: e.status ?? 500 }, { status: e.status ?? 500, headers });
    }
  },
  async scheduled(event, env) {
    await deliver(env);
    const at = new Date(event.scheduledTime);
    if (at.getUTCHours() === 3 && at.getUTCMinutes() === 17) await tidy(env);
  },
};
