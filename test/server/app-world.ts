/* A whole server for HTTP tests with the real core commands: the operations world of test/ops (PGlite in memory,
   fixed clock, simulator) and the HTTP app on top of it, with an administrator and a renewal desk signed in. */
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { buildClientDelta, buildClientState, commands, exportsByName, mayAct } from '../../src/server/compose.js';
import { createAuth } from '../../src/server/auth/index.js';
import type { PhoneVault } from '../../src/server/contracts.js';
import { cookieFrom, createApp } from '../../src/server/http/app.js';
import { createLogger } from '../../src/server/http/logger.js';
import { createVault } from '../../src/server/vault.js';
import { ADMIN, DESK, world, type World, type WorldOptions } from '../ops/helpers.js';
import { FAST_SCRYPT, TEST_KEY, testConfig } from './helpers.js';

export const ORIGIN = 'http://localhost:8080';
const PW = 'correct horse battery';

export interface AppWorld { w: World; app: FastifyInstance; dir: string; vault: PhoneVault; cookie: { admin: string; desk: string } }

export async function appWorld(o: { vault?: (v: PhoneVault) => PhoneVault; world?: WorldOptions; before?: (w: World) => Promise<void>; appConfig?: Parameters<typeof testConfig>[0] } = {}): Promise<AppWorld> {
  const dir = await mkdtemp(join(tmpdir(), 'hd-app-'));
  const w = await world({ ...o.world, config: { dataDir: dir, ...o.world?.config } });
  await o.before?.(w);
  const auth = createAuth({ db: w.db, now: () => new Date(), record: w.runner.record, scrypt: FAST_SCRYPT });
  for (const [a, email] of [[ADMIN, 'admin@broker.in'], [DESK, 'desk@broker.in']] as const) {
    await auth.createUser({ id: 'system', name: 'Automatic', role: 'system' }, { email, name: a.name, role: a.role as 'admin' | 'desk', password: PW });
  }
  await w.db.query('UPDATE users SET must_change_password = false');
  const vault = createVault(w.db, TEST_KEY);
  const app = await createApp({
    config: testConfig({ dataDir: dir, ...o.appConfig }), db: w.db, runner: w.runner, vault: o.vault ? o.vault(vault) : vault, bus: w.bus, auth,
    composition: { commands, exportsByName, buildClientState, buildClientDelta, mayAct },
    logger: createLogger('error', { write: (s: string) => { if (process.env.DBG) console.log(s); } }), webRoot: '/nonexistent', now: w.clock.now,
  });
  const cookie = { admin: '', desk: '' };
  for (const who of ['admin', 'desk'] as const) {
    const r = await app.inject({ method: 'POST', url: '/api/login', headers: { origin: ORIGIN, 'x-requested-with': 'fetch' }, payload: { email: who + '@broker.in', password: PW } });
    cookie[who] = 'hd_session=' + cookieFrom(r.headers['set-cookie'], 'hd_session');
  }
  return { w, app, dir, vault, cookie };
}
