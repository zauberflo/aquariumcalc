import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../docs/js/store.js';
import { convertLegacy, detectTable, parseCsv } from '../docs/js/legacy.js';

const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
};
const KH = 'Datum,Wert,Zugabe,IntervallDosis\n2026-12-01,"7,5",0,12\n05.12.2026,7.2,20,12\n2026-12-05,,0,14\nkaputt,1,0,0\n';
const CA = 'Datum;Wert;Zugabe;IntervallDosis\n2026-12-01;420;0;12\n2026-12-05;415;0;14\n';

test('Alte Daten: Tabs erkennen und umwandeln', () => {
  const kh = parseCsv(KH);
  const ca = parseCsv(CA);
  assert.equal(detectTable(kh), 'kh');
  assert.equal(detectTable(ca), 'ca');
  const setup = [['Parameter', 'Wert'], ['Volumen', '572,0'], ['KH_Dosis', 14], ['CA_Dosis', 14], ['Strategie', 'KH führt']];
  assert.equal(detectTable(setup), 'setup');
  const r = convertLegacy({ kh, ca, setup }, '2026-12-10');
  assert.equal(r.skipped, 1);
  assert.deepEqual(r.entries.filter((e) => e.type === 'd').map((e) => e.id), ['d:both:2026-12-01', 'd:both:2026-12-05']);
  assert.equal(r.settings.volume, 572);
  assert.equal(r.settings.strategy, 'kh');
});

test('Speicher: Import ist wiederholbar und holt Gelöschtes nicht zurück', () => {
  const storage = memory();
  const s = createStore({ storage });
  const { entries } = convertLegacy({ kh: parseCsv(KH) }, '2026-12-10');
  assert.equal(s.merge({ entries }), entries.length);
  s.remove(['m:kh:2026-12-01']);
  assert.equal(s.merge({ entries }), 0);
  assert.ok(!createStore({ storage }).entries.some((e) => e.id === 'm:kh:2026-12-01'));
  s.save([{ type: 'm', param: 'kh', date: '2026-12-01', value: 8 }]); // neu eintragen geht
  assert.equal(s.entries.find((e) => e.id === 'm:kh:2026-12-01').value, 8);
});

test('Speicher: defekte Daten werden beiseitegelegt', () => {
  const storage = memory();
  storage.setItem('aquacalc.v1', '{kaputt');
  assert.equal(createStore({ storage }).broken, true);
  assert.equal(storage.getItem('aquacalc.v1.defekt'), '{kaputt');
});
