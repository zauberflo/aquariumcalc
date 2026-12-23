import test from 'node:test';
import assert from 'node:assert/strict';
import { createTanks, memoryStorage, readBackup } from '../docs/js/tanks.js';

const kh = (value, updatedAt = 5) => ({ id: 'm:kh:2026-12-01', type: 'm', param: 'kh', date: '2026-12-01', value, updatedAt });
const old = () => {
  const storage = memoryStorage();
  storage.setItem('aquacalc.v1', JSON.stringify({ settings: { volume: 300, updatedAt: 9 }, entries: [kh(7.5)], sync: null }));
  return storage;
};

test('Vorhandene Daten werden zum ersten Aquarium und bleiben am alten Platz', () => {
  const storage = old();
  const before = storage.getItem('aquacalc.v1');
  const t = createTanks({ storage });
  assert.equal(t.list.length, 1);
  assert.equal(t.store.settings.volume, 300);
  assert.equal(t.store.entries[0].value, 7.5);
  assert.equal(storage.getItem('aquacalc.v1'), before);
});

test('Aquarien sind getrennt und überstehen einen Neustart', () => {
  const storage = old();
  const t = createTanks({ storage });
  const id = t.create({ name: 'Nano', volume: 60 });
  t.open(id);
  t.store.save([{ type: 'm', param: 'kh', date: '2026-12-01', value: 9 }]);
  const again = createTanks({ storage });
  assert.equal(again.active, id);
  assert.deepEqual(again.list.map((x) => x.store.entries[0].value), [7.5, 9]);
  assert.equal(again.list[0].store.settings.volume, 300);
  again.remove(id);
  assert.equal(again.active, 'main');
  assert.equal(storage.getItem(`aquacalc.v1.${id}`), null);
  again.remove('main'); // das letzte bleibt
  assert.equal(again.list.length, 1);
});

test('Unlesbare Liste: alle Aquarien werden wiedergefunden', () => {
  const storage = old();
  createTanks({ storage }).create({ name: 'Nano' });
  storage.setItem('aquacalc.tanks', '{kaputt');
  assert.deepEqual(createTanks({ storage }).list.map((x) => x.store.settings.name), ['', 'Nano']);
});

test('Voller Speicher: Anlegen hinterlässt nichts', () => {
  const storage = old();
  const t = createTanks({ storage });
  const set = storage.setItem;
  storage.setItem = (k, v) => { if (k === 'aquacalc.tanks') throw new Error('voll'); set(k, v); };
  assert.throws(() => t.create({ name: 'Nano' }));
  assert.equal(t.list.length, 1);
  assert.equal(storage.length, 2);
});

test('Sicherung mit mehreren Aquarien auf ein leeres und zurück auf dasselbe Gerät', () => {
  const t = createTanks({ storage: old() });
  const id = t.create({ name: 'Nano', volume: 60 });
  const parts = readBackup(JSON.parse(t.backup([{ id: 'p1', tank: id }, { id: 'p2', tank: 'main' }])));
  assert.deepEqual(parts.map((p) => p.photos.map((x) => x.id)), [['p2'], ['p1']]);
  const fresh = createTanks({ storage: memoryStorage() });
  for (const p of fresh.plan(parts)) fresh.restore(p.part, p.target);
  assert.deepEqual(fresh.list.map((x) => x.store.settings.volume), [300, 60]);
  // zweites Einlesen legt nichts doppelt an
  for (const p of fresh.plan(parts)) assert.equal(fresh.restore(p.part, p.target).changed, 0);
  assert.equal(fresh.list.length, 2);
});

test('Sicherung ohne Kennung: einziges Aquarium direkt, sonst Rückfrage; fremde Kennung nie ungefragt mischen', () => {
  const t = createTanks({ storage: old() });
  const [plain] = readBackup({ app: 'aquacalc', version: 1, entries: [kh(8, 9)] });
  const target = (part) => t.plan([part])[0].target;
  assert.equal(target(plain), 'main');
  assert.equal(target({ ...plain, uid: 'abcdef0123' }), 'ask');
  t.create({ name: 'Nano' });
  assert.equal(target(plain), 'ask');
  assert.equal(t.restore(plain, 'main').changed, 1);
  assert.equal(readBackup({ app: 'fremd', entries: [] }), null);
  assert.equal(readBackup({ app: 'aquacalc', tanks: [{}] }), null);
});

test('Übernahme aus AquaCalculator gleicht mit dem gewählten Aquarium ab', () => {
  const t = createTanks({ storage: old() });
  const id = t.create({ name: 'Nano' });
  const [part] = readBackup({ app: 'aquacalc-import', version: 1, entries: [{ ...kh(8), id: 'm:kh:2026-12-02', date: '2026-12-02' }] });
  assert.equal(t.plan([part])[0].target, 'ask');
  assert.deepEqual(t.restore(part, 'main'), { id: 'main', changed: 0, skipped: 1, waiting: false });
  assert.equal(t.restore(part, id).waiting, true);
});
