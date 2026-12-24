// Cloudflare D1 als Attrappe über das SQLite von Node: führt die echten Abfragen aus push-service/worker.js aus.
import { DatabaseSync } from 'node:sqlite';

export function fakeD1() {
  const db = new DatabaseSync(':memory:');
  const prepare = (sql, args = []) => ({
    bind: (...a) => prepare(sql, a),
    // D1 nummeriert ?1, ?2 … wie SQLite, deshalb reicht die Reihenfolge
    all: async () => ({ results: db.prepare(sql).all(...args).map((r) => ({ ...r })) }),
    first: async (col) => { const r = db.prepare(sql).get(...args); return r === undefined ? null : col ? r[col] : { ...r }; },
    run: async () => { db.prepare(sql).run(...args); },
  });
  return { prepare, batch: async (list) => { for (const s of list) await s.run(); }, rows: () => db.prepare('SELECT * FROM devices ORDER BY id').all() };
}
