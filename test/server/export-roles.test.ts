/* Every download, for every role: the server refuses exactly what the screens do not offer. The screens offer a
   download when user.can.export is true (Rules, Call log, Renewal likelihood, Activity), and the consent register to
   everyone (Script and consent). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { can } from '../../src/core/people/permissions.js';
import { createAuth } from '../../src/server/auth/index.js';
import { cookieFrom } from '../../src/server/http/app.js';
import { exportsByName } from '../../src/server/compose.js';
import { appWorld, ORIGIN, type AppWorld } from './app-world.js';
import { FAST_SCRYPT } from './helpers.js';
import { importList } from '../ops/helpers.js';

/** what the screens offer each role (web-src: can('export') on every download but the consent register) */
const SCREEN_OFFERS = (role: 'admin' | 'desk' | 'posp', name: string): boolean => name === 'consent' || can(role, 'export');

let a: AppWorld;
const cookies: Record<string, string> = {};
beforeAll(async () => {
  a = await appWorld();
  await importList(a.w, [{ no: 'EXP-1', name: 'Ravi Kumar', phone: '9876500041', expiresInDays: 10, agent: 'Arun Kumar Pandian' }]);
  const auth = createAuth({ db: a.w.db, now: () => new Date(), record: a.w.runner.record, scrypt: FAST_SCRYPT });
  await auth.createUser({ id: 'system', name: 'Automatic', role: 'system' }, { email: 'posp@broker.in', name: 'Arun Kumar Pandian', role: 'posp', password: 'correct horse battery' });
  await a.w.db.query('UPDATE users SET must_change_password = false');
  const r = await a.app.inject({ method: 'POST', url: '/api/login', headers: { origin: ORIGIN, 'x-requested-with': 'fetch' }, payload: { email: 'posp@broker.in', password: 'correct horse battery' } });
  cookies.posp = 'hd_session=' + cookieFrom(r.headers['set-cookie'], 'hd_session');
  cookies.admin = a.cookie.admin;
  cookies.desk = a.cookie.desk;
});
afterAll(async () => { await a.w.close(); });

describe('downloads by role', () => {
  const names = Object.keys(exportsByName);
  it('covers every download the server has', () => {
    expect(names.sort()).toEqual(['activity', 'calls', 'consent', 'estimates', 'leads', 'outcomes', 'renewals']);
  });
  for (const role of ['admin', 'desk', 'posp'] as const) {
    for (const name of names) {
      const offered = SCREEN_OFFERS(role, name);
      it(`${role} ${offered ? 'may' : 'may not'} download ${name}, as the screens say`, async () => {
        const r = await a.app.inject({ method: 'GET', url: '/api/export/' + name, headers: { cookie: cookies[role]!, 'x-requested-with': 'fetch' } });
        expect(r.statusCode).toBe(offered ? 200 : 403);
        if (!offered) expect(r.json().error.message).toBe('Your role cannot download files. Ask the renewal desk or an administrator.');
      });
    }
  }
});
