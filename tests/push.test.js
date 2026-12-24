import test from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createHmac, createPublicKey, randomBytes, randomUUID, verify } from 'node:crypto';
import worker, { deliver, tidy } from '../push-service/worker.js';
import { newSecret } from '../docs/js/crypt.js';
import { encryptor, forecast, instant, wrap } from '../docs/js/webpush.js';
import { fakeD1 } from './fake-d1.js';

const HOUR = 36e5;
const u = (s) => Buffer.from(s, 'base64url');
const b = (a) => Buffer.from(a).toString('base64url');
const hmac = (k, ...d) => createHmac('sha256', k).update(Buffer.concat(d.map((x) => Buffer.from(x)))).digest();
const BASE = 'https://example.org/docs/';

/** Gegenstelle nach RFC 8291, mit den Funktionen von Node */
function browser() {
  const ua = createECDH('prime256v1'); ua.generateKeys();
  const auth = randomBytes(16);
  return { p256dh: b(ua.getPublicKey()), auth: b(auth), open(body) {
    const as = body.subarray(21, 86);
    const prk = hmac(body.subarray(0, 16), hmac(hmac(auth, ua.computeSecret(as)), 'WebPush: info\0', ua.getPublicKey(), as, [1]));
    const d = createDecipheriv('aes-128-gcm', hmac(prk, 'Content-Encoding: aes128gcm\0', [1]).subarray(0, 16), hmac(prk, 'Content-Encoding: nonce\0', [1]).subarray(0, 12));
    d.setAuthTag(body.subarray(-16));
    const text = Buffer.concat([d.update(body.subarray(86, -16)), d.final()]);
    assert.equal(text.at(-1), 2);
    return JSON.parse(text.subarray(0, -1)).notification;
  } };
}
/** Der Dienst mit Datenbank; Mitteilungsdienste antworten mit `status`. */
function service() {
  const env = { DB: fakeD1(), ORIGIN: 'https://example.org', CONTACT: BASE };
  const s = { env, status: 201, sent: [], async api(path, method = 'GET', body) {
    const res = await worker.fetch(new Request(`https://push.example/v1/${path}`, { method, body: body && (typeof body === 'string' ? body : JSON.stringify(body)) }), env);
    return { status: res.status, ...await res.json() };
  } };
  return s;
}
/** fetch gilt für die Mitteilungsdienste, solange fn läuft */
async function online(s, fn) {
  const real = globalThis.fetch;
  globalThis.fetch = async (url, o) => {
    s.sent.push({ url, headers: o.headers, body: Buffer.from(o.body) });
    if (!s.status) throw new Error('keine Verbindung');
    return new Response(s.status === 201 ? null : 'x', { status: s.status });
  };
  const log = console.log; console.log = () => {};
  try { return await fn(); } finally { globalThis.fetch = real; console.log = log; }
}
const room = () => randomBytes(32).toString('hex');
const task = (date, text, uid = 'u1', name = 'Riff') => ({ uid, name, text, date });
const DEV = { hour: 9, tz: 'Europe/Vienna', lang: 'de' };

test('Verschlüsselung entspricht dem Beispiel aus RFC 8291', async () => {
  const pub = u('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
  const jwk = { kty: 'EC', crv: 'P-256', x: b(pub.subarray(1, 33)), y: b(pub.subarray(33)) };
  const load = (k, use) => crypto.subtle.importKey('jwk', k, { name: 'ECDH', namedCurve: 'P-256' }, true, use);
  const pair = { publicKey: await load(jwk, []), privateKey: await load({ ...jwk, d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' }, ['deriveBits']) };
  const seal = await encryptor({ p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, pair);
  assert.equal(await seal('When I grow up, I want to be a watermelon', u('DGv6ra1nlYgDCS1FRnbzlw')),
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('Uhrzeit am Ort, auch rund um die Zeitumstellung', () => {
  for (const [day, hour, tz, want] of [['2026-12-24', 9, 'Europe/Vienna', '2026-12-24T08:00:00Z'], ['2027-03-28', 9, 'Europe/Vienna', '2027-03-28T07:00:00Z'],
    ['2027-10-31', 6, 'Europe/Vienna', '2027-10-31T05:00:00Z'], ['2026-12-24', 6, 'Pacific/Auckland', '2026-12-23T17:00:00Z'], ['2026-07-01', 22, 'America/Los_Angeles', '2026-07-02T05:00:00Z']]) {
    assert.equal(new Date(instant(day, hour, tz)).toISOString().replace('.000', ''), want);
  }
});

test('Vorschau: täglich, solange etwas fällig ist, auch weit im Voraus', () => {
  const now = Date.parse('2026-12-24T10:00:00Z'); // 11 Uhr in Wien, heute ist vorbei
  assert.deepEqual(forecast([], DEV, BASE, now), []);
  const plan = forecast([task('2026-12-23', 'Filter'), task('2026-12-26', 'Wasserwechsel')], DEV, BASE, now);
  assert.equal(plan.length, 60);
  assert.deepEqual(plan.slice(0, 2), [
    [Date.parse('2026-12-25T08:00:00Z'), { title: 'Filter', body: 'Seit 2 Tagen fällig · Riff', navigate: `${BASE}?aquarium=u1` }],
    [Date.parse('2026-12-26T08:00:00Z'), { title: '2 Aufgaben fällig', body: 'Filter, Wasserwechsel · Riff', navigate: `${BASE}?aquarium=u1` }]]);
  const far = forecast([task('2027-06-20', 'Osmosefilter')], { ...DEV, lang: 'en' }, BASE, now);
  assert.deepEqual([new Date(far[0][0]).toISOString(), far[0][1].body], ['2027-06-20T07:00:00.000Z', 'Due today · Riff']);
  const two = forecast([task('2026-12-20', 'A'), task('2026-12-21', 'B', 'u2', '')], DEV, BASE, now);
  assert.equal(two[0][1].body, 'Riff: A · AquaCalc: B');
  // Reihenfolge der Aquarien ist je Gerät verschieden, der Plan nicht
  const same = [task('2026-12-20', 'A'), task('2026-12-20', 'A', 'u2', 'Nano')];
  assert.deepEqual(forecast(same, DEV, BASE, now), forecast([...same].reverse(), DEV, BASE, now));
});

test('Dienst: verschickt zur richtigen Zeit genau einmal, mit gültigem Ausweis', async () => {
  const s = service();
  const phone = browser();
  const [r, id, now] = [room(), randomUUID(), Date.now()];
  const seal = await encryptor(phone);
  const notes = [1, 25].map((h) => [now + h * HOUR, { title: `nach ${h} Stunden 💧`, body: 'x', navigate: BASE }]);
  const plan = await Promise.all(notes.map(async ([at, n]) => [at, await seal(wrap(n, 'de'))]));
  const endpoint = 'https://web.push.apple.com/abc';
  assert.equal((await s.api(`${r}/${id}`, 'PUT', { endpoint, box: 'x', tag: 't', plan: [[now - HOUR, plan[0][1]], ...plan] })).status, 200);
  assert.deepEqual((await s.api(r)).devices, [{ id, box: 'x', tag: 't' }]);
  const { key } = await s.api('key');

  await online(s, async () => {
    await deliver(s.env, now + 1000); // Vergangenes wird beim Anmelden nicht nachgereicht
    assert.equal(s.sent.length, 0);
    s.status = 503; await deliver(s.env, now + HOUR);
    s.status = 0; await deliver(s.env, now + HOUR + 1000); // noch nicht wieder dran
    assert.equal(s.sent.length, 1);
    s.status = 201;
    await Promise.all([deliver(s.env, now + HOUR + 16 * 6e4), deliver(s.env, now + HOUR + 16 * 6e4)]);
    await deliver(s.env, now + HOUR + 17 * 6e4);
  });
  assert.equal(s.sent.length, 2);
  assert.equal(phone.open(s.sent[1].body).title, 'nach 1 Stunden 💧');
  const [, token, k] = s.sent[1].headers.Authorization.match(/^vapid t=([\w.-]+), k=([\w-]+)$/);
  assert.equal(k, key);
  assert.equal(s.sent[0].headers.Authorization, s.sent[1].headers.Authorization);
  const [h, c, sig] = token.split('.');
  const raw = u(k);
  assert.ok(verify('sha256', `${h}.${c}`, { key: createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b(raw.subarray(1, 33)), y: b(raw.subarray(33)) } }), dsaEncoding: 'ieee-p1363' }, u(sig)));
  const claims = JSON.parse(u(c));
  assert.deepEqual([claims.aud, claims.sub], ['https://web.push.apple.com', BASE]);

  // Ein neuer Plan bringt schon Verschicktes nicht noch einmal
  await s.api(`${r}/${id}`, 'PUT', { tag: 't2', plan });
  await online(s, () => deliver(s.env, now + 2 * HOUR));
  assert.equal(s.sent.length, 2);
  // Nach langem Ausfall fällt Altes weg
  await online(s, () => deliver(s.env, now + 60 * HOUR));
  assert.deepEqual([s.sent.length, s.env.DB.rows()[0].next], [2, null]);
});

test('Dienst: abgemeldete und verstummte Geräte verschwinden', async () => {
  const s = service();
  const [r, a, c, now] = [room(), randomUUID(), randomUUID(), Date.now()];
  const put = (id) => s.api(`${r}/${id}`, 'PUT', { endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, box: 'x', tag: 't', plan: [[now + HOUR, 'abc']] });
  await put(a); await put(c);
  await s.api(`${r}/${a}`, 'DELETE');
  assert.deepEqual((await s.api(r)).devices.map((d) => d.id), [c]);
  s.status = 410;
  await online(s, () => deliver(s.env, now + HOUR));
  assert.equal(s.env.DB.rows().length, 0);
  await put(a);
  await tidy(s.env, now + 399 * 24 * HOUR); assert.equal(s.env.DB.rows().length, 1);
  await tidy(s.env, now + 401 * 24 * HOUR); assert.equal(s.env.DB.rows().length, 0);
});

test('Dienst: Unbrauchbares und Missbrauch werden abgelehnt', async () => {
  const s = service();
  const [r, id, now] = [room(), randomUUID(), Date.now()];
  const good = { endpoint: 'https://web.push.apple.com/abc', box: 'x', tag: 't', plan: [[now + HOUR, 'abc']] };
  const put = (patch, to = id) => s.api(`${r}/${to}`, 'PUT', typeof patch === 'string' ? patch : { ...good, ...patch }).then((x) => x.status);
  for (const endpoint of ['http://web.push.apple.com/a', 'https://example.com/a', 'https://web.push.apple.com.example.com/a', 'https://web.push.apple.com@example.com/a', 'https://fcm.googleapis.com']) assert.equal(await put({ endpoint }), 400, endpoint);
  for (const plan of [null, [[1]], [[now, 'a b']], [[now + 2, 'a'], [now + 1, 'a']], Array.from({ length: 61 }, (_, i) => [now + i, 'a'])]) assert.equal(await put({ plan }), 400);
  assert.equal(await put('{'), 400);
  assert.equal(await put('null'), 400);
  assert.equal(await put('x'.repeat(400000)), 413);
  assert.equal(await put({ endpoint: undefined }), 404);
  assert.equal((await s.api('abc')).status, 404);
  assert.equal((await s.api(`${r}/${id}/test`, 'POST', { body: 'abc' })).status, 404);
  for (let i = 0; i < 12; i++) assert.equal(await put({}, randomUUID()), 200);
  assert.equal(await put({}), 409);
  const [{ id: one }] = (await s.api(r)).devices;
  await online(s, async () => {
    assert.equal((await s.api(`${r}/${one}/test`, 'POST', { body: 'abc' })).status, 200);
    assert.equal((await s.api(`${r}/${one}/test`, 'POST', { body: 'abc' })).status, 429);
  });
  assert.equal(s.sent.length, 1);
});

// --- Das Gerät ----------------------------------------------------------
/** push.js mit eigenem Speicher und Browser, verbunden mit dem Dienst s */
let copies = 0;
async function device(s, deps) {
  const own = browser();
  const store = new Map();
  let sub = null;
  const d = { ...own, store, get sub() { return sub; } };
  const mod = await import(`../docs/js/push.js?${++copies}`);
  const endpoint = `https://web.push.apple.com/${randomUUID()}`;
  const pushManager = { getSubscription: async () => sub, subscribe: async ({ applicationServerKey: k }) => (sub = { endpoint, options: { applicationServerKey: k.buffer },
    getKey: (n) => new Uint8Array(u(n === 'auth' ? own.auth : own.p256dh)).buffer, unsubscribe: async () => { sub = null; } }) };
  const world = { localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    navigator: { userAgent: '', serviceWorker: { ready: Promise.resolve({ pushManager }), getRegistration: async () => ({ pushManager }) } },
    PushManager: class {}, Notification: { permission: 'granted', requestPermission: async () => 'granted' }, location: { href: `${BASE}?x#y` },
    fetch: async (url, o) => {
      if (d.offline) throw new Error('offline');
      if (/push\.apple/.test(url)) { s.sent.push({ url, body: Buffer.from(o.body) }); return new Response(null, { status: 201 }); }
      return worker.fetch(new Request(url, { method: o.method, body: o.body }), s.env);
    } };
  // Die Module greifen auf globale Namen zu, deshalb läuft immer nur ein Gerät gleichzeitig
  d.run = async (name, ...args) => {
    for (const [k, v] of Object.entries(world)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
    mod.setup({ tasks: () => [], secret: () => null, ready: () => true, status() {}, ...deps() });
    return mod[name](...args);
  };
  d.mod = mod;
  return d;
}

test('Gerät: Einschalten, Erledigen am anderen Gerät desselben Profils, Ausschalten', async () => {
  const s = service();
  const secret = newSecret();
  const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  let tasks = [task(day(2), 'Filter')];
  const mac = await device(s, () => ({ tasks: () => tasks, secret: () => secret }));
  const phone = await device(s, () => ({ tasks: () => tasks, secret: () => secret }));
  await mac.run('enable', 9); await phone.run('enable', 18);
  assert.deepEqual(s.sent.map((x) => x.url === phone.sub.endpoint), [false, true]);
  assert.match(phone.open(s.sent[1].body).body, /kommen auf diesem Gerät an/);
  const of = (d) => s.env.DB.rows().find((r) => r.endpoint === d.sub.endpoint);
  const first = JSON.parse(of(phone).plan)[0][1];
  assert.equal(phone.open(u(first)).title, 'Filter');
  // Der Dienst bekommt weder den Schlüssel noch einen Text zu sehen
  assert.ok(!/Filter|Riff/.test(JSON.stringify(s.env.DB.rows())) && !JSON.stringify(s.env.DB.rows()).includes(secret));

  const before = of(mac).plan;
  await mac.run('sync'); // nichts Neues, nichts geschrieben
  assert.equal(of(mac).plan, before);
  tasks = [];
  await mac.run('sync');
  assert.deepEqual([of(mac).plan, of(phone).plan, of(phone).next], ['[]', '[]', null]);

  // Ohne den Stand der anderen Geräte überschreibt niemand etwas
  tasks = [task(day(1), 'Alt')];
  mac.mod.setup({}); // wird von run ersetzt
  const stale = await device(s, () => ({ tasks: () => tasks, secret: () => secret, ready: () => false }));
  await assert.rejects(stale.run('enable', 9), /noch nicht abgeglichen/);
  assert.equal(of(phone).plan, '[]');

  await phone.run('disable');
  assert.equal(s.env.DB.rows().length, 1);
  assert.equal(phone.sub, null);
});

test('Gerät: Profilwechsel zieht in den anderen Raum um, offline geht nichts verloren', async () => {
  const s = service();
  let secret = null;
  const d = await device(s, () => ({ secret: () => secret }));
  await d.run('enable', 9);
  const { room: alone } = s.env.DB.rows()[0];
  secret = newSecret();
  d.offline = true; await d.run('sync');
  assert.equal(await d.run('trouble'), 'offline');
  d.offline = false; await d.run('sync');
  const rows = s.env.DB.rows();
  assert.equal(rows.length, 1);
  assert.notEqual(rows[0].room, alone);
});

test('Gerät: Wer noch das Skript im Sheet nutzt, bleibt dort bis zum neuen Einschalten', async () => {
  const s = service();
  const d = await device(s, () => ({}));
  d.store.set('aquacalc.push', JSON.stringify({ id: 'alt-12345678', on: true, hour: 18, endpoint: 'x', pub: 'p', priv: 'q' }));
  assert.deepEqual([await d.run('isOld'), await d.run('isOn'), await d.run('sheetOff'), await d.run('hour')], [true, false, undefined, 18]);
  await d.run('enable', 18);
  assert.deepEqual([await d.run('isOld'), await d.run('sheetOff')], [false, { id: 'alt-12345678', off: true }]);
  assert.ok(!d.store.get('aquacalc.push').includes('priv'));
});
