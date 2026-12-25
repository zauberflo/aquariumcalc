import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanDevice, latest } from '../docs/js/devices.js';
import { isLan, parseFrame, parseGhl, plausible, read, stateOf, wayOf } from '../docs/js/direct.js';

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
      const s = typeof data === 'string' ? data : new TextDecoder().decode(data);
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
