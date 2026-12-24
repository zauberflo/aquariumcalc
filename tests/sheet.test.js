import test from 'node:test';
import assert from 'node:assert/strict';
import { createPhotos } from '../docs/js/photos.js';
import { fetchLast, stopReminders } from '../docs/js/sheet.js';
import { createStore } from '../docs/js/store.js';
import { fakeGoogle } from './fake-google.js';

const conf = { url: 'x', key: 'k' };
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]).toString('base64');
const photo = (id, more) => ({ id, owner: 'tank', date: '2026-12-01', text: '', added: 1, updatedAt: 10, ...more });
const entry = (id, value, updatedAt) => ({ id, type: 'm', param: 'kh', date: '2026-12-01', value, updatedAt });

/** Ein Sheet, in das ein anderes Gerät mit der früheren Fassung geschrieben hat */
async function filled() {
  const g = fakeGoogle('k');
  const send = async (body) => (await g.fetch('', { body: JSON.stringify({ ...body, key: 'k' }) })).json();
  await send({ action: 'sync', settings: { volume: 300, updatedAt: 50 }, photos: [photo('p1'), photo('p2', { text: 'neu', updatedAt: 20 }), photo('p3')],
    entries: [entry('m:kh:2026-12-01', 7, 10), entry('m:kh:2026-12-02', 8, 10),
      { id: 'a:1', type: 'a', param: JSON.stringify({ name: 'Doktor "Blau"', group: 'fish' }), date: '2026-01-01', value: 2, updatedAt: 3 }] });
  for (const id of ['p1', 'p2', 'p3']) await send({ action: 'photoput', id, jpeg: JPEG });
  g.calls.length = 0;
  return g;
}
async function device(g) {
  const store = createStore({ storage: null });
  const photos = createPhotos({ memory: true });
  store.merge({ entries: [entry('m:kh:2026-12-01', 7.4, 20), entry('m:kh:2026-12-03', 9, 20)] });
  await photos.import([{ ...photo('p2'), jpeg: JPEG }, { ...photo('own'), jpeg: JPEG }]);
  return { store, photos, leave: (more) => fetchLast({ conf, store, photos, tank: 'main', alive: () => true, remindId: '', fetchFn: g.fetch, ...more }) };
}
const contents = (g) => JSON.stringify([[...g.sheets].map(([n, s]) => [n, s.rows]), [...g.files]]);

test('Google Sheet: letzter Abgleich holt alles, behält Neueres und ändert das Sheet nicht', async () => {
  const g = await filled();
  const d = await device(g);
  const before = contents(g);
  await d.leave();
  assert.equal(contents(g), before);
  assert.deepEqual(d.store.entries.filter((e) => e.type === 'm').map((e) => e.value).sort(), [7.4, 8, 9]);
  assert.deepEqual(d.store.entries.find((e) => e.id === 'a:1').data.name, 'Doktor "Blau"');
  assert.equal(d.store.settings.volume, 300);
  assert.deepEqual(d.photos.items.map((p) => p.id).sort(), ['own', 'p1', 'p2', 'p3']);
  assert.equal(d.photos.items.find((p) => p.id === 'p2').text, 'neu');
  assert.ok(await d.photos.blob('p1'));
});

test('Google Sheet: Abbruch meldet einen Fehler, danach geht es mit dem Rest weiter', async () => {
  const g = await filled();
  const d = await device(g);
  await assert.rejects(d.leave({ fetchFn: async () => { throw new Error('offline'); } }), /nicht erreichbar/);
  await assert.rejects(d.leave({ conf: { ...conf, key: 'falsch' } }), /lehnt den Zugriff ab/);
  g.drive = false;
  await assert.rejects(d.leave(), /lehnt den Zugriff ab/);
  assert.equal(d.photos.count, 2);
  g.drive = true;
  g.files.delete('f1'); // von Hand gelöscht, das hält nichts auf
  await d.leave();
  assert.deepEqual(d.photos.items.map((p) => p.id).sort(), ['own', 'p2', 'p3']);
});

test('Google Sheet: Nach dem Trennen oder Löschen wird nichts mehr geschrieben', async () => {
  const d = await device(await filled());
  await d.leave({ alive: () => false });
  assert.deepEqual([d.store.entries.length, d.photos.count], [2, 2]);
});

test('Google Sheet: Mitteilungen abmelden', async () => {
  const seen = [];
  const answer = (res) => async (_, { body }) => { seen.push(JSON.parse(body)); return { json: async () => res }; };
  await stopReminders(conf, '', answer({ ok: true }));
  assert.equal(seen.length, 0);
  await stopReminders(conf, 'alt-12345678', answer({ ok: true }));
  assert.deepEqual(seen[0], { action: 'remind', remind: { id: 'alt-12345678', off: true }, key: 'k' });
  await stopReminders(conf, 'alt-12345678', answer({ ok: false, error: 'action' })); // Fassung ohne Mitteilungen
  await assert.rejects(stopReminders(conf, 'alt-12345678', async () => { throw new Error('offline'); }), /nicht erreichbar/);
});

test('Fotos: Eine Sicherung holt Gelöschtes zurück und gilt danach als neuer', async () => {
  const photos = createPhotos({ memory: true });
  const backup = [{ ...photo('p1'), jpeg: JPEG }];
  assert.equal(await photos.import(backup), 1);
  await photos.remove('p1');
  const [mark] = photos.payload('main');
  assert.deepEqual([photos.count, mark.deleted], [0, true]);
  assert.equal(await photos.import(backup), 1);
  assert.ok(photos.payload('main')[0].updatedAt > mark.updatedAt);
});
