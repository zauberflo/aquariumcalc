import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../docs/js/lights.js';
import { cleanEntry } from '../docs/js/store.js';

const FLARE = JSON.stringify({ Points: [{ t: 0, l: [0, 0, 0, 0, 0, 0, 0] }, { t: 600, l: [0, 0, 0, 0, 0, 0, 0] }, { t: 720, l: [0.8, 0.7, 0.9, 0.54, 0.1, 0.05, 0.2] }, { t: 1320, l: [0, 0, 0, 0, 0, 0, 0] }, { t: 1440, l: [0, 0, 0, 0, 0, 0, 0] }], intensity: 63 });
const aip = (colors) => `<?xml version="1.0"?>\n<ramp><header><version>2</version><checksum>1</checksum></header><colors>${colors}</colors></ramp>`;
const pt = (time, v) => `<point><intensity>${v}</intensity><time>${time}</time></point>`;

test('Reef Flare Pro: Programm mit sieben Kanälen', () => {
  const r = L.parseLight('\uFEFF' + FLARE);
  assert.equal(r.model, 'Reef Flare Pro');
  assert.equal(r.level, 63);
  assert.deepEqual(r.channels.map((c) => c.k), ['uv', 'violet', 'indigo', 'blue', 'green', 'red', 'white']);
  assert.deepEqual(r.channels[3].p[2], [720, 54]);
  assert.deepEqual(L.litSpan(r.channels), { from: 600, to: 1320 });
});

test('Reef Flare Pro: Zeitprogramm mit festem Licht', () => {
  const r = L.parseLight('{"n":"Grün","s":true,"l":[0.1,0.1,0.1,0.54,1,0.1,0.1],"intensity":63}');
  assert.equal(r.note, 'Grün');
  assert.deepEqual(r.channels[4].p, [[0, 100], [1440, 100]]);
  assert.deepEqual(L.litSpan(r.channels), { from: 0, to: 1440 });
});

test('AquaIllumination: Kanäle mit eigenen Punkten, unbekannte behalten ihren Namen', () => {
  const r = L.parseLight(aip(`<deep_blue>${pt(1320, 0)}${pt(600, 0)}${pt(720, 905)}</deep_blue><cool_white>${pt(0, 0)}</cool_white><deep_teal>${pt(0, 100)}</deep_teal>`));
  assert.deepEqual(r.channels, [{ k: 'royal', p: [[600, 0], [720, 90.5], [1320, 0]] }, { k: 'white', p: [[0, 0]] }, { k: 'deep teal', p: [[0, 10]] }]);
  assert.equal(L.channelName('deep teal'), 'deep teal');
});

const mob = (points, type = 1) => JSON.stringify({ name: 'My Template', schedules: [{ intensity: 500, primitiveType: type,
  points: points.map(([time, ch]) => ({ time, flags: 1, data: Buffer.from(Object.entries(ch).flatMap(([id, v]) => [Number(id), v & 255, v >> 8])).toString('base64') })) }] });
test('Mobius (.mob): Kanäle aus den gepackten Punkten', () => {
  const r = L.parseLight(mob([[600, { 21: 0, 18: 0, 1: 1000, 101: 0 }], [720, { 21: 1000, 18: 2000, 1: 850, 101: 0 }], [1200, { 21: 0, 18: 0, 1: 1000, 101: 0 }]]));
  assert.equal(r.level, 50);
  assert.deepEqual(r.channels, [{ k: 'power', p: [[600, 100], [720, 85], [1200, 100]] }, { k: 'uv', p: [[600, 0], [720, 100], [1200, 0]] }, { k: 'royal', p: [[600, 0], [720, 200], [1200, 0]] }]);
  assert.deepEqual(L.litSpan(r.channels), { from: 600, to: 1200 });
  assert.deepEqual(L.parseLight(mob([[0, { 16: 5, 1: 1000 }]])).channels.map((c) => c.k), ['white']);
  assert.equal(L.parseLight(mob([[0, { 16: 5 }]], 4)), null); // Pumpe
  assert.equal(L.parseLight('{"schedules":[{"primitiveType":1,"points":[{"time":0,"data":"AAA="}]}]}'), null);
});

test('Unbekannte und beschädigte Dateien ergeben keinen halben Verlauf', () => {
  for (const s of ['', 'PK\u0003', '{}', '{"Points":', '{"Points":[{"t":0,"l":[1,2]}]}', '{"Points":[{"t":0,"l":[0,0,0,0,0,0,"x"]}]}',
    FLARE.replace('1440', '2000'), '<html></html>', aip(`<uv>${pt(0, 0)}<point><time>5</time></point></uv>`),
    aip(`<royal>${pt(0, 1)}</royal><deep_blue>${pt(0, 1)}</deep_blue>`)]) assert.equal(L.parseLight(s), null, s);
});

test('Werte zwischen den Punkten und über Mitternacht', () => {
  const p = [[600, 0], [720, 60], [1320, 0]];
  assert.equal(L.valueAt(p, 660), 30);
  assert.equal(L.valueAt(p, 0), 0);
  const night = [[60, 10], [1380, 20]]; // 23 Uhr bis 1 Uhr fällt von 20 auf 10
  assert.equal(L.valueAt(night, 0), 15);
  assert.equal(L.valueAt(night, 1440), 15);
  assert.equal(L.litSpan([{ k: 'uv', p: [[0, 0], [1440, 0]] }]), null);
});

test('Eintrag: fremde Daten werden geprüft, die Datei bleibt erhalten', () => {
  const e = (data) => cleanEntry({ id: 'l:1', type: 'l', param: 'doc', date: '2026-12-25', value: 1, updatedAt: 1, data });
  const ok = e({ name: ' Links ', channels: [{ k: 'uv', p: [[0, 5]] }, { k: 'blue', p: [[9, 1], [3, 1]] }, { k: '<b>', p: [[0, '1']] }], file: { name: 'a.mob', data: 'AAEC' }, level: 70 }).data;
  assert.deepEqual(ok, { name: 'Links', note: '', channels: [{ k: 'uv', p: [[0, 5]] }], file: { name: 'a.mob', data: 'AAEC' }, hand: false, level: 70 });
  assert.equal(e({ file: { name: 'x', data: '<script>' } }).data.file, null);
  assert.equal(e({ file: { name: 'x', data: 'A'.repeat(70000) } }).data.file, null);
  assert.deepEqual(e({}).data.channels, []);
});

const l = (id, date, ...names) => ({ id, type: 'l', date, updatedAt: 1, data: { name: names[0], also: names.slice(1) } });

test('Leuchten: je Name die neueste Einstellung zuerst', () => {
  const list = [l('a', '2026-01-01', 'Rechts'), l('b', '2026-01-01', 'Links'), l('c', '2026-03-01', 'links'), { type: 'm' }];
  assert.deepEqual(L.lamps(list).map((x) => [x.entry.id, x.names]), [['c', ['links']], ['a', ['Rechts']]]);
  assert.deepEqual(L.history(list, 'LINKS').map((x) => x.id), ['c', 'b']);
});

test('Gruppe: eine Einstellung gilt für mehrere Leuchten, bis eine davon eine neuere bekommt', () => {
  const group = l('a', '2026-01-01', 'Links', 'Rechts');
  assert.deepEqual(L.lamps([group]).map((x) => x.names), [['Links', 'Rechts']]);
  const list = [group, l('b', '2026-02-01', 'Rechts')];
  assert.deepEqual(L.lamps(list).map((x) => [x.entry.id, x.names]), [['a', ['Links']], ['b', ['Rechts']]]);
  assert.deepEqual(L.history(list, 'Rechts').map((x) => x.id), ['b', 'a']);
});

test('Gruppe: doppelte und leere Namen fallen weg, Einträge ohne Gruppe bleiben wie sie sind', () => {
  assert.deepEqual(L.cleanLight({ name: 'Links', also: ['links', ' Rechts ', '', 5] }).also, ['Rechts']);
  assert.ok(!('also' in L.cleanLight({ name: 'Links' })));
  assert.equal(L.cleanLight({ name: 'Links', also: 'Rechts' }).name, 'Links');
});

test('Gruppe: am selben Tag gilt je Leuchte nur eine Einstellung', () => {
  const list = [l('a', '2026-01-01', 'Links', 'Mitte'), l('b', '2026-01-01', 'Rechts'), l('c', '2026-01-02', 'Links')];
  const { list: rest, gone } = L.release(list, ['links', 'Rechts'], '2026-01-01');
  assert.deepEqual(rest.map((x) => [x.id, x.data.name, x.data.also]), [['a', 'Mitte', []]]);
  assert.deepEqual(gone, ['b']);
  assert.deepEqual(L.release(list, ['Rechts'], '2026-01-01', 'b'), { list: [], gone: [] });
});
