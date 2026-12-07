/* The Halley Desk shared sign-in helper (src/server/auth/hd-sso.ts) against the stand-in identity
   service of ./hd-idp.ts: the settings, discovery, each check on a token with a token that fails
   it, refresh, sign-out, the logout token and sealing. */
import { randomBytes } from 'node:crypto';
import { inspect } from 'node:util';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ConfigError, loadConfigWithNotes } from '../../src/server/config.js';
import { createHdSso, localPath, readHdSsoSettings, Refused, SsoError, type HdSso, type RefusedReason } from '../../src/server/auth/hd-sso.js';
import { startStandIn, wrong, type SignOptions, type StandIn } from './hd-idp.js';

/** throwaway values, made for this run: a second client secret and a password to put in an address */
const OTHER_SECRET = randomBytes(24).toString('base64url');
const MADE_UP = 'p' + randomBytes(9).toString('hex');

type Claims = Record<string, unknown>;
let idp: StandIn;
beforeAll(async () => { idp = await startStandIn(); });
afterAll(async () => { await idp.close(); });
beforeEach(() => { idp.reset(); });

/** 5 seconds for each request to the stand-in, so a busy machine does not fail a test that should pass; the tests of the
    time limit itself give 300 ms */
const helper = (over: Partial<StandIn['settings']> = {}, timeoutMs = 5000): HdSso => createHdSso({ ...idp.settings, ...over }, { now: idp.now, timeoutMs });
/** a whole sign-in through the helper */
async function signIn(sso: HdSso, person: Claims = {}, returnTo: unknown = '/') {
  const b = await sso.begin(returnTo);
  return sso.finish(idp.approve(b.url, person), b.stateCookie);
}
const failure = async (p: Promise<unknown>): Promise<unknown> => { try { await p; } catch (e) { return e; } throw new Error('this was expected to fail and did not'); };
const refusedFor = async (p: Promise<unknown>): Promise<RefusedReason> => {
  const e = await failure(p);
  if (!(e instanceof Refused)) throw new Error('expected Refused, got ' + String(e));
  return e.reason;
};
const nowSec = () => Math.floor(idp.clock.t / 1000);

describe('the HD_SSO settings', () => {
  const on = () => ({
    HD_SSO: 'on', HD_SSO_ISSUER: 'http://localhost:8180/realms/halleydesk', HD_SSO_CLIENT_ID: 'ria-voice', HD_SSO_CLIENT_SECRET: idp.secret,
    HD_SSO_TENANT: 'demo-motors', HD_SSO_PUBLIC_URL: 'http://localhost:8080',
  });
  const KEY = Buffer.alloc(32, 7).toString('base64');

  it('is off by default, and then no other setting is looked at', () => {
    expect(readHdSsoSettings({})).toEqual({ problems: [], notes: [] });
    expect(readHdSsoSettings({ HD_SSO: 'off', HD_SSO_ISSUER: 'not an address' })).toEqual({ problems: [], notes: [] });
    const loaded = loadConfigWithNotes({ DATA_KEY: KEY });
    expect(loaded.hdSso).toBeUndefined();
    expect(loaded.notes.join(' ')).not.toMatch(/Halley Desk/);
  });

  it('reads the settings when it is on', () => {
    const r = readHdSsoSettings({ ...on(), HD_SSO_PUBLIC_URL: 'https://voice.demo-motors.example/' });
    expect(r.problems).toEqual([]);
    expect(r.settings).toMatchObject({ issuer: 'http://localhost:8180/realms/halleydesk', clientId: 'ria-voice', tenant: 'demo-motors', publicUrl: 'https://voice.demo-motors.example', only: false });
    expect(r.settings!.clientSecret).toBe(idp.secret);
    expect(readHdSsoSettings({ ...on(), HD_SSO_ONLY: 'on' }).settings!.only).toBe(true);
    for (const local of ['http://127.0.0.1:8180/realms/halleydesk', 'http://[::1]:8180/realms/halleydesk', 'https://id.demo-motors.example/realms/halleydesk']) {
      expect(readHdSsoSettings({ ...on(), HD_SSO_ISSUER: local }).problems).toEqual([]);
    }
  });

  it('refuses to start with a wrong setting, naming it', () => {
    const problems = (over: Record<string, string | undefined>) => readHdSsoSettings({ ...on(), ...over }).problems;
    expect(problems({ HD_SSO: 'yes' })).toEqual(['HD_SSO must be off or on']);
    expect(problems({ HD_SSO_ONLY: 'maybe' })).toEqual(['HD_SSO_ONLY must be off or on']);
    expect(readHdSsoSettings({ HD_SSO_ONLY: 'on' }).problems[0]).toMatch(/^HD_SSO_ONLY=on needs HD_SSO=on/);
    for (const name of ['HD_SSO_ISSUER', 'HD_SSO_CLIENT_ID', 'HD_SSO_CLIENT_SECRET', 'HD_SSO_TENANT', 'HD_SSO_PUBLIC_URL']) {
      expect(problems({ [name]: undefined })).toEqual([`${name} is required when HD_SSO=on`]);
      expect(problems({ [name]: '   ' })).toEqual([`${name} is required when HD_SSO=on`]);
    }
    expect(problems({ HD_SSO_ISSUER: 'http://id.demo-motors.example/realms/halleydesk' })[0]).toMatch(/^HD_SSO_ISSUER must start with https:\/\//);
    expect(problems({ HD_SSO_PUBLIC_URL: 'http://voice.demo-motors.example' })[0]).toMatch(/^HD_SSO_PUBLIC_URL must start with https:\/\//);
    expect(problems({ HD_SSO_ISSUER: 'realms/halleydesk' })).toEqual(['HD_SSO_ISSUER must be a full web address']);
    expect(problems({ HD_SSO_ISSUER: 'ftp://localhost/realms/halleydesk' })[0]).toMatch(/^HD_SSO_ISSUER must start with https:\/\//);
    expect(problems({ HD_SSO_ISSUER: 'https://id.demo-motors.example/realms/halleydesk?x=1' })[0]).toMatch(/^HD_SSO_ISSUER must not contain a question mark/);
    expect(problems({ HD_SSO_PUBLIC_URL: 'https://voice.demo-motors.example/app' })).toEqual(['HD_SSO_PUBLIC_URL must be the address only, without a path']);
    expect(problems({ HD_SSO_ISSUER: `https://someone:${MADE_UP}@id.demo-motors.example/realms/halleydesk` })).toEqual(['HD_SSO_ISSUER must not contain a user name or password']);
    expect(problems({ HD_SSO_PUBLIC_URL: `https://someone:${MADE_UP}@voice.demo-motors.example` })).toEqual(['HD_SSO_PUBLIC_URL must not contain a user name or password']);
  });

  it('refuses to start with another client id, a short client secret or a tenant that is not an alias, as the reference helper does', () => {
    const problems = (over: Record<string, string | undefined>) => readHdSsoSettings({ ...on(), ...over }).problems;
    const clientId = 'HD_SSO_CLIENT_ID must be ria-voice: tokens are checked for this product by that name';
    for (const id of ['renewals', 'Ria-Voice', 'ria-voice-2', 'ria voice']) expect(problems({ HD_SSO_CLIENT_ID: id }), id).toEqual([clientId]);
    const secret = 'HD_SSO_CLIENT_SECRET must be at least 32 characters: use the long random secret the identity service generates';
    for (const n of [1, 16, 31]) expect(problems({ HD_SSO_CLIENT_SECRET: idp.secret.slice(0, n) }), String(n)).toEqual([secret]);
    expect(problems({ HD_SSO_CLIENT_SECRET: idp.secret.slice(0, 32) })).toEqual([]);
    expect(problems({ HD_SSO_CLIENT_SECRET: '  ' + idp.secret.slice(0, 31) + '  ' })).toEqual([secret]); // spaces around it do not count
    const tenant = 'HD_SSO_TENANT must be a tenant alias such as demo-motors: lower-case letters, digits and hyphens, starting with a letter or digit, at most 63 characters';
    for (const t of ['Demo-Motors', '-demo-motors', 'demo_motors', 'demo motors', 'demo.motors', 'demo\nmotors', 'd'.repeat(64), 'démo-motors']) {
      expect(problems({ HD_SSO_TENANT: t }), JSON.stringify(t)).toEqual([tenant]);
    }
    for (const t of ['d', '7', 'demo-motors', 'demo-motors-2', 'd'.repeat(63), 'demo-']) expect(problems({ HD_SSO_TENANT: t }), t).toEqual([]);
    // all three at once: each is named
    expect(problems({ HD_SSO_CLIENT_ID: 'renewals', HD_SSO_CLIENT_SECRET: 'short', HD_SSO_TENANT: 'Demo' })).toEqual([clientId, secret, tenant]);
  });

  it('never prints a value: not in a problem, and not when the settings are logged or turned into JSON', () => {
    const bad = { ...on(), HD_SSO_ISSUER: `http://someone:${MADE_UP}@id.demo-motors.example/x`, HD_SSO_PUBLIC_URL: 'https://voice.demo-motors.example/a-path' };
    const err = (() => { try { loadConfigWithNotes({ DATA_KEY: KEY, ...bad }); } catch (e) { return e; } return undefined; })();
    expect(err).toBeInstanceOf(ConfigError);
    const said = (err as ConfigError).message;
    expect(said).toMatch(/HD_SSO_ISSUER/);
    expect(said).toMatch(/HD_SSO_PUBLIC_URL/);
    for (const value of [idp.secret, MADE_UP, 'a-path', 'id.demo-motors.example']) expect(said).not.toContain(value);

    const loaded = loadConfigWithNotes({ DATA_KEY: KEY, ...on() });
    expect(loaded.hdSso!.clientSecret).toBe(idp.secret);
    expect(JSON.stringify(loaded)).not.toContain(idp.secret);
    expect(inspect(loaded, { depth: 6 })).not.toContain(idp.secret);
    expect(loaded.notes.join(' ')).toMatch(/Halley Desk shared sign-in is on/);
    expect(loaded.notes.join(' ')).not.toContain(idp.secret);

    // a wrong client id, a short secret and a wrong tenant: named, and none of the three values said
    const shortSecret = randomBytes(12).toString('hex');
    const wrongId = 'client-' + MADE_UP, wrongTenant = 'Tenant_' + MADE_UP;
    const three = (() => { try { loadConfigWithNotes({ DATA_KEY: KEY, ...on(), HD_SSO_CLIENT_ID: wrongId, HD_SSO_CLIENT_SECRET: shortSecret, HD_SSO_TENANT: wrongTenant }); } catch (e) { return e; } return undefined; })();
    expect(three).toBeInstanceOf(ConfigError);
    const told = (three as ConfigError).message;
    for (const name of ['HD_SSO_CLIENT_ID', 'HD_SSO_CLIENT_SECRET', 'HD_SSO_TENANT']) expect(told).toContain(name);
    for (const value of [shortSecret, wrongId, wrongTenant, MADE_UP]) expect(told).not.toContain(value);
  });
});

describe('discovery and the calls to the identity service', () => {
  it('reads the discovery document once and keeps it for an hour', async () => {
    const sso = helper();
    await sso.begin('/');
    await sso.begin('/');
    await signIn(sso);
    expect(idp.count('discovery')).toBe(1);
    idp.clock.advance(59 * 60_000);
    await sso.begin('/');
    expect(idp.count('discovery')).toBe(1);
    idp.clock.advance(2 * 60_000);
    await sso.begin('/');
    expect(idp.count('discovery')).toBe(2);
  });

  it('refuses a discovery document that names another issuer, or an endpoint that is not https or local http', async () => {
    const doc = (over: Claims) => wrong.status(200, {
      issuer: idp.issuer, authorization_endpoint: idp.issuer + '/auth', token_endpoint: idp.issuer + '/protocol/openid-connect/token',
      jwks_uri: idp.issuer + '/protocol/openid-connect/certs', end_session_endpoint: idp.issuer + '/protocol/openid-connect/logout', ...over,
    });
    // the document as it should be is accepted
    idp.instead.discovery = doc({});
    expect(new URL((await helper().begin('/')).url).pathname).toBe(new URL(idp.issuer).pathname + '/auth');
    for (const over of [
      { end_session_endpoint: undefined }, { end_session_endpoint: '' },
      { issuer: idp.issuer + '/' }, { issuer: 'https://other.example/realms/halleydesk' },
      { token_endpoint: 'http://id.demo-motors.example/token' }, { authorization_endpoint: 'javascript:alert(1)' }, { jwks_uri: undefined },
      { jwks_uri: 'http://id.demo-motors.example/certs' }, { end_session_endpoint: 'http://id.demo-motors.example/logout' },
      { token_endpoint: `https://someone:${MADE_UP}@id.demo-motors.example/token` },
    ]) {
      idp.reset();
      idp.instead.discovery = doc(over);
      const e = await failure(helper().begin('/'));
      expect(e, JSON.stringify(over)).toBeInstanceOf(SsoError);
    }
    // nothing but discovery was asked, and the secret went nowhere
    expect(idp.requests.every((r) => !r.authorization)).toBe(true);
  });

  it('never follows a redirect, from discovery, the key list or the token endpoint', async () => {
    const elsewhere = idp.issuer + '/elsewhere';
    for (const part of ['discovery', 'keys', 'token'] as const) {
      idp.reset();
      idp.instead[part] = wrong.redirect(elsewhere);
      const e = await failure(signIn(helper()));
      expect(e, part).toBeInstanceOf(SsoError);
      expect((e as Error).message).toMatch(/redirect/);
      expect(idp.requests.some((r) => r.path.includes('elsewhere')), part).toBe(false);
    }
  });

  it('gives up after the time limit and refuses an answer over 1 MB', async () => {
    for (const part of ['discovery', 'keys', 'token'] as const) {
      idp.reset();
      idp.instead[part] = wrong.hang();
      const started = Date.now();
      const e = await failure(signIn(helper({}, 300)));
      expect(e, part).toBeInstanceOf(SsoError);
      expect((e as Error).message).toMatch(/no answer within/);
      expect(Date.now() - started).toBeLessThan(5000);

      idp.reset();
      idp.instead[part] = wrong.big();
      const big = await failure(signIn(helper()));
      expect(big, part).toBeInstanceOf(SsoError);
      expect((big as Error).message).toMatch(/more than 1 MB/);
    }
    idp.reset();
    idp.instead.keys = (_req, res) => { res.writeHead(200, { 'content-type': 'application/json', 'content-length': String(2 * 1024 * 1024) }); res.write('{'); };
    expect((await failure(signIn(helper())) as Error).message).toMatch(/more than 1 MB/);
  });

  it('reports a service that cannot be reached as SsoError, without the secret', async () => {
    const sso = createHdSso({ ...idp.settings, issuer: 'http://127.0.0.1:9/realms/halleydesk' }, { now: idp.now, timeoutMs: 300 });
    const e = await failure(sso.begin('/'));
    expect(e).toBeInstanceOf(SsoError);
    expect((e as Error).message).not.toContain(idp.secret);
  });

  it('sends the secret to the token endpoint only, as HTTP Basic with both halves URL-encoded', async () => {
    const sso = helper();
    const s = await signIn(sso);
    await sso.refresh(s.refreshToken, s.identity.sub);
    await sso.logoutUrl(s.idToken, '/');
    const withSecret = idp.requests.filter((r) => r.authorization);
    expect(withSecret.length).toBe(2);
    expect(withSecret.every((r) => r.method === 'POST' && r.path.endsWith('/protocol/openid-connect/token'))).toBe(true);
    const [id, pw] = Buffer.from(withSecret[0]!.authorization!.replace(/^Basic /, ''), 'base64').toString('utf8').split(':');
    expect(id).toBe('ria-voice');
    expect(pw).toMatch(/^[A-Za-z0-9_.~%-]+$/); // nothing left unencoded
    expect(decodeURIComponent(pw!)).toBe(idp.secret);
    // a wrong secret is not a "no" about the person: the service could not be asked
    const other = helper({ clientSecret: OTHER_SECRET });
    const b = await other.begin('/');
    expect(await failure(other.finish(idp.approve(b.url), b.stateCookie))).toBeInstanceOf(SsoError);
  });
});

describe('begin', () => {
  it('sends the browser to the authorization endpoint with PKCE, a state and a nonce', async () => {
    const sso = helper();
    const a = await sso.begin('/renewals?open=TN-1#top');
    const b = await sso.begin('/');
    const u = new URL(a.url);
    expect(u.origin + u.pathname).toBe(idp.issuer + '/protocol/openid-connect/auth');
    const q = Object.fromEntries(u.searchParams);
    expect(q).toMatchObject({ response_type: 'code', client_id: 'ria-voice', redirect_uri: 'http://localhost:8080/auth/hd/callback', scope: 'openid', code_challenge_method: 'S256' });
    expect(Object.keys(q).sort()).toEqual(['client_id', 'code_challenge', 'code_challenge_method', 'nonce', 'redirect_uri', 'response_type', 'scope', 'state']);
    for (const k of ['state', 'nonce', 'code_challenge']) expect(q[k]).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const qb = Object.fromEntries(new URL(b.url).searchParams);
    expect([qb.state, qb.nonce, qb.code_challenge]).not.toEqual([q.state, q.nonce, q.code_challenge]);
    // the cookie is sealed: the state and the nonce cannot be read from it
    expect(a.stateCookie).toMatch(/^v1\.[A-Za-z0-9_-]+$/);
    expect(a.stateCookie).not.toContain(q.state);
    expect(Buffer.from(a.stateCookie.slice(3), 'base64url').toString('latin1')).not.toContain(q.nonce);
    expect(a.stateCookie.length).toBeLessThan(1500);
    expect((await sso.finish(idp.approve(a.url), a.stateCookie)).returnTo).toBe('/renewals?open=TN-1#top');
  });

  it('keeps only a local return path that starts with one slash', () => {
    for (const bad of [undefined, null, 7, '', 'renewals', 'https://other.example/', '//other.example/', '/\\other.example', '\\/other.example', '/a\\b',
      '/\t/other.example', '/a\nb', 'javascript:alert(1)', ' /renewals', '/' + 'x'.repeat(600), ['/a'],
      // "//other.example" once the dots are worked out
      '/.//other.example', '/a/..//other.example', '/%2e//other.example', '/.%2e//other.example', '/a/b/../..//other.example/x?y=1']) {
      expect(localPath(bad), JSON.stringify(bad)).toBe('/');
    }
    expect(localPath('/./leads')).toBe('/leads');
    expect(localPath('/leads//notes')).toBe('/leads//notes');
    expect(localPath('/')).toBe('/');
    expect(localPath('/leads/L-12?tab=notes')).toBe('/leads/L-12?tab=notes');
    expect(localPath('/a/../../b')).toBe('/b');
  });
});

describe('finish', () => {
  it('signs a person in and says who they are', async () => {
    const s = await signIn(helper(), { roles: ['dealer', 'read-only'], dealer: 'DLR-014', name: 'Kiran Demo', email: 'Kiran@Demo-Motors.example', sub: 'sub-kiran', sid: 'sid-9' }, '/leads');
    expect(s.identity).toEqual({ sub: 'sub-kiran', sid: 'sid-9', email: 'Kiran@Demo-Motors.example', name: 'Kiran Demo', roles: ['dealer', 'read-only'], dealer: 'DLR-014', tenant: 'demo-motors', products: ['renewals', 'ria-voice'] });
    expect(s.returnTo).toBe('/leads');
    expect(s.idToken.split('.')).toHaveLength(3);
    expect(s.refreshToken).toMatch(/^rt-/);
    // the stand-in checked the code verifier against the challenge, and a code works once
    expect(idp.count('token')).toBe(1);
  });

  it('checks the state before anything is asked of the identity service', async () => {
    const sso = helper();
    const b = await sso.begin('/');
    const q = idp.approve(b.url);
    const before = idp.count('token');
    expect(await refusedFor(sso.finish(q, undefined))).toBe('state_missing');
    expect(await refusedFor(sso.finish(q, ''))).toBe('state_missing');
    expect(await refusedFor(sso.finish(q, 'v1.' + Buffer.from('made up').toString('base64url')))).toBe('state_invalid');
    expect(await refusedFor(sso.finish(q, b.stateCookie.slice(0, -4) + 'AAAA'))).toBe('state_invalid');
    // a cookie sealed with another secret, and a stored token offered as a cookie
    const stranger = await helper({ clientSecret: OTHER_SECRET }).begin('/');
    expect(await refusedFor(sso.finish(q, stranger.stateCookie))).toBe('state_invalid');
    expect(await refusedFor(sso.finish(q, sso.seal(JSON.stringify({ s: q.state, n: 'n', v: 'v', r: '/', t: nowSec() }))))).toBe('state_invalid');
    // the state of another sign-in started in the same browser
    const second = await sso.begin('/');
    expect(await refusedFor(sso.finish(q, second.stateCookie))).toBe('state_mismatch');
    expect(await refusedFor(sso.finish({ code: q.code }, b.stateCookie))).toBe('state_mismatch');
    expect(await refusedFor(sso.finish({ code: q.code, state: [q.state, q.state] }, b.stateCookie))).toBe('state_mismatch');
    expect(await refusedFor(sso.finish({ ...q, iss: 'https://other.example/realms/halleydesk' }, b.stateCookie))).toBe('issuer_mismatch');
    expect(await refusedFor(sso.finish({ state: q.state, error: 'access_denied' }, b.stateCookie))).toBe('idp_error');
    expect(await refusedFor(sso.finish({ state: q.state }, b.stateCookie))).toBe('code_missing');
    expect(idp.count('token')).toBe(before);
    // it still works with the right cookie, also when the service names itself in the callback; then not after 10 minutes
    expect((await sso.finish({ ...q, iss: idp.issuer }, b.stateCookie)).identity.sub).toBe('sub-asha');
    const late = await sso.begin('/');
    const lateQuery = idp.approve(late.url);
    idp.clock.advance(601_000);
    expect(await refusedFor(sso.finish(lateQuery, late.stateCookie))).toBe('state_expired');
  });

  it('a code the service does not accept is a no; a service in trouble is not', async () => {
    const sso = helper();
    const b = await sso.begin('/');
    const q = idp.approve(b.url);
    expect(await refusedFor(sso.finish({ ...q, code: 'made-up-code' }, b.stateCookie))).toBe('code_rejected');
    // the wrong code used up nothing; the right one is refused the second time
    await sso.finish(q, b.stateCookie);
    expect(await refusedFor(sso.finish(q, b.stateCookie))).toBe('code_rejected');
    for (const answer of [wrong.status(500), wrong.status(503, 'down for a moment'), wrong.status(429, { error: 'slow_down' }), wrong.status(401, { error: 'invalid_client' }),
      wrong.status(400, { error: 'invalid_request' }), wrong.status(200, '{"id_token": "cut sho'), wrong.status(200, { access_token: 'x' }), wrong.status(200, '[]')]) {
      idp.instead.token = answer;
      expect(await failure(signIn(sso))).toBeInstanceOf(SsoError);
    }
    idp.reset();
    idp.noRefreshToken = true;
    expect(await failure(signIn(sso))).toBeInstanceOf(SsoError);
  });

  /* every check on the id token, each with a token that fails it */
  const badTokens: [name: string, change: (c: Claims) => Claims, how: SignOptions, reason: RefusedReason][] = [
    ['signed with no algorithm ("none")', (c) => c, { alg: 'none' }, 'token_algorithm'],
    ['signed with the client secret (HS256)', (c) => c, { alg: 'HS256', key: 'secret' }, 'token_algorithm'],
    ['signed with the public key used as a shared secret (HS256)', (c) => c, { alg: 'HS256', key: 'public' }, 'token_algorithm'],
    ['signed by another RSA key under the right key id', (c) => c, { key: 'other' }, 'token_signature'],
    ['signed by a key that is not on the key list', (c) => c, { key: 'other', kid: 'nobody-knows-this-key' }, 'token_key'],
    ['that names no key (no kid), even signed by the key on the list', (c) => c, { kid: null }, 'token_key'],
    ['that names no key (an empty kid)', (c) => c, { kid: '' }, 'token_key'],
    ['from another issuer', (c) => ({ ...c, iss: 'https://other.example/realms/halleydesk' }), {}, 'token_issuer'],
    ['without an issuer', (c) => ({ ...c, iss: undefined }), {}, 'token_issuer'],
    ['for another client', (c) => ({ ...c, aud: 'renewals', azp: undefined }), {}, 'token_audience'],
    ['for other clients (a list without this one)', (c) => ({ ...c, aud: ['renewals', 'solutionai'] }), {}, 'token_audience'],
    ['without an audience', (c) => ({ ...c, aud: undefined }), {}, 'token_audience'],
    ['with another authorized party', (c) => ({ ...c, azp: 'renewals' }), {}, 'token_azp'],
    ['for several clients with no authorized party', (c) => ({ ...c, aud: ['ria-voice', 'renewals'], azp: undefined }), {}, 'token_azp'],
    ['expired more than 30 seconds ago', (c) => ({ ...c, exp: nowSec() - 31 }), {}, 'token_expired'],
    ['without an expiry', (c) => ({ ...c, exp: undefined }), {}, 'token_expired'],
    ['with an expiry that is not a number', (c) => ({ ...c, exp: String(nowSec() + 300) }), {}, 'token_expired'],
    ['issued more than 30 seconds in the future', (c) => ({ ...c, iat: nowSec() + 31 }), {}, 'token_issued_at'],
    ['without an issue time', (c) => ({ ...c, iat: undefined }), {}, 'token_issued_at'],
    ['not valid yet', (c) => ({ ...c, nbf: nowSec() + 120 }), {}, 'token_issued_at'],
    ['with another nonce', (c) => ({ ...c, nonce: 'another-sign-in' }), {}, 'token_nonce'],
    ['without a nonce', (c) => ({ ...c, nonce: undefined }), {}, 'token_nonce'],
    ['without products', (c) => ({ ...c, products: undefined }), {}, 'product_not_allowed'],
    ['with products that do not include ria-voice', (c) => ({ ...c, products: ['renewals', 'solutionai'] }), {}, 'product_not_allowed'],
    ['with products that is not a list', (c) => ({ ...c, products: 'ria-voice' }), {}, 'product_not_allowed'],
    ['for another tenant', (c) => ({ ...c, tenant: 'other-motors' }), {}, 'wrong_tenant'],
    ['without a tenant', (c) => ({ ...c, tenant: undefined }), {}, 'wrong_tenant'],
    ['with a tenant list', (c) => ({ ...c, tenant: ['demo-motors'] }), {}, 'wrong_tenant'],
    ['without roles', (c) => ({ ...c, roles: undefined }), {}, 'roles_invalid'],
    ['with an empty list of roles', (c) => ({ ...c, roles: [] }), {}, 'roles_invalid'],
    ['with roles that is not a list', (c) => ({ ...c, roles: 'administrator' }), {}, 'roles_invalid'],
    ['with a role nobody knows', (c) => ({ ...c, roles: ['administrator', 'owner'] }), {}, 'roles_invalid'],
    ['with the dealer role and no dealer code', (c) => ({ ...c, roles: ['dealer'] }), {}, 'dealer_missing'],
    ['with the dealer role and an empty dealer code', (c) => ({ ...c, roles: ['operations', 'dealer'], dealer: '' }), {}, 'dealer_missing'],
    ['without an email address', (c) => ({ ...c, email: undefined }), {}, 'email_missing'],
    ['with an email address that is not confirmed', (c) => ({ ...c, email_verified: false }), {}, 'email_unverified'],
    ['with email_verified as text', (c) => ({ ...c, email_verified: 'true' }), {}, 'email_unverified'],
    ['without email_verified', (c) => ({ ...c, email_verified: undefined }), {}, 'email_unverified'],
    ['without a session id', (c) => ({ ...c, sid: undefined }), {}, 'no_session'],
    ['without a subject', (c) => ({ ...c, sub: undefined }), {}, 'no_subject'],
  ];
  it.each(badTokens)('refuses an id token %s', async (_name, change, how, reason) => {
    idp.tokenFor = (c) => { const out = change(c); for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k]; return idp.sign(out, how); };
    const e = await failure(signIn(helper()));
    expect(e).toBeInstanceOf(Refused);
    expect((e as Refused).reason).toBe(reason);
    // the message is fixed text for the person; nothing from the token or the settings is in it
    expect((e as Refused).message).not.toMatch(/sub-asha|demo-motors|eyJ/);
    expect((e as Refused).message + (e as Refused).detail).not.toContain(idp.secret);
  });

  it('refuses what is not a token at all', async () => {
    const good = await idp.sign(idp.claims());
    const [h, , sig] = good.split('.');
    for (const junk of ['not a token', 'a.b', good + '.more', `${h}.${Buffer.from('"just text"').toString('base64url')}.${sig}`, good.slice(0, 80), 'x'.repeat(20_000) + '.y.z']) {
      idp.tokenFor = () => junk;
      expect(['token_malformed', 'token_signature']).toContain(await refusedFor(signIn(helper())));
    }
  });

  it('refuses a token that names no key without reading the key list', async () => {
    const sso = helper();
    expect(await refusedFor(sso.verifyLogoutToken(await idp.logoutToken({}, { kid: null })))).toBe('token_key');
    idp.tokenFor = (c) => idp.sign(c, { kid: null });
    expect(await refusedFor(signIn(sso))).toBe('token_key');
    expect(idp.count('keys')).toBe(0);
  });

  it('allows 30 seconds between the two clocks, and no more', async () => {
    idp.tokenFor = (c) => idp.sign({ ...c, exp: nowSec() - 29, iat: nowSec() + 29 });
    expect((await signIn(helper())).identity.sub).toBe('sub-asha');
  });

  it('reads the key list again for a key id it has not seen, at most every 10 seconds', async () => {
    const sso = helper();
    await signIn(sso);
    expect(idp.count('keys')).toBe(1);
    await signIn(sso);
    expect(idp.count('keys')).toBe(1); // kept
    const stranger: StandIn['tokenFor'] = (c) => idp.sign(c, { key: 'other', kid: 'nobody-knows-this-key' });
    idp.tokenFor = stranger;
    expect(await refusedFor(signIn(sso))).toBe('token_key');
    expect(idp.count('keys')).toBe(1); // read less than 10 seconds ago: not again
    idp.clock.advance(11_000);
    expect(await refusedFor(signIn(sso))).toBe('token_key');
    expect(idp.count('keys')).toBe(2);
    expect(await refusedFor(signIn(sso))).toBe('token_key');
    expect(await refusedFor(signIn(sso))).toBe('token_key');
    expect(idp.count('keys')).toBe(2); // a flood of unknown key ids does not become a flood of requests
    // the service changes its key: the new one is picked up without a restart
    idp.reset();
    await idp.rotateKey();
    idp.clock.advance(11_000);
    expect((await signIn(sso)).identity.sub).toBe('sub-asha');
    expect(idp.count('keys')).toBe(1);
  });

  // the reference helper's test_a_key_list_that_cannot_be_read_is_not_asked_for_again_at_once (sdk/python/tests/test_with_fake.py)
  it('does not ask again at once for a key list that could not be read', async () => {
    const s = await signIn(helper());
    const fresh = helper();
    idp.instead.keys = wrong.status(200, '<html>bad gateway</html>');
    const before = idp.count('keys');
    for (let i = 0; i < 5; i++) {
      const e = await failure(fresh.verifyLogoutToken(await idp.logoutToken({ sub: s.identity.sub, sid: s.identity.sid })));
      expect(e, 'token ' + i).toBeInstanceOf(SsoError);
      expect((e as Error).message, 'token ' + i).toMatch(/key list request was not answered with a JSON object/); // the last trouble, said again
    }
    expect(idp.count('keys') - before).toBe(1);
    // also when the list was read once and is now out of date
    delete idp.instead.keys;
    idp.clock.advance(10_000);
    expect(await fresh.verifyLogoutToken(await idp.logoutToken())).toEqual({ sub: 'sub-asha', sid: 'sid-1' });
    expect(idp.count('keys') - before).toBe(2);
    idp.clock.advance(61 * 60_000);
    idp.instead.keys = wrong.status(503);
    for (let i = 0; i < 5; i++) expect(await failure(fresh.verifyLogoutToken(await idp.logoutToken())), 'stale ' + i).toBeInstanceOf(SsoError);
    expect(idp.count('keys') - before).toBe(3);
    // ten seconds on it is asked for again, and works when the service does
    delete idp.instead.keys;
    idp.clock.advance(10_000);
    expect(await fresh.verifyLogoutToken(await idp.logoutToken())).toEqual({ sub: 'sub-asha', sid: 'sid-1' });
    expect(idp.count('keys') - before).toBe(4);
  });
});

describe('refresh', () => {
  it('gives the new tokens and what the service now says about the person', async () => {
    const sso = helper();
    const person: Claims = { roles: ['operations'], sub: 'sub-ravi', email: 'ravi@demo-motors.example' };
    const first = await signIn(sso, person);
    person.roles = ['operations', 'compliance'];
    const again = await sso.refresh(first.refreshToken, 'sub-ravi');
    expect(again.identity.roles).toEqual(['operations', 'compliance']);
    expect(again.refreshToken).not.toBe(first.refreshToken);
    expect(again.idToken).not.toBe(first.idToken);
    // no nonce is asked of a refreshed token; the stand-in does not put one in
    expect(JSON.parse(Buffer.from(again.idToken.split('.')[1]!, 'base64url').toString()).nonce).toBeUndefined();
    // a service that does not hand out a new refresh token: the old one stays in use
    idp.noRefreshToken = true;
    expect((await sso.refresh(again.refreshToken, 'sub-ravi')).refreshToken).toBe(again.refreshToken);
  });

  it('a clear no ends the session: invalid_grant, another person, or claims that no longer hold', async () => {
    const sso = helper();
    const person: Claims = { sub: 'sub-ravi' };
    let s = await signIn(sso, person);
    expect(await refusedFor(sso.refresh(s.refreshToken, 'sub-someone-else'))).toBe('subject_changed');
    for (const [change, reason] of [
      [{ products: ['renewals'] }, 'product_not_allowed'], [{ tenant: 'other-motors' }, 'wrong_tenant'], [{ roles: [] }, 'roles_invalid'],
      [{ roles: ['dealer'] }, 'dealer_missing'], [{ email_verified: false }, 'email_unverified'], [{ sid: undefined }, 'no_session'],
    ] as [Claims, RefusedReason][]) {
      const p: Claims = { sub: 'sub-ravi' };
      s = await signIn(sso, p);
      Object.assign(p, change);
      expect(await refusedFor(sso.refresh(s.refreshToken, 'sub-ravi')), reason).toBe(reason);
    }
    s = await signIn(sso, person);
    idp.revoked.add(s.refreshToken);
    const e = await failure(sso.refresh(s.refreshToken, 'sub-ravi'));
    expect(e).toBeInstanceOf(Refused);
    expect((e as Refused).reason).toBe('session_over');
    expect(await refusedFor(sso.refresh('made-up-refresh-token', 'sub-ravi'))).toBe('session_over');
  });

  /* anything that is not a clear no: the service could not be asked */
  const notANo: [name: string, set: () => void, timeoutMs?: number][] = [
    ['a time-out', () => { idp.instead.token = wrong.hang(); }, 300],
    ['a 500', () => { idp.instead.token = wrong.status(500); }],
    ['a 502 with a page instead of JSON', () => { idp.instead.token = wrong.status(502, '<html>Bad gateway</html>'); }],
    ['a rate limit', () => { idp.instead.token = wrong.status(429, { error: 'slow_down' }, { 'retry-after': '5' }); }],
    ['a wrong secret (invalid_client)', () => { idp.instead.token = wrong.status(401, { error: 'invalid_client' }); }],
    ['invalid_grant under a status that is not 400', () => { idp.instead.token = wrong.status(500, { error: 'invalid_grant' }); }],
    ['an answer cut short', () => { idp.instead.token = wrong.status(200, '{"id_token":"eyJhbGciOiJSUzI1NiJ9.eyJpc3MiOiJodHRw'); }], // gitleaks:allow (half of a made-up token header)
    ['an answer with half a token', () => { idp.tokenFor = async (c) => (await idp.sign(c)).slice(0, 120); }],
    ['an answer without an id token', () => { idp.instead.token = wrong.status(200, { access_token: 'x', refresh_token: 'y' }); }],
    ['a redirect', () => { idp.instead.token = wrong.redirect(idp.issuer + '/elsewhere'); }],
    ['an unknown key', () => { idp.tokenFor = (c) => idp.sign(c, { key: 'other', kid: 'nobody-knows-this-key' }); }],
    ['a token that names no key', () => { idp.tokenFor = (c) => idp.sign(c, { kid: null }); }],
    ['a key list that cannot be read for a new key', () => { idp.clock.advance(11_000); idp.instead.keys = wrong.status(503); idp.tokenFor = (c) => idp.sign(c, { key: 'other', kid: 'brand-new-key' }); }],
    ['a signature that does not match', () => { idp.tokenFor = (c) => idp.sign(c, { key: 'other' }); }],
    ['the clocks disagreeing (token already expired)', () => { idp.tokenFor = (c) => idp.sign({ ...c, exp: nowSec() - 600, iat: nowSec() - 900 }); }],
    ['the clocks disagreeing (token from the future)', () => { idp.tokenFor = (c) => idp.sign({ ...c, iat: nowSec() + 600, exp: nowSec() + 900 }); }],
  ];
  it.each(notANo)('reports %s as SsoError, not as a no', async (_name, set, timeoutMs) => {
    const sso = helper({}, timeoutMs);
    const s = await signIn(sso, { sub: 'sub-ravi' });
    set();
    const e = await failure(sso.refresh(s.refreshToken, 'sub-ravi'));
    expect(e).toBeInstanceOf(SsoError);
    expect(e).not.toBeInstanceOf(Refused);
    expect((e as Error).message).not.toContain(idp.secret);
    expect((e as Error).message).not.toContain(s.refreshToken);
  });
});

describe('signing out', () => {
  it('gives the end-session address with where to come back to and, when there is one, the id token', async () => {
    const sso = helper();
    const s = await signIn(sso);
    const withToken = new URL(await sso.logoutUrl(s.idToken, '/'));
    expect(withToken.origin + withToken.pathname).toBe(idp.issuer + '/protocol/openid-connect/logout');
    expect(Object.fromEntries(withToken.searchParams)).toEqual({ client_id: 'ria-voice', post_logout_redirect_uri: 'http://localhost:8080/', id_token_hint: s.idToken });
    const without = new URL(await sso.logoutUrl(undefined, 'https://other.example/'));
    expect(Object.fromEntries(without.searchParams)).toEqual({ client_id: 'ria-voice', post_logout_redirect_uri: 'http://localhost:8080/' });
    expect(new URL(await sso.logoutUrl(undefined, '/signed-out')).searchParams.get('post_logout_redirect_uri')).toBe('http://localhost:8080/signed-out');
  });
});

describe('the back-channel logout token', () => {
  it('accepts a good one, by session or by person', async () => {
    const sso = helper();
    expect(await sso.verifyLogoutToken(await idp.logoutToken())).toEqual({ sub: 'sub-asha', sid: 'sid-1' });
    expect(await sso.verifyLogoutToken(await idp.logoutToken({ sub: undefined }))).toEqual({ sid: 'sid-1' });
    expect(await sso.verifyLogoutToken(await idp.logoutToken({ sid: undefined }))).toEqual({ sub: 'sub-asha' });
    expect(await sso.verifyLogoutToken(await idp.logoutToken({ aud: ['ria-voice', 'renewals'] }))).toMatchObject({ sid: 'sid-1' });
    // 30 seconds of leeway at both ends of the five minutes
    expect(await sso.verifyLogoutToken(await idp.logoutToken({ iat: nowSec() - 329, exp: nowSec() - 29 }))).toMatchObject({ sid: 'sid-1' });
    expect(await sso.verifyLogoutToken(await idp.logoutToken({ iat: nowSec() + 29, exp: nowSec() + 329 }))).toMatchObject({ sid: 'sid-1' });
  });

  const event = 'http://schemas.openid.net/event/backchannel-logout';
  const bad: [name: string, over: Claims, how: SignOptions, reason: RefusedReason][] = [
    ['signed with no algorithm', {}, { alg: 'none' }, 'token_algorithm'],
    ['signed with the client secret (HS256)', {}, { alg: 'HS256', key: 'secret' }, 'token_algorithm'],
    ['signed by another key under the right key id', {}, { key: 'other' }, 'token_signature'],
    ['signed by a key that is not on the key list', {}, { key: 'other', kid: 'nobody-knows-this-key' }, 'token_key'],
    ['that names no key (no kid)', {}, { kid: null }, 'token_key'],
    ['from another issuer', { iss: 'https://other.example/realms/halleydesk' }, {}, 'token_issuer'],
    ['for another client', { aud: 'renewals' }, {}, 'token_audience'],
    ['issued more than 5 minutes ago', { iat: nowSecLater(-331), exp: nowSecLater(60) }, {}, 'logout_token_time'],
    ['issued in the future', { iat: nowSecLater(31) }, {}, 'logout_token_time'],
    ['without an issue time', { iat: undefined }, {}, 'logout_token_time'],
    ['that has expired', { iat: nowSecLater(-200), exp: nowSecLater(-31) }, {}, 'logout_token_time'],
    ['that expires more than 5 minutes ahead', { exp: nowSecLater(331) }, {}, 'logout_token_time'],
    ['without an expiry', { exp: undefined }, {}, 'logout_token_time'],
    ['without events', { events: undefined }, {}, 'logout_token_events'],
    ['with another event', { events: { 'http://schemas.openid.net/event/other': {} } }, {}, 'logout_token_events'],
    ['with events as a list', { events: [event] }, {}, 'logout_token_events'],
    ['with the event as text', { events: { [event]: 'yes' } }, {}, 'logout_token_events'],
    ['with a nonce', { nonce: 'n-1' }, {}, 'logout_token_nonce'],
    ['with neither a person nor a session', { sub: undefined, sid: undefined }, {}, 'logout_token_subject'],
  ];
  /** a marker replaced by the clock's time when the token is made (the table is built before the stand-in starts) */
  function nowSecLater(offset: number): unknown { return { __at: offset }; }
  it.each(bad)('refuses a logout token %s', async (_name, over, how, reason) => {
    const fixed: Claims = {};
    for (const [k, v] of Object.entries(over)) fixed[k] = v && typeof v === 'object' && '__at' in (v as object) ? nowSec() + (v as { __at: number }).__at : v;
    expect(await refusedFor(helper().verifyLogoutToken(await idp.logoutToken(fixed, how)))).toBe(reason);
  });

  it('refuses an id token, and anything that is not a token', async () => {
    const sso = helper();
    const s = await signIn(sso);
    expect(await refusedFor(sso.verifyLogoutToken(s.idToken))).toBe('logout_token_events');
    for (const junk of [undefined, null, 12, '', 'a.b.c', ['x'], { logout_token: 'x' }]) expect(await refusedFor(sso.verifyLogoutToken(junk))).toBe('token_malformed');
  });

  it('says so when the key list cannot be read, instead of calling the token wrong', async () => {
    idp.instead.keys = wrong.status(503);
    expect(await failure(helper().verifyLogoutToken(await idp.logoutToken()))).toBeInstanceOf(SsoError);
  });
});

describe('seal and unseal', () => {
  it('locks a text so that only the same client secret unlocks it', () => {
    const sso = helper();
    const secretText = 'rt-1-' + 'a'.repeat(1500);
    const a = sso.seal(secretText), b = sso.seal(secretText);
    expect(a).not.toBe(b);
    expect(a).toMatch(/^v1\.[A-Za-z0-9_-]+$/);
    expect(a).not.toContain('rt-1-');
    expect(Buffer.from(a.slice(3), 'base64url').toString('latin1')).not.toContain('aaaaaaaa');
    expect(sso.unseal(a)).toBe(secretText);
    expect(sso.unseal(sso.seal(''))).toBe('');
    expect(sso.unseal(sso.seal('நன்றி ✓'))).toBe('நன்றி ✓');
  });

  it('refuses a text that was changed, sealed with another secret or for another use', async () => {
    const sso = helper();
    const sealed = sso.seal('a refresh token');
    const raw = Buffer.from(sealed.slice(3), 'base64url');
    for (let i = 0; i < raw.length; i += 7) {
      const changed = Buffer.from(raw); changed[i] = changed[i]! ^ 1;
      expect(() => sso.unseal('v1.' + changed.toString('base64url'))).toThrow(Refused);
    }
    for (const junk of ['', 'v1.', 'v2.' + sealed.slice(3), sealed.slice(0, 20), 'a refresh token']) expect(() => sso.unseal(junk)).toThrow(Refused);
    expect(() => helper({ clientSecret: OTHER_SECRET }).unseal(sealed)).toThrow(Refused);
    expect(() => helper({ issuer: idp.issuer + '2' }).unseal(sealed)).toThrow(Refused);
    // the state cookie has its own key: it does not unseal as a stored token
    const { stateCookie } = await sso.begin('/');
    expect(() => sso.unseal(stateCookie)).toThrow(Refused);
    try { sso.unseal('junk'); } catch (e) { expect((e as Refused).reason).toBe('sealed_invalid'); }
  });
});
