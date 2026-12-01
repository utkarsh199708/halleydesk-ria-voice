/* The demo's seeded connection "Policy lookup (sample)" (http://localhost/api/sample/policy-lookup, no port) reaches
   this server's own sample endpoint through the real executor, over a real socket: in demo mode the request goes to
   the port the server listens on, with GET and the policy_no parameter in the query string. */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SAMPLE_CONNECTION_URL } from '../../src/core/agents/sample.js';
import { createAuth } from '../../src/server/auth/index.js';
import { createBus } from '../../src/server/bus.js';
import type { PlatformDb } from '../../src/server/db/index.js';
import { PgStore } from '../../src/server/db/store.js';
import { seedAgents } from '../../src/server/demo/agents.js';
import { createApp } from '../../src/server/http/app.js';
import { createLogger } from '../../src/server/http/logger.js';
import { createIntegrations, type Integrations } from '../../src/server/integrations/index.js';
import { createRunner } from '../../src/server/runner.js';
import { createVault } from '../../src/server/vault.js';
import { defaultRules } from '../../src/core/types.js';
import { engines, FAST_SCRYPT, FIXED_NOW, TEST_KEY, testCommands, testConfig, testRules } from '../server/helpers.js';
import { memoryLog } from './helpers.js';

describe('the demo sample connection, through the server itself', () => {
  let app: FastifyInstance;
  let db: PlatformDb;
  let integrations: Integrations;
  let port = 0;

  beforeAll(async () => {
    db = await engines[0]!.open();
    const bus = createBus();
    const runner = createRunner({ db, commands: testCommands, bus, now: () => FIXED_NOW, defaultRules: testRules });
    const auth = createAuth({ db, now: () => new Date(), record: runner.record, scrypt: FAST_SCRYPT });
    await seedAgents(db, { demo: true, now: FIXED_NOW, defaultRules });
    app = await createApp({
      config: testConfig({ demo: true }), db, runner, vault: createVault(db, TEST_KEY), bus, auth,
      composition: { commands: testCommands, exportsByName: {}, buildClientState: async () => ({}), mayAct: () => true },
      logger: createLogger('error', { write: () => {} }), webRoot: '/nonexistent', now: () => FIXED_NOW,
    });
    await app.listen({ port: 0, host: '127.0.0.1' });
    port = (app.server.address() as { port: number }).port;
    integrations = await createIntegrations({
      config: { demo: true, port, publicUrl: 'http://localhost:' + port, dataKey: TEST_KEY },
      log: memoryLog().log, now: () => FIXED_NOW, read: (fn) => runner.read((s) => fn(s)),
    });
  });
  afterAll(async () => { await app?.close(); await db?.close(); });

  it('the seeded connection is a GET with policy_no, at the address without a port', async () => {
    const c = (await new PgStore(db).list('connection'))[0]!;
    expect(c).toMatchObject({ name: 'Policy lookup (sample)', kind: 'http', method: 'GET', url: SAMPLE_CONNECTION_URL, auth: { type: 'none' } });
    expect(new URL(c.url).port).toBe('');
    expect(c.params.map((p) => [p.key, p.type, p.required])).toEqual([['policy_no', 'string', true]]);
  });

  it('a prompted agent\'s tool call reaches the sample endpoint on the server\'s own port and gets the sample policy', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    try {
      const c = (await new PgStore(db).list('connection'))[0]!;
      const r = await integrations.tools.run(c.id, { policy_no: 'HD-MOT-2026-00102' }, { callId: 'C-1' });
      expect(r.ok).toBe(true);
      expect(JSON.parse(String(r.data))).toEqual({
        sample: true, policy: { policy_no: 'HD-MOT-2026-00102', status: 'active', insurer: 'Sample Insurer', expiry_date: '2027-01-15', premium: 14250, vehicle_no: 'XX 00 XX 0000', claim_status: 'none' },
      });
      const [url, init] = spy.mock.calls[0]!;
      expect(String(url)).toBe('http://127.0.0.1:' + port + '/api/sample/policy-lookup?policy_no=HD-MOT-2026-00102');
      expect(init?.method).toBe('GET');
    } finally { spy.mockRestore(); }
  });

  it('only paths under /api/sample/ are the server itself: another path on localhost is refused as a private address', async () => {
    const c = (await new PgStore(db).list('connection'))[0]!;
    const r = await integrations.executor.run({ ...c, url: 'http://localhost/api/state' }, { policy_no: 'P1' });
    expect(r).toMatchObject({ ok: false, refused: true, detail: 'This address is on a private network and cannot be called.' });
    const up = await integrations.executor.run({ ...c, url: 'http://localhost/api/sample/../state' }, { policy_no: 'P1' });
    expect(up).toMatchObject({ ok: false, refused: true });
  });

  it('outside demo mode the same connection is refused and nothing is sent', async () => {
    const real = await createIntegrations({
      config: { demo: false, port, publicUrl: 'https://renewals.example.in', dataKey: TEST_KEY },
      log: memoryLog().log, now: () => FIXED_NOW, read: async (fn) => fn(new PgStore(db)),
    });
    const spy = vi.spyOn(globalThis, 'fetch');
    try {
      const c = (await new PgStore(db).list('connection'))[0]!;
      const r = await real.tools.run(c.id, { policy_no: 'P1' }, { callId: 'C-2' });
      expect(r).toMatchObject({ ok: false, error: 'Only https addresses can be called. Use an address that starts with https://.' });
      expect(spy).not.toHaveBeenCalled();
    } finally { spy.mockRestore(); }
  });
});
