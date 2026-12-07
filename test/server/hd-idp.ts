/* A stand-in for the Halley Desk identity service, for tests only. It runs inside the test
   process on 127.0.0.1, makes its RSA keys and its client secret when it starts, serves the
   discovery document, the key list and the token endpoint, and issues tokens with whatever
   claims a test asks for. Nothing in it is a real key, secret, person or company. */
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { exportJWK, exportSPKI, generateKeyPair, SignJWT, type CryptoKey, type JWK } from 'jose';
import type { HdSsoSettings } from '../../src/server/auth/hd-sso.js';
import { FIXED_NOW } from './helpers.js';

type Claims = Record<string, unknown>;
type Handler = (req: IncomingMessage, res: ServerResponse, body: string) => void | Promise<void>;
interface KeyPair { kid: string; privateKey: CryptoKey; publicJwk: JWK; spki: string }
export interface SignOptions {
  /** RS256 unless the test wants a token that must be refused */
  alg?: 'RS256' | 'none' | 'HS256';
  /** the key id in the header; the own key's unless given. null leaves it out. */
  kid?: string | null;
  /** own: the key on the key list. other: an RSA key that is not on the list. secret: the client secret. public: the public key used as a shared secret. */
  key?: 'own' | 'other' | 'secret' | 'public';
}

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');

async function makeKey(): Promise<KeyPair> {
  const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
  const kid = 'test-' + randomBytes(6).toString('hex');
  return { kid, privateKey, publicJwk: { ...(await exportJWK(publicKey)), kid, use: 'sig', alg: 'RS256' }, spki: await exportSPKI(publicKey) };
}

export interface StandIn {
  readonly issuer: string;
  readonly clientId: string;
  /** made when the stand-in starts; a throwaway value */
  readonly secret: string;
  readonly tenant: string;
  readonly publicUrl: string;
  readonly settings: HdSsoSettings;
  /** every request that reached the stand-in */
  requests: { method: string; path: string; authorization?: string }[];
  count(what: 'discovery' | 'keys' | 'token' | 'all'): number;
  /** the clock the stand-in and the product under test share */
  clock: { t: number; advance(ms: number): void };
  now: () => Date;
  /** the claims of a good id token, with what the test wants changed; a value of undefined removes the claim */
  claims(over?: Claims): Claims;
  sign(claims: Claims, o?: SignOptions): Promise<string>;
  /** the person signs in at the identity service: gives the query the browser brings back to the callback.
      `person` is kept by reference, so a test can change what the service says about them at the next refresh. */
  approve(authorizationUrl: string, person?: Claims): { code: string; state: string };
  /** how the id token of the next answers is made from the claims the stand-in would normally sign */
  tokenFor: (claims: Claims, grant: 'authorization_code' | 'refresh_token') => Promise<string> | string;
  /** replace an endpoint's answer (a test of a time-out, a redirect, a 500 ...); delete the entry to restore it */
  instead: { discovery?: Handler; keys?: Handler; token?: Handler };
  /** leave the refresh token out of answers */
  noRefreshToken: boolean;
  /** refresh tokens the service no longer honours */
  revoked: Set<string>;
  /** For a run with a real browser: when set, the authorization address signs this person in at once and sends
      the browser back, and the end-session address sends it back too. Left unset, both answer 404. */
  browserPerson?: Claims;
  /** replace the signing key (and the key list) with a new one */
  rotateKey(): Promise<void>;
  kid(): string;
  logoutToken(over?: Claims, o?: SignOptions): Promise<string>;
  reset(): void;
  close(): Promise<void>;
}

/** ready-made wrong answers */
export const wrong = {
  hang: (): Handler => () => { /* never answers */ },
  status: (status: number, body: unknown = { error: 'server_error' }, headers: Record<string, string> = {}): Handler => (_req, res) => {
    res.writeHead(status, { 'content-type': 'application/json', ...headers });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  },
  redirect: (to: string): Handler => (_req, res) => { res.writeHead(302, { location: to }); res.end(); },
  /** more than 1 MB, sent in pieces without saying the length first */
  big: (): Handler => (_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.write('{"pad":"');
    for (let i = 0; i < 12; i++) res.write('x'.repeat(100_000));
    res.end('"}');
  },
};

export async function startStandIn(): Promise<StandIn> {
  let own = await makeKey();
  const other = await makeKey();
  const secret = randomBytes(24).toString('base64url') + ':/ +%é'; // awkward characters on purpose: they must be encoded in HTTP Basic
  const clientId = 'ria-voice';
  const tenant = 'demo-motors';
  const publicUrl = 'http://localhost:8080';
  const clock = { t: FIXED_NOW.getTime(), advance(ms: number) { this.t += ms; } };
  const nowSec = () => Math.floor(clock.t / 1000);

  const codes = new Map<string, { challenge: string; redirectUri: string; nonce: string; person: Claims }>();
  const refreshTokens = new Map<string, { person: Claims }>();
  let seq = 0;

  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => { void route(req, res, Buffer.concat(chunks).toString('utf8')).catch((err) => { res.writeHead(500); res.end(String(err)); }); });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const realm = '/realms/halleydesk';
  const issuer = base + realm;
  const paths = { discovery: realm + '/.well-known/openid-configuration', keys: realm + '/protocol/openid-connect/certs', token: realm + '/protocol/openid-connect/token' };

  const s: StandIn = {
    issuer, clientId, secret, tenant, publicUrl,
    settings: { issuer, clientId, clientSecret: secret, tenant, publicUrl, only: false },
    requests: [],
    count: (what) => s.requests.filter((r) => what === 'all' || r.path === paths[what]).length,
    clock,
    now: () => new Date(clock.t),
    claims(over = {}) {
      const c: Claims = {
        iss: issuer, aud: clientId, azp: clientId, sub: 'sub-asha', sid: 'sid-1', iat: nowSec(), exp: nowSec() + 300,
        email: 'asha@demo-motors.example', email_verified: true, name: 'Asha Demo', products: ['renewals', 'ria-voice'], tenant, roles: ['administrator'],
        ...over,
      };
      for (const k of Object.keys(c)) if (c[k] === undefined) delete c[k];
      return c;
    },
    async sign(claims, o = {}) {
      const alg = o.alg ?? 'RS256';
      const header = { alg, typ: 'JWT', ...(o.kid === null ? {} : { kid: o.kid ?? own.kid }) };
      if (alg === 'none') return b64(header) + '.' + b64(claims) + '.';
      if (alg === 'HS256') {
        const input = b64(header) + '.' + b64(claims);
        return input + '.' + createHmac('sha256', o.key === 'public' ? own.spki : secret).update(input).digest('base64url');
      }
      return new SignJWT(claims).setProtectedHeader(header).sign((o.key === 'other' ? other : own).privateKey);
    },
    approve(authorizationUrl, person = {}) {
      const u = new URL(authorizationUrl);
      const q = u.searchParams;
      const code = 'code-' + ++seq + '-' + randomBytes(8).toString('hex');
      codes.set(code, { challenge: q.get('code_challenge') ?? '', redirectUri: q.get('redirect_uri') ?? '', nonce: q.get('nonce') ?? '', person });
      return { code, state: q.get('state') ?? '' };
    },
    tokenFor: (claims) => s.sign(claims),
    instead: {},
    noRefreshToken: false,
    revoked: new Set(),
    async rotateKey() { own = await makeKey(); },
    kid: () => own.kid,
    logoutToken(over = {}, o) {
      const c: Claims = {
        iss: issuer, aud: clientId, iat: nowSec(), exp: nowSec() + 120, jti: randomBytes(8).toString('hex'), sid: 'sid-1', sub: 'sub-asha',
        events: { 'http://schemas.openid.net/event/backchannel-logout': {} }, ...over,
      };
      for (const k of Object.keys(c)) if (c[k] === undefined) delete c[k];
      return s.sign(c, o);
    },
    reset() {
      s.requests = []; s.instead = {}; s.noRefreshToken = false; s.revoked.clear(); s.tokenFor = (claims) => s.sign(claims); delete s.browserPerson;
    },
    close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }),
  };

  const json = (res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };

  function clientOk(req: IncomingMessage): boolean {
    const m = /^Basic (.+)$/.exec(req.headers.authorization ?? '');
    if (!m) return false;
    const [id, pw] = Buffer.from(m[1]!, 'base64').toString('utf8').split(':');
    // a real service decodes the two halves as form values
    const dec = (v: string | undefined) => decodeURIComponent((v ?? '').replace(/\+/g, ' '));
    return dec(id) === clientId && dec(pw) === secret;
  }

  async function token(req: IncomingMessage, res: ServerResponse, body: string): Promise<void> {
    if (!clientOk(req)) return json(res, 401, { error: 'invalid_client' });
    const p = new URLSearchParams(body);
    const grant = p.get('grant_type');
    let person: Claims;
    let nonce: string | undefined;
    if (grant === 'authorization_code') {
      const c = codes.get(p.get('code') ?? '');
      codes.delete(p.get('code') ?? ''); // a code works once
      const challenge = createHash('sha256').update(p.get('code_verifier') ?? '', 'ascii').digest('base64url');
      if (!c || c.redirectUri !== p.get('redirect_uri') || c.challenge !== challenge) return json(res, 400, { error: 'invalid_grant' });
      person = c.person; nonce = c.nonce;
    } else if (grant === 'refresh_token') {
      const rt = p.get('refresh_token') ?? '';
      const r = refreshTokens.get(rt);
      if (!r || s.revoked.has(rt)) return json(res, 400, { error: 'invalid_grant', error_description: 'Session not active' });
      refreshTokens.delete(rt); // each refresh token works once, as with rotation switched on
      person = r.person;
    } else return json(res, 400, { error: 'unsupported_grant_type' });
    const refresh = 'rt-' + ++seq + '-' + randomBytes(12).toString('hex');
    refreshTokens.set(refresh, { person });
    const idToken = await s.tokenFor(s.claims({ ...(nonce ? { nonce } : {}), ...person }), grant);
    json(res, 200, { access_token: 'at-' + seq, token_type: 'Bearer', expires_in: 300, id_token: idToken, ...(s.noRefreshToken ? {} : { refresh_token: refresh }) });
  }

  async function route(req: IncomingMessage, res: ServerResponse, body: string): Promise<void> {
    const path = (req.url ?? '').split('?')[0]!;
    s.requests.push({ method: req.method ?? '', path, ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}) });
    if (path === paths.discovery) {
      if (s.instead.discovery) return s.instead.discovery(req, res, body);
      return json(res, 200, {
        issuer, authorization_endpoint: issuer + '/protocol/openid-connect/auth', token_endpoint: base + paths.token, jwks_uri: base + paths.keys,
        end_session_endpoint: issuer + '/protocol/openid-connect/logout', id_token_signing_alg_values_supported: ['RS256'],
      });
    }
    if (path === paths.keys) {
      if (s.instead.keys) return s.instead.keys(req, res, body);
      return json(res, 200, { keys: [own.publicJwk] });
    }
    if (path === paths.token && req.method === 'POST') {
      if (s.instead.token) return s.instead.token(req, res, body);
      return token(req, res, body);
    }
    if (s.browserPerson && req.method === 'GET' && path === realm + '/protocol/openid-connect/auth') {
      const full = base + (req.url ?? '');
      const q = s.approve(full, s.browserPerson);
      const back = new URL(new URL(full).searchParams.get('redirect_uri') ?? '');
      back.searchParams.set('code', q.code); back.searchParams.set('state', q.state); back.searchParams.set('iss', issuer);
      res.writeHead(302, { location: back.toString() }); res.end(); return;
    }
    if (s.browserPerson && req.method === 'GET' && path === realm + '/protocol/openid-connect/logout') {
      res.writeHead(302, { location: new URL(base + (req.url ?? '')).searchParams.get('post_logout_redirect_uri') ?? '/' }); res.end(); return;
    }
    // where a redirect would lead: a test checks that nothing ever arrives here
    json(res, 404, { error: 'not_found' });
  }

  return s;
}
