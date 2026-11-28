/* Security review tests: the command walk for every role, sign-in that does not tell whether an
   account exists, the hashing limit, limits on guessing behind a session, what reaches the
   request log, the rate limiter's bounds and the limit on live-update streams. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Actor, CommandDef, Role } from '../../src/core/kernel.js';
import { commands as coreCommands } from '../../src/core/commands.js';
import { defaultRules } from '../../src/core/types.js';
import { AuthError, createAuth, type Auth } from '../../src/server/auth/index.js';
import { HashBusyError, HashGate } from '../../src/server/auth/passwords.js';
import { createBus } from '../../src/server/bus.js';
import { loadConfigWithNotes } from '../../src/server/config.js';
import type { PlatformDb } from '../../src/server/db/index.js';
import { cookieFrom, createApp } from '../../src/server/http/app.js';
import { createLogger, loggableUrl } from '../../src/server/http/logger.js';
import { addressKey, RateLimiter } from '../../src/server/http/security.js';
import { createRunner } from '../../src/server/runner.js';
import { opsCommands } from '../../src/server/scheduler/commands.js';
import { createVault } from '../../src/server/vault.js';
import { engines, FAST_SCRYPT, TEST_KEY, testConfig } from './helpers.js';

const ORIGIN = 'http://localhost:8080';
const PW = 'correct horse battery';
const SYS: Actor = { id: 'system', name: 'Automatic', role: 'system' };
const ROLES: Role[] = ['admin', 'desk', 'posp'];

interface World { app: FastifyInstance; db: PlatformDb; auth: Auth; logs: string[]; cookies: Record<Role, string> }

/** the real command registry behind the real HTTP layer */
async function world(over: { streamLimits?: { perPerson: number; inAll: number }; heartbeatMs?: number } = {}): Promise<World> {
  const db = await engines[0]!.open();
  const bus = createBus();
  const runner = createRunner({ db, commands: coreCommands, bus, now: () => new Date(), defaultRules });
  const auth = createAuth({ db, now: () => new Date(), record: runner.record, scrypt: FAST_SCRYPT });
  for (const [email, name, role] of [['asha@broker.in', 'Asha', 'admin'], ['arun@broker.in', 'Arun', 'desk'], ['priya@broker.in', 'Priya', 'posp']] as const) {
    await auth.createUser(SYS, { email, name, role, password: PW });
  }
  await db.query('UPDATE users SET must_change_password = false');
  const logs: string[] = [];
  const app = await createApp({
    config: testConfig({ logLevel: 'info' }), db, runner, vault: createVault(db, TEST_KEY), bus, auth,
    composition: { commands: coreCommands, exportsByName: {}, buildClientState: async () => ({}), mayAct: () => true },
    routes: [{ method: 'GET', path: '/hooks/probe', auth: 'public', handler: async () => ({ status: 200, body: 'ok' }) }],
    logger: createLogger('info', { write: (s) => logs.push(s) }), webRoot: '/nonexistent',
    ...over,
  });
  const cookies = {} as Record<Role, string>;
  for (const [role, email] of [['admin', 'asha@broker.in'], ['desk', 'arun@broker.in'], ['posp', 'priya@broker.in']] as const) {
    const r = await app.inject({ method: 'POST', url: '/api/login', headers: { origin: ORIGIN, 'x-requested-with': 'fetch' }, payload: { email, password: PW } });
    expect(r.statusCode).toBe(200);
    cookies[role] = 'hd_session=' + cookieFrom(r.headers['set-cookie'], 'hd_session');
  }
  return { app, db, auth, logs, cookies };
}

describe('every command, as every role', () => {
  let w: World;
  beforeAll(async () => { w = await world(); });
  afterAll(async () => { await w.app.close(); await w.db.close(); });
  const run = (name: string, role: Role) => w.app.inject({
    method: 'POST', url: '/api/cmd/' + name, payload: {},
    headers: { origin: ORIGIN, 'x-requested-with': 'fetch', cookie: w.cookies[role] },
  });
  const ROLE_REFUSAL = /This needs a different role/;

  it('refuses the system-only commands to every person, and follows each allow list for the rest', async () => {
    const all: CommandDef[] = [...coreCommands, ...opsCommands];
    expect(all.length).toBeGreaterThanOrEqual(37);
    const systemOnly = all.filter((c) => c.allow !== 'any' && c.allow.length === 0).map((c) => c.name);
    // the commands the brief names as the system's own must be among them
    for (const n of ['calls.applyReport', 'payments.confirm', 'replies.record', 'handover.expire', 'ops.closeStart', 'ops.trimTranscripts']) expect(systemOnly).toContain(n);
    for (const c of all) {
      for (const role of ROLES) {
        const r = await run(c.name, role);
        const body = r.json() as { ok: boolean; error?: { code: string; message: string } };
        const ops = opsCommands.includes(c);
        if (c.name === 'import.load') { expect(r.statusCode, c.name).toBe(404); continue; }
        if (ops) {
          // the scheduler's own commands are not registered with the HTTP runner at all
          expect([r.statusCode, body.error?.code], c.name + ' as ' + role).toEqual([404, 'not_found']);
          continue;
        }
        const allowed = c.allow === 'any' || c.allow.includes(role);
        if (allowed) {
          expect(body.error?.message ?? '', c.name + ' as ' + role).not.toMatch(ROLE_REFUSAL);
        } else {
          expect([r.statusCode, body.error?.code], c.name + ' as ' + role).toEqual([403, 'forbidden']);
          expect(body.error?.message, c.name + ' as ' + role).toMatch(ROLE_REFUSAL);
        }
      }
    }
  });

  it('does not list a command a role may not run', async () => {
    for (const role of ROLES) {
      const r = await w.app.inject({ method: 'GET', url: '/api/commands', headers: { cookie: w.cookies[role] } });
      const names = (r.json() as { commands: { name: string }[] }).commands.map((c) => c.name);
      for (const n of ['calls.applyReport', 'payments.confirm', 'replies.record', 'handover.expire']) expect(names).not.toContain(n);
      if (role === 'posp') for (const n of ['records.forget', 'rules.update', 'team.add', 'export.download', 'payments.record']) expect(names).not.toContain(n);
    }
  });
});

describe('sign-in does not tell whether an account exists', () => {
  it('locks an address no account has after the same number of failures, with the same answer', async () => {
    const db = await engines[0]!.open();
    let t = Date.parse('2026-11-20T04:30:00Z');
    const runner = createRunner({ db, commands: [], bus: createBus(), now: () => new Date(t) });
    const auth = createAuth({ db, now: () => new Date(t), record: runner.record, scrypt: FAST_SCRYPT });
    await auth.createUser(SYS, { email: 'asha@broker.in', name: 'Asha', role: 'admin', password: PW });
    const answers = async (email: string) => {
      const out: string[] = [];
      for (let i = 0; i < 7; i++) {
        const e = await auth.login(email, 'wrong password ' + i).catch((x: AuthError) => x) as AuthError;
        out.push(e.code + ':' + e.message + ':' + (e.retryAfterSec ?? ''));
      }
      return out;
    };
    const known = await answers('asha@broker.in');
    const unknown = await answers('nobody@broker.in');
    expect(unknown).toEqual(known);
    expect(known.slice(4)).toEqual(['locked:Too many failed attempts. Try again in 1 minute.:60', expect.stringMatching(/^locked:/), expect.stringMatching(/^locked:/)]);
    t += 61_000;
    expect(((await auth.login('nobody@broker.in', 'again').catch((x: AuthError) => x)) as AuthError).retryAfterSec).toBe(120);
    await db.close();
  });

  it('checks a password even when the account is locked, so the refusal takes as long as any other', async () => {
    const db = await engines[0]!.open();
    const runner = createRunner({ db, commands: [], bus: createBus(), now: () => new Date() });
    let hashes = 0;
    const gate = new HashGate();
    const counting = { ...gate, run: <T>(fn: () => Promise<T>) => { hashes++; return gate.run(fn); } } as HashGate;
    const auth = createAuth({ db, now: () => new Date(), record: runner.record, scrypt: FAST_SCRYPT, hashGate: counting });
    await auth.createUser(SYS, { email: 'asha@broker.in', name: 'Asha', role: 'admin', password: PW });
    for (let i = 0; i < 5; i++) await auth.login('asha@broker.in', 'wrong ' + i).catch(() => undefined);
    const before = hashes;
    await expect(auth.login('asha@broker.in', 'wrong again')).rejects.toMatchObject({ code: 'locked' });
    expect(hashes).toBe(before + 1);
    await db.close();
  });
});

describe('password hashing under a flood', () => {
  it('runs a bounded number of hashes at once and refuses more than it can queue', async () => {
    const gate = new HashGate(1, 1);
    let release!: () => void;
    const first = gate.run(() => new Promise<void>((r) => { release = r; }));
    const second = gate.run(async () => 'second');
    await expect(gate.run(async () => 'third')).rejects.toBeInstanceOf(HashBusyError);
    release();
    await first;
    expect(await second).toBe('second');
    expect(await gate.run(async () => 'later')).toBe('later');
  });

  it('answers sign-in with 503 busy, not a queue without end', async () => {
    const db = await engines[0]!.open();
    const runner = createRunner({ db, commands: [], bus: createBus(), now: () => new Date() });
    const gate = new HashGate(1, 0);
    const auth = createAuth({ db, now: () => new Date(), record: runner.record, scrypt: FAST_SCRYPT, hashGate: gate });
    const app = await createApp({
      config: testConfig(), db, runner, vault: createVault(db, TEST_KEY), bus: createBus(), auth,
      composition: { commands: [], exportsByName: {}, buildClientState: async () => ({}), mayAct: () => true },
      logger: createLogger('error', { write: () => undefined }), webRoot: '/nonexistent',
    });
    let release!: () => void;
    const held = gate.run(() => new Promise<void>((r) => { release = r; }));
    const r = await app.inject({ method: 'POST', url: '/api/login', headers: { origin: ORIGIN, 'x-requested-with': 'fetch' }, payload: { email: 'a@b.in', password: 'whatever it is' } });
    expect([r.statusCode, r.json().error.code, r.headers['retry-after']]).toEqual([503, 'busy', '5']);
    release(); await held;
    await app.close(); await db.close();
  });
});

describe('guessing the password behind a session', () => {
  it('ends the session after five wrong current passwords', async () => {
    const w = await world();
    const post = (body: unknown) => w.app.inject({ method: 'POST', url: '/api/password', payload: body as object, headers: { origin: ORIGIN, 'x-requested-with': 'fetch', cookie: w.cookies.posp } });
    for (let i = 0; i < 4; i++) expect((await post({ current: 'guess number ' + i, next: 'a brand new password' })).statusCode).toBe(400);
    const fifth = await post({ current: 'guess number 5', next: 'a brand new password' });
    expect([fifth.statusCode, fifth.json().error.code]).toEqual([401, 'signed_out']);
    expect((await w.app.inject({ method: 'GET', url: '/api/me', headers: { cookie: w.cookies.posp } })).statusCode).toBe(401);
    await w.app.close(); await w.db.close();
  });
});

describe('what the request log keeps of an address', () => {
  it('drops the query and the secret parts of carrier addresses', () => {
    expect(loggableUrl('/hooks/whatsapp?hub.mode=subscribe&hub.verify_token=s3cret&hub.challenge=1')).toBe('/hooks/whatsapp');
    expect(loggableUrl('/voice/exotel/status/C42/9f8e7d6c5b4a')).toBe('/voice/exotel/status/[hidden]');
    expect(loggableUrl('/voice/twilio/stream?callId=C1&t=tok')).toBe('/voice/twilio/stream');
    expect(loggableUrl('/api/import?fileName=list.csv')).toBe('/api/import');
  });

  it('writes no query string to the log of a real request', async () => {
    const w = await world();
    await w.app.inject({ method: 'GET', url: '/hooks/probe?hub.verify_token=never-in-the-log&x=9876543210' });
    const all = w.logs.join('\n');
    expect(all).toContain('/hooks/probe');
    expect(all).not.toContain('never-in-the-log');
    expect(all).not.toContain('9876543210');
    await w.app.close(); await w.db.close();
  });
});

describe('sign-in rate limits', () => {
  it('holds a bounded number of keys and counts an IPv6 /64 as one address', () => {
    const t = 0;
    const lim = new RateLimiter(2, 60_000, () => t, 100);
    for (let i = 0; i < 1000; i++) lim.hit('k' + i);
    expect((lim as unknown as { hits: Map<string, unknown> }).hits.size).toBeLessThanOrEqual(100);
    expect(addressKey('2001:db8:1:2:aaaa::1')).toBe(addressKey('2001:db8:1:2:bbbb:cccc:dddd:eeee'));
    expect(addressKey('2001:db8:1:3::1')).not.toBe(addressKey('2001:db8:1:2::1'));
    expect(addressKey('::ffff:10.0.0.7')).toBe('10.0.0.7');
    expect(addressKey('10.0.0.7')).toBe('10.0.0.7');
  });
});

describe('live-update streams', () => {
  it('refuses more streams than allowed for one person, and frees a place when one closes', async () => {
    const w = await world({ streamLimits: { perPerson: 2, inAll: 3 }, heartbeatMs: 10_000 });
    const open = async (role: Role) => {
      const ac = new AbortController();
      const r = await w.app.inject({ method: 'GET', url: '/api/events', headers: { cookie: w.cookies[role] }, payloadAsStream: true, signal: ac.signal });
      if (r.statusCode === 200) { const s = r.stream(); s.on('data', () => undefined); s.on('error', () => undefined); }
      return { status: r.statusCode, close: () => ac.abort() };
    };
    const a = await open('posp');
    const b = await open('posp');
    expect([a.status, b.status]).toEqual([200, 200]);
    expect((await open('posp')).status).toBe(429);
    const c = await open('desk');
    expect(c.status).toBe(200);
    expect((await open('admin')).status).toBe(503);
    a.close();
    await new Promise((r) => setTimeout(r, 50));
    const d = await open('posp');
    expect(d.status).toBe(200);
    for (const s of [b, c, d]) s.close();
    await w.app.close(); await w.db.close();
  });
});

describe('production settings', () => {
  it('refuses to start in demo mode', () => {
    expect(() => loadConfigWithNotes({ APP_ENV: 'production', DEMO: 'true', DATA_KEY: TEST_KEY, PUBLIC_URL: 'https://renewals.example.in', DATA_DIR: '/data' }))
      .toThrow(/DEMO=true cannot be used with APP_ENV=production/);
  });
});
