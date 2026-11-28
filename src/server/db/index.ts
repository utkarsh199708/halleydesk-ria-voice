/* The database: PostgreSQL through `pg` when DATABASE_URL is set, otherwise PGlite
   (PostgreSQL compiled to WebAssembly, in process) under DATA_DIR, or in memory for tests.
   Both run the same SQL.

   Transactions follow the async call chain (AsyncLocalStorage): inside `tx`, every query
   made through this Db, also through the outer handle, joins the open transaction. That
   keeps nested calls in one unit of work, and it matters on PGlite, which has a single
   connection: a query from outside the transaction would wait for it forever. */
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdirSync } from 'node:fs';
import type { AppConfig, Db } from '../contracts.js';

export interface TxOptions {
  /** a read-only snapshot (REPEATABLE READ, READ ONLY); ignored when joining an open transaction */
  readOnly?: boolean;
}

export interface PlatformDb extends Db {
  /** run several statements without parameters (migrations) */
  exec(sql: string): Promise<void>;
  tx<T>(fn: (db: PlatformDb) => Promise<T>, opts?: TxOptions): Promise<T>;
  /** true when the calling code is inside a transaction of this database */
  inTransaction(): boolean;
}

type QueryFn = (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>;
interface Conn { query: QueryFn; exec(sql: string): Promise<void> }
interface Engine {
  kind: 'pg' | 'pglite';
  root: Conn;
  begin<T>(opts: TxOptions, fn: (c: Conn) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
interface Scope { open: boolean; db: PlatformDb }

const READ_ONLY = 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY';

class SqlDb implements PlatformDb {
  readonly kind: 'pg' | 'pglite';
  private als = new AsyncLocalStorage<Scope>();
  constructor(private engine: Engine) { this.kind = engine.kind; }

  private scope(): Scope | undefined {
    const s = this.als.getStore();
    return s && s.open ? s : undefined;
  }
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> {
    const s = this.scope();
    return s ? s.db.query<T>(sql, params) : this.engine.root.query(sql, params);
  }
  exec(sql: string): Promise<void> {
    const s = this.scope();
    return s ? s.db.exec(sql) : this.engine.root.exec(sql);
  }
  inTransaction(): boolean { return this.scope() !== undefined; }

  tx<T>(fn: (db: PlatformDb) => Promise<T>, opts: TxOptions = {}): Promise<T> {
    const s = this.scope();
    if (s) return fn(s.db);
    return this.engine.begin(opts, async (conn) => {
      const scope: Scope = { open: true, db: undefined as unknown as PlatformDb };
      const bound: PlatformDb = {
        kind: this.kind,
        query: <R>(sql: string, params?: unknown[]) => conn.query(sql, params) as Promise<{ rows: R[] }>,
        exec: (sql: string) => conn.exec(sql),
        tx: <R>(inner: (db: PlatformDb) => Promise<R>) => inner(bound),
        inTransaction: () => true,
        close: () => Promise.reject(new Error('close() cannot be called inside a transaction')),
      };
      scope.db = bound;
      try {
        return await this.als.run(scope, () => fn(bound));
      } finally {
        scope.open = false;
      }
    });
  }
  close(): Promise<void> { return this.engine.close(); }
}

async function pgEngine(url: string): Promise<Engine> {
  const pg = (await import('pg')).default;
  const pool = new pg.Pool({ connectionString: url, max: 10, idleTimeoutMillis: 30_000 });
  pool.on('error', () => { /* an idle client lost its connection; the pool replaces it */ });
  const wrap = (c: { query: (s: string, p?: unknown[]) => Promise<{ rows: any[] }> }): Conn => ({
    query: (sql, params) => c.query(sql, params as unknown[]).then((r) => ({ rows: r.rows })),
    exec: (sql) => c.query(sql).then(() => undefined),
  });
  return {
    kind: 'pg',
    root: wrap(pool),
    async begin(opts, fn) {
      const client = await pool.connect();
      let broken: Error | undefined;
      try {
        await client.query('BEGIN');
        if (opts.readOnly) await client.query(READ_ONLY);
        const out = await fn(wrap(client));
        await client.query('COMMIT');
        return out;
      } catch (err) {
        try { await client.query('ROLLBACK'); } catch (e) { broken = e as Error; }
        throw err;
      } finally {
        client.release(broken);
      }
    },
    close: () => pool.end(),
  };
}

async function pgliteEngine(dataDir: string): Promise<Engine> {
  const { PGlite } = await import('@electric-sql/pglite');
  const memory = dataDir === ':memory:' || dataDir === 'memory://';
  if (!memory) mkdirSync(dataDir, { recursive: true });
  const lite = memory ? new PGlite() : new PGlite(dataDir);
  await lite.waitReady;
  return {
    kind: 'pglite',
    root: {
      query: (sql, params) => lite.query(sql, params as any[]).then((r) => ({ rows: r.rows as any[] })),
      exec: (sql) => lite.exec(sql).then(() => undefined),
    },
    begin(opts, fn) {
      return lite.transaction(async (t) => {
        if (opts.readOnly) await t.query(READ_ONLY);
        return fn({
          query: (sql, params) => t.query(sql, params as any[]).then((r) => ({ rows: r.rows as any[] })),
          exec: (sql) => t.exec(sql).then(() => undefined),
        });
      });
    },
    close: () => lite.close(),
  };
}

export async function createDb(config: Pick<AppConfig, 'databaseUrl' | 'dataDir'>): Promise<PlatformDb> {
  const engine = config.databaseUrl ? await pgEngine(config.databaseUrl) : await pgliteEngine(config.dataDir);
  return new SqlDb(engine);
}

/** a timestamptz value from either driver as a Date */
export function asDate(v: unknown): Date | undefined {
  if (v === null || v === undefined) return undefined;
  if (v instanceof Date) return v;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? undefined : d;
}
