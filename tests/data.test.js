import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createStore } from '../docs/js/store.js';
import { convertLegacy, detectTable, parseCsv } from '../docs/js/legacy.js';
import { syncScript } from '../docs/js/gas.js';
import { call, isScriptUrl, newKey, pairingCode, readPairingCode } from '../docs/js/sync.js';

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

test('Kopplungscode', () => {
  const c = { url: 'https://script.google.com/macros/s/AKfy-c_1/exec', key: newKey() };
  assert.deepEqual(readPairingCode(pairingCode(c)), c);
  assert.equal(isScriptUrl('https://example.com/macros/s/x/exec'), false);
  assert.equal(readPairingCode('AC1.xxx'), null);
});

// Minimaler Nachbau der Google-Dienste
function fakeGoogle(key, sheets = {}) {
  const make = (name) => {
    const rows = sheets[name];
    return {
      getLastRow: () => rows.length,
      getMaxRows: () => 1000,
      getDataRange: () => ({ getValues: () => structuredClone(rows) }),
      getRange: (r, c) => {
        const range = {
          getValue: () => rows[r - 1]?.[c - 1] ?? '',
          setNumberFormat: () => range,
          setValue: (v) => { (rows[r - 1] ??= [])[c - 1] = v; return range; },
          setValues: (v) => { v.forEach((row, i) => { rows[r - 1 + i] = structuredClone(row); }); return range; },
        };
        return range;
      },
    };
  };
  const ss = {
    getSheetByName: (n) => (sheets[n] ? make(n) : null),
    insertSheet: (n) => { sheets[n] = []; return make(n); },
    getSpreadsheetTimeZone: () => 'Europe/Vienna',
  };
  const ctx = vm.createContext({
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, flush() {} },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: (t) => ({ setMimeType: () => t }) },
    Utilities: { formatDate: (d) => d.toISOString().slice(0, 10) },
  });
  vm.runInContext(syncScript(key), ctx);
  return async (_url, opt) => ({ json: async () => JSON.parse(ctx.doPost({ postData: { contents: opt.body } })) });
}

test('Abgleich zweier Geräte über das Skript', async () => {
  const key = newKey();
  const google = fakeGoogle(key, { KH: parseCsv(KH) });
  const conf = { url: 'x', key };
  const a = createStore({ storage: memory() });
  const b = createStore({ storage: memory() });
  const sync = async (s) => s.merge(await call(conf, { action: 'sync', ...s.payload() }, google), 'sync');
  a.save([{ type: 'm', param: 'kh', date: '2026-12-01', value: 7 }, { type: 'x', param: 'ca', date: '2026-12-02', value: 5 }]);
  a.saveSettings({ volume: 300 });
  await sync(a); await sync(b);
  assert.equal(b.entries.length, 2);
  assert.equal(b.settings.volume, 300);
  b.remove(['m:kh:2026-12-01']);
  await sync(b); await sync(a);
  assert.deepEqual(a.entries.map((e) => e.type), ['x']);
  assert.equal((await call(conf, { action: 'legacy' }, google)).kh.length, 5);
  await assert.rejects(call({ ...conf, key: 'falsch' }, { action: 'sync' }, google), /Schlüssel/);
});
