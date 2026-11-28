import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Actor } from '../../src/core/kernel.js';
import { createAuth, type Auth } from '../../src/server/auth/index.js';
import { createBus } from '../../src/server/bus.js';
import type { Bus, PhoneVault, RouteDef } from '../../src/server/contracts.js';
import type { PlatformDb } from '../../src/server/db/index.js';
import { PgStore } from '../../src/server/db/store.js';
import { cookieFrom, createApp, sessionCookieName } from '../../src/server/http/app.js';
import type { AppDeps } from '../../src/server/http/context.js';
import { createLogger } from '../../src/server/http/logger.js';
import { createRunner, type PlatformRunner } from '../../src/server/runner.js';
import { createVault } from '../../src/server/vault.js';
import { engines, FAST_SCRYPT, FIXED_NOW, loose, TEST_KEY, testCommands, testConfig, testRules } from './helpers.js';

const ORIGIN = 'http://localhost:8080';
const PW = 'correct horse battery';

interface World { app: FastifyInstance; db: PlatformDb; auth: Auth; runner: PlatformRunner; vault: PhoneVault; bus: Bus; logs: string[] }

async function world(over: Partial<AppDeps> = {}): Promise<World> {
  const db = await engines[0]!.open();
  const bus = createBus();
  const runner = createRunner({ db, commands: testCommands, bus, now: () => FIXED_NOW, defaultRules: testRules });
  const auth = createAuth({ db, now: () => new Date(), record: runner.record, scrypt: FAST_SCRYPT });
  const vault = createVault(db, TEST_KEY);
  const logs: string[] = [];
  const sys: Actor = { id: 'system', name: 'Automatic', role: 'system' };
  for (const [email, name, role] of [['asha@broker.in', 'Asha', 'admin'], ['arun@broker.in', 'Arun', 'desk'], ['priya@broker.in', 'Priya', 'posp']] as const) {
    await auth.createUser(sys, { email, name, role, password: PW });
  }
  await db.query('UPDATE users SET must_change_password = false');
  const routes: RouteDef[] = [
    { method: 'POST', path: '/hooks/test', auth: 'public', handler: async (req) => ({ status: 200, headers: { 'content-type': 'text/plain', 'set-cookie': 'x=1' }, body: 'raw=' + req.rawBody }) },
    { method: 'POST', path: '/api/sim/reply', auth: 'session', handler: async (req) => ({ status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: req.actor?.name, body: req.body }) }) },
  ];
  const app = await createApp({
    config: testConfig(), db, runner, vault, bus, auth,
    composition: {
      commands: testCommands,
      exportsByName: {
        notes: async (store, _rules, actor, _now, q) => ({
          filename: 'notes.csv', contentType: 'text/csv; charset=utf-8',
          body: 'id,text\n' + (await loose(store).list('note')).map((n) => `${n.id},${n.text}`).join('\n') + `\nby,${actor.name}\nq,${q.month ?? ''}\nleak,9876543210`,
        }),
        consent: async (_store, _rules, actor) => ({ filename: 'consent.csv', contentType: 'text/csv; charset=utf-8', body: 'by\n' + actor.name }),
      },
      buildClientState: async (store, rules, actor, now) => ({ me: actor.name, notes: (await loose(store).list('note')).length, rules, now: now.toISOString() }),
      mayAct: (actor, owner) => actor.role !== 'posp' || actor.name === owner,
    },
    routes, status: () => [{ part: 'Calls and messages', ok: false, detail: 'not connected' }],
    logger: createLogger('info', { write: (s) => logs.push(s) }),
    webRoot: '/nonexistent', heartbeatMs: 40, now: () => FIXED_NOW,
    ...over,
  });
  return { app, db, auth, runner, vault, bus, logs };
}

describe('HTTP API', () => {
  let w: World;
  const cookies: Record<string, string> = {};
  beforeAll(async () => {
    w = await world();
    for (const who of ['asha', 'arun', 'priya']) cookies[who] = await signIn(w.app, `${who}@broker.in`);
  });
  afterAll(async () => { await w.app.close(); await w.db.close(); });

  async function signIn(app: FastifyInstance, email: string, password = PW): Promise<string> {
    const r = await app.inject({ method: 'POST', url: '/api/login', headers: { origin: ORIGIN, 'x-requested-with': 'fetch' }, payload: { email, password } });
    expect(r.statusCode).toBe(200);
    return 'hd_session=' + cookieFrom(r.headers['set-cookie'], 'hd_session');
  }
  const post = (url: string, who: string | undefined, payload: unknown, extra: Record<string, string> = {}) => w.app.inject({
    method: 'POST', url, payload: payload as object,
    headers: { origin: ORIGIN, 'x-requested-with': 'fetch', ...(who ? { cookie: cookies[who]! } : {}), ...extra },
  });
  const get = (url: string, who?: string) => w.app.inject({ method: 'GET', url, headers: who ? { cookie: cookies[who]! } : {} });
  /** downloads are fetched by the screens with the same header as changes */
  const download = (url: string, who: string, extra: Record<string, string> = {}) => w.app.inject({ method: 'GET', url, headers: { cookie: cookies[who]!, 'x-requested-with': 'fetch', ...extra } });

  it('needs a signed-in person for everything under /api except sign-in', async () => {
    for (const r of [await get('/api/state'), await get('/api/me'), await post('/api/cmd/test.note', undefined, { policyNo: 'P1', text: 'x' }), await get('/api/events')]) {
      expect(r.statusCode).toBe(401);
      expect(r.json()).toEqual({ ok: false, error: { code: 'signed_out', message: 'Please sign in.' } });
    }
  });

  it('sets an HttpOnly, SameSite=Lax session cookie and answers who is signed in', async () => {
    const r = await w.app.inject({ method: 'POST', url: '/api/login', headers: { origin: ORIGIN, 'x-requested-with': 'fetch' }, payload: { email: 'arun@broker.in', password: PW } });
    const c = String(r.headers['set-cookie']);
    expect(c).toMatch(/^hd_session=[A-Za-z0-9_-]{43};/);
    expect(c).toMatch(/HttpOnly/);
    expect(c).toMatch(/SameSite=Lax/);
    expect(c).not.toMatch(/Secure/);
    const me = (await get('/api/me', 'arun')).json();
    expect(me).toMatchObject({ ok: true, user: { name: 'Arun', role: 'desk', email: 'arun@broker.in', mustChangePassword: false } });
    const bad = await w.app.inject({ method: 'POST', url: '/api/login', headers: { origin: ORIGIN, 'x-requested-with': 'fetch' }, payload: { email: 'arun@broker.in', password: 'wrong password' } });
    expect(bad.statusCode).toBe(401);
    expect(bad.json().error).toEqual({ code: 'wrong_password', message: 'The email or password is wrong.' });
  });

  it('refuses changes from another site and changes without the X-Requested-With header', async () => {
    const evil = await post('/api/cmd/test.note', 'asha', { policyNo: 'P1', text: 'x' }, { origin: 'https://evil.example' });
    expect(evil.statusCode).toBe(403);
    expect(evil.json().error.code).toBe('cross_origin');
    const site = await w.app.inject({ method: 'POST', url: '/api/cmd/test.note', payload: { policyNo: 'P1', text: 'x' }, headers: { cookie: cookies.asha!, 'sec-fetch-site': 'cross-site', 'x-requested-with': 'fetch' } });
    expect(site.statusCode).toBe(403);
    const noHeader = await w.app.inject({ method: 'POST', url: '/api/cmd/test.note', payload: { policyNo: 'P1', text: 'x' }, headers: { cookie: cookies.asha!, origin: ORIGIN } });
    expect(noHeader.statusCode).toBe(403);
    expect(noHeader.json().error.message).toMatch(/X-Requested-With/);
    const login = await w.app.inject({ method: 'POST', url: '/api/login', headers: { origin: 'https://evil.example', 'x-requested-with': 'fetch' }, payload: { email: 'asha@broker.in', password: PW } });
    expect(login.statusCode).toBe(403);
    expect((await new PgStore(w.db).listAudit({ policyNo: 'P1' })).length).toBe(0);
  });

  it('runs a command and maps refusals to 400, 403, 404 and 409', async () => {
    const ok = await post('/api/cmd/test.note', 'priya', { policyNo: 'P1', text: 'Customer asked for Tamil' });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ ok: true, result: { id: 'N1' } });
    const bad = await post('/api/cmd/test.note', 'priya', { policyNo: 'P1' });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error).toEqual({ code: 'bad_request', message: 'Please check the request. text: is missing.' });
    expect((await post('/api/cmd/test.call', 'priya', { policyNo: 'P1' })).statusCode).toBe(403);
    expect((await post('/api/cmd/no.such', 'asha', {})).statusCode).toBe(404);
    // the import only through its own route, which stores the numbers
    expect((await post('/api/cmd/import.load', 'asha', { csv: 'a', fileName: 'a.csv' })).json().error.message).toBe('This action is done through POST /api/import.');
    const conflict = await post('/api/cmd/test.fail', 'asha', { policyNo: 'P1' });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().error).toEqual({ code: 'conflict', message: 'This policy was changed by someone else. Reload and try again.' });
  });

  it('tells the client nothing internal when the system fails, and logs it without the phone number', async () => {
    const r = await post('/api/cmd/test.fail', 'asha', { policyNo: 'P1', as: 'system' });
    expect(r.statusCode).toBe(500);
    const body = r.json();
    expect(body.error.code).toBe('internal');
    expect(body.error.message).toContain(String(r.headers['x-request-id']));
    expect(r.body).not.toMatch(/relation|stack|at |\.ts/);
    const line = w.logs.find((l) => l.includes('request failed'))!;
    expect(line).toContain('relation \\"x\\" does not exist for 98XXX XX210');
    expect(w.logs.join('')).not.toContain('9876543210');
  });

  it('never sends a field named secrets, and masks a full number that slipped into a reply', async () => {
    const r = await post('/api/cmd/test.leaky', 'asha', {});
    expect(r.json()).toEqual({ ok: true, result: { count: 1, nested: { note: 'call 98XXX XX210 today' } } });
    expect(r.body).not.toContain('9876543210');
  });

  it('sends the state built for the person', async () => {
    const r = await get('/api/state', 'priya');
    expect(r.json()).toMatchObject({ ok: true, state: { me: 'Priya', notes: 1, rules: testRules(), now: FIXED_NOW.toISOString() } });
    expect(r.json().sync).toEqual({ version: expect.any(Number), epoch: expect.any(String) });
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it('puts security headers on every reply', async () => {
    const r = await get('/healthz');
    expect(r.json()).toEqual({ ok: true });
    const csp = String(r.headers['content-security-policy']);
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-frame-options']).toBe('DENY');
    expect(r.headers['x-request-id']).toBeTruthy();
    const nf = await get('/api/nothing-here', 'asha');
    expect(nf.statusCode).toBe(404);
    expect(nf.json().error.code).toBe('not_found');
  });

  it('reports readiness with the database, the schema and the operations status', async () => {
    const r = await get('/readyz', 'asha');
    expect(r.statusCode).toBe(200);
    expect(r.json().parts).toEqual([
      { part: 'Database', ok: true, detail: 'built-in database open' },
      { part: 'Database schema', ok: true, detail: 'up to date' },
      { part: 'Calls and messages', ok: false, detail: 'not connected' },
    ]);
  });

  it('tells anyone else only which parts are ready, not how they are set up', async () => {
    for (const who of [undefined, 'arun', 'priya']) {
      const r = await get('/readyz', who);
      expect(r.statusCode).toBe(200);
      expect(r.json().parts).toEqual([
        { part: 'Database', ok: true }, { part: 'Database schema', ok: true }, { part: 'Calls and messages', ok: false },
      ]);
    }
  });

  it('imports a list, keeps the numbers only in the vault, and records the rejected rows masked', async () => {
    const csv = 'policy_no,name,phone\nHD-1,Ravi,9876543210\nHD-2,Meena,9123456780\n,Nobody,9988776655\nHD-4,Bad,12345';
    expect((await post('/api/import', 'arun', { csv, fileName: 'list.csv' })).statusCode).toBe(403);
    const r = await post('/api/import', 'asha', { csv, fileName: 'C:\\Users\\asha\\list.csv' });
    expect(r.statusCode).toBe(200);
    const result = r.json().result;
    expect(result).toEqual({ imported: 2, rejected: 2, batchId: 'imp-00001', rejectsUrl: '/api/import/imp-00001/rejects' });
    expect(r.body).not.toMatch(/9876543210|9123456780|9988776655/);
    expect(await w.vault.get('HD-1')).toBe('+919876543210');
    expect(await w.vault.findPolicies('+919123456780')).toEqual(['HD-2']);
    const everything = JSON.stringify((await w.db.query('SELECT * FROM docs')).rows) + JSON.stringify((await w.db.query('SELECT * FROM import_batches')).rows)
      + JSON.stringify((await w.db.query('SELECT * FROM audit_log')).rows) + JSON.stringify((await w.db.query('SELECT * FROM jobs')).rows);
    expect(everything).not.toMatch(/9876543210|9123456780|9988776655/);
    const rej = await download('/api/import/imp-00001/rejects', 'asha');
    expect(rej.statusCode).toBe(200);
    expect(rej.headers['content-disposition']).toMatch(/^attachment; filename="rejected-rows-imp-00001.csv"/);
    expect(rej.body).toContain(',Nobody,99XXX XX655,');
    expect((await new PgStore(w.db).listAudit({ limit: 1 }))[0]!.text).toBe('Asha downloaded the rejected rows of the import of list.csv (imp-00001).');
    expect((await download('/api/import/imp-99999/rejects', 'asha')).statusCode).toBe(404);
  });

  it('rolls the import back when the numbers cannot be stored', async () => {
    const broken = await world({ vault: { put: async () => { throw new Error('vault down'); }, get: async () => undefined, findPolicies: async () => [], remove: async () => undefined } });
    const c = await (async () => {
      const r = await broken.app.inject({ method: 'POST', url: '/api/login', headers: { origin: ORIGIN, 'x-requested-with': 'fetch' }, payload: { email: 'asha@broker.in', password: PW } });
      return 'hd_session=' + cookieFrom(r.headers['set-cookie'], 'hd_session');
    })();
    const r = await broken.app.inject({ method: 'POST', url: '/api/import', headers: { origin: ORIGIN, 'x-requested-with': 'fetch', cookie: c, 'content-type': 'text/csv' }, payload: 'policy_no,name,phone\nHD-9,Ravi,9876543210', query: { fileName: 'a.csv' } });
    expect(r.statusCode).toBe(500);
    expect(await loose(new PgStore(broken.db)).get('policy', 'HD-9')).toBeUndefined();
    expect((await broken.db.query('SELECT * FROM import_batches')).rows).toEqual([]);
    await broken.app.close(); await broken.db.close();
  });

  it('sends a download as an attachment and writes it to the Activity log', async () => {
    const r = await download('/api/export/notes?month=2026-11', 'arun');
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(r.headers['content-disposition']).toMatch(/^attachment; filename="notes.csv"/);
    expect(r.body).toContain('N1,Customer asked for Tamil');
    expect(r.body).toContain('q,2026-11');
    expect(r.body).toContain('leak,98XXX XX210');
    expect((await new PgStore(w.db).listAudit({ who: 'Arun', limit: 1 }))[0]).toMatchObject({ action: 'export', text: 'Arun downloaded notes.csv.' });
    expect((await download('/api/export/constructor', 'arun')).statusCode).toBe(404);
    expect((await download('/api/export/nothing', 'arun')).statusCode).toBe(404);
  });

  it('keeps a full number a person typed out of records and the Activity log', async () => {
    const r = await post('/api/cmd/test.note', 'priya', { policyNo: 'P-TYPED', text: 'Customer says call +91 98765 43210 after 6' });
    expect(r.statusCode).toBe(200);
    const note = await loose(new PgStore(w.db)).get('note', r.json().result.id);
    expect(note.text).toBe('Customer says call 98XXX XX210 after 6');
    await w.runner.record({ name: 'Priya', role: 'posp' }, 'note', 'Priya wrote 9876543210 in a note.', 'P-TYPED');
    const last = (await new PgStore(w.db).listAudit({ policyNo: 'P-TYPED', limit: 1 }))[0]!;
    expect(last.text).toBe('Priya wrote 98XXX XX210 in a note.');
    const { rows } = await w.db.query<{ text: string }>('SELECT text FROM audit_log');
    expect(rows.map((x) => x.text).join('\n')).not.toMatch(/9876543210|98765 43210/);
  });

  it('keeps downloads to the roles that may export, and to this application\'s own pages', async () => {
    const before = (await new PgStore(w.db).listAudit({ limit: 1000 })).length;
    const posp = await download('/api/export/notes', 'priya');
    expect(posp.statusCode).toBe(403);
    expect(JSON.parse(posp.body).error.code).toBe('forbidden');
    expect(posp.body).not.toContain('N1');
    // opened by a link on another site, or without the screens' header: refused before anything is written
    expect((await download('/api/export/notes', 'arun', { 'sec-fetch-site': 'cross-site' })).statusCode).toBe(403);
    expect((await get('/api/export/notes', 'arun')).statusCode).toBe(403);
    expect((await get('/api/import/imp-00001/rejects', 'asha')).statusCode).toBe(403);
    expect((await new PgStore(w.db).listAudit({ limit: 1000 })).length).toBe(before);
    // the consent register is open to everyone, like the core's consent.export
    expect((await download('/api/export/consent', 'priya')).statusCode).toBe(200);
  });

  it('lets administrators manage accounts and nobody else, never showing a hash', async () => {
    expect((await get('/api/users', 'arun')).statusCode).toBe(403);
    const list = await get('/api/users', 'asha');
    expect(list.json().users.map((u: { name: string }) => u.name)).toEqual(['Arun', 'Asha', 'Priya']);
    expect(list.body).not.toMatch(/scrypt|hash/i);
    const created = await post('/api/users', 'asha', { email: 'ravi@broker.in', name: 'Ravi', role: 'posp' });
    expect(created.statusCode).toBe(201);
    const { user, password } = created.json();
    expect(password).toMatch(/^[A-Za-z0-9]{20}$/);
    expect((await post(`/api/users/${user.id}`, 'asha', { role: 'desk' })).json().user.role).toBe('desk');
    expect((await post(`/api/users/${user.id}`, 'asha', { role: 'owner' })).statusCode).toBe(400);

    // a new person must choose their own password before anything else
    const c = await signIn(w.app, 'ravi@broker.in', password);
    const blocked = await w.app.inject({ method: 'GET', url: '/api/state', headers: { cookie: c } });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe('password_change_required');
    const changed = await w.app.inject({ method: 'POST', url: '/api/password', headers: { cookie: c, origin: ORIGIN, 'x-requested-with': 'fetch' }, payload: { current: password, next: 'ravi chose this one' } });
    expect(changed.json().user.mustChangePassword).toBe(false);
    expect((await w.app.inject({ method: 'GET', url: '/api/state', headers: { cookie: c } })).statusCode).toBe(200);

    expect((await post(`/api/users/${user.id}/disable`, 'asha', {})).json().user.disabled).toBe(true);
    expect((await w.app.inject({ method: 'GET', url: '/api/me', headers: { cookie: c } })).statusCode).toBe(401);
    const reset = (await post(`/api/users/${user.id}/password`, 'asha', {})).json();
    expect(reset.password).toMatch(/^[A-Za-z0-9]{20}$/);
  });

  it('mounts contributed routes: public ones get the raw body without a session; session ones need sign-in', async () => {
    const hook = await w.app.inject({ method: 'POST', url: '/hooks/test', headers: { origin: 'https://provider.example', 'content-type': 'application/x-www-form-urlencoded' }, payload: 'CallSid=CA1&Status=completed' });
    expect(hook.statusCode).toBe(200);
    expect(hook.body).toBe('raw=CallSid=CA1&Status=completed');
    expect(hook.headers['set-cookie']).toBeUndefined();
    expect((await post('/api/sim/reply', undefined, { text: 'yes' })).statusCode).toBe(401);
    const sim = await post('/api/sim/reply', 'priya', { text: 'yes' });
    expect(sim.json()).toEqual({ by: 'Priya', body: { text: 'yes' } });
  });

  it('streams live updates, sending calls and handovers only to people who may see the policy', async () => {
    const store = loose(new PgStore(w.db));
    await store.put('policy', 'MINE', { no: 'MINE', agent: 'Priya' });
    await store.put('policy', 'THEIRS', { no: 'THEIRS', agent: 'Ravi' });
    const open = async (who: string) => {
      const ac = new AbortController();
      const r = await w.app.inject({ method: 'GET', url: '/api/events', headers: { cookie: cookies[who]! }, payloadAsStream: true, signal: ac.signal });
      expect(r.statusCode).toBe(200);
      expect(r.headers['content-type']).toBe('text/event-stream; charset=utf-8');
      let text = '';
      const s = r.stream();
      s.on('data', (c: Buffer) => { text += c.toString(); });
      s.on('error', () => undefined);
      return { read: () => text, close: () => ac.abort() };
    };
    const priya = await open('priya');
    const arun = await open('arun');
    await new Promise((r) => setTimeout(r, 20));
    w.bus.publish({ type: 'call', callId: 'C1', policyNo: 'THEIRS', event: 'line', data: { text: 'Hello' } });
    w.bus.publish({ type: 'call', callId: 'C2', policyNo: 'MINE', event: 'line', data: { text: 'Vanakkam, call 98765 43210' } });
    w.bus.publish({ type: 'handover', policyNo: 'THEIRS', target: 'Priya', text: 'Ravi is away: please take this one' });
    w.bus.publish({ type: 'changed', policyNo: 'THEIRS' });
    await new Promise((r) => setTimeout(r, 150));
    const p = priya.read();
    const a = arun.read();
    priya.close(); arun.close();
    expect(p).toContain('event: ready');
    expect(p).toContain('"callId":"C2"');
    expect(p).not.toContain('"callId":"C1"');
    expect(p).toContain('event: handover');          // she is the target
    // the change number only: not the policy Priya may not see, and nothing of what was written
    expect(p).toMatch(/event: changed\ndata: \{"type":"changed","version":\d+\}\n\n/);
    expect(p).not.toContain('98765 43210');
    expect(p).toContain('98XXX XX210');
    expect(p).toContain(': heartbeat');
    expect(a).toContain('"callId":"C1"');
    expect(a).toContain('"callId":"C2"');
    expect(a).toContain('"policyNo":"THEIRS"');
  });
});

describe('HTTP API on https', () => {
  it('uses a __Host- cookie with Secure, and sends HSTS', async () => {
    const db = await engines[0]!.open();
    const bus = createBus();
    const runner = createRunner({ db, commands: testCommands, bus, now: () => FIXED_NOW, defaultRules: testRules });
    const auth = createAuth({ db, now: () => new Date(), record: runner.record, scrypt: FAST_SCRYPT });
    await auth.createUser({ id: 'system', name: 'Automatic', role: 'system' }, { email: 'asha@broker.in', name: 'Asha', role: 'admin', password: PW });
    const app = await createApp({
      config: testConfig({ publicUrl: 'https://renewals.example.in', env: 'production' }), db, runner, vault: createVault(db, TEST_KEY), bus, auth,
      composition: { commands: testCommands, exportsByName: {}, buildClientState: async () => ({}), mayAct: () => true },
      logger: createLogger('error', { write: () => undefined }), webRoot: '/nonexistent',
      signInLimits: { perAddress: 100, perAccount: 3, windowMs: 60_000 },
    });
    const login = (password: string) => app.inject({ method: 'POST', url: '/api/login', headers: { origin: 'https://renewals.example.in', 'x-requested-with': 'fetch' }, payload: { email: 'asha@broker.in', password } });
    const r = await login(PW);
    expect(String(r.headers['set-cookie'])).toMatch(/^__Host-hd_session=.*Secure/);
    expect(sessionCookieName('https://x')).toBe('__Host-hd_session');
    expect(r.headers['strict-transport-security']).toMatch(/max-age=/);
    // localhost is not an accepted origin in production
    const local = await app.inject({ method: 'POST', url: '/api/login', headers: { origin: 'http://localhost:8080', 'x-requested-with': 'fetch' }, payload: { email: 'asha@broker.in', password: PW } });
    expect(local.statusCode).toBe(403);
    // sign-in attempts per account are limited
    for (let i = 0; i < 3; i++) await login('wrong password ' + i);
    const limited = await login(PW);
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBeTruthy();
    await app.close(); await db.close();
  });
});
