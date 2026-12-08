/* Call recordings (RR-227): the mixed WAV the server kept is replayed and downloaded
   from the Live call screen, only by a person who may see the call. */
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Actor } from '../../src/core/kernel.js';
import { createAuth, type Auth } from '../../src/server/auth/index.js';
import { createBus } from '../../src/server/bus.js';
import type { Bus, PhoneVault } from '../../src/server/contracts.js';
import { PgStore } from '../../src/server/db/store.js';
import type { PlatformDb } from '../../src/server/db/index.js';
import { cookieFrom, createApp } from '../../src/server/http/app.js';
import { createLogger } from '../../src/server/http/logger.js';
import { createRunner, type PlatformRunner } from '../../src/server/runner.js';
import { createVault } from '../../src/server/vault.js';
import { engines, FAST_SCRYPT, FIXED_NOW, loose, TEST_KEY, testCommands, testConfig, testRules } from './helpers.js';

const ORIGIN = 'http://localhost:8080';
const PW = 'correct horse battery';

describe('call recording replay and download', () => {
  let app: FastifyInstance; let db: PlatformDb; let bus: Bus;
  let auth: Auth; let runner: PlatformRunner; let vault: PhoneVault;
  let dir = '';
  const cookie: Record<string, string> = {};

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'hd-rec-'));
    mkdirSync(join(dir, 'recordings'), { recursive: true });
    db = await engines[0]!.open();
    bus = createBus();
    runner = createRunner({ db, commands: testCommands, bus, now: () => FIXED_NOW, defaultRules: testRules });
    auth = createAuth({ db, now: () => new Date(), record: runner.record, scrypt: FAST_SCRYPT });
    vault = createVault(db, TEST_KEY);
    const sys: Actor = { id: 'system', name: 'Automatic', role: 'system' };
    for (const [email, name, role] of [['asha@broker.in', 'Asha', 'admin'], ['arun@broker.in', 'Arun', 'desk'], ['priya@broker.in', 'Priya', 'posp']] as const) {
      await auth.createUser(sys, { email, name, role, password: PW });
    }
    await db.query('UPDATE users SET must_change_password = false');
    app = await createApp({
      config: testConfig({ dataDir: dir }), db, runner, vault, bus, auth,
      composition: { commands: testCommands, exportsByName: {}, buildClientState: async () => ({}), mayAct: () => true },
      logger: createLogger('error', { write: () => undefined }), webRoot: '/nonexistent', now: () => FIXED_NOW,
    });
    for (const who of ['asha', 'arun', 'priya']) {
      const r = await app.inject({ method: 'POST', url: '/api/login', headers: { origin: ORIGIN, 'x-requested-with': 'fetch' }, payload: { email: who + '@broker.in', password: PW } });
      cookie[who] = 'hd_session=' + cookieFrom(r.headers['set-cookie'], 'hd_session');
    }
    const store = loose(new PgStore(db));
    await store.put('policy', 'P1', { no: 'P1', agent: 'Asha' });
    await store.put('call', 'C1', { id: 'C1', policyNo: 'P1', agent: 'Asha', recordingRef: 'recordings/C1.wav' });
    await store.put('call', 'C2', { id: 'C2', policyNo: 'P1', agent: 'Asha' });
    await store.put('call', 'C3', { id: 'C3', policyNo: 'P1', agent: 'Asha', recordingRef: 'recordings/C3.wav' });
    writeFileSync(join(dir, 'recordings', 'C1.wav'), Buffer.from('RIFF....WAVEfake-audio'));
  });

  afterAll(async () => { await app.close(); await db.close(); });

  const get = (url: string, who?: string, headers: Record<string, string> = {}) => app.inject({
    method: 'GET', url, headers: { 'x-requested-with': 'fetch', ...(who ? { cookie: cookie[who] } : {}), ...headers },
  });

  it('serves the kept recording to a person who may see the call', async () => {
    const r = await get('/api/calls/C1/recording', 'asha');
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('audio/wav');
    expect(String(r.headers['content-disposition'])).toContain('call-C1.wav');
    expect(r.body).toBe('RIFF....WAVEfake-audio');
  });

  it('serves the desk as well, and refuses a POSP on another owner\u2019s call', async () => {
    expect((await get('/api/calls/C1/recording', 'arun')).statusCode).toBe(200);
    const r = await get('/api/calls/C1/recording', 'priya');
    expect(r.statusCode).toBe(403);
    expect(r.json().error.code).toBe('forbidden');
  });

  it('needs a signed-in person and the download header', async () => {
    expect((await get('/api/calls/C1/recording')).statusCode).toBe(401);
    const r = await app.inject({ method: 'GET', url: '/api/calls/C1/recording', headers: { cookie: cookie.asha } });
    expect(r.statusCode).toBe(403);
    expect(r.json().error.code).toBe('cross_origin');
  });

  it('says plainly when there is nothing to replay', async () => {
    const none = await get('/api/calls/C2/recording', 'asha'); // recorded never
    expect(none.statusCode).toBe(404);
    expect(none.json().error.message).toMatch(/no recording/);
    const gone = await get('/api/calls/C3/recording', 'asha'); // kept on the record, file deleted
    expect(gone.statusCode).toBe(404);
    expect(gone.json().error.message).toMatch(/no longer kept/);
    const missing = await get('/api/calls/C9/recording', 'asha');
    expect(missing.statusCode).toBe(404);
  });

  it('writes each download to the Activity log, and nothing for a refused one', async () => {
    const entries = async () => (await new PgStore(db).listAudit({ limit: 500 })).filter((a) => /recording of the call C1/.test(JSON.stringify(a))).length;
    const before = await entries();
    await get('/api/calls/C1/recording', 'priya');
    expect(await entries()).toBe(before);
    await get('/api/calls/C1/recording', 'asha');
    expect(await entries()).toBe(before + 1);
  });

  it('never reads a reference that leads outside the recordings folder', async () => {
    writeFileSync(join(dir, 'secret.wav'), 'not a recording');
    const store = loose(new PgStore(db));
    for (const [i, ref] of ['recordings/../secret.wav', '../secret.wav', join(dir, 'secret.wav'), 'recordings\..\secret.wav'].entries()) {
      await store.put('call', 'T' + i, { id: 'T' + i, policyNo: 'P1', agent: 'Asha', recordingRef: ref });
      const r = await get('/api/calls/T' + i + '/recording', 'asha');
      expect(r.statusCode).toBe(404);
      expect(r.body).not.toContain('not a recording');
    }
  });

  it('tells the screen whether calls are being recorded', async () => {
    const seen: unknown[] = [];
    for (const [mode, recordCalls, demo] of [['native', true, false], ['native', false, false], ['simulated', true, false], ['native', true, true]] as const) {
      const base = testConfig({ dataDir: dir });
      const other = await createApp({
        config: { ...base, demo, voice: { ...base.voice, mode, recordCalls } }, db, runner, vault, bus, auth,
        composition: { commands: testCommands, exportsByName: {}, buildClientState: async (_s, _r, _a, _n, extra) => { seen.push(extra.recording); return {}; }, mayAct: () => true },
        logger: createLogger('error', { write: () => undefined }), webRoot: '/nonexistent', now: () => FIXED_NOW,
      });
      expect((await other.inject({ method: 'GET', url: '/api/state', headers: { cookie: cookie.asha } })).statusCode).toBe(200);
      await other.close();
    }
    expect(seen).toEqual([true, false, false, false]);
  });

  it('refuses a call reference that cannot be a file', async () => {
    const r = await get('/api/calls/%20%20/recording', 'asha');
    expect(r.statusCode).toBe(404);
  });
});
