/* Migrations: ordered .sql files in ./migrations, each applied once and recorded with a
   checksum. A file that was changed after it was applied stops the start, because the
   database would no longer match what the code expects. */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { PlatformDb } from './index.js';

export interface Migration { id: string; sql: string; checksum: string }

/* The build (tsc) does not copy .sql files; when running from dist, look in the source tree
   as well. The deployment copies src/server/db/migrations next to the built module. */
function migrationsDir(): string {
  const candidates = [
    fileURLToPath(new URL('./migrations/', import.meta.url)),
    fileURLToPath(new URL('../../../src/server/db/migrations/', import.meta.url)),
  ];
  const found = candidates.find((d) => existsSync(d));
  if (!found) throw new Error('The database migrations folder was not found; looked in: ' + candidates.join(', '));
  return found;
}

export function loadMigrations(dir: string = migrationsDir()): Migration[] {
  return readdirSync(dir)
    .filter((f) => /^\d{3,}_[a-z0-9_]+\.sql$/.test(f))
    .sort()
    .map((f) => {
      const sql = readFileSync(dir + '/' + f, 'utf8');
      return { id: f.replace(/\.sql$/, ''), sql, checksum: createHash('sha256').update(sql).digest('hex') };
    });
}

const LEDGER = `CREATE TABLE IF NOT EXISTS schema_migrations (
  id text PRIMARY KEY, checksum char(64) NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`;

/** apply every migration not yet applied; returns the ids applied now */
export async function migrate(db: PlatformDb, migrations: Migration[] = loadMigrations()): Promise<string[]> {
  await db.exec(LEDGER);
  return db.tx(async (t) => {
    // one migrating process at a time, also when several servers start together
    await t.query('LOCK TABLE schema_migrations IN EXCLUSIVE MODE');
    const { rows } = await t.query<{ id: string; checksum: string }>('SELECT id, checksum FROM schema_migrations');
    const applied = new Map(rows.map((r) => [r.id, r.checksum.trim()]));
    const done: string[] = [];
    for (const m of migrations) {
      const sum = applied.get(m.id);
      if (sum !== undefined) {
        if (sum !== m.checksum) throw new Error(`Migration ${m.id} was changed after it was applied. Add a new migration instead of editing an applied one.`);
        continue;
      }
      await t.exec(m.sql);
      await t.query('INSERT INTO schema_migrations (id, checksum) VALUES ($1, $2)', [m.id, m.checksum]);
      done.push(m.id);
    }
    return done;
  });
}

/** for /readyz: migrations known to the code but not applied to the database */
export async function pendingMigrations(db: PlatformDb, migrations: Migration[] = loadMigrations()): Promise<string[]> {
  const exists = await db.query<{ t: string | null }>(`SELECT to_regclass('schema_migrations')::text AS t`);
  if (!exists.rows[0]?.t) return migrations.map((m) => m.id);
  const { rows } = await db.query<{ id: string }>('SELECT id FROM schema_migrations');
  const have = new Set(rows.map((r) => r.id));
  return migrations.filter((m) => !have.has(m.id)).map((m) => m.id);
}
