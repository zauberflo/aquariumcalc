import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccount } from '../docs/js/account.js';
import { createCloud, createServer, sameTank } from '../docs/js/cloud.js';
import { newSecret, openBox } from '../docs/js/crypt.js';
import { createTanks, memoryStorage } from '../docs/js/tanks.js';
import { fakeFirebase } from './fake-cloud.js';

const config = { apiKey: 'k', projectId: 'p' };
console.warn = () => {};

function device(fb, prepare = () => {}) {
  const storage = memoryStorage();
  const tanks = createTanks({ storage });
  prepare(tanks);
  const events = [];
  const server = createServer(config, (...a) => fb.fetch(...a));
  const make = () => createCloud({ server, tanks, storage, hooks: {
    changed: () => events.push('changed'), status() {}, closed: () => events.push('closed'),
    removed: (id) => { if (tanks.list.length > 1) tanks.remove(id); else tanks.clear(); },
  } });
  return { storage, tanks, server, events, cloud: make(), restart() { this.cloud = make(); },
    see: () => tanks.list.map((t) => [t.store.settings.name, ...t.store.entries.map((e) => `${e.id.slice(0, 15)}=${e.value}`).sort()]).sort() };
}
const kh = (date, value) => ({ type: 'm', param: 'kh', date, value });
const reef = (t) => { t.store.saveSettings({ name: 'Riff' }); t.store.save([kh('2026-12-01', 7.5)]); };
async function setup(...prepare) {
  const fb = fakeFirebase();
  const secret = newSecret();
  const list = prepare.map((p) => device(fb, p));
  if (list[0]) await list[0].server.create(secret);
  return { fb, secret, list };
}

test('Profil: Aquarien kommen auf ein neues Gerät, Änderungen in beide Richtungen', async () => {
  const { secret, list: [mac, phone] } = await setup((t) => { reef(t); t.create({ name: 'Nano' }); }, undefined);
  await mac.cloud.start(secret, 'a@b.at');
  await phone.cloud.start(secret, 'a@b.at');
  assert.deepEqual(phone.see(), mac.see());
  assert.equal(phone.tanks.list.length, 2);
  assert.deepEqual(phone.tanks.list.map((t) => t.uid).sort(), mac.tanks.list.map((t) => t.uid).sort());

  phone.tanks.list.find((t) => t.store.settings.name === 'Riff').store.save([kh('2026-12-05', 7.1)]);
  mac.tanks.store.save([kh('2026-12-06', 7.0)]);
  await phone.cloud.sync(); await mac.cloud.sync(); // mac trifft auf einen fremden Stand und führt zusammen
  await phone.cloud.sync(true);
  assert.equal(mac.tanks.store.entries.length, 3);
  assert.deepEqual(phone.see(), mac.see());
  assert.deepEqual([phone.cloud.pending(), mac.cloud.pending()], [[], []]);
});

test('Profil: Der Server sieht nur Verschlüsseltes', async () => {
  const { fb, secret, list: [mac] } = await setup(reef);
  await mac.cloud.start(secret, 'a@b.at');
  for (const d of fb.docs.values()) assert.doesNotMatch(atob(d.fields.d.bytesValue), /Riff|entries/);
  await assert.rejects(async () => {
    const [name, d] = [...fb.docs].find(([k]) => !k.endsWith('meta'));
    await (await openBox(newSecret())).unseal(name.split('/').at(-1), Uint8Array.from(atob(d.fields.d.bytesValue), (c) => c.charCodeAt(0)));
  });
});

test('Profil: Schon gekoppelte Geräte werden nicht verdoppelt, verschiedene Aquarien nicht vermischt', async () => {
  const { secret, list: [mac, phone, other] } = await setup(reef, undefined, (t) => { t.store.saveSettings({ name: 'Anderes' }); t.store.save([kh('2026-12-01', 9)]); });
  phone.tanks.store.merge(mac.tanks.store.payload()); // wie über das Google Sheet
  assert.notEqual(phone.tanks.list[0].uid, mac.tanks.list[0].uid);
  await mac.cloud.start(secret, 'a@b.at');
  await phone.cloud.start(secret, 'a@b.at');
  assert.equal(phone.tanks.list.length, 1);
  assert.equal(phone.tanks.list[0].uid, mac.tanks.list[0].uid);
  await other.cloud.start(secret, 'a@b.at');
  assert.deepEqual(other.see().map(([n]) => n), ['Anderes', 'Riff']);
  assert.equal(other.tanks.store.entries[0].value, 9);
  assert.equal(sameTank([{ id: 'm:kh:2026-12-01', updatedAt: 1 }], [{ id: 'm:kh:2026-12-01', updatedAt: 1 }]), false);
});

test('Profil: Gelöschte Aquarien verschwinden überall, außer es kam etwas dazu', async () => {
  const { secret, list: [mac, phone, pad] } = await setup((t) => { reef(t); t.create({ name: 'Nano' }); }, undefined, undefined);
  for (const d of [mac, phone, pad]) await d.cloud.start(secret, 'a@b.at');
  const nano = mac.tanks.list.find((t) => t.store.settings.name === 'Nano');
  mac.cloud.forget(nano.uid);
  mac.tanks.remove(nano.id);
  mac.restart(); // auch nach einem Neustart noch vorgemerkt
  await mac.cloud.sync();
  await phone.cloud.sync(true);
  assert.deepEqual(phone.see().map(([n]) => n), ['Riff']);
  pad.tanks.list.find((t) => t.uid === nano.uid).store.save([kh('2026-12-07', 8)]);
  await pad.cloud.sync(true);
  await mac.cloud.sync(true);
  assert.deepEqual(mac.see().map(([n]) => n), ['Nano', 'Riff']);
});

test('Profil: Abmelden und Löschen lassen die Daten am Gerät, ohne Internet geht nichts verloren', async () => {
  const { fb, secret, list: [mac, phone] } = await setup(reef, undefined);
  await mac.cloud.start(secret, 'a@b.at'); await phone.cloud.start(secret, 'a@b.at');
  fb.offline = true;
  mac.tanks.store.save([kh('2026-12-08', 7.2)]);
  await mac.cloud.sync();
  assert.equal(mac.cloud.trouble(), 'offline');
  assert.equal(mac.cloud.pending().length, 1);
  fb.offline = false;
  await mac.cloud.sync();
  assert.deepEqual([mac.cloud.trouble(), mac.cloud.pending().length], ['', 0]);
  mac.cloud.stop();
  assert.equal(mac.storage.getItem('aquacalc.konto'), null);
  await mac.server.destroy(secret);
  assert.equal(fb.docs.size, 0);
  await phone.cloud.sync(true);
  assert.deepEqual(phone.events.at(-1), 'closed');
  assert.equal(phone.cloud.state.vault, null);
  assert.equal(fb.docs.size, 0); // lebt nicht wieder auf
  assert.equal(phone.tanks.store.entries.length, 1);
});

test('Anmeldung: erst nach der Bestätigung, zweites Gerät bekommt denselben Schlüssel, Löschen räumt alles weg', async () => {
  const fb = fakeFirebase();
  const server = createServer(config, (...a) => fb.fetch(...a));
  const account = createAccount(config, server, (...a) => fb.fetch(...a));
  const [one, two] = [newSecret(), newSecret()];
  const refresh = await account.register('a@b.at', 'korallen');
  await assert.rejects(account.register('a@b.at', 'korallen'), { code: 'EMAIL_EXISTS' });
  await assert.rejects(account.register('c@b.at', 'abc'), { code: 'WEAK_PASSWORD' });
  assert.equal(await account.confirmed(refresh, one), null);
  assert.deepEqual(await account.login('a@b.at', 'korallen', one), { refresh });
  assert.equal(fb.docs.size, 0);
  fb.users.get('a@b.at').confirmed = true;
  assert.equal(await account.confirmed(refresh, one), one);
  assert.deepEqual(await account.login('a@b.at', 'korallen', two), { secret: one });
  await assert.rejects(account.login('a@b.at', 'falsch', two), { code: 'INVALID_LOGIN_CREDENTIALS' });
  await account.remove('a@b.at', 'korallen');
  assert.deepEqual([fb.docs.size, fb.users.size], [0, 0]);
});
