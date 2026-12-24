import test from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, createECDH, createHmac, createPublicKey, randomBytes, verify } from 'node:crypto';
import { call } from '../docs/js/sync.js';
import { fakeGoogle } from './fake-google.js';

const conf = { url: 'x', key: 'k' };
const u = (s) => [...Buffer.from(s, 'base64url')];
const b = (a) => Buffer.from(a).toString('base64url');
const hmac = (k, ...d) => createHmac('sha256', k).update(Buffer.concat(d.map((x) => Buffer.from(x)))).digest();

function device(id = 'geraet-01', extra = {}) {
  const ua = createECDH('prime256v1'); ua.generateKeys();
  const vapid = createECDH('prime256v1'); vapid.generateKeys();
  const auth = randomBytes(16);
  const reg = { id, endpoint: `https://web.push.apple.com/${id}`, p256dh: b(ua.getPublicKey()), auth: b(auth), pub: b(vapid.getPublicKey()), priv: b(vapid.getPrivateKey()),
    hour: 9, tz: 'Europe/Vienna', url: 'https://example.org/docs/?aquarium=main', ...extra };
  return { reg, open(body) { // Gegenstelle nach RFC 8291, mit den Funktionen von Node
    const salt = body.subarray(0, 16);
    const as = body.subarray(21, 86);
    const ikm = hmac(hmac(auth, ua.computeSecret(as)), 'WebPush: info\0', ua.getPublicKey(), as, [1]);
    const prk = hmac(salt, ikm);
    const d = createDecipheriv('aes-128-gcm', hmac(prk, 'Content-Encoding: aes128gcm\0', [1]).subarray(0, 16), hmac(prk, 'Content-Encoding: nonce\0', [1]).subarray(0, 12));
    d.setAuthTag(body.subarray(-16));
    const text = Buffer.concat([d.update(body.subarray(86, -16)), d.final()]);
    assert.equal(text.at(-1), 2);
    return JSON.parse(text.subarray(0, -1)).notification;
  } };
}
const task = (id, date, text, more) => ({ id, type: 'r', param: 'doc', date, value: 7, updatedAt: 1, data: { text }, ...more });
const sync = (g, entries, remind) => call(conf, { action: 'sync', entries, settings: { name: 'Riff', updatedAt: 1 }, remind }, g.fetch);

test('Verschlüsselung entspricht dem Beispiel aus RFC 8291', () => {
  const { ctx } = fakeGoogle('k');
  const body = ctx.encrypt([...Buffer.from('When I grow up, I want to be a watermelon')],
    u('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'), u('BTBZMqHH6r4Tts7J_aSIgg'),
    u('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'), u('DGv6ra1nlYgDCS1FRnbzlw'));
  assert.equal(b(body), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('AES-GCM stimmt für alle Längen mit Node überein', () => {
  const { ctx } = fakeGoogle('k');
  for (const n of [1, 15, 16, 17, 32, 500]) {
    const [key, iv, text] = [randomBytes(16), randomBytes(12), randomBytes(n)];
    const c = createCipheriv('aes-128-gcm', key, iv);
    assert.deepEqual([...ctx.gcm([...key], [...iv], [...text])], [...c.update(text), ...c.final(), ...c.getAuthTag()]);
  }
});

test('Fällige Aufgaben melden sich einmal am Tag ab der gewählten Stunde', async () => {
  const g = fakeGoogle('k');
  const d = device();
  g.now = '2026-12-23T07:30:00Z'; // 8:30 in Wien
  const res = await sync(g, [task('r:1', '2026-12-23', 'Wasserwechsel 💧'), task('r:2', '2026-12-24', 'Filter'), task('r:3', '2026-12-01', 'Alt', { deleted: true })], d.reg);
  assert.deepEqual([res.version, res.remind], [2, { ok: true }]);
  assert.deepEqual(g.triggers, ['erinnern']);
  g.ctx.erinnern();
  assert.equal(g.pushes.length, 0);

  g.now = '2026-12-23T08:10:00Z';
  g.ctx.erinnern(); g.ctx.erinnern();
  assert.equal(g.pushes.length, 1);
  const [p] = g.pushes;
  assert.equal(p.url, d.reg.endpoint);
  assert.deepEqual(d.open(p.payload), { title: 'Wasserwechsel 💧', body: 'Heute fällig · Riff', lang: 'de', navigate: d.reg.url });

  // Ausweis nach RFC 8292
  const [, token, k] = p.headers.Authorization.match(/^vapid t=([\w.-]+), k=([\w-]+)$/);
  const [h, c, s] = token.split('.');
  assert.equal(k, d.reg.pub);
  const raw = Buffer.from(k, 'base64url');
  const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b(raw.subarray(1, 33)), y: b(raw.subarray(33)) } });
  assert.ok(verify('sha256', `${h}.${c}`, { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
  const claims = JSON.parse(Buffer.from(c, 'base64url'));
  assert.deepEqual([claims.aud, claims.sub], ['https://web.push.apple.com', 'https://example.org/docs/']);
  assert.ok(claims.exp * 1000 - Date.now() < 864e5);

  // Am nächsten Tag sind es zwei, danach ist alles erledigt
  g.now = '2026-12-24T08:10:00Z';
  g.ctx.erinnern();
  assert.deepEqual([d.open(g.pushes[1].payload).title, d.open(g.pushes[1].payload).body], ['2 Aufgaben fällig', 'Wasserwechsel 💧, Filter · Riff']);
  assert.equal(g.pushes[1].headers.Authorization, p.headers.Authorization);
  await sync(g, [task('r:1', '2027-01-06', 'Wasserwechsel', { updatedAt: 2 }), task('r:2', '2027-01-06', 'Filter', { updatedAt: 2 })], d.reg);
  g.now = '2026-12-25T08:10:00Z';
  g.ctx.erinnern();
  assert.equal(g.pushes.length, 2);
});

test('Ausfall wird stündlich nachgeholt, abgemeldete Geräte fallen heraus', async () => {
  const g = fakeGoogle('k');
  g.now = '2026-12-23T07:30:00Z';
  await sync(g, [task('r:1', '2026-12-20', 'Filter')], device().reg);
  await sync(g, [], device('geraet-02').reg);
  await sync(g, [], { id: 'geraet-02', off: true });
  assert.deepEqual([...g.props.keys()].filter((k) => k.startsWith('push:')), ['push:geraet-01']);
  g.now = '2026-12-23T09:10:00Z';
  g.pushStatus = 503; g.ctx.erinnern();
  g.pushStatus = 410; g.ctx.erinnern();
  assert.equal(g.pushes.length, 2);
  assert.deepEqual([...g.props.keys()], []);
});

test('Einschalten nach der gewählten Stunde meldet erst am nächsten Tag, die Testmitteilung sofort', async () => {
  const g = fakeGoogle('k');
  const d = device();
  g.now = '2026-12-23T20:30:00Z';
  await sync(g, [task('r:1', '2026-12-23', 'Filter')]);
  await call(conf, { action: 'remind', remind: d.reg, test: true }, g.fetch);
  g.ctx.erinnern();
  assert.equal(g.pushes.length, 1);
  assert.match(d.open(g.pushes[0].payload).body, /kommen auf diesem Gerät an/);
  g.pushStatus = 403;
  await assert.rejects(call(conf, { action: 'remind', remind: d.reg, test: true }, g.fetch), /abgelehnt/);
});

test('Fehlt die Freigabe für Mitteilungen, läuft der Abgleich trotzdem', async () => {
  const g = fakeGoogle('k');
  g.ctx.ScriptApp.getProjectTriggers = () => { throw new Error('Keine Berechtigung'); };
  const res = await sync(g, [task('r:1', '2026-12-23', 'Filter')], device().reg);
  assert.deepEqual([res.entries.length, res.remind.ok, res.remind.error], [1, false, 'remind']);
});

test('Mitteilungen kommen in der Sprache des Geräts', async () => {
  const g = fakeGoogle('k');
  const [de, en] = [device('geraet-de'), device('geraet-en', { lang: 'en' })];
  g.now = '2026-12-23T07:30:00Z';
  await sync(g, [task('r:1', '2026-12-20', 'Filter')], de.reg);
  await sync(g, [], en.reg);
  g.now = '2026-12-23T08:10:00Z';
  g.ctx.erinnern();
  const notes = g.pushes.map((p) => (p.url === de.reg.endpoint ? de : en).open(p.payload));
  assert.deepEqual(notes.map((n) => [n.lang, n.body]), [['de', 'Seit 3 Tagen fällig · Riff'], ['en', '3 days overdue · Riff']]);
});
