import test from 'node:test';
import assert from 'node:assert/strict';
import { createDrive } from '../docs/js/drive.js';
import { createPhotos } from '../docs/js/photos.js';
import { memoryStorage } from '../docs/js/tanks.js';
import { fakeDrive } from './fake-cloud.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const image = (n) => new Blob([Uint8Array.from([0xff, 0xd8, 0xff, n, 13, 10, 200])], { type: 'image/jpeg' });
const bytes = async (d, id) => [...new Uint8Array(await (await d.photos.blob(id)).arrayBuffer())];

function device(g, tanks = [{ id: 'main', uid: 'aaaaaaaa' }], time = { now: 1000 }) {
  const photos = createPhotos({ memory: true });
  const storage = memoryStorage();
  const make = () => createDrive({ clientId: 'c', storage, fetchFn: (...a) => g.fetch(...a), now: () => time.now });
  const d = { photos, storage, tanks, time, drive: make(),
    login(token = 'gut') {
      const url = new URL(d.drive.loginUrl('https://x.test/docs/'));
      return d.drive.finish(`#state=${url.searchParams.get('state')}&access_token=${token}&expires_in=3600&scope=${encodeURIComponent(SCOPE)}`);
    },
    restart() { d.drive = make(); },
    sync: (retag) => d.drive.sync({ tanks: d.tanks, photos, retag }),
    see: () => photos.payload(d.tanks[0].id).filter((p) => !p.deleted).map((p) => `${p.date} ${p.text}`).sort() };
  return d;
}

test('Google Drive: Anmeldung prüft Herkunft, Abbruch und erteilte Rechte', () => {
  const d = device(fakeDrive());
  assert.equal(d.drive.finish(''), '');
  assert.equal(d.drive.finish('#state=x&access_token=fremd&scope=' + SCOPE), 'invalid');
  assert.equal(d.drive.connected, false);
  const state = () => new URL(d.drive.loginUrl('https://x.test/')).searchParams.get('state');
  assert.equal(d.drive.finish(`#error=access_denied&state=${state()}`), 'cancelled');
  assert.equal(d.drive.finish(`#access_token=t&scope=email&state=${state()}`), 'scope');
  assert.equal(d.login(), 'ok');
  d.restart();
  assert.equal(d.drive.ready, true);
  d.time.now += 3600e3;
  assert.deepEqual([d.drive.connected, d.drive.ready], [true, false]);
});

test('Google Drive: Fotos, Änderungen und Löschungen kommen am anderen Gerät an', async () => {
  const g = fakeDrive();
  const mac = device(g), phone = device(g, [{ id: 'bbbbbbbb', uid: 'aaaaaaaa' }]);
  mac.login(); phone.login();
  await mac.photos.add(image(1), { owner: 'tank', date: '2026-12-01', text: 'Grün „ä“', tank: 'main' });
  await phone.photos.add(image(2), { owner: 'a:1', date: '2026-12-02', tank: 'bbbbbbbb' });
  assert.equal(mac.drive.pending(mac.photos.payload('main')), 1);
  await mac.sync(); await phone.sync(); await mac.sync();
  assert.equal(mac.drive.pending(mac.photos.payload('main')), 0);
  assert.deepEqual(mac.see(), ['2026-12-01 Grün „ä“', '2026-12-02 ']);
  assert.deepEqual(phone.see(), mac.see());
  assert.equal(mac.drive.mail, 'riff@example.org');
  const first = mac.photos.payload('main').find((p) => p.date === '2026-12-01');
  assert.deepEqual(await bytes(phone, first.id), await bytes(mac, first.id));
  assert.equal([...g.files.values()].filter((f) => f.mimeType).length, 1); // ein Ordner für alle

  await phone.photos.update(first.id, { text: 'Neu' });
  await phone.sync(); await mac.sync();
  assert.deepEqual(mac.see(), ['2026-12-01 Neu', '2026-12-02 ']);
  await mac.photos.remove(first.id);
  assert.equal(mac.drive.pending(mac.photos.payload('main')), 1);
  await mac.sync(); await phone.sync();
  assert.deepEqual(phone.see(), ['2026-12-02 ']);
  assert.equal([...g.files.values()].find((f) => f.appProperties.photo === first.id).trashed, true);

  const before = g.calls.length;
  await mac.sync();
  assert.equal(g.calls.length, before + 2); // ohne Neues nur Konto und Liste
});

test('Google Drive: Aquarien bleiben getrennt, frühere Kennungen werden mit Profil erneuert', async () => {
  const g = fakeDrive();
  const mac = device(g), other = device(g, [{ id: 'main', uid: 'cccccccc' }]);
  mac.login(); other.login();
  await mac.photos.add(image(1), { owner: 'tank', date: '2026-12-01', tank: 'main' });
  await mac.sync(); await other.sync();
  assert.equal(other.photos.count, 0);
  mac.tanks = [{ id: 'main', uid: 'cccccccc' }];
  await mac.sync(true); await other.sync();
  assert.equal(other.photos.count, 1);
});

test('Google Drive: Abgelaufener Zugang und voller Speicher verlieren nichts', async () => {
  const g = fakeDrive();
  const d = device(g);
  d.login('abgelaufen');
  await d.photos.add(image(1), { owner: 'tank', date: '2026-12-01', tank: 'main' });
  await assert.rejects(d.sync(), { code: 'expired' });
  assert.deepEqual([d.drive.connected, d.drive.ready], [true, false]);
  d.login();
  g.full = true;
  await assert.rejects(d.sync(), { code: 'full' });
  assert.equal(d.drive.pending(d.photos.payload('main')), 1);
  g.full = false;
  await d.sync();
  assert.equal(d.drive.pending(d.photos.payload('main')), 0);
  d.drive.disconnect();
  assert.equal(d.photos.count, 1);
  assert.equal(d.storage.getItem('aquacalc.drive'), null);
});
