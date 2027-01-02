import test from 'node:test';
import assert from 'node:assert/strict';
import { today } from '../docs/js/calc.js';

test('Heute richtet sich nach der Zeitzone des Geräts', () => {
  const before = process.env.TZ;
  const day = (tz, iso) => { process.env.TZ = tz; return today(new Date(iso)); };
  try {
    const evening = '2026-12-24T23:30:00Z';
    assert.equal(day('Europe/Vienna', evening), '2026-12-25');
    assert.equal(day('America/Los_Angeles', evening), '2026-12-24');
    assert.equal(day('Australia/Sydney', '2026-12-24T14:00:00Z'), '2026-12-25');
    // Sommerzeit: 23:30 Uhr in Wien ist noch derselbe Tag
    assert.equal(day('Europe/Vienna', '2026-07-01T21:30:00Z'), '2026-07-01');
  } finally {
    if (before === undefined) delete process.env.TZ; else process.env.TZ = before;
  }
});
