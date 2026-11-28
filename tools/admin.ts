/* Server administration from the command line.

     npx tsx tools/admin.ts migrate
     npx tsx tools/admin.ts create-admin --email asha@broker.in --name "Asha Rao" [--password-stdin]
     npx tsx tools/admin.ts reset-password --email asha@broker.in [--password-stdin]
     npx tsx tools/admin.ts verify-audit [--check <entries:hash from an earlier check>]
     npx tsx tools/admin.ts list-users

   It reads DATABASE_URL (or DATA_DIR) like the server. Passwords are never taken as
   arguments, because arguments are visible to other users of the machine: give one on
   standard input with --password-stdin, or let the tool generate one and print it once. */
import type { Actor } from '../src/core/kernel.js';
import { createAuth } from '../src/server/auth/index.js';
import { verifyAudit } from '../src/server/db/audit.js';
import { createDb, type PlatformDb } from '../src/server/db/index.js';
import { migrate } from '../src/server/db/migrate.js';
import { createBus } from '../src/server/bus.js';
import { createRunner } from '../src/server/runner.js';

const TOOL: Actor = { id: 'admin-tool', name: 'Server administrator (command line)', role: 'system' };

function args(argv: string[]): { cmd?: string; opts: Record<string, string | true> } {
  const [cmd, ...rest] = argv;
  const opts: Record<string, string | true> = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (!a.startsWith('--')) continue;
    const next = rest[i + 1];
    if (next !== undefined && !next.startsWith('--')) { opts[a.slice(2)] = next; i++; } else opts[a.slice(2)] = true;
  }
  return { cmd, opts };
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '');
}

function need(opts: Record<string, string | true>, name: string): string {
  const v = opts[name];
  if (typeof v !== 'string' || !v.trim()) throw new Error(`--${name} is required`);
  return v.trim();
}

async function withDb<T>(fn: (db: PlatformDb) => Promise<T>): Promise<T> {
  const db = await createDb({ databaseUrl: process.env.DATABASE_URL || undefined, dataDir: process.env.DATA_DIR || './data' });
  try { return await fn(db); } finally { await db.close(); }
}

function authFor(db: PlatformDb) {
  const runner = createRunner({ db, commands: [], bus: createBus(), now: () => new Date() });
  return createAuth({ db, now: () => new Date(), record: runner.record });
}

const USAGE = `Usage: npx tsx tools/admin.ts <command>
  migrate                                     apply database migrations
  create-admin --email E --name N [--password-stdin]
  reset-password --email E [--password-stdin]
  verify-audit [--check N:HASH]               check the Activity log chain (and an earlier end)
  list-users`;

async function run(): Promise<number> {
  const { cmd, opts } = args(process.argv.slice(2));
  switch (cmd) {
    case 'migrate':
      return withDb(async (db) => {
        const done = await migrate(db);
        console.log(done.length ? 'Applied: ' + done.join(', ') : 'The database is up to date.');
        return 0;
      });
    case 'create-admin':
      return withDb(async (db) => {
        await migrate(db);
        const password = opts['password-stdin'] ? await readStdin() : undefined;
        const r = await authFor(db).createUser(TOOL, { email: need(opts, 'email'), name: need(opts, 'name'), role: 'admin', password });
        console.log(`Administrator created: ${r.user.name} <${r.user.email}>`);
        if (r.password) console.log(`Password (shown only now; a new one must be chosen at first sign-in): ${r.password}`);
        return 0;
      });
    case 'reset-password':
      return withDb(async (db) => {
        await migrate(db);
        const email = need(opts, 'email').toLowerCase();
        const auth = authFor(db);
        const user = (await auth.listUsers()).find((u) => u.email === email);
        if (!user) { console.error('No account has this email address.'); return 1; }
        const password = opts['password-stdin'] ? await readStdin() : undefined;
        const r = await auth.resetPassword(TOOL, user.id, password);
        console.log(`Password reset for ${r.user.name}. Their sessions were signed out.`);
        if (r.password) console.log(`New password (shown only now; a new one must be chosen at sign-in): ${r.password}`);
        return 0;
      });
    case 'verify-audit':
      return withDb(async (db) => {
        const r = await verifyAudit(db);
        if (!r.ok) {
          console.error(`The Activity log is broken at entry ${r.brokenAt}: ${r.reason}. ${r.count} entries before it are intact.`);
          return 2;
        }
        console.log(`The Activity log is intact: ${r.count} entries. End of the log: ${r.count}:${r.lastHash}`);
        const anchor = typeof opts.check === 'string' ? /^(\d+):([0-9a-f]{64})$/.exec(opts.check) : null;
        if (opts.check !== undefined && !anchor) { console.error('--check takes the "entries:hash" printed by an earlier check'); return 1; }
        if (anchor) {
          const { rows } = await db.query<{ hash: string }>('SELECT hash FROM audit_log WHERE seq = $1', [Number(anchor[1])]);
          if (rows[0]?.hash.trim() !== anchor[2]) {
            console.error(`Entry ${anchor[1]} no longer has the hash recorded earlier: the log was rewritten up to that point.`);
            return 2;
          }
          console.log(`Entry ${anchor[1]} still has the hash recorded earlier: nothing up to it has changed.`);
        } else {
          console.log('Keep the "entries:hash" above outside the server and pass it to a later check with --check.');
        }
        return 0;
      });
    case 'list-users':
      return withDb(async (db) => {
        const users = await authFor(db).listUsers();
        if (!users.length) { console.log('There are no accounts.'); return 0; }
        for (const u of users) {
          const state = u.disabled ? 'switched off' : u.lockedUntil && Date.parse(u.lockedUntil) > Date.now() ? 'locked' : 'active';
          console.log([u.email.padEnd(36), u.name.padEnd(28), u.role.padEnd(6), state.padEnd(12), u.lastLoginAt ?? 'never signed in'].join('  '));
        }
        return 0;
      });
    default:
      console.log(USAGE);
      return cmd ? 1 : 0;
  }
}

run().then((code) => process.exit(code), (err) => {
  console.error((err as Error).message ?? String(err));
  process.exit(1);
});
