/* POST /api/connections/test, POST /api/connections/signing-key and the demo sample endpoint, on the real HTTP app. */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { ConnectionDoc, ConnectionTest } from '../../src/core/agents/types.js';
import { defineCommand, type Actor } from '../../src/core/kernel.js';
import { createAuth } from '../../src/server/auth/index.js';
import { createBus } from '../../src/server/bus.js';
import type { PlatformDb } from '../../src/server/db/index.js';
import { PgStore } from '../../src/server/db/store.js';
import { cookieFrom, createApp } from '../../src/server/http/app.js';
import { createLogger } from '../../src/server/http/logger.js';
import { afterCallSigningKey } from '../../src/server/integrations/after-call.js';
import { createRunner, type PlatformRunner } from '../../src/server/runner.js';
import { createVault } from '../../src/server/vault.js';
import { engines, FAST_SCRYPT, FIXED_NOW, TEST_KEY, testCommands, testConfig, testRules } from '../server/helpers.js';
import { connection, fakeFetch, fakeOpen, json, type SeenRequest } from './helpers.js';

const ORIGIN = 'http://localhost:8080';
const PW = 'correct horse battery';

/* stands in for owner A's command until it is merged: stores the result on the connection */
const recordTest = defineCommand({
  name: 'connections.recordTest', summary: 'Record a connection test', allow: [],
  schema: z.object({ id: z.string(), test: z.object({ at: z.string(), ok: z.boolean(), status: z.number().nullable(), ms: z.number(), detail: z.string() }) }),
  async run(ctx, a) {
    const c = await ctx.store.get('connection', a.id);
    if (!c) return {};
    await ctx.store.put('connection', a.id, { ...c, lastTest: a.test });
    ctx.audit('integration', `The connection "${c.name}" was tested.`);
    return {};
  },
});

interface World { app: FastifyInstance; db: PlatformDb; runner: PlatformRunner; seen: SeenRequest[]; cookies: Record<string, string> }

async function world(o: { demo?: boolean; respond?: (req: SeenRequest) => Response | Promise<Response> } = {}): Promise<World> {
  const db = await engines[0]!.open();
  const bus = createBus();
  const runner = createRunner({ db, commands: [...testCommands, recordTest], bus, now: () => FIXED_NOW, defaultRules: testRules });
  const auth = createAuth({ db, now: () => new Date(), record: runner.record, scrypt: FAST_SCRYPT });
  const sys: Actor = { id: 'system', name: 'Automatic', role: 'system' };
  for (const [email, name, role] of [['asha@broker.in', 'Asha', 'admin'], ['arun@broker.in', 'Arun', 'desk']] as const) {
    await auth.createUser(sys, { email, name, role, password: PW });
  }
  await db.query('UPDATE users SET must_change_password = false');
  const store = new PgStore(db);
  await store.put('connection', 'cn-1', connection({ auth: { type: 'bearer', headerName: '' }, secretSealed: 'sealed:saved-key' }));
  await store.put('connection', 'cn-2', connection({ id: 'cn-2', name: 'Sample lookup', url: 'http://localhost:8080/api/sample/policy-lookup' }));
  let app: FastifyInstance | undefined;
  /* public addresses resolve to a public address; the demo sample request is answered by this same app */
  const ff = fakeFetch(async (req) => {
    if (req.url.startsWith('http://127.0.0.1:8080/api/sample/')) {
      const r = await app!.inject({ method: req.method as 'GET', url: req.url.slice('http://127.0.0.1:8080'.length) });
      return new Response(r.body, { status: r.statusCode, headers: { 'content-type': String(r.headers['content-type']) } });
    }
    return o.respond ? o.respond(req) : json({ fine: true });
  });
  app = await createApp({
    config: testConfig({ demo: !!o.demo }), db, runner, vault: createVault(db, TEST_KEY), bus, auth,
    composition: { commands: [...testCommands, recordTest], exportsByName: {}, buildClientState: async () => ({}), mayAct: () => true },
    logger: createLogger('error', { write: () => {} }), webRoot: '/nonexistent', now: () => FIXED_NOW,
    integrations: { fetchImpl: ff.fetch, resolveHost: async () => ['93.184.216.34'], openSecret: fakeOpen },
  });
  const cookies: Record<string, string> = {};
  for (const who of ['asha', 'arun']) {
    const r = await app.inject({ method: 'POST', url: '/api/login', headers: { origin: ORIGIN, 'x-requested-with': 'fetch' }, payload: { email: who + '@broker.in', password: PW } });
    cookies[who] = 'hd_session=' + cookieFrom(r.headers['set-cookie'], 'hd_session');
  }
  return { app, db, runner, seen: ff.seen, cookies };
}

const post = (w: World, url: string, who: string | undefined, payload: unknown) => w.app.inject({
  method: 'POST', url, payload: payload as object,
  headers: { origin: ORIGIN, 'x-requested-with': 'fetch', ...(who ? { cookie: w.cookies[who]! } : {}) },
});

describe('POST /api/connections/test', () => {
  let w: World;
  beforeAll(async () => { w = await world(); });
  afterAll(async () => { await w.app.close(); await w.db.close(); });

  it('is for signed-in administrators only', async () => {
    expect((await post(w, '/api/connections/test', undefined, { id: 'cn-1' })).statusCode).toBe(401);
    const desk = await post(w, '/api/connections/test', 'arun', { id: 'cn-1' });
    expect(desk.statusCode).toBe(403);
    expect(w.seen).toHaveLength(0);
  });

  it('tests a saved connection with sample values, its saved key, and records the result as the system', async () => {
    const r = await post(w, '/api/connections/test', 'asha', { id: 'cn-1' });
    expect(r.statusCode).toBe(200);
    const test = r.json().test as ConnectionTest;
    expect(test).toMatchObject({ ok: true, status: 200, at: '2026-11-20T10:00:00+05:30' });
    expect(test.detail).toMatch(/^Answered 200/);
    expect(w.seen.at(-1)!.url).toBe('https://api.example.in/policy?policy_no=sample');
    expect(w.seen.at(-1)!.headers.authorization).toBe('Bearer saved-key');
    const saved = await w.runner.read((s) => s.get('connection', 'cn-1')) as ConnectionDoc;
    expect(saved.lastTest).toEqual(test);
    const audit = await w.runner.read((s) => s.listAudit({ limit: 5 }));
    expect(audit[0]).toMatchObject({ who: 'Automatic', role: 'system', text: 'The connection "Policy lookup" was tested.' });
  });

  it('tests unsaved fields with a typed key and records nothing', async () => {
    const before = await w.runner.read((s) => s.get('connection', 'cn-1')) as ConnectionDoc;
    const fields = {
      name: 'New one', kind: 'http', method: 'POST', url: 'https://crm.example.in/lookup', auth: { type: 'header', headerName: 'x-api-key' },
      params: [{ key: 'n', type: 'number', required: true }, { key: 'b', type: 'boolean', required: false }],
    };
    const r = await post(w, '/api/connections/test', 'asha', { fields, secret: 'typed-key' });
    expect(r.json().test.ok).toBe(true);
    expect(w.seen.at(-1)!.headers['x-api-key']).toBe('typed-key');
    expect(JSON.parse(w.seen.at(-1)!.body!)).toEqual({ n: 1, b: true });
    // editing a saved one: its saved key is used, and the saved record keeps its own last test
    await post(w, '/api/connections/test', 'asha', { id: 'cn-1', fields: { ...fields, auth: { type: 'bearer' } } });
    expect(w.seen.at(-1)!.headers.authorization).toBe('Bearer saved-key');
    expect((await w.runner.read((s) => s.get('connection', 'cn-1')) as ConnectionDoc).lastTest).toEqual(before.lastTest);
  });

  it('answers 200 with the failure in the test (the request worked, the connection did not)', async () => {
    const r = await post(w, '/api/connections/test', 'asha', { fields: { name: 'Local', kind: 'http', url: 'http://intranet.example.in/x', auth: { type: 'none' } } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ ok: true, test: { ok: false, status: null, detail: 'Only https addresses can be called. Use an address that starts with https://.' } });
  });

  it('refuses a body that is neither an id nor fields, and an unknown id', async () => {
    expect((await post(w, '/api/connections/test', 'asha', {})).statusCode).toBe(400);
    expect((await post(w, '/api/connections/test', 'asha', { id: 'cn-1', extra: 1 })).statusCode).toBe(400);
    expect((await post(w, '/api/connections/test', 'asha', { fields: { name: 'x', kind: 'http', url: 'not a url', auth: { type: 'none' } } })).statusCode).toBe(400);
    const missing = await post(w, '/api/connections/test', 'asha', { id: 'cn-99' });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.message).toMatch(/no connection cn-99/);
  });

  it('gives the signing key of a connection to an administrator, and writes it in the Activity log', async () => {
    expect((await post(w, '/api/connections/signing-key', 'arun', { id: 'cn-1' })).statusCode).toBe(403);
    const r = await post(w, '/api/connections/signing-key', 'asha', { id: 'cn-1' });
    expect(r.json()).toEqual({ ok: true, key: afterCallSigningKey(TEST_KEY, 'cn-1') });
    const audit = await w.runner.read((s) => s.listAudit({ limit: 1 }));
    expect(audit[0]!.text).toBe('Asha viewed the signing key of the connection "Policy lookup".');
  });

  it('the sample endpoint is not there outside demo mode', async () => {
    expect((await w.app.inject({ method: 'GET', url: '/api/sample/policy-lookup?policy_no=P1' })).statusCode).toBe(404);
    expect((await w.app.inject({ method: 'POST', url: '/api/sample/policy-lookup', payload: { policy_no: 'P1' } })).statusCode).toBe(404);
  });
});

describe('demo mode: the sample policy lookup', () => {
  let w: World;
  beforeAll(async () => { w = await world({ demo: true }); });
  afterAll(async () => { await w.app.close(); await w.db.close(); });

  it('answers fixed sample JSON to GET and POST without a sign-in', async () => {
    const g = await w.app.inject({ method: 'GET', url: '/api/sample/policy-lookup?policy_no=MOT-1001' });
    expect(g.statusCode).toBe(200);
    expect(g.json()).toEqual({ sample: true, policy: { policy_no: 'MOT-1001', status: 'active', insurer: 'Sample Insurer', expiry_date: '2027-01-15', premium: 14250, vehicle_no: 'XX 00 XX 0000', claim_status: 'none' } });
    const p = await w.app.inject({ method: 'POST', url: '/api/sample/policy-lookup', payload: { policy_no: 'MOT-2' } });
    expect(p.json().policy.policy_no).toBe('MOT-2');
    expect((await w.app.inject({ method: 'GET', url: '/api/sample/policy-lookup?policy_no=<script>' })).statusCode).toBe(400);
  });

  it('the demo connection to the sample endpoint tests green through the server itself', async () => {
    const r = await post(w, '/api/connections/test', 'asha', { id: 'cn-2' });
    expect(r.json().test).toMatchObject({ ok: true, status: 200 });
    expect(w.seen.at(-1)!.url).toBe('http://127.0.0.1:8080/api/sample/policy-lookup?policy_no=sample');
  });
});

describe('POST /api/connections/test: a person cannot use the server to send many requests', () => {
  let w: World;
  beforeAll(async () => { w = await world(); });
  afterAll(async () => { await w.app.close(); await w.db.close(); });

  it('answers 429 after 20 tests in a minute, without sending the 21st', async () => {
    for (let i = 0; i < 20; i++) expect((await post(w, '/api/connections/test', 'asha', { id: 'cn-1' })).statusCode).toBe(200);
    const sent = w.seen.length;
    const r = await post(w, '/api/connections/test', 'asha', { id: 'cn-1' });
    expect(r.statusCode).toBe(429);
    expect(JSON.stringify(r.json())).toMatch(/Too many tests in a minute/);
    expect(w.seen.length).toBe(sent);
  });
});
