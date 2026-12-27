import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { tidy } from '../push-service/worker.js';
import { byMaker, cleanHost, dailyEntries, givesOf, haAutomation, haCommand, isLight, latest, MAKERS, newKey } from '../docs/js/devices.js';
import { cleanEntry, mergeEntries } from '../docs/js/store.js';
import { fakeD1 } from './fake-d1.js';

const HOUR = 36e5;
const T0 = Date.UTC(2026, 11, 20, 12);
function service() {
  const env = { DB: fakeD1(), ORIGIN: 'https://example.org' };
  return { env, async at(ms, key, method = 'GET', body, query = '') {
    const real = Date.now; Date.now = () => ms;
    try {
      const res = await worker.fetch(new Request(`https://push.example/v1/values/${key}${query}`, { method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }), env);
      return { status: res.status, ...await res.json() };
    } finally { Date.now = real; }
  } };
}

test('Dienst: nimmt Werte nur für angelegte Geräte an und fasst je Stunde zusammen', async () => {
  const s = service(), key = newKey();
  assert.equal((await s.at(T0, key, 'POST', { temp: 25 })).status, 404);
  assert.equal((await s.at(T0, 'zu-kurz')).status, 404);
  await s.at(T0, key, 'PUT');
  // Home Assistant sendet Texte; Fremdes und Unverfügbares wird übergangen
  assert.deepEqual((await s.at(T0, key, 'POST', { temp: '25.0', ph: 'unavailable', orp: 400, kh: '' })).saved, ['temp']);
  assert.equal((await s.at(T0 + 5000, key, 'POST', { temp: 26 })).status, 429);
  await s.at(T0 + 9e5, key, 'POST', { temp: 25.4, kh: 7.6 });
  await s.at(T0 + HOUR, key, 'POST', { temp: 77 }); // Fahrenheit
  const { hours, at } = await s.at(T0 + HOUR, key);
  assert.equal(at, T0 + HOUR);
  const temp = hours.filter((h) => h.param === 'temp');
  assert.deepEqual([temp[0].n, temp[0].lo, temp[0].hi, temp[0].last, temp[0].sum], [2, 25, 25.4, 25.4, 50.4]);
  assert.equal(temp[1].last, 25);
  assert.equal((await s.at(T0 + HOUR, key, 'GET', undefined, `?since=${T0 / HOUR + 1}`)).hours.length, 1);
  for (const bad of ['{', 'null', '5']) assert.equal((await s.at(T0 + 2 * HOUR, key, 'POST', bad)).status, 400);
  assert.equal((await s.at(T0 + 2 * HOUR, key, 'POST', 'x'.repeat(2001))).status, 413);
  assert.deepEqual((await s.at(T0 + 2 * HOUR, newKey(), 'GET')).status, 404); // fremder Schlüssel sieht nichts
});

test('Dienst: Löschen und Aufräumen', async () => {
  const s = service(), key = newKey();
  await s.at(T0, key, 'PUT');
  await s.at(T0, key, 'POST', { temp: 25 });
  await s.at(T0 + 30 * 24 * HOUR, key, 'POST', { temp: 26 });
  await tidy(s.env, T0 + 41 * 24 * HOUR);
  assert.deepEqual((await s.at(T0 + 41 * 24 * HOUR, key)).hours.map((h) => h.last), [26]);
  await s.at(T0 + 41 * 24 * HOUR, key, 'DELETE');
  assert.equal((await s.at(T0 + 41 * 24 * HOUR, key, 'POST', { temp: 25 })).status, 404);
  assert.equal(await s.env.DB.prepare('SELECT count(*) AS n FROM readings').first('n'), 0);
});

const hourly = (param, start, values) => values.map((v, i) => ({ param, hour: start / HOUR + i, n: 2, sum: v * 2, lo: v - 0.1, hi: v + 0.1, last: v, at: start + i * HOUR }));

test('Tagesmittel nach Ortszeit, heute laufend, Eigenes hat Vorrang', () => {
  // 22 Uhr UTC ist 23 Uhr in Wien, 23 Uhr UTC schon der nächste Tag
  const hours = [...hourly('temp', Date.UTC(2026, 11, 20, 22), [25, 26, 27]), ...hourly('kh', Date.UTC(2026, 11, 20, 12), [7.5])];
  const got = dailyEntries(hours, '2026-12-21', 'Europe/Vienna');
  assert.deepEqual(got.map((e) => [e.id, e.value, e.auto]), [['m:temp:2026-12-20', 25, true], ['m:temp:2026-12-21', 26.5, true]]);
  assert.equal(dailyEntries(hours, '2026-12-20', 'Europe/Vienna').length, 1); // nichts aus der Zukunft
  assert.equal(dailyEntries(hours, '2026-12-22', 'Europe/Vienna')[1].value, 26.5);
  const own = { id: 'm:temp:2026-12-20', type: 'm', param: 'temp', date: '2026-12-20', value: 24.8, updatedAt: Date.UTC(2026, 11, 20, 8) };
  assert.equal(mergeEntries([own], got)[0].value, 24.8);
  assert.equal(mergeEntries([{ ...own, deleted: true }], got)[0].deleted, true); // Gelöschtes kommt nicht zurück
  assert.equal(mergeEntries([], got)[0].auto, true);
  // Der neuere Stand von heute gewinnt, egal in welcher Reihenfolge die Geräte abgleichen
  const early = dailyEntries(hours.slice(0, 2), '2026-12-21', 'Europe/Vienna')[1];
  assert.equal(early.value, 26);
  for (const [a, b] of [[early, got[1]], [got[1], early]]) assert.equal(mergeEntries([a], [b])[0].value, 26.5);
});

test('Letzter Stand und Spanne der letzten 24 Stunden', () => {
  const hours = [...hourly('temp', T0 - 48 * HOUR, [20]), ...hourly('temp', T0 - 2 * HOUR, [25, 25.5])];
  const { temp } = latest(hours, T0);
  assert.deepEqual([temp.value, temp.lo, temp.hi, temp.at], [25.5, 24.9, 25.6, T0 - HOUR]);
});

test('Geräte: fremde Daten werden bereinigt', () => {
  const key = newKey();
  const e = cleanEntry({ id: 'g:1', type: 'g', param: 'doc', date: '2026-12-20', value: 0, updatedAt: 1, data: { maker: '__proto__', name: ' Thermo ', host: 'javascript:alert(1)', key,
    sensors: { temp: 'sensor.a_1', ph: "x') }}\n", orp: 'sensor.b' } } });
  assert.deepEqual(e.data, { maker: 'other', name: 'Thermo', model: '', host: '', note: '', key, sensors: { temp: 'sensor.a_1' } });
  assert.deepEqual(['http://192.168.1.20/', 'thermo.local:8080', 'a b', 'x/<b>'].map(cleanHost), ['192.168.1.20', 'thermo.local:8080', '', '']);
  assert.deepEqual(byMaker([e]).map(([id]) => id), ['other']);
  for (const m of Object.values(MAKERS)) assert.ok(m.name && Array.isArray(m.gives) && (!m.url || m.url.startsWith('https://')));
  assert.deepEqual([{ model: 'Reef Flare Pro L' }, { model: 'ReefLED' }, { model: 'Thermo Control' }, { model: '', name: 'Leuchte links' }].map(isLight), [true, true, false, true]);
});

test('Nur Geräte, die Wasserwerte messen, bekommen Messfühler angeboten', () => {
  const gives = (maker, model, name = model) => givesOf({ maker, model, name });
  for (const [maker, model] of [['reeffactory', 'Reef Flare Pro L'], ['reeffactory', 'Dosing Pump Pro X4'], ['redsea', 'ReefLED'], ['redsea', 'ReefWave'], ['ghl', 'Mitras'], ['eheim', 'reeflexUV+e'], ...MAKERS.mobius.models.map((m) => ['mobius', m])]) assert.equal(gives(maker, model), null, model);
  assert.equal(gives('other', '', 'Leuchte links'), null);
  assert.deepEqual([gives('reeffactory', 'Thermo Control'), gives('redsea', 'ReefControl'), gives('neptune', 'Trident'), gives('other', 'Eigenbau')], [['temp'], ['temp', 'ph', 'sal'], ['kh', 'ca', 'mg'], ['temp']]);
  assert.deepEqual(gives('eheim', 'thermocontrol+e'), []); // unbekannt, bleibt möglich
});

test('Vorlagen für Home Assistant', () => {
  const d = { key: `ab12cd${'0'.repeat(58)}`, name: 'Riff "links"', sensors: { temp: 'sensor.a', ph: 'sensor.b' } };
  const cmd = haCommand('https://push.example', d);
  assert.match(cmd, /url: "https:\/\/push\.example\/v1\/values\/ab12cd0+"/);
  const payload = cmd.split('\n')[6].trim().replace("{{ states('sensor.a') }}", '25.3').replace("{{ states('sensor.b') }}", 'unknown');
  assert.deepEqual(JSON.parse(payload), { temp: '25.3', ph: 'unknown' });
  assert.match(haAutomation(d), /alias: "AquaCalc: Riff \\"links\\""\n[^]*rest_command\.aquacalc_ab12cd\n/);
});
