import test from 'node:test';
import assert from 'node:assert/strict';
import { createPhotos } from '../docs/js/photos.js';
import { call, syncPhotos } from '../docs/js/sync.js';
import { fakeGoogle } from './fake-google.js';

// Node kennt keinen FileReader
globalThis.FileReader ??= class {
  async readAsDataURL(blob) { this.result = `data:;base64,${Buffer.from(await blob.arrayBuffer()).toString('base64')}`; this.onload(); }
};
const conf = { url: 'x', key: 'k' };
const image = (n) => new Blob([Uint8Array.from([0xff, 0xd8, 0xff, n, 1, 2, 3])], { type: 'image/jpeg' });
const TANK = 'main';

function device(google, tank = TANK) {
  const photos = createPhotos({ memory: true });
  photos.use(tank);
  return {
    photos,
    async sync(alive = () => true) {
      const res = await call(conf, { action: 'sync', entries: [], photos: photos.payload(tank) }, google.fetch);
      return syncPhotos({ conf, remote: res.photos, photos, tank, alive, fetchFn: google.fetch });
    },
    see: () => photos.items.map((p) => [p.date, p.owner, p.text]),
  };
}
const bytes = async (d, id) => [...new Uint8Array(await (await d.photos.blob(id)).arrayBuffer())];

test('Fotoabgleich: Bilder, Änderungen und Löschungen kommen am anderen Gerät an', async () => {
  const g = fakeGoogle('k');
  const mac = device(g);
  const phone = device(g, '0123abcd'); // dasselbe Aquarium hat dort eine andere Kennung
  await mac.photos.add(image(1), { owner: 'tank', date: '2026-12-01', text: '=1+1' });
  await phone.photos.add(image(2), { owner: 'a:1', date: '2026-12-02' });
  await mac.sync(); await phone.sync(); await mac.sync();
  assert.deepEqual(mac.see(), [['2026-12-02', 'a:1', ''], ['2026-12-01', 'tank', '=1+1']]);
  assert.deepEqual(phone.see(), mac.see());
  assert.equal(phone.photos.items.length, 2);
  const [second, first] = mac.photos.items;
  assert.deepEqual(await bytes(phone, first.id), await bytes(mac, first.id));

  await phone.photos.update(first.id, { text: 'Neu', date: '2026-11-30' });
  await phone.sync(); await mac.sync();
  assert.deepEqual(mac.see(), phone.see());
  assert.equal(mac.photos.items.at(-1).text, 'Neu');

  await mac.photos.remove(second.id);
  await mac.sync(); await phone.sync(); await mac.sync();
  assert.deepEqual([mac.photos.count, phone.photos.count], [1, 1]);
  assert.deepEqual([...g.files.values()].map((f) => f.trashed).sort(), [false, true]);

  const before = g.calls.length; // ohne Neues nur ein Aufruf
  await mac.sync();
  assert.equal(g.calls.length, before + 1);
});

test('Fotoabgleich: Leeren eines Geräts löscht nichts auf den anderen', async () => {
  const g = fakeGoogle('k');
  const mac = device(g);
  await mac.photos.add(image(1), { owner: 'tank', date: '2026-12-01' });
  await mac.sync();
  await mac.photos.clearTank(TANK);
  assert.deepEqual(mac.photos.payload(TANK), []);
  await mac.sync();
  assert.equal(mac.photos.count, 1);
  assert.equal([...g.files.values()].some((f) => f.trashed), false);
});

test('Fotoabgleich: neuere Änderung schlägt ältere Löschung, Sicherung holt Gelöschtes zurück', async () => {
  const g = fakeGoogle('k');
  const [mac, phone] = [device(g), device(g)];
  await mac.photos.add(image(1), { owner: 'tank', date: '2026-12-01' });
  await mac.sync(); await phone.sync();
  const { id } = mac.photos.items[0];
  const backup = await mac.photos.export();
  await mac.photos.remove(id);
  await new Promise((ok) => { setTimeout(ok, 5); });
  await phone.photos.update(id, { text: 'behalten' });
  await mac.sync(); await phone.sync(); await mac.sync();
  assert.deepEqual([mac.see(), phone.see()], [[['2026-12-01', 'tank', 'behalten']], [['2026-12-01', 'tank', 'behalten']]]);

  await mac.photos.remove(id);
  await mac.sync(); await phone.sync();
  assert.equal(phone.photos.count, 0);
  assert.equal(await mac.photos.import(backup), 1);
  await mac.sync(); await phone.sync();
  assert.equal(phone.photos.count, 1);
});

test('Fotoabgleich: gleiche Sicherung auf beiden Geräten ergibt keine doppelten Fotos', async () => {
  const g = fakeGoogle('k');
  const [mac, phone] = [device(g), device(g)];
  const old = [{ id: 'p1', owner: 'tank', date: '2026-01-01', text: 'a', added: 5, jpeg: '/9j/AAAA' }]; // ohne updatedAt, aus der Zeit vor dem Abgleich
  await mac.photos.import(old);
  await phone.photos.import([{ ...old[0], text: 'b' }]);
  await mac.sync(); await phone.sync();
  assert.deepEqual([mac.see(), phone.see(), g.files.size], [[['2026-01-01', 'tank', 'a']], [['2026-01-01', 'tank', 'a']], 1]);
});

test('Fotoabgleich: Abbruch, fehlende Freigabe und von Hand gelöschte Datei', async () => {
  const g = fakeGoogle('k');
  const [mac, phone, late] = [device(g), device(g), device(g)];
  for (let i = 1; i < 4; i++) await mac.photos.add(image(i), { owner: 'tank', date: `2026-12-0${i}` });
  g.drive = false;
  await assert.rejects(mac.sync(), /fotosErlauben/);
  g.drive = true;
  let n = 0;
  await mac.sync(() => n++ < 2);
  assert.ok(g.files.size < 3);
  await mac.sync();
  assert.equal(g.files.size, 3);
  await phone.sync(() => false);
  assert.equal(phone.photos.count, 0);
  await phone.sync();
  assert.equal(phone.photos.count, 3);

  g.files.delete('f1');
  assert.equal(await late.sync(), 1);
  assert.equal(late.photos.count, 2);
  await mac.sync(); await late.sync();
  assert.equal(late.photos.count, 3);
  assert.equal(g.folders, 1);
});

test('Fotoabgleich: falscher Schlüssel bekommt nichts', () => {
  const g = fakeGoogle('k');
  for (const action of ['sync', 'photoget', 'photoput']) {
    assert.deepEqual(JSON.parse(g.post(JSON.stringify({ key: 'x', action, id: 'p' }))), { ok: false, error: 'key' });
  }
});
