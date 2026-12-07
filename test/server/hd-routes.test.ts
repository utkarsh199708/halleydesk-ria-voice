/* The Halley Desk shared sign-in through the real HTTP layer, against the stand-in identity service
   of ./hd-idp.ts: the four routes, the account that is found, linked or made, the product session
   and its five-minute check, back-channel logout, sign-out, and everything switched off. */
import { randomBytes } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import type { Actor } from '../../src/core/kernel.js';
import { commands as coreCommands } from '../../src/core/commands.js';
import { defaultRules } from '../../src/core/types.js';
import { createAuth, hashToken, type Auth } from '../../src/server/auth/index.js';
import { createHdSessions, type HdSessions } from '../../src/server/auth/hd-session.js';
import { createHdSso } from '../../src/server/auth/hd-sso.js';
import { createBus } from '../../src/server/bus.js';
import type { PlatformDb } from '../../src/server/db/index.js';
import { PgStore } from '../../src/server/db/store.js';
import { cookieFrom, createApp } from '../../src/server/http/app.js';
import { createLogger } from '../../src/server/http/logger.js';
import { createRunner, type PlatformRunner } from '../../src/server/runner.js';
import { createVault } from '../../src/server/vault.js';
import { engines, FAST_SCRYPT, TEST_KEY, testConfig } from './helpers.js';
import { startStandIn, wrong, type StandIn } from './hd-idp.js';

type Claims = Record<string, unknown>;
const SYS: Actor = { id: 'system', name: 'Automatic', role: 'system' };
/** a throwaway password, made for this run */
const PW = 'pw ' + randomBytes(12).toString('hex');
const ORIGIN = 'http://localhost:8080';
const MIN = 60_000;

let idp: StandIn;
beforeAll(async () => { idp = await startStandIn(); });
afterAll(async () => { await idp.close(); });
beforeEach(() => { idp.reset(); });

interface World { app: FastifyInstance; db: PlatformDb; auth: Auth; hd?: HdSessions; runner: PlatformRunner; logs: string[]; close(): Promise<void> }
const open: World[] = [];
afterEach(async () => { for (const w of open.splice(0)) await w.close(); });

/** `timeoutMs`: for each request to the stand-in; 5 seconds, so a busy machine does not fail a test that should pass.
    Only the test of a service that never answers gives 300 ms. */
async function world(o: { on?: boolean; only?: boolean; publicUrl?: string; timeoutMs?: number } = {}): Promise<World> {
  const on = o.on !== false;
  const db = await engines[0]!.open();
  const bus = createBus();
  const logs: string[] = [];
  const logger = createLogger('info', { write: (s) => logs.push(s) });
  const runner = createRunner({ db, commands: coreCommands, bus, now: idp.now, defaultRules });
  const auth = createAuth({ db, now: idp.now, record: runner.record, scrypt: FAST_SCRYPT, ...(on ? { shared: { only: !!o.only } } : {}) });
  const hd = on ? createHdSessions({
    db, auth, now: idp.now, record: runner.record, log: logger,
    sso: createHdSso({ ...idp.settings, only: !!o.only, ...(o.publicUrl ? { publicUrl: o.publicUrl } : {}) }, { now: idp.now, timeoutMs: o.timeoutMs ?? 5000 }),
    nameOnTeam: async (name) => (await runner.read((store) => store.list('teamMember'))).some((m) => m.active && m.name.trim().toLowerCase() === name.trim().toLowerCase()),
  }) : undefined;
  const app = await createApp({
    config: testConfig({ logLevel: 'info' }), db, runner, vault: createVault(db, TEST_KEY), bus, auth, ...(hd ? { hd } : {}),
    composition: { commands: coreCommands, exportsByName: {}, buildClientState: async () => ({}), mayAct: () => true },
    logger, webRoot: '/nonexistent', now: idp.now,
  });
  const w: World = { app, db, auth, ...(hd ? { hd } : {}), runner, logs, close: async () => { await app.close(); await db.close(); } };
  open.push(w);
  return w;
}

/* ---- what a browser does ---- */
const setCookies = (r: LightMyRequestResponse): string[] => { const c = r.headers['set-cookie']; return Array.isArray(c) ? c : c ? [c] : []; };
const cookieLine = (r: LightMyRequestResponse, name: string) => setCookies(r).find((c) => c.startsWith(name + '='));
const sessionOf = (r: LightMyRequestResponse) => cookieFrom(r.headers['set-cookie'], 'hd_session');

async function begin(w: World, returnTo?: string) {
  const r = await w.app.inject({ method: 'GET', url: '/auth/hd/login' + (returnTo ? '?return_to=' + encodeURIComponent(returnTo) : '') });
  return { r, location: String(r.headers.location), state: cookieFrom(r.headers['set-cookie'], 'hd_sso_state')! };
}
/** the whole round: to the identity service, the person signs in there, back to the callback */
async function comeBack(w: World, person: Claims = {}, returnTo?: string): Promise<LightMyRequestResponse> {
  const b = await begin(w, returnTo);
  const q = idp.approve(b.location, person);
  return w.app.inject({ method: 'GET', url: `/auth/hd/callback?code=${q.code}&state=${q.state}`, headers: { cookie: 'hd_sso_state=' + b.state } });
}
async function signIn(w: World, person: Claims = {}): Promise<string> {
  const r = await comeBack(w, person);
  expect(r.statusCode, r.body).toBe(302);
  return sessionOf(r)!;
}
const get = (w: World, url: string, session?: string, headers: Record<string, string> = {}) =>
  w.app.inject({ method: 'GET', url, headers: { ...(session ? { cookie: 'hd_session=' + session } : {}), ...headers } });
const me = (w: World, session: string) => get(w, '/api/me', session);
const activity = async (w: World) => (await new PgStore(w.db).listAudit()).map((e) => e.text);
const users = async (w: World) => (await w.db.query<{ id: string; email: string; name: string; role: string; hd_sub: string | null }>('SELECT id, email, name, role, hd_sub FROM users ORDER BY email')).rows;
const sessionRows = async (w: World) => (await w.db.query<Record<string, any>>('SELECT * FROM sessions ORDER BY created_at')).rows;
const account = (w: World, email: string, name: string, role: 'admin' | 'desk' | 'posp') => w.auth.createUser(SYS, { email, name, role, password: PW });

const KIRAN: Claims = { sub: 'sub-kiran', sid: 'sid-kiran-1', name: 'Kiran Demo', email: 'kiran@demo-motors.example', roles: ['operations'] };

describe('HD_SSO=off', () => {
  it('answers 404 on all four routes, tells the web app nothing, and calls nobody', async () => {
    const calls = vi.spyOn(globalThis, 'fetch');
    try {
      const w = await world({ on: false });
      for (const url of ['/auth/hd/login', '/auth/hd/login?return_to=/x', '/auth/hd/callback?code=c&state=s', '/auth/hd/logout']) {
        const r = await get(w, url);
        expect([r.statusCode, r.body], url).toEqual([404, 'Not found']);
        expect(r.headers['set-cookie']).toBeUndefined();
        expect(r.headers.location).toBeUndefined();
      }
      for (const headers of [{ 'content-type': 'application/x-www-form-urlencoded' }, { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN, 'x-requested-with': 'fetch' }]) {
        const r = await w.app.inject({ method: 'POST', url: '/auth/hd/backchannel-logout', headers, payload: 'logout_token=' + await idp.logoutToken() });
        expect([r.statusCode, r.body]).toEqual([404, 'Not found']);
      }
      // the product's own sign-in is as it was
      await account(w, 'asha@demo-motors.example', 'Asha Demo', 'admin');
      await w.db.query('UPDATE users SET must_change_password = false');
      const login = await w.app.inject({ method: 'POST', url: '/api/login', headers: { origin: ORIGIN, 'x-requested-with': 'fetch' }, payload: { email: 'asha@demo-motors.example', password: PW } });
      expect(login.statusCode).toBe(200);
      expect(login.headers['x-hd-sign-in']).toBeUndefined();
      expect(Object.keys(login.json().user).sort()).toEqual(['email', 'id', 'mustChangePassword', 'name', 'role', 'sessionExpiresAt']);
      const who = await me(w, sessionOf(login)!);
      expect(who.statusCode).toBe(200);
      expect(who.headers['x-hd-sign-in']).toBeUndefined();
      expect((await get(w, '/api/me')).headers['x-hd-sign-in']).toBeUndefined();
      // a session left over from a time when the shared sign-in was on is not accepted: nobody would check it again
      const token = 'left-over-session-token';
      const u = (await users(w))[0]!;
      await w.db.query(
        `INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at, hd_sub, hd_sid, check_again_at)
         VALUES ($1, $2, $3::timestamptz, $3::timestamptz, $4::timestamptz, 'sub-asha', 'sid-1', $4::timestamptz)`,
        [hashToken(token), u.id, idp.now().toISOString(), new Date(idp.clock.t + 3600_000).toISOString()]);
      expect((await me(w, token)).statusCode).toBe(401);
      expect(idp.count('all')).toBe(0);
      expect(calls).not.toHaveBeenCalled();
    } finally { calls.mockRestore(); }
  });
});

describe('GET /auth/hd/login', () => {
  it('sets the state cookie and sends the browser to the identity service', async () => {
    const w = await world();
    const { r, location } = await begin(w, '/renewals');
    expect(r.statusCode).toBe(302);
    expect(location.startsWith(idp.issuer + '/protocol/openid-connect/auth?')).toBe(true);
    expect(new URL(location).searchParams.get('redirect_uri')).toBe('http://localhost:8080/auth/hd/callback');
    expect(r.headers['cache-control']).toBe('no-store');
    const c = cookieLine(r, 'hd_sso_state')!;
    expect(c.split('; ').slice(1).sort()).toEqual(['HttpOnly', 'Max-Age=600', 'Path=/auth/hd', 'SameSite=Lax']);
    expect(sessionOf(r)).toBeUndefined();
  });

  it('marks the cookie Secure when the public address is https', async () => {
    const w = await world({ publicUrl: 'https://voice.demo-motors.example' });
    const { r, location } = await begin(w);
    expect(new URL(location).searchParams.get('redirect_uri')).toBe('https://voice.demo-motors.example/auth/hd/callback');
    expect(cookieLine(r, 'hd_sso_state')!.split('; ').slice(1).sort()).toEqual(['HttpOnly', 'Max-Age=600', 'Path=/auth/hd', 'SameSite=Lax', 'Secure']);
  });

  it('comes back to the local path that was asked for, and to / for anything else', async () => {
    const w = await world();
    expect((await comeBack(w, KIRAN, '/leads?open=L-3')).headers.location).toBe('/leads?open=L-3');
    for (const bad of ['https://other.example/', '//other.example/x', '/\\other.example']) {
      expect((await comeBack(w, KIRAN, bad)).headers.location, bad).toBe('/');
    }
  });

  it('says so on a plain page when the identity service cannot be reached, and sets no cookie', async () => {
    const w = await world();
    idp.instead.discovery = wrong.status(503);
    const r = await get(w, '/auth/hd/login');
    expect(r.statusCode).toBe(503);
    expect(r.headers['content-type']).toMatch(/^text\/html/);
    expect(r.body).toMatch(/not available right now/);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['set-cookie']).toBeUndefined();
  });
});

describe('GET /auth/hd/callback', () => {
  it.each([
    ['administrator', {}, 'admin', 'administrator'],
    ['operations', {}, 'desk', 'renewal desk'],
    ['dealer', { dealer: 'DLR-014' }, 'posp', 'POSP'],
  ] as const)('signs in a person with the %s role', async (hdRole, extra, role, word) => {
    const w = await world();
    const person = { sub: 'sub-' + hdRole, sid: 'sid-' + hdRole, name: 'Person ' + hdRole, email: `Person.${hdRole}@Demo-Motors.example`, roles: [hdRole, 'read-only'], ...extra };
    const r = await comeBack(w, person, '/renewals');
    expect([r.statusCode, r.headers.location]).toEqual([302, '/renewals']);
    expect(r.headers['cache-control']).toBe('no-store');
    // the state cookie is deleted, and the product's own session cookie is set
    expect(cookieLine(r, 'hd_sso_state')).toMatch(/^hd_sso_state=;.*Max-Age=0.*Path=\/auth\/hd/);
    const line = cookieLine(r, 'hd_session')!;
    expect(line).toMatch(/HttpOnly/); expect(line).toMatch(/SameSite=Lax/); expect(line).toMatch(/Path=\/(;|$)/); expect(line).toMatch(/Max-Age=43200/);
    const session = sessionOf(r)!;

    const who = await me(w, session);
    expect(who.statusCode).toBe(200);
    expect(who.json().user).toMatchObject({ name: 'Person ' + hdRole, email: `person.${hdRole}@demo-motors.example`, role, mustChangePassword: false, sso: true });
    expect(who.headers['x-hd-sign-in']).toBe('on');
    expect(await users(w)).toMatchObject([{ name: 'Person ' + hdRole, email: `person.${hdRole}@demo-motors.example`, role, hd_sub: 'sub-' + hdRole }]);
    const log = await activity(w);
    expect(log).toContain(`An account was made for Person ${hdRole} (${word}) at their first sign-in with Halley Desk.`);
    expect(log).toContain(`Person ${hdRole} signed in with Halley Desk.`);

    // the session row: who it is at the identity service, the tokens sealed, what was accepted, when to ask again
    const [row] = await sessionRows(w);
    expect(row).toMatchObject({ token_hash: hashToken(session), hd_sub: 'sub-' + hdRole, hd_sid: 'sid-' + hdRole });
    expect(row!.hd_identity).toEqual({ email: `Person.${hdRole}@Demo-Motors.example`, roles: [hdRole, 'read-only'], ...extra, products: ['renewals', 'ria-voice'], name: 'Person ' + hdRole });
    expect(row!.hd_refresh_token).toMatch(/^v1\./); expect(row!.hd_id_token).toMatch(/^v1\./);
    expect(w.hd!.sso.unseal(row!.hd_refresh_token)).toMatch(/^rt-/);
    expect(new Date(row!.check_again_at).getTime()).toBe(idp.clock.t + 5 * MIN);
    expect(new Date(row!.expires_at).getTime()).toBe(idp.clock.t + 12 * 60 * MIN);
    expect(JSON.stringify(row)).not.toMatch(/"rt-|eyJ/);
  });

  it.each([
    ['only the finance role, which has no place here', { roles: ['finance'] }, /does not give access to Ria Voice/],
    ['only the compliance and read-only roles', { roles: ['compliance', 'read-only'] }, /does not give access to Ria Voice/],
    ['no ria-voice among their products', { products: ['renewals', 'reconmate-runs'] }, /does not include Ria Voice/],
    ['another tenant', { tenant: 'other-motors' }, /different organisation/],
    ['an email address that is not confirmed', { email_verified: false }, /not confirmed in Halley Desk/],
    ['the dealer role and no dealer code', { roles: ['dealer'] }, /no dealer code/],
    ['no name to make an account from', { name: undefined }, /has no name/],
  ] as [string, Claims, RegExp][])('refuses a person with %s, on a plain page, and starts no session', async (_name, change, says) => {
    const w = await world();
    const r = await comeBack(w, { ...KIRAN, ...change });
    expect(r.statusCode).toBe(403);
    expect(r.headers['content-type']).toMatch(/^text\/html/);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body).toMatch(/You were not signed in to Ria Voice/);
    expect(r.body).toMatch(says);
    expect(r.body).toContain('<a href="/auth/hd/logout">Sign out of Halley Desk</a>');
    expect(r.body).not.toMatch(/<script|<style|style=|kiran@/i);
    expect(sessionOf(r)).toBeUndefined();
    expect(cookieLine(r, 'hd_sso_state')).toMatch(/^hd_sso_state=;.*Max-Age=0/);
    expect(await sessionRows(w)).toEqual([]);
    expect(await users(w)).toEqual([]);
    expect(w.logs.join('')).toMatch(/a sign-in was refused/);
  });

  it('refuses a callback without the state cookie, with a changed state, or used twice; the cookie goes each time', async () => {
    const w = await world();
    const b = await begin(w);
    const q = idp.approve(b.location, KIRAN);
    const url = `/auth/hd/callback?code=${q.code}&state=${q.state}`;
    for (const [u, cookie] of [[url, undefined], [url, 'hd_sso_state=v1.bWFkZSB1cA'], [`/auth/hd/callback?code=${q.code}&state=another`, 'hd_sso_state=' + b.state],
      [`/auth/hd/callback?error=access_denied&state=${q.state}`, 'hd_sso_state=' + b.state]] as const) {
      const r = await w.app.inject({ method: 'GET', url: u, headers: cookie ? { cookie } : {} });
      expect(r.statusCode, u).toBe(403);
      expect(sessionOf(r)).toBeUndefined();
      expect(cookieLine(r, 'hd_sso_state')).toMatch(/Max-Age=0/);
    }
    expect(idp.count('token')).toBe(0);
    const good = await w.app.inject({ method: 'GET', url, headers: { cookie: 'hd_sso_state=' + b.state } });
    expect(good.statusCode).toBe(302);
    const again = await w.app.inject({ method: 'GET', url, headers: { cookie: 'hd_sso_state=' + b.state } });
    expect(again.statusCode).toBe(403);
    expect(await sessionRows(w)).toHaveLength(1);
  });

  it('starts no session when the identity service fails in the middle', async () => {
    const w = await world();
    const b = await begin(w);
    const q = idp.approve(b.location, KIRAN);
    idp.instead.token = wrong.status(500);
    const r = await w.app.inject({ method: 'GET', url: `/auth/hd/callback?code=${q.code}&state=${q.state}`, headers: { cookie: 'hd_sso_state=' + b.state } });
    expect(r.statusCode).toBe(503);
    expect(r.body).toMatch(/not available right now/);
    expect(sessionOf(r)).toBeUndefined();
    expect(cookieLine(r, 'hd_sso_state')).toMatch(/Max-Age=0/);
    expect(await sessionRows(w)).toEqual([]);
  });
});

describe('the person\'s account', () => {
  it('links an existing account by email address, ignoring case, and changes neither its name, id nor role', async () => {
    const w = await world();
    const made = await account(w, 'asha@demo-motors.example', 'Asha Demo', 'desk');
    const before = (await users(w))[0]!;
    const session = await signIn(w, { sub: 'sub-asha', name: 'Asha D. (Head Office)', email: 'ASHA@Demo-Motors.EXAMPLE', roles: ['administrator'] });
    const after = await users(w);
    expect(after).toEqual([{ ...before, hd_sub: 'sub-asha' }]);
    expect(after[0]).toMatchObject({ id: made.user.id, name: 'Asha Demo', role: 'desk', email: 'asha@demo-motors.example' });
    expect((await me(w, session)).json().user).toMatchObject({ id: made.user.id, name: 'Asha Demo', role: 'desk', sso: true });
    const log = await activity(w);
    expect(log).toContain('The account of Asha Demo was linked to their Halley Desk sign-in, matched by email address. Name and role were not changed.');
    expect(log).toContain('Asha Demo signed in with Halley Desk.');
    expect(log.join('\n')).not.toMatch(/Head Office/);
    // next time the account is found by the identity service's id, whatever email and name the token now carries
    const later = await signIn(w, { sub: 'sub-asha', sid: 'sid-2', name: 'Someone Else', email: 'new.address@demo-motors.example', roles: ['operations'] });
    expect((await me(w, later)).json().user).toMatchObject({ id: made.user.id, name: 'Asha Demo', role: 'desk', email: 'asha@demo-motors.example' });
    expect(await users(w)).toEqual(after);
    expect((await activity(w)).filter((t) => /was linked/.test(t))).toHaveLength(1);
    // a forced password change set for the password sign-in does not hold up a person who came in with Halley Desk
    expect((await me(w, later)).json().user.mustChangePassword).toBe(false);
  });

  it('makes an account from the token\'s name, email and role when nobody matches', async () => {
    const w = await world();
    await account(w, 'asha@demo-motors.example', 'Asha Demo', 'admin');
    const session = await signIn(w, { ...KIRAN, email: 'Kiran@Demo-Motors.example', roles: ['read-only', 'dealer', 'operations'], dealer: 'DLR-014' });
    const all = await users(w);
    expect(all).toHaveLength(2);
    // several roles: the highest one that has a place here
    expect(all[1]).toMatchObject({ name: 'Kiran Demo', email: 'kiran@demo-motors.example', role: 'desk', hd_sub: 'sub-kiran' });
    expect((await me(w, session)).json().user).toMatchObject({ name: 'Kiran Demo', role: 'desk' });
    expect(await activity(w)).toContain('An account was made for Kiran Demo (renewal desk) at their first sign-in with Halley Desk.');
    // nobody knows the password of the new account
    const login = await w.app.inject({ method: 'POST', url: '/api/login', headers: { origin: ORIGIN, 'x-requested-with': 'fetch' }, payload: { email: 'kiran@demo-motors.example', password: PW } });
    expect(login.statusCode).toBe(401);
    // the second sign-in makes no second account
    await signIn(w, { ...KIRAN, sid: 'sid-kiran-2' });
    expect(await users(w)).toHaveLength(2);
  });

  it('makes no account under a name that is already used here, because records name their owner', async () => {
    const w = await world();
    await account(w, 'kiran.other@demo-motors.example', 'kiran demo', 'posp');
    await w.runner.run('team.add', { name: 'Meena Demo', role: 'posp', title: 'No account yet' }, SYS);
    for (const person of [KIRAN, { ...KIRAN, sub: 'sub-meena', name: 'Meena Demo', email: 'meena@demo-motors.example', roles: ['dealer'], dealer: 'DLR-020' }]) {
      const r = await comeBack(w, person);
      expect(r.statusCode).toBe(403);
      expect(r.body).toMatch(/Someone with your name is already in Ria Voice/);
      expect(sessionOf(r)).toBeUndefined();
    }
    expect(await users(w)).toHaveLength(1);
    expect(await sessionRows(w)).toEqual([]);
    // the administrator gives the team member an account with that email address; then the sign-in links to it
    await account(w, 'meena@demo-motors.example', 'Meena Demo', 'posp');
    const session = await signIn(w, { sub: 'sub-meena', name: 'Meena D', email: 'meena@demo-motors.example', roles: ['dealer'], dealer: 'DLR-020' });
    expect((await me(w, session)).json().user).toMatchObject({ name: 'Meena Demo', role: 'posp' });
  });

  it('never gives more than the identity service allows: a higher role here than in the token is refused', async () => {
    const w = await world();
    await account(w, 'asha@demo-motors.example', 'Asha Demo', 'admin');
    await account(w, 'kiran@demo-motors.example', 'Kiran Demo', 'desk');
    const asha = await comeBack(w, { sub: 'sub-asha', email: 'asha@demo-motors.example', roles: ['operations'] });
    expect(asha.statusCode).toBe(403);
    expect(asha.body).toMatch(/lower than the role of your Ria Voice account/);
    const kiran = await comeBack(w, { ...KIRAN, roles: ['dealer'], dealer: 'DLR-014' });
    expect(kiran.statusCode).toBe(403);
    expect(await sessionRows(w)).toEqual([]);
    // a refused person is not linked either
    expect((await users(w)).map((u) => u.hd_sub)).toEqual([null, null]);
    expect((await users(w)).map((u) => u.role)).toEqual(['admin', 'desk']);
  });

  it('refuses a switched-off account, and an account that belongs to another person at the identity service', async () => {
    const w = await world();
    const a = await account(w, 'asha@demo-motors.example', 'Asha Demo', 'admin');
    const k = await account(w, 'kiran@demo-motors.example', 'Kiran Demo', 'desk');
    await signIn(w, KIRAN);
    const stranger = await comeBack(w, { ...KIRAN, sub: 'sub-someone-else' });
    expect(stranger.statusCode).toBe(403);
    expect(stranger.body).toMatch(/already belongs to another Halley Desk sign-in/);
    await w.auth.setDisabled({ id: a.user.id, name: 'Asha Demo', role: 'admin' }, k.user.id, true);
    const off = await comeBack(w, KIRAN);
    expect(off.statusCode).toBe(403);
    expect(off.body).toMatch(/switched off/);
    expect((await sessionRows(w)).filter((s) => !s.revoked_at)).toEqual([]);
  });
});

describe('the five-minute check', () => {
  const tokenCalls = () => idp.count('token');

  it('asks the identity service again after five minutes, once for requests that arrive together, and stores the answer', async () => {
    const w = await world();
    const person: Claims = { ...KIRAN };
    const session = await signIn(w, person);
    const [first] = await sessionRows(w);
    expect(tokenCalls()).toBe(1);
    idp.clock.advance(4 * MIN + 59_000);
    expect((await me(w, session)).statusCode).toBe(200);
    expect(tokenCalls()).toBe(1); // not due yet
    idp.clock.advance(2_000);
    person.roles = ['operations', 'finance'];
    const together = await Promise.all([me(w, session), me(w, session), get(w, '/api/commands', session), me(w, session)]);
    expect(together.map((r) => r.statusCode)).toEqual([200, 200, 200, 200]);
    expect(tokenCalls()).toBe(2); // one refresh for the four
    const [row] = await sessionRows(w);
    expect(new Date(row!.check_again_at).getTime()).toBe(idp.clock.t + 5 * MIN);
    expect(row!.check_tried_at).toBeNull();
    expect(row!.hd_identity).toEqual({ email: 'kiran@demo-motors.example', roles: ['operations', 'finance'], products: ['renewals', 'ria-voice'], name: 'Kiran Demo' });
    expect(row!.hd_refresh_token).not.toBe(first!.hd_refresh_token);
    expect(row!.hd_id_token).not.toBe(first!.hd_id_token);
    expect(w.hd!.sso.unseal(row!.hd_refresh_token)).not.toBe(w.hd!.sso.unseal(first!.hd_refresh_token));
    // and again five minutes later, with the refresh token it was given last time
    idp.clock.advance(5 * MIN + 1000);
    expect((await me(w, session)).statusCode).toBe(200);
    expect(tokenCalls()).toBe(3);
  });

  it('ends the session with 401 when the identity service says no', async () => {
    const w = await world();
    const session = await signIn(w, KIRAN);
    const [row] = await sessionRows(w);
    idp.revoked.add(w.hd!.sso.unseal(row!.hd_refresh_token));
    idp.clock.advance(5 * MIN + 1000);
    const r = await me(w, session);
    expect([r.statusCode, r.json().error.code]).toEqual([401, 'signed_out']);
    expect(await sessionRows(w)).toEqual([]);
    expect(await activity(w)).toContain('Kiran Demo was signed out: Halley Desk no longer allows the session.');
    expect((await me(w, session)).statusCode).toBe(401);
  });

  it('ends the session when the person no longer has a role for this product, or no longer has the product', async () => {
    for (const change of [{ roles: ['finance'] }, { products: ['renewals'] }, { tenant: 'other-motors' }]) {
      const w = await world();
      const person: Claims = { ...KIRAN };
      const session = await signIn(w, person);
      Object.assign(person, change);
      idp.clock.advance(5 * MIN + 1000);
      expect((await me(w, session)).statusCode, JSON.stringify(change)).toBe(401);
      expect(await sessionRows(w)).toEqual([]);
    }
  });

  it('carries on when the identity service cannot be asked, tries again every 30 seconds at most, and stops after 10 minutes', async () => {
    const w = await world({ timeoutMs: 300 }); // one of the tries is a request that is never answered
    const session = await signIn(w, KIRAN);
    const dueAt = idp.clock.t + 5 * MIN;
    idp.instead.token = wrong.status(500);
    idp.clock.advance(5 * MIN + 1000);
    expect((await me(w, session)).statusCode).toBe(200); // the stored identity still counts
    expect(tokenCalls()).toBe(2);
    idp.clock.advance(10_000);
    expect((await me(w, session)).statusCode).toBe(200);
    idp.clock.advance(10_000);
    expect((await me(w, session)).statusCode).toBe(200);
    expect(tokenCalls()).toBe(2); // within 30 seconds of the last try: not asked again
    idp.clock.advance(11_000);
    expect((await me(w, session)).statusCode).toBe(200);
    expect(tokenCalls()).toBe(3);
    const [waiting] = await sessionRows(w);
    expect(new Date(waiting!.check_again_at).getTime()).toBe(dueAt); // the check is still owed
    expect(waiting!.check_tried_at).not.toBeNull();
    // a time-out counts the same as a 500
    idp.instead.token = wrong.hang();
    idp.clock.advance(31_000);
    expect((await me(w, session)).statusCode).toBe(200);
    expect(tokenCalls()).toBe(4);
    // the service is back: the next try succeeds and the five minutes start again
    delete idp.instead.token;
    idp.clock.advance(31_000);
    expect((await me(w, session)).statusCode).toBe(200);
    expect(tokenCalls()).toBe(5);
    const [ok] = await sessionRows(w);
    expect(new Date(ok!.check_again_at).getTime()).toBe(idp.clock.t + 5 * MIN);
    expect(ok!.check_tried_at).toBeNull();

    // down again, this time for good: requests go on until 10 minutes after the check was due, then the session ends
    idp.instead.token = wrong.status(503);
    const due = idp.clock.t + 5 * MIN;
    idp.clock.advance(5 * MIN + 1000);
    for (let i = 0; i < 9; i++) { expect((await me(w, session)).statusCode, 'minute ' + i).toBe(200); idp.clock.advance(MIN); }
    idp.clock.t = due + 10 * MIN - 1000;
    expect((await me(w, session)).statusCode).toBe(200);
    idp.clock.t = due + 10 * MIN + 1000;
    const r = await me(w, session);
    expect([r.statusCode, r.json().error.code]).toEqual([401, 'signed_out']);
    expect(await sessionRows(w)).toEqual([]);
    expect(await activity(w)).toContain('Kiran Demo was signed out: Halley Desk could not be asked about the session for 10 minutes.');
  });

  it('ends at once when the first request after a long pause finds the service down for a check owed more than 10 minutes', async () => {
    const w = await world();
    const session = await signIn(w, KIRAN);
    idp.instead.token = wrong.status(500);
    idp.clock.advance(16 * MIN);
    expect((await me(w, session)).statusCode).toBe(401);
    expect(await sessionRows(w)).toEqual([]);
  });

  it('a shared session ends after 60 minutes without a request and after 12 hours in all', async () => {
    const w = await world();
    const idle = await signIn(w, KIRAN);
    idp.clock.advance(59 * MIN);
    expect((await me(w, idle)).statusCode).toBe(200);
    idp.clock.advance(61 * MIN);
    expect((await me(w, idle)).statusCode).toBe(401);
    const calls = tokenCalls();
    expect((await me(w, idle)).statusCode).toBe(401);
    expect(tokenCalls()).toBe(calls); // an idle session is not asked about

    const busy = await signIn(w, { ...KIRAN, sid: 'sid-kiran-2' });
    const started = idp.clock.t;
    while (idp.clock.t + 50 * MIN < started + 12 * 60 * MIN) { idp.clock.advance(50 * MIN); expect((await me(w, busy)).statusCode).toBe(200); }
    idp.clock.t = started + 12 * 60 * MIN + 1000;
    expect((await me(w, busy)).statusCode).toBe(401);
  });
});

describe('POST /auth/hd/backchannel-logout', () => {
  const post = (w: World, body: string, headers: Record<string, string> = {}) =>
    w.app.inject({ method: 'POST', url: '/auth/hd/backchannel-logout', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, payload: body });

  it('deletes every product session with that sid, and only those', async () => {
    const w = await world();
    const laptop = await signIn(w, KIRAN);
    const laptopAgain = await signIn(w, KIRAN); // the same identity session, signed in to the product twice
    const phone = await signIn(w, { ...KIRAN, sid: 'sid-kiran-2' });
    const asha = await signIn(w, { sub: 'sub-asha', sid: 'sid-asha-1' });
    // the identity service is not a browser: no Origin, no X-Requested-With, no cookie
    const r = await post(w, 'logout_token=' + await idp.logoutToken({ sub: 'sub-kiran', sid: 'sid-kiran-1' }));
    expect(r.statusCode).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect((await Promise.all([laptop, laptopAgain, phone, asha].map((s) => me(w, s)))).map((x) => x.statusCode)).toEqual([401, 401, 200, 200]);
    expect((await sessionRows(w)).map((s) => s.hd_sid).sort()).toEqual(['sid-asha-1', 'sid-kiran-2']);
    expect(await activity(w)).toContain('Kiran Demo was signed out by Halley Desk.');
    // the same token again: nothing left to delete, still 200
    expect((await post(w, 'logout_token=' + await idp.logoutToken({ sub: 'sub-kiran', sid: 'sid-kiran-1' }))).statusCode).toBe(200);
  });

  it('deletes every session of the person when the token names no sid', async () => {
    const w = await world();
    const one = await signIn(w, KIRAN);
    const two = await signIn(w, { ...KIRAN, sid: 'sid-kiran-2' });
    const asha = await signIn(w, { sub: 'sub-asha', sid: 'sid-asha-1' });
    const r = await post(w, 'logout_token=' + await idp.logoutToken({ sub: 'sub-kiran', sid: undefined }), { origin: 'https://id.demo-motors.example' });
    expect(r.statusCode).toBe(200);
    expect((await Promise.all([one, two, asha].map((s) => me(w, s)))).map((x) => x.statusCode)).toEqual([401, 401, 200]);
  });

  it('answers 400 for a token that fails, and deletes nothing', async () => {
    const w = await world();
    const session = await signIn(w, KIRAN);
    const good = { sub: 'sub-kiran', sid: 'sid-kiran-1' };
    const bad = [
      await idp.logoutToken(good, { alg: 'none' }),
      await idp.logoutToken(good, { alg: 'HS256', key: 'secret' }),
      await idp.logoutToken(good, { key: 'other' }),
      await idp.logoutToken({ ...good, aud: 'renewals' }),
      await idp.logoutToken({ ...good, iss: 'https://other.example/realms/halleydesk' }),
      await idp.logoutToken({ ...good, iat: Math.floor(idp.clock.t / 1000) - 400 }),
      await idp.logoutToken({ ...good, events: undefined }),
      await idp.logoutToken({ ...good, nonce: 'n' }),
      await idp.sign(idp.claims(good)), // an id token is not a logout token
      'not-a-token',
    ];
    for (const t of bad) {
      const r = await post(w, 'logout_token=' + t);
      expect(r.statusCode, t.slice(0, 40)).toBe(400);
      expect(r.headers['cache-control']).toBe('no-store');
    }
    expect((await post(w, '')).statusCode).toBe(400);
    expect((await post(w, 'something_else=1')).statusCode).toBe(400);
    expect((await w.app.inject({ method: 'POST', url: '/auth/hd/backchannel-logout', headers: { 'content-type': 'application/json' }, payload: { logout_token: 7 } })).statusCode).toBe(400);
    expect((await me(w, session)).statusCode).toBe(200);
    expect(w.logs.join('')).toMatch(/a logout token was refused/);
  });

  it('answers 503 to a stream of made-up tokens while the key list cannot be read, and asks for the list once', async () => {
    const w = await world();
    idp.instead.keys = wrong.status(502, '<html>Bad gateway</html>');
    const before = idp.count('keys');
    for (let i = 0; i < 20; i++) {
      const r = await post(w, 'logout_token=' + await idp.logoutToken({}, { key: 'other', kid: 'junk-' + i }));
      expect(r.statusCode, 'token ' + i).toBe(503);
    }
    expect(idp.count('keys') - before).toBe(1);
  });
});

describe('GET /auth/hd/logout', () => {
  it('deletes the product session, clears its cookie and sends the browser to the identity service to sign out there', async () => {
    const w = await world();
    const session = await signIn(w, KIRAN);
    const other = await signIn(w, { ...KIRAN, sid: 'sid-kiran-2' });
    const [row] = await sessionRows(w);
    const idToken = w.hd!.sso.unseal(row!.hd_id_token);
    const r = await get(w, '/auth/hd/logout', session, { 'sec-fetch-site': 'same-origin' });
    expect(r.statusCode).toBe(302);
    expect(r.headers['cache-control']).toBe('no-store');
    const to = new URL(String(r.headers.location));
    expect(to.origin + to.pathname).toBe(idp.issuer + '/protocol/openid-connect/logout');
    expect(Object.fromEntries(to.searchParams)).toEqual({ client_id: 'ria-voice', post_logout_redirect_uri: 'http://localhost:8080/', id_token_hint: idToken });
    expect(cookieLine(r, 'hd_session')).toMatch(/^hd_session=;.*Max-Age=0/);
    expect((await me(w, session)).statusCode).toBe(401);
    expect((await me(w, other)).statusCode).toBe(200);
    expect((await sessionRows(w)).map((s) => s.hd_sid)).toEqual(['sid-kiran-2']);
    expect(await activity(w)).toContain('Kiran Demo signed out.');
  });

  it('works without a session (the link on the refusal page)', async () => {
    const w = await world();
    const none = await get(w, '/auth/hd/logout');
    expect(none.statusCode).toBe(302);
    expect(Object.fromEntries(new URL(String(none.headers.location)).searchParams)).toEqual({ client_id: 'ria-voice', post_logout_redirect_uri: 'http://localhost:8080/' });
  });

  it('signs out here even when the identity service cannot be reached', async () => {
    const w = await world();
    const session = await signIn(w, KIRAN);
    idp.clock.advance(61 * MIN + 1000); // the kept discovery document is out of date; the session is idle-expired but still there
    idp.instead.discovery = wrong.status(503);
    const r = await get(w, '/auth/hd/logout', session);
    expect([r.statusCode, r.headers.location]).toEqual([302, 'http://localhost:8080/']);
    expect(cookieLine(r, 'hd_session')).toMatch(/Max-Age=0/);
    expect(await sessionRows(w)).toEqual([]);
  });

  it('does nothing for a link followed from another site', async () => {
    const w = await world();
    const session = await signIn(w, KIRAN);
    const r = await get(w, '/auth/hd/logout', session, { 'sec-fetch-site': 'cross-site' });
    expect([r.statusCode, r.headers.location]).toEqual([302, '/']);
    expect(r.headers['set-cookie']).toBeUndefined();
    expect((await me(w, session)).statusCode).toBe(200);
  });

  it('signs a password session out the product\'s own way', async () => {
    const w = await world();
    await account(w, 'asha@demo-motors.example', 'Asha Demo', 'admin');
    const login = await w.app.inject({ method: 'POST', url: '/api/login', headers: { origin: ORIGIN, 'x-requested-with': 'fetch' }, payload: { email: 'asha@demo-motors.example', password: PW } });
    expect(login.headers['x-hd-sign-in']).toBe('on');
    expect(login.json().user.sso).toBeUndefined();
    const session = sessionOf(login)!;
    const r = await get(w, '/auth/hd/logout', session);
    expect(r.statusCode).toBe(302);
    expect((await me(w, session)).statusCode).toBe(401);
    expect(await activity(w)).toContain('Asha Demo signed out.');
  });
});

describe('HD_SSO_ONLY=on', () => {
  it('switches the product\'s own sign-in off and tells the web app', async () => {
    const w = await world({ only: true });
    await account(w, 'asha@demo-motors.example', 'Asha Demo', 'admin');
    await w.db.query('UPDATE users SET must_change_password = false');
    const login = await w.app.inject({ method: 'POST', url: '/api/login', headers: { origin: ORIGIN, 'x-requested-with': 'fetch' }, payload: { email: 'asha@demo-motors.example', password: PW } });
    expect([login.statusCode, login.json().error.code]).toEqual([403, 'shared_sign_in_only']);
    expect(login.headers['x-hd-sign-in']).toBe('only');
    expect(sessionOf(login)).toBeUndefined();
    // a session made with a password before the switch does not count any more
    const old = await w.auth.login('asha@demo-motors.example', PW, {});
    expect((await me(w, old.token)).statusCode).toBe(401);
    // the shared sign-in works, into the same account
    const session = await signIn(w, { sub: 'sub-asha', email: 'asha@demo-motors.example', roles: ['administrator'] });
    const who = await me(w, session);
    expect(who.json().user).toMatchObject({ name: 'Asha Demo', role: 'admin', sso: true });
    expect(who.headers['x-hd-sign-in']).toBe('only');
  });
});

describe('what is written down', () => {
  it('keeps the secret and the tokens out of the log, the Activity log and the replies', async () => {
    const w = await world();
    const session = await signIn(w, KIRAN);
    await comeBack(w, { ...KIRAN, sub: 'sub-x', email: 'x@demo-motors.example', roles: ['finance'] });
    idp.instead.token = wrong.status(500);
    idp.clock.advance(5 * MIN + 1000);
    await me(w, session);
    delete idp.instead.token;
    idp.clock.advance(31_000);
    const who = await me(w, session);
    await w.app.inject({ method: 'POST', url: '/auth/hd/backchannel-logout', headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: 'logout_token=' + await idp.logoutToken({}, { key: 'other' }) });
    await get(w, '/auth/hd/logout', session);
    const written = w.logs.join('\n') + '\n' + (await activity(w)).join('\n') + '\n' + who.body + '\n' + JSON.stringify(await sessionRows(w));
    expect(w.logs.join('\n')).toMatch(/shared sign-in/);
    expect(written).not.toContain(idp.secret);
    expect(written).not.toContain(encodeURIComponent(idp.secret));
    expect(written).not.toMatch(/"rt-|rt-\d+-[0-9a-f]{8}|eyJ[A-Za-z0-9_-]{10}/);
    expect(written).not.toMatch(/Basic [A-Za-z0-9+/=]{8}/);
    expect(written).not.toContain(session);
    // the request log shows the callback's address without the code and the state
    expect(w.logs.join('\n')).not.toMatch(/code-\d+-[0-9a-f]{6}/);
  });
});
