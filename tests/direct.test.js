import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanDevice, latest } from '../docs/js/devices.js';
import { isLan, isProgram, isProgramName, kindOf, lightWayOf, matchFound, netOf, parseFlare, parseFrame, parseGhl, plausible, read, readLight, readPrograms, scan, stateOf, wayOf, writeProgram } from '../docs/js/direct.js';
import { daySum, flarePoints, parseLight } from '../docs/js/lights.js';

const bytes = (...parts) => new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...new TextEncoder().encode(p)] : p))).buffer;
const SERIAL = 'RFTC000000000001';
const int = (n) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];

/** Ersetzt WebSocket durch ein Gerät, das mit answer(Text) antwortet */
async function withDevice(answer, run) {
  const real = globalThis.WebSocket;
  const seen = { sent: [], closed: 0 };
  globalThis.WebSocket = class {
    constructor(url, protocol) { Object.assign(seen, { url, protocol }); this.readyState = 1; setTimeout(() => (answer ? this.onopen() : this.onerror())); }
    send(data) {
      const s = typeof data === 'string' ? data : Buffer.from(data).toString('latin1');
      seen.sent.push(s);
      for (const a of answer(s)) setTimeout(() => this.onmessage({ data: a }));
    }
    close() { this.readyState = 3; seen.closed += 1; }
  };
  try { await run(seen); } finally { globalThis.WebSocket = real; }
}
const thermo = (milli, serial = SERIAL) => (s) => (s.includes('\0get\0config')
  ? [bytes(`${serial}\0refresh\0config\0\0${serial}\0`, [3, 0], '1.0.0')]
  : [bytes(`${serial}\0status\0user\0\0x\0`), bytes(`${serial}\0tcRefresh\0settings\0aquacalc\0`, int(milli), [0], int(23500), int(24200), [0, 0, 0])]);
const device = (d) => cleanDevice({ name: 'Riff', host: '192.168.1.20', ...d });
const THERMO = device({ maker: 'reeffactory', model: 'Thermo Control' });

test('Direkt: nur Adressen im Heimnetz', () => {
  for (const ok of ['192.168.1.20', '10.0.0.5:8080', '172.16.0.1', '172.31.9.9', '169.254.1.1', 'profilux.local']) assert.equal(isLan(ok), true, ok);
  for (const no of ['', undefined, '8.8.8.8', '172.32.0.1', '192.168.1.300', '192.168.1.20:0', '192.168.1.20.example.com', 'example.org', 'a.b.local', '127.0.0.1']) assert.equal(isLan(no), false, String(no));
});

test('Direkt: Thermo Control liefert Temperatur und schließt die Verbindung', async () => {
  await withDevice(thermo(24300), async (seen) => {
    await read('g:1', THERMO);
    assert.deepEqual([seen.url, seen.protocol, seen.closed], ['ws://192.168.1.20/controler', 'arduino', 1]);
    // Nur Lesen: Anfrage der Kenndaten und Anmeldung zum Empfang
    assert.deepEqual(seen.sent.map((s) => s.split('\0').slice(1, 3).join('/')), ['get/config', 'tcConnect/join']);
    const { temp } = latest(stateOf('g:1', THERMO).hours, Date.now());
    assert.deepEqual([temp.value, Number.isFinite(temp.lo)], [24.3, false]);
    assert.equal(stateOf('g:1', { ...THERMO, host: '192.168.1.21' }), undefined); // andere Adresse, alter Wert gilt nicht
  });
});

test('Direkt: verständliche Fehler', async () => {
  await withDevice(thermo(24300, 'RFLK000000000001'), async (seen) => {
    await assert.rejects(read('g:2', THERMO), /anderes Gerät/);
    assert.deepEqual([seen.sent.length, seen.closed], [1, 1]);
  });
  await withDevice(thermo(-127000), () => assert.rejects(read('g:2', THERMO), /keinen brauchbaren/));
  await withDevice(null, () => assert.rejects(read('g:2', THERMO), /antwortet nicht/));
  await assert.rejects(read('g:2', { ...THERMO, host: 'example.org' }), /Heimnetz/);
  assert.equal(stateOf('g:2', THERMO), undefined);
});

test('Direkt: ProfiLux 4 nach der Beschreibung der GHL API', async () => {
  const d = device({ maker: 'ghl', model: 'ProfiLux 4', probes: { temp: 1, ph: 3, kh: 2 } });
  assert.deepEqual(d.probes, { temp: 1, ph: 3 });
  await withDevice((s) => [s === 'GET SENSOR[0] ACTVALUE' ? 'ACK <24.412>' : 'ACK <8.15>\r\n'], async (seen) => {
    await read('g:3', d);
    assert.deepEqual([seen.url, seen.sent], ['ws://192.168.1.20/ghl-api/', ['GET SENSOR[0] ACTVALUE', 'GET SENSOR[2] ACTVALUE']]);
    assert.deepEqual(stateOf('g:3', d).hours.map((h) => [h.param, h.last]), [['temp', 24.41], ['ph', 8.15]]);
  });
  await withDevice(() => ['NACK (-105)'], () => assert.rejects(read('g:3', d), /ausgeschaltet/));
  assert.deepEqual([parseGhl('NACK (-101)'), parseGhl('hallo')], [{ error: -101 }, null]);
});

test('Direkt: Zuständigkeit, Plausibilität, kaputte Nachrichten', () => {
  assert.ok(wayOf(THERMO));
  for (const no of [{ ...THERMO, key: 'a'.repeat(64) }, { ...THERMO, model: 'Reef Flare Pro L' }, { ...THERMO, maker: 'redsea' }, device({ maker: 'ghl', model: 'ProfiLux 3' })]) assert.equal(wayOf(no), undefined);
  assert.deepEqual([plausible('temp', 77), plausible('temp', 0), plausible('temp', 300), plausible('ph', 8.1), plausible('ph', 0), plausible('ph', NaN)], [25, null, null, 8.1, null, null]);
  assert.equal(parseFrame(bytes('kurz\0')), null);
  assert.equal('probes' in cleanDevice({ maker: 'other', name: 'x', probes: { temp: 1 } }), false);
});

// Aufbau wie bei echten Leuchten, Namen und Werte erfunden
const utf16 = (s) => [...s].flatMap((c) => [0, c.charCodeAt(0)]);
function flareData({ mode = 3, value = 50 } = {}) {
  const names = [2, ...utf16('Alt'), 0, 0, 0, ...utf16('Riff'), 0, 0, 1];
  const point = (min, ...l) => [min >> 8, min & 255, ...l];
  return [45, mode, 0, names.length, ...names, 0, 0, 162, 228, 3, ...point(0, 0, 0, 0, 0, 0, 0, 0), ...point(720, 40, 40, 85, value, 0, 0, 65), ...point(1320, 0, 0, 0, 0, 0, 0, 0), 67, 0, 0, 0, 0, 7];
}
const flare = (data) => (s) => (s.includes('\0get\0config') ? [bytes('RFRFL00000000001\0refresh\0config\0\0x\0')] : [bytes('RFRFL00000000001\0rfRefresh\0preciseData\0aquacalc\0', data)]);

test('Direkt: Reef Flare liefert das laufende Programm als Lichteinstellung', async () => {
  const d = device({ maker: 'reeffactory', model: 'Reef Flare Pro L' });
  await withDevice(flare(flareData()), async (seen) => {
    const got = parseLight(await readLight(d));
    assert.deepEqual(seen.sent.map((s) => s.split('\0').slice(1, 3).join('/')), ['get/config', 'rfConnect/join']); // nichts verstellen
    assert.deepEqual([got.note, got.level, got.channels.length, seen.closed], ['Riff', 67, 7, 1]);
    assert.deepEqual(got.channels.find((c) => c.k === 'indigo').p, [[0, 0], [720, 85], [1320, 0]]);
    assert.deepEqual(got.channels.find((c) => c.k === 'white').p[1], [720, 65]);
  });
  await withDevice(flare(flareData({ mode: 1 })), () => assert.rejects(readLight(d), /nur das laufende Programm/));
  await withDevice(thermo(24300), () => assert.rejects(readLight(d), /anderes Gerät/));
  const raw = new Uint8Array(flareData());
  for (let n = 0; n < raw.length - 6; n++) assert.equal(parseFlare(raw.slice(0, n)), null, String(n));
  assert.equal(parseFlare(new Uint8Array(flareData({ value: 200 }))), null);
  assert.deepEqual([lightWayOf(THERMO), wayOf(d), lightWayOf(device({ maker: 'redsea', model: 'ReefLED' }))], [undefined, undefined, undefined]);
});

/** Nachgebaute Leuchte, die Änderungen annimmt; deaf = Unterthema, das sie überhört */
function lamp({ deaf, slots = ['Alt', 'Riff', ''] } = {}) {
  const run = { points: [[0, 0, 0, 0, 0, 0, 0, 0], [720, 40, 40, 85, 50, 0, 0, 65], [1440, 0, 0, 0, 0, 0, 0, 0]], level: 67 };
  const me = { slots: [...slots], slot: 1, programs: [run, run, { points: [], level: 0 }], raw: [] };
  const state = () => {
    const names = [me.slots.length, ...me.slots.flatMap((s, i) => [...utf16(s), 0, 0, Number(i === me.slot)])];
    const { points, level } = me.programs[me.slot];
    return bytes('RFRFL00000000001\0rfRefresh\0preciseData\0x\0', [45, 3, 0, names.length, ...names, ...int(41700), points.length, ...points.flatMap(([m, ...l]) => [m >> 8, m & 255, ...l]), level, 0, 0, 0, 0, 7]);
  };
  const points = (b, at) => Array.from({ length: b[at] }, (_, i) => { const x = b.slice(at + 1 + i * 9, at + 10 + i * 9); return [x[0] * 256 + x[1], ...x.slice(2)]; });
  me.answer = (raw) => {
    if (raw.includes('\0get\0config')) return [bytes('RFRFL00000000001\0refresh\0config\0\0x\0')];
    if (raw.includes('rfConnect')) return [state()];
    const { topic, data } = parseFrame(new Uint8Array([...raw].map((c) => c.charCodeAt(0))).buffer);
    const b = [...data];
    me.raw.push([topic, b]);
    if (topic === `rfPrecise/${deaf}`) return [];
    if (topic === 'rfPrecise/select') me.slot = b[0];
    if (topic === 'rfPrecise/update') me.programs[b[0]] = { points: points(b, 5), level: b[6 + b[5] * 9] };
    if (topic === 'rfPrecise/restore') {
      const end = 7 + b[6] * 9;
      me.programs[b[0]] = { points: points(b, 6), level: b[end] };
      me.slots[b[0]] = String.fromCharCode(...b.slice(end + 1, -3).filter((_, i) => i % 2));
    }
    return [state()];
  };
  return me;
}
const FLARE = device({ maker: 'reeffactory', model: 'Reef Flare Pro L' });
const DAY = [[0, 0, 0, 0, 0, 0, 0, 0], [660, 0, 0, 0, 0, 0, 0, 0], [780, 30, 30, 60, 70, 0, 0, 40], [1290, 0, 0, 0, 0, 0, 0, 0], [1440, 0, 0, 0, 0, 0, 0, 0]];

test('Reef Flare: Gesamtstärke ändern und Programm wählen', async () => {
  const me = lamp();
  await withDevice(me.answer, async () => {
    const before = await readPrograms(FLARE);
    assert.deepEqual([before.slots, before.slot, before.level, me.raw.length], [['Alt', 'Riff', ''], 1, 67, 0]);
    const after = await writeProgram(FLARE, before, { kind: 'update', points: before.points, level: 60 });
    assert.deepEqual([after.level, after.points], [60, before.points]);
    // Platz, Zeiger, Punkte, Gesamtstärke, 0: genau so schickt es die Webseite der Leuchte
    assert.deepEqual(me.raw, [['rfPrecise/update', [1, ...int(41700), 3, ...before.points.flatMap(([m, ...l]) => [m >> 8, m & 255, ...l]), 60, 0]]]);
    // Der gezeigte Stand gilt nicht mehr: nichts schreiben
    await assert.rejects(writeProgram(FLARE, before, { kind: 'select', slot: 0 }), /inzwischen anders/);
    assert.equal(me.raw.length, 1);
    assert.equal((await writeProgram(FLARE, after, { kind: 'select', slot: 0 })).slot, 0);
    assert.deepEqual(me.raw[1], ['rfPrecise/select', [0, 0]]);
  });
});

test('Reef Flare: Programm anlegen, auf dem ersten freien Platz', async () => {
  const me = lamp();
  await withDevice(me.answer, async () => {
    const before = await readPrograms(FLARE);
    const after = await writeProgram(FLARE, before, { kind: 'create', name: 'Riff 2', points: DAY, level: 55 });
    assert.deepEqual([after.slots, after.slot, after.level, after.points], [['Alt', 'Riff', 'Riff 2'], 2, 55, DAY]);
    assert.deepEqual(me.raw.map((x) => x[0]), ['rfPrecise/select', 'rfPrecise/restore']);
    assert.deepEqual(me.raw[1][1].slice(0, 7), [2, 11, 0, 21, 30, 55, 5]); // Licht von 11:00 bis 21:30
    assert.deepEqual(me.raw[1][1].slice(-16), [55, ...utf16('Riff 2'), 0, 0, 0]);
    await assert.rejects(writeProgram(FLARE, after, { kind: 'create', name: 'Voll', points: DAY, level: 55 }), /belegt/);
  });
});

test('Reef Flare: ohne Bestätigung kein Erfolg, und nie auf dem leeren Platz stehen bleiben', async () => {
  const me = lamp({ deaf: 'restore' });
  const wait = globalThis.setTimeout;
  globalThis.setTimeout = (f, ms, ...a) => wait(f, ms === 3000 ? 20 : ms, ...a);
  try {
    await withDevice(me.answer, async () => {
      const before = await readPrograms(FLARE);
      await assert.rejects(writeProgram(FLARE, before, { kind: 'create', name: 'Neu', points: DAY, level: 55 }), /läuft wieder das bisherige/);
      assert.equal(me.slot, 1);
    });
    const other = lamp({ deaf: 'update' });
    await withDevice(other.answer, async () => {
      const before = await readPrograms(FLARE);
      await assert.rejects(writeProgram(FLARE, before, { kind: 'update', points: DAY, level: 55 }), /nicht bestätigt/);
      assert.equal(other.raw.length, 1); // nicht noch einmal schreiben, nur nachfragen
    });
  } finally { globalThis.setTimeout = wait; }
});

test('Reef Flare: Grenzen eines Programms', async () => {
  const good = { points: DAY, level: 55 };
  assert.ok(isProgram(good));
  const swap = (i, x) => ({ ...good, points: DAY.map((p, n) => (n === i ? x : p)) });
  for (const bad of [{ ...good, level: 101 }, { ...good, level: 5.5 }, { ...good, points: DAY.slice(1) }, { ...good, points: DAY.slice(0, -1) }, { ...good, points: [] },
    swap(2, [660, ...DAY[2].slice(1)]), swap(2, [780, 30]), swap(2, [780, 30, 30, 101, 0, 0, 0, 0]), swap(2, [780, 30, 30, NaN, 0, 0, 0, 0]),
    { ...good, points: [DAY[0], ...Array.from({ length: 30 }, (_, i) => [i + 1, 0, 0, 0, 0, 0, 0, 0]), DAY.at(-1)] }]) assert.equal(isProgram(bad), false);
  assert.deepEqual(['Riff', 'x'.repeat(16), 'x'.repeat(17), '', ' a', 'a\u0000b'].map(isProgramName), [true, true, false, false, false, false]);
  const me = lamp();
  await withDevice(me.answer, async () => {
    const before = await readPrograms(FLARE);
    await assert.rejects(writeProgram(FLARE, before, { kind: 'update', points: DAY, level: 101 }), /Grenzen/);
    assert.equal(me.raw.length, 0);
  });
});

test('Reef Flare: Lichtmenge vergleichen und hinterlegte Einstellung als Vorlage', () => {
  const { channels } = parseLight(JSON.stringify({ n: 'x', intensity: 50, Points: DAY.map(([at, ...l]) => ({ t: at, l: l.map((v) => v / 100) })) }));
  assert.deepEqual(flarePoints(channels), DAY);
  assert.equal(flarePoints(channels.slice(1)), null);
  assert.ok(Math.abs(daySum(channels, 60) / daySum(channels, 50) - 1.2) < 1e-9);
});

test('Suche: Netz erkennen und Geräte im Netz finden', async () => {
  assert.deepEqual(['192.168.1', '192.168.1.', '192.168.1.20', '10.0.0.x', '192.168.1.20:8080', ' 172.16.5 ', '8.8.8', '192.168', 'thermo.local', ''].map(netOf),
    ['192.168.1', '192.168.1', '192.168.1', '10.0.0', '192.168.1', '172.16.5', null, null, null, null]);
  const real = [globalThis.WebSocket, Object.getOwnPropertyDescriptor(globalThis, 'navigator')];
  const devices = { '192.168.1.35': 'RFRF000000000001', '192.168.1.4': 'RFTC000000000002', '192.168.1.9': 'RFLK000000000003', '192.168.1.7': 'XX' };
  const sent = [];
  let state = 'granted';
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { permissions: { query: async () => ({ state }) } } });
  globalThis.WebSocket = class {
    constructor(url) { this.host = new URL(url).hostname; this.readyState = 1; setTimeout(() => (devices[this.host] ? this.onopen() : this.onerror())); }
    send(data) { sent.push(new TextDecoder().decode(data).split('\0').slice(1, 3).join('/')); setTimeout(() => this.onmessage({ data: bytes(`${devices[this.host]}\0refresh\0config\0\0x\0`) })); }
    close() { this.readyState = 3; }
  };
  try {
    let last;
    const found = await scan('192.168.1', { step: (...x) => { last = x; } });
    assert.deepEqual(found.map((f) => [f.host, f.kind]), [['192.168.1.4', 'thermo'], ['192.168.1.9', 'reef'], ['192.168.1.35', 'flare']]);
    assert.deepEqual([last[0], last[1], [...new Set(sent)]], [254, 254, ['get/config']]); // fragt nur, wer dort ist
    let n = 0;
    await scan('192.168.1', { step: () => { n += 1; return false; } });
    assert.ok(n <= 100); // Blatt geschlossen: nichts Neues mehr anfangen
    state = 'denied';
    await assert.rejects(scan('192.168.1'), /gesperrt/);
  } finally { globalThis.WebSocket = real[0]; Object.defineProperty(globalThis, 'navigator', real[1]); }
});

test('Suche: gefundene Geräte den Einträgen zuordnen', () => {
  const entry = (id, d) => ({ id, type: 'g', data: device({ maker: 'reeffactory', ...d }) });
  const A = 'RFRF000000000001', B = 'RFRF000000000002';
  const flares = [{ host: '192.168.1.35', kind: 'flare', serial: A }, { host: '192.168.1.37', kind: 'flare', serial: B }];
  const links = (x) => entry('g:l', { model: 'Reef Flare Pro L', name: 'Links', host: '192.168.1.38', ...x });
  const rechts = (x) => entry('g:r', { model: 'Reef Flare Pro L', name: 'Rechts', host: '192.168.1.40', ...x });
  assert.deepEqual(matchFound(flares, [links(), rechts()]), ['', '']); // nicht raten
  assert.deepEqual(matchFound(flares, [links({ serial: B }), rechts({ serial: A })]), ['g:r', 'g:l']);
  assert.deepEqual(matchFound(flares, [links({ serial: B, host: '192.168.1.35' }), rechts()]), ['g:r', 'g:l']); // Seriennummer vor Adresse
  assert.deepEqual(matchFound([flares[0]], [links()]), ['g:l']);
  assert.deepEqual(matchFound([flares[0]], [links({ serial: B })]), ['']); // ein anderes Gerät
  assert.deepEqual(matchFound([{ host: '192.168.1.34', kind: 'thermo', serial: 'RFTC000000000001' }], [links(), entry('g:t', { model: 'Thermo Control', key: 'a'.repeat(64) })]), ['g:t']);
  assert.deepEqual([kindOf(device({ maker: 'redsea', model: 'ReefLED' })), kindOf(device({ maker: 'reeffactory', model: 'Level Keeper' })), kindOf(device({ maker: 'ghl', model: 'ProfiLux 4' }))], [null, 'reef', 'profilux']);
  assert.equal('serial' in device({ maker: 'reeffactory', serial: '<b>' }), false);
});
