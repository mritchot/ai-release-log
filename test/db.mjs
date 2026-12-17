/** An in-memory database with the real schema, for the tests. */
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

/** The part of D1 the Worker uses. */
export function database() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('../migrations/', import.meta.url);
  for (const f of readdirSync(dir).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  const statement = (sql, args = []) => {
    const named = Object.fromEntries(args.map((v, i) => [`?${i + 1}`, v]).filter(([k]) => new RegExp(`\\${k}(?!\\d)`).test(sql)));
    return { bind: (...a) => statement(sql, a), run: async () => db.prepare(sql).run(named), all: async () => ({ results: db.prepare(sql).all(named) }), first: async () => db.prepare(sql).get(named) ?? null };
  };
  return { DB: { prepare: (sql) => statement(sql), batch: async (list) => { const out = []; for (const s of list) out.push(await s.all()); return out; } }, rows: (sql) => db.prepare(sql).all().map((r) => ({ ...r })) };
}
