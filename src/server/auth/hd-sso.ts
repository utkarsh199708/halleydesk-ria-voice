/* Halley Desk shared sign-in: the OpenID Connect part, with no web framework in it.

   Ria Voice is one of six Halley Desk products that share one sign-in. This file talks to the
   identity service (authorization code flow with PKCE) and checks what comes back. The routes
   are in ../http/hd.ts; the product session and the person's account are in ./hd-session.ts.

   Rules this file keeps:
   - The client secret goes to the token endpoint the identity service named, and nowhere else.
     It is never logged, printed or put in an error.
   - A redirect from the identity service is never followed. An answer over 1 MB or later than
     10 seconds is refused.
   - An id token is accepted only when it is signed with RS256 by a key on the service's key
     list, and every claim listed in idTokenClaims and identityFrom holds.
   - Two kinds of failure. `Refused`: a clear "no" (the person may not come in, or the session
     is over). `SsoError`: the identity service could not be asked or did not give a usable
     answer, so nothing is known either way. */
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { compactVerify, createLocalJWKSet, decodeProtectedHeader, errors as joseErrors, type JSONWebKeySet } from 'jose';

/** the name the identity service knows this product by (the `products` claim) */
export const HD_PRODUCT = 'ria-voice';
export const HD_ROLES = ['administrator', 'operations', 'finance', 'compliance', 'dealer', 'read-only'] as const;
export type HdRole = (typeof HD_ROLES)[number];
/** the six Halley Desk products, in the order the top bar lists them (the `products` claim) */
export const HD_PRODUCTS = ['renewals', 'ria-voice', 'solutionai', 'ria', 'reconmate-runs', 'reconmate-payouts'] as const;
export type HdProduct = (typeof HD_PRODUCTS)[number];

export const HD_CALLBACK_PATH = '/auth/hd/callback';
export const STATE_SECONDS = 600;
const LEEWAY_SECONDS = 30;
const LOGOUT_TOKEN_WINDOW_SECONDS = 300;
const DISCOVERY_KEPT_MS = 3600_000;
const KEY_LIST_REREAD_MS = 10_000;
const TIMEOUT_MS = 10_000;
const MAX_ANSWER_BYTES = 1024 * 1024;
const MAX_TOKEN_CHARS = 16_384;
const BACKCHANNEL_EVENT = 'http://schemas.openid.net/event/backchannel-logout';
/** HD_SSO_TENANT: a tenant alias, as the reference helper accepts it */
const TENANT_ALIAS = /^[a-z0-9][a-z0-9-]{0,62}$/;

/* ---------- the two error types ---------- */

/** What the person is told for each reason. Fixed text: nothing from a token or a setting. */
const REFUSED_MESSAGE = {
  // the browser's side of the sign-in
  state_missing: 'This sign-in was not started in this browser, or it took longer than 10 minutes. Start again.',
  state_invalid: 'This sign-in was not started in this browser, or it took longer than 10 minutes. Start again.',
  state_expired: 'This sign-in took longer than 10 minutes. Start again.',
  state_mismatch: 'This sign-in does not match the one started in this browser. Start again.',
  issuer_mismatch: 'This sign-in did not come from Halley Desk. Start again.',
  idp_error: 'Halley Desk did not complete the sign-in. Start again.',
  code_missing: 'Halley Desk did not complete the sign-in. Start again.',
  code_rejected: 'Halley Desk did not accept this sign-in. Start again.',
  // the token
  token_malformed: 'The answer from Halley Desk could not be read, so you were not signed in. Try again.',
  token_algorithm: 'The answer from Halley Desk could not be trusted, so you were not signed in. Try again.',
  token_key: 'The answer from Halley Desk could not be trusted, so you were not signed in. Try again.',
  token_signature: 'The answer from Halley Desk could not be trusted, so you were not signed in. Try again.',
  token_issuer: 'The answer from Halley Desk could not be trusted, so you were not signed in. Try again.',
  token_audience: 'The answer from Halley Desk was meant for another product, so you were not signed in. Try again.',
  token_azp: 'The answer from Halley Desk was meant for another product, so you were not signed in. Try again.',
  token_expired: 'The answer from Halley Desk was out of date, so you were not signed in. Try again.',
  token_issued_at: 'The answer from Halley Desk was dated in the future, so you were not signed in. Try again.',
  token_nonce: 'The answer from Halley Desk does not match the sign-in started in this browser. Start again.',
  // what the token says about the person
  no_subject: 'Halley Desk did not say who you are, so you were not signed in. Try again.',
  no_session: 'Halley Desk did not name your session, so you were not signed in. Try again.',
  product_not_allowed: 'Your Halley Desk account does not include Ria Voice. Ask your administrator to add it.',
  wrong_tenant: 'Your Halley Desk account belongs to a different organisation than this Ria Voice.',
  roles_invalid: 'Your Halley Desk account has no role that Ria Voice knows. Ask your administrator to give you one.',
  dealer_missing: 'Your Halley Desk account has the dealer role but no dealer code. Ask your administrator to add the code.',
  email_missing: 'Your Halley Desk account has no email address. Ask your administrator to add it.',
  email_unverified: 'Your email address is not confirmed in Halley Desk. Confirm it there, then sign in again.',
  // the session later on
  session_over: 'Your Halley Desk session has ended. Sign in again.',
  subject_changed: 'Your Halley Desk session has ended. Sign in again.',
  sealed_invalid: 'Your Halley Desk session has ended. Sign in again.',
  // the back-channel logout token
  logout_token_time: 'The logout token is too old or dated wrongly.',
  logout_token_events: 'The logout token is not a back-channel logout.',
  logout_token_nonce: 'The logout token must not carry a nonce.',
  logout_token_subject: 'The logout token names no person and no session.',
  // decided by this product (./hd-session.ts)
  role_not_allowed: 'Your Halley Desk role does not give access to Ria Voice. Ria Voice is open to administrators, operations and dealers. Ask your administrator.',
  role_mismatch: 'Your role in Halley Desk is lower than the role of your Ria Voice account. Ask your administrator to make the two agree.',
  name_missing: 'Your Halley Desk account has no name. Ask your administrator to add it.',
  name_taken: 'Someone with your name is already in Ria Voice. Ask your Ria Voice administrator to give that person an account with your email address; then sign in again.',
  account_disabled: 'Your Ria Voice account is switched off. Ask your administrator.',
  account_linked_elsewhere: 'The Ria Voice account with your email address already belongs to another Halley Desk sign-in. Ask your administrator.',
  account_not_created: 'Ria Voice could not make an account from your Halley Desk name and email address. Ask your administrator.',
} as const;
export type RefusedReason = keyof typeof REFUSED_MESSAGE;

/** A clear "no". `message` may be shown to the person; `detail` is for the log only. */
export class Refused extends Error {
  constructor(public readonly reason: RefusedReason, public readonly detail: string = '') {
    super(REFUSED_MESSAGE[reason]);
    this.name = 'Refused';
  }
}

/** The identity service could not be asked, or its answer could not be used. The message is for the log. */
export class SsoError extends Error {
  constructor(message: string) { super(message); this.name = 'SsoError'; }
}

/* Token checks that say nothing about the person: at the yearly key change, with clocks apart
   or with an answer cut short they fail although the session may be fine. `refresh` reports
   them as SsoError, not as a "no". */
const NOT_A_CLEAR_NO: ReadonlySet<RefusedReason> = new Set<RefusedReason>([
  'token_malformed', 'token_algorithm', 'token_key', 'token_signature', 'token_issuer', 'token_audience', 'token_azp',
  'token_expired', 'token_issued_at',
]);

/* ---------- settings ---------- */

export interface HdSsoSettings {
  /** the identity service's address, exactly as it names itself */
  issuer: string;
  clientId: string;
  /** never log or print */
  clientSecret: string;
  tenant: string;
  /** this product's address as the browser sees it, without a path */
  publicUrl: string;
  /** true: the product's own email and password sign-in is switched off */
  only: boolean;
  /** what the Halley Desk top bar links to; read only when HD_SSO=on. Missing: nothing is set up */
  bar?: HdBarSettings;
}

/** The top bar's settings (docs/halley-desk-sign-in.md, section 10). An address that is not set is left out. */
export interface HdBarSettings {
  /** HD_HOME_URL: the Halley Desk home page */
  home?: string;
  /** HD_HOME_URL_<PRODUCT>: where each product is */
  products: Partial<Record<HdProduct, string>>;
  /** HD_SSO_TENANT_NAME: the tenant's display name; the alias is shown without it */
  tenantName?: string;
}

/** the setting that holds a product's address, for example HD_HOME_URL_RIA_VOICE */
export const barSettingName = (product: HdProduct) => 'HD_HOME_URL_' + product.toUpperCase().replace(/-/g, '_');

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** an address the secret or a browser may be sent to: https, or http on this machine, with no user name or password */
function safeAddress(value: unknown): URL | undefined {
  if (typeof value !== 'string' || value.length > 2000) return undefined;
  let u: URL;
  try { u = new URL(value); } catch { return undefined; }
  if (u.username || u.password) return undefined;
  if (u.protocol === 'https:') return u;
  if (u.protocol === 'http:' && LOCAL_HOSTS.has(u.hostname)) return u;
  return undefined;
}

function addressProblem(name: string, value: string, o: { path: boolean }): string | undefined {
  let u: URL;
  try { u = new URL(value); } catch { return `${name} must be a full web address`; }
  if (u.username || u.password) return `${name} must not contain a user name or password`;
  if (!safeAddress(value)) return `${name} must start with https:// (http:// is accepted only on localhost, 127.0.0.1 or ::1)`;
  if (u.search || u.hash) return `${name} must not contain a question mark or a # part`;
  if (!o.path && u.pathname !== '/') return `${name} must be the address only, without a path`;
  return undefined;
}

/** Read and check the HD_SSO settings. A problem names the setting and never repeats its value. */
export function readHdSsoSettings(env: Record<string, string | undefined>): { settings?: HdSsoSettings; problems: string[]; notes: string[] } {
  const get = (name: string) => { const v = env[name]; return typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined; };
  const problems: string[] = [];
  const notes: string[] = [];
  const onOff = (name: string): boolean => {
    const v = (get(name) ?? 'off').toLowerCase();
    if (v !== 'on' && v !== 'off') problems.push(`${name} must be off or on`);
    return v === 'on';
  };
  const on = onOff('HD_SSO');
  const only = onOff('HD_SSO_ONLY');
  if (!on) {
    if (only) problems.push('HD_SSO_ONLY=on needs HD_SSO=on: without the shared sign-in nobody could sign in');
    return { problems, notes };
  }
  for (const name of ['HD_SSO_ISSUER', 'HD_SSO_CLIENT_ID', 'HD_SSO_CLIENT_SECRET', 'HD_SSO_TENANT', 'HD_SSO_PUBLIC_URL']) {
    if (!get(name)) problems.push(`${name} is required when HD_SSO=on`);
  }
  const issuer = get('HD_SSO_ISSUER');
  const publicUrl = get('HD_SSO_PUBLIC_URL');
  if (issuer) { const p = addressProblem('HD_SSO_ISSUER', issuer, { path: true }); if (p) problems.push(p); }
  if (publicUrl) { const p = addressProblem('HD_SSO_PUBLIC_URL', publicUrl, { path: false }); if (p) problems.push(p); }
  /* the same checks as the reference helper (sdk/python/hd_sso.py, Settings.from_env); each names the setting and
     never repeats its value, and a setting that is missing is only said to be required */
  const clientId = get('HD_SSO_CLIENT_ID');
  if (clientId && clientId !== HD_PRODUCT) problems.push(`HD_SSO_CLIENT_ID must be ${HD_PRODUCT}: tokens are checked for this product by that name`);
  const secret = get('HD_SSO_CLIENT_SECRET');
  if (secret && secret.length < 32) problems.push('HD_SSO_CLIENT_SECRET must be at least 32 characters: use the long random secret the identity service generates');
  const tenant = get('HD_SSO_TENANT');
  if (tenant && !TENANT_ALIAS.test(tenant)) problems.push('HD_SSO_TENANT must be a tenant alias such as demo-motors: lower-case letters, digits and hyphens, starting with a letter or digit, at most 63 characters');
  /* the top bar: each address is checked like the issuer (https, or http on this machine; a path is allowed, so an
     address can be a product's /auth/hd/login). A setting that is left out is "not set up yet" in the bar. */
  const bar: HdBarSettings = { products: {} };
  const home = get('HD_HOME_URL');
  if (home) { const p = addressProblem('HD_HOME_URL', home, { path: true }); if (p) problems.push(p); else bar.home = home; }
  for (const product of HD_PRODUCTS) {
    const name = barSettingName(product);
    const v = get(name);
    if (!v) continue;
    const p = addressProblem(name, v, { path: true });
    if (p) problems.push(p); else bar.products[product] = v;
  }
  const tenantName = get('HD_SSO_TENANT_NAME');
  // eslint-disable-next-line no-control-regex
  if (tenantName && (tenantName.length > 100 || /[\u0000-\u001f\u007f]/.test(tenantName))) problems.push('HD_SSO_TENANT_NAME must be a name of at most 100 characters on one line');
  else if (tenantName) bar.tenantName = tenantName;
  if (problems.length || !issuer || !publicUrl || !clientId || !secret || !tenant) return { problems, notes };
  const settings: HdSsoSettings = { issuer, clientId, clientSecret: '', tenant, publicUrl: new URL(publicUrl).origin, only, bar };
  // not enumerable: a settings object that is logged, printed or turned into JSON by mistake does not show the secret
  Object.defineProperty(settings, 'clientSecret', { value: secret, enumerable: false, writable: false });
  return { settings, problems, notes };
}

/* ---------- what the helper gives back ---------- */

/** what the identity service says about the person, after every check */
export interface HdIdentity {
  sub: string;
  sid: string;
  email: string;
  /** the person's name as the identity service holds it; may be missing */
  name?: string;
  roles: HdRole[];
  /** the dealer's code; present when `roles` has `dealer` */
  dealer?: string;
  tenant: string;
  /** the Halley Desk products the person may open, of the six known ones, in the fixed order; always holds this one */
  products: HdProduct[];
}
export interface HdTokens { identity: HdIdentity; idToken: string; refreshToken: string }
export interface HdSignedIn extends HdTokens { returnTo: string }

export interface HdSso {
  readonly publicUrl: string;
  readonly only: boolean;
  /** true when the public address is https: cookies are then marked Secure */
  readonly secureCookies: boolean;
  /** the identity service's origin: the browser is sent there after "Sign out", so form-action must allow it */
  readonly issuerOrigin: string;
  /** HD_SSO_TENANT, the tenant alias */
  readonly tenant: string;
  /** what the top bar links to */
  readonly bar: HdBarSettings;
  /** the token the top bar's sign-out form carries for this session (by the hash of its cookie); made with a key
      from the client secret, so only this server can make it */
  formToken(sessionTokenHash: string): string;
  /** is this the sign-out form token of this session? Compared in the same time whatever it is */
  formTokenMatches(sessionTokenHash: string, given: unknown): boolean;
  /** start a sign-in: where to send the browser, and the value of the state cookie to set */
  begin(returnTo?: unknown): Promise<{ url: string; stateCookie: string }>;
  /** finish a sign-in from the callback's query and the state cookie */
  finish(query: Record<string, unknown>, stateCookie: string | undefined): Promise<HdSignedIn>;
  /** ask the identity service whether the session still stands */
  refresh(refreshToken: string, expectedSub: string): Promise<HdTokens>;
  /** where to send the browser to sign out of the identity service */
  logoutUrl(idToken: string | undefined, returnTo?: unknown): Promise<string>;
  verifyLogoutToken(token: unknown): Promise<{ sub?: string; sid?: string }>;
  /** lock a text (a token) for the database */
  seal(text: string): string;
  /** throws Refused('sealed_invalid') when the text was not sealed with this secret */
  unseal(sealed: string): string;
}

export interface HdSsoOptions {
  now?: () => Date;
  /** tests: a shorter wait than 10 seconds */
  timeoutMs?: number;
  fetch?: typeof fetch;
}

/* ---------- small tools ---------- */

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max = 255): string | undefined => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : undefined);
const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest();
/** compares in the same time whatever the two texts are */
const sameText = (a: string, b: string): boolean => timingSafeEqual(sha256(a), sha256(b));
const random = () => randomBytes(32).toString('base64url');
/** RFC 6749 section 2.3.1: the client id and secret are form-encoded before they go into HTTP Basic */
const formEncode = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
/** an error code from the identity service, cut down to something safe for a log line */
const safeCode = (v: unknown) => (typeof v === 'string' ? v.replace(/[^a-z0-9_.-]/gi, '').slice(0, 60) : '');

/** A local path that starts with exactly one "/"; anything else becomes "/". What it gives back is checked too: a path
    such as "/.//other.example" is "//other.example" once its dots are worked out, and a browser would read that as
    another site. */
export function localPath(v: unknown): string {
  if (typeof v !== 'string' || v.length > 512) return '/';
  // eslint-disable-next-line no-control-regex
  if (!v.startsWith('/') || v.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(v)) return '/';
  try {
    const u = new URL(v, 'http://local.invalid');
    if (u.origin !== 'http://local.invalid') return '/';
    const out = u.pathname + u.search + u.hash;
    return out.startsWith('//') ? '/' : out;
  } catch { return '/'; }
}

function sealWith(key: Buffer, purpose: string, plain: string): string {
  const nonce = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, nonce);
  c.setAAD(Buffer.from(purpose, 'utf8'));
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return 'v1.' + Buffer.concat([nonce, body, c.getAuthTag()]).toString('base64url');
}
function unsealWith(key: Buffer, purpose: string, sealed: unknown): string | undefined {
  if (typeof sealed !== 'string' || !sealed.startsWith('v1.') || sealed.length > 65_536) return undefined;
  const raw = Buffer.from(sealed.slice(3), 'base64url');
  if (raw.length < 12 + 16) return undefined;
  try {
    const d = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
    d.setAAD(Buffer.from(purpose, 'utf8'));
    d.setAuthTag(raw.subarray(raw.length - 16));
    return Buffer.concat([d.update(raw.subarray(12, raw.length - 16)), d.final()]).toString('utf8');
  } catch { return undefined; }
}

class UnknownKey extends Error {}

interface Discovery { authorization: string; token: string; keys: string; endSession: string; at: number }
interface StateCookie { s: string; n: string; v: string; r: string; t: number }

/* ---------- the helper ---------- */

export function createHdSso(settings: HdSsoSettings, o: HdSsoOptions = {}): HdSso {
  const { issuer, clientId, tenant } = settings;
  const secret = settings.clientSecret;
  const publicUrl = settings.publicUrl.replace(/\/+$/, '');
  const now = o.now ?? (() => new Date());
  const nowSec = () => Math.floor(now().getTime() / 1000);
  const timeoutMs = o.timeoutMs ?? TIMEOUT_MS;
  const fetchImpl = o.fetch ?? fetch;
  const redirectUri = publicUrl + HD_CALLBACK_PATH;
  const basic = 'Basic ' + Buffer.from(formEncode(clientId) + ':' + formEncode(secret), 'utf8').toString('base64');

  /* two keys from the client secret, one for each use, so a sealed token can never pass as a state cookie */
  const salt = sha256('halleydesk shared sign-in\n' + issuer + '\n' + clientId);
  const derive = (use: string) => Buffer.from(hkdfSync('sha256', Buffer.from(secret, 'utf8'), salt, use, 32));
  const stateKey = derive('state cookie v1');
  const storeKey = derive('stored tokens v1');
  const formKey = derive('sign-out form v1');
  const formToken = (sessionTokenHash: string) => createHmac('sha256', formKey).update(sessionTokenHash, 'utf8').digest('base64url');

  /* ---- talking to the identity service ---- */

  async function ask(url: string, init: { method: 'GET' | 'POST'; headers?: Record<string, string>; body?: string }, what: string): Promise<{ status: number; body: string }> {
    try {
      const res = await fetchImpl(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
      if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) {
        await res.body?.cancel().catch(() => undefined);
        throw new SsoError(`${what} was answered with a redirect, which is never followed`);
      }
      if (Number(res.headers.get('content-length') ?? 0) > MAX_ANSWER_BYTES) {
        await res.body?.cancel().catch(() => undefined);
        throw new SsoError(`${what} was answered with more than 1 MB`);
      }
      const chunks: Uint8Array[] = [];
      let size = 0;
      const reader = res.body?.getReader();
      while (reader) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_ANSWER_BYTES) {
          await reader.cancel().catch(() => undefined);
          throw new SsoError(`${what} was answered with more than 1 MB`);
        }
        chunks.push(value);
      }
      return { status: res.status, body: Buffer.concat(chunks).toString('utf8') };
    } catch (err) {
      if (err instanceof SsoError) throw err;
      const e = err as { name?: string; cause?: { code?: string } };
      const why = e?.name === 'TimeoutError' || e?.name === 'AbortError' ? `no answer within ${Math.round(timeoutMs / 1000)} seconds` : `the identity service could not be reached (${safeCode(e?.cause?.code) || safeCode(e?.name) || 'network error'})`;
      throw new SsoError(`${what}: ${why}`);
    }
  }

  async function askJson(url: string, what: string): Promise<Record<string, unknown>> {
    const r = await ask(url, { method: 'GET', headers: { accept: 'application/json' } }, what);
    if (r.status !== 200) throw new SsoError(`${what} was answered with status ${r.status}`);
    let json: unknown;
    try { json = JSON.parse(r.body); } catch { json = undefined; }
    if (!isObject(json)) throw new SsoError(`${what} was not answered with a JSON object`);
    return json;
  }

  let found: Discovery | undefined;
  let finding: Promise<Discovery> | undefined;
  function discovery(): Promise<Discovery> {
    if (found && now().getTime() - found.at < DISCOVERY_KEPT_MS) return Promise.resolve(found);
    finding ??= (async () => {
      try {
        const doc = await askJson(issuer.replace(/\/+$/, '') + '/.well-known/openid-configuration', 'the discovery request');
        if (doc.issuer !== issuer) throw new SsoError('the discovery document names a different issuer than HD_SSO_ISSUER');
        // all four are required, end_session_endpoint too, as in the reference helper
        const endpoint = (name: string): string => {
          const v = doc[name];
          if (!safeAddress(v)) throw new SsoError(`the discovery document's ${name} is missing or is not an https (or local http) address`);
          return v as string;
        };
        found = {
          authorization: endpoint('authorization_endpoint'), token: endpoint('token_endpoint'), keys: endpoint('jwks_uri'),
          endSession: endpoint('end_session_endpoint'), at: now().getTime(),
        };
        return found;
      } finally { finding = undefined; }
    })();
    return finding;
  }

  /* ---- the service's key list ---- */

  let keys: { set: ReturnType<typeof createLocalJWKSet>; at: number } | undefined;
  let keysAskedAt = -Infinity;
  /** why the last read of the key list failed; cleared when a read works */
  let keysTrouble: string | undefined;
  let readingKeys: Promise<NonNullable<typeof keys>> | undefined;
  /** Read the key list. It is never asked for more often than every 10 seconds, whether the last read worked or not:
      a token from anyone can make the product look for a key, so a key list that cannot be read must not turn a
      stream of such tokens into a stream of requests to the identity service. Within the 10 seconds the last
      trouble is reported again as SsoError. */
  function readKeys(): Promise<NonNullable<typeof keys>> {
    if (readingKeys) return readingKeys;
    if (now().getTime() - keysAskedAt < KEY_LIST_REREAD_MS) {
      return Promise.reject(new SsoError(keysTrouble ?? 'the key list was read less than 10 seconds ago'));
    }
    keysAskedAt = now().getTime();
    const reading = (async () => {
      try {
        const doc = await askJson((await discovery()).keys, 'the key list request');
        const list = Array.isArray(doc.keys) ? doc.keys.filter((k) => isObject(k) && k.kty === 'RSA' && (k.use === undefined || k.use === 'sig')).slice(0, 50) : [];
        if (!list.length) throw new SsoError('the key list holds no RSA signing key');
        try { keys = { set: createLocalJWKSet({ keys: list } as JSONWebKeySet), at: now().getTime() }; }
        catch { throw new SsoError('the key list could not be read'); }
        keysTrouble = undefined;
        return keys;
      } catch (err) {
        keysTrouble = err instanceof SsoError ? err.message : 'the key list could not be read';
        throw err;
      } finally { readingKeys = undefined; }
    })();
    readingKeys = reading;
    return reading;
  }
  const keyList = () => (keys && now().getTime() - keys.at < DISCOVERY_KEPT_MS ? Promise.resolve(keys) : readKeys());

  async function verifyWith(token: string, set: ReturnType<typeof createLocalJWKSet>): Promise<Uint8Array> {
    try {
      return (await compactVerify(token, set, { algorithms: ['RS256'] })).payload;
    } catch (err) {
      // several keys on the list under the key id the token names: try each
      if (err instanceof joseErrors.JWKSMultipleMatchingKeys) {
        for await (const key of err) {
          try { return (await compactVerify(token, key, { algorithms: ['RS256'] })).payload; }
          catch (inner) { if (!(inner instanceof joseErrors.JWSSignatureVerificationFailed)) throw inner; }
        }
        throw new joseErrors.JWSSignatureVerificationFailed();
      }
      throw err;
    }
  }

  /** the token's payload, once its signature is checked against the key list */
  async function signedPayload(token: unknown): Promise<Record<string, unknown>> {
    if (typeof token !== 'string' || token.length > MAX_TOKEN_CHARS || token.split('.').length !== 3) throw new Refused('token_malformed', 'not a signed token');
    let header: ReturnType<typeof decodeProtectedHeader>;
    try { header = decodeProtectedHeader(token); } catch { throw new Refused('token_malformed', 'the token header could not be read'); }
    // before any key is looked at: never "none", never a shared-secret algorithm
    if (header.alg !== 'RS256') throw new Refused('token_algorithm', 'the token is not signed with RS256');
    // a token that names no key is not tried against every key, and never makes the key list be read (reference helper)
    if (typeof header.kid !== 'string' || header.kid === '') throw new UnknownKey();
    let payload: Uint8Array | undefined;
    for (let attempt = 0; payload === undefined; attempt++) {
      // a key id nobody has seen: the list is read again, but at most every 10 seconds
      const list = attempt === 0 ? await keyList() : await readKeys();
      try {
        payload = await verifyWith(token, list.set);
      } catch (err) {
        if (err instanceof joseErrors.JWKSNoMatchingKey) {
          if (attempt === 0 && now().getTime() - keysAskedAt >= KEY_LIST_REREAD_MS) continue;
          throw new UnknownKey();
        }
        if (err instanceof joseErrors.JWSSignatureVerificationFailed) throw new Refused('token_signature', 'the signature does not match the key');
        if (err instanceof joseErrors.JOSEAlgNotAllowed) throw new Refused('token_algorithm', 'the token is not signed with RS256');
        throw new Refused('token_malformed', 'the token could not be read');
      }
    }
    let claims: unknown;
    try { claims = JSON.parse(Buffer.from(payload).toString('utf8')); } catch { claims = undefined; }
    if (!isObject(claims)) throw new Refused('token_malformed', 'the token payload is not a JSON object');
    return claims;
  }

  /** signature, issuer and audience: the same for an id token and a logout token */
  async function tokenFromService(token: unknown): Promise<Record<string, unknown>> {
    const claims = await signedPayload(token);
    if (claims.iss !== issuer) throw new Refused('token_issuer', 'iss is not the identity service');
    const aud = claims.aud;
    const audOk = typeof aud === 'string' ? aud === clientId : Array.isArray(aud) && aud.every((a) => typeof a === 'string') && aud.includes(clientId);
    if (!audOk) throw new Refused('token_audience', 'aud is not this client');
    return claims;
  }

  async function idTokenClaims(token: unknown, nonce?: string): Promise<Record<string, unknown>> {
    const claims = await tokenFromService(token);
    const azp = claims.azp;
    if (azp !== undefined && azp !== clientId) throw new Refused('token_azp', 'azp is not this client');
    if (Array.isArray(claims.aud) && claims.aud.length > 1 && azp === undefined) throw new Refused('token_azp', 'several audiences and no azp');
    const t = nowSec();
    if (typeof claims.exp !== 'number' || !Number.isFinite(claims.exp)) throw new Refused('token_expired', 'exp is missing');
    if (t > claims.exp + LEEWAY_SECONDS) throw new Refused('token_expired', 'exp has passed');
    if (typeof claims.iat !== 'number' || !Number.isFinite(claims.iat)) throw new Refused('token_issued_at', 'iat is missing');
    if (claims.iat > t + LEEWAY_SECONDS) throw new Refused('token_issued_at', 'iat is in the future');
    if (claims.nbf !== undefined && (typeof claims.nbf !== 'number' || claims.nbf > t + LEEWAY_SECONDS)) throw new Refused('token_issued_at', 'nbf is in the future');
    if (nonce !== undefined && (typeof claims.nonce !== 'string' || !sameText(claims.nonce, nonce))) throw new Refused('token_nonce', 'nonce is not the one this sign-in was started with');
    return claims;
  }

  /** what a checked id token says about the person; every missing or wrong claim is a clear "no" */
  function identityFrom(claims: Record<string, unknown>): HdIdentity {
    const sub = text(claims.sub);
    if (!sub) throw new Refused('no_subject', 'sub is missing');
    const sid = text(claims.sid);
    if (!sid) throw new Refused('no_session', 'sid is missing');
    if (!Array.isArray(claims.products) || !claims.products.includes(HD_PRODUCT)) throw new Refused('product_not_allowed', 'products does not contain ' + HD_PRODUCT);
    if (typeof claims.tenant !== 'string' || claims.tenant !== tenant) throw new Refused('wrong_tenant', 'tenant is not HD_SSO_TENANT');
    const roles = claims.roles;
    if (!Array.isArray(roles) || roles.length === 0 || roles.length > 20 || !roles.every((r) => (HD_ROLES as readonly unknown[]).includes(r))) {
      throw new Refused('roles_invalid', 'roles is not a list of known roles with at least one');
    }
    const dealer = text(claims.dealer, 64);
    if (roles.includes('dealer') && !dealer) throw new Refused('dealer_missing', 'the dealer role without a dealer code');
    const email = text(claims.email, 254);
    if (!email || !email.includes('@')) throw new Refused('email_missing', 'email is missing');
    if (claims.email_verified !== true) throw new Refused('email_unverified', 'email_verified is not true');
    const name = text(typeof claims.name === 'string' ? claims.name.trim() : undefined, 200)
      ?? text([claims.given_name, claims.family_name].filter((p) => typeof p === 'string' && p.trim()).map((p) => (p as string).trim()).join(' '), 200);
    // the products this person may open, of the six known ones, in the fixed order; anything else is ignored
    const products = HD_PRODUCTS.filter((p) => (claims.products as unknown[]).includes(p));
    return { sub, sid, email, ...(name ? { name } : {}), roles: [...new Set(roles as HdRole[])], ...(dealer ? { dealer } : {}), tenant, products };
  }

  /** the token endpoint. `noMeans` is the reason given when the service answers invalid_grant. */
  async function tokenRequest(params: Record<string, string>, noMeans: RefusedReason): Promise<{ idToken: string; refreshToken?: string }> {
    const r = await ask((await discovery()).token, {
      method: 'POST',
      headers: { authorization: basic, 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams(params).toString(),
    }, 'the token request');
    let json: unknown;
    try { json = JSON.parse(r.body); } catch { json = undefined; }
    if (r.status === 200) {
      if (!isObject(json) || typeof json.id_token !== 'string') throw new SsoError('the token request was answered without an id token');
      const refreshToken = text(json.refresh_token, MAX_TOKEN_CHARS);
      return { idToken: json.id_token, ...(refreshToken ? { refreshToken } : {}) };
    }
    if (r.status === 400 && isObject(json) && json.error === 'invalid_grant') throw new Refused(noMeans, 'the identity service answered invalid_grant');
    const code = isObject(json) ? safeCode(json.error) : '';
    throw new SsoError(`the token request was answered with status ${r.status}${code ? ` (${code})` : ''}`);
  }

  return {
    publicUrl,
    only: settings.only,
    secureCookies: publicUrl.startsWith('https:'),
    issuerOrigin: new URL(issuer).origin,
    tenant,
    bar: settings.bar ?? { products: {} },
    formToken,
    formTokenMatches: (sessionTokenHash, given) => typeof given === 'string' && given.length > 0 && given.length <= 100 && sameText(given, formToken(sessionTokenHash)),

    async begin(returnTo) {
      const d = await discovery();
      const state = random(), nonce = random(), verifier = random();
      const cookie: StateCookie = { s: state, n: nonce, v: verifier, r: localPath(returnTo), t: nowSec() };
      const u = new URL(d.authorization);
      for (const [k, v] of Object.entries({
        response_type: 'code', client_id: clientId, redirect_uri: redirectUri, scope: 'openid', state, nonce,
        code_challenge: createHash('sha256').update(verifier, 'ascii').digest('base64url'), code_challenge_method: 'S256',
      })) u.searchParams.set(k, v);
      return { url: u.toString(), stateCookie: sealWith(stateKey, 'state', JSON.stringify(cookie)) };
    },

    async finish(query, stateCookie) {
      if (!stateCookie) throw new Refused('state_missing', 'no state cookie came with the callback');
      const plain = unsealWith(stateKey, 'state', stateCookie);
      let c: StateCookie | undefined;
      try { c = plain ? (JSON.parse(plain) as StateCookie) : undefined; } catch { c = undefined; }
      if (!c || typeof c.s !== 'string' || typeof c.n !== 'string' || typeof c.v !== 'string' || typeof c.r !== 'string' || typeof c.t !== 'number') {
        throw new Refused('state_invalid', 'the state cookie was not made by this server');
      }
      const age = nowSec() - c.t;
      if (age > STATE_SECONDS || age < -LEEWAY_SECONDS) throw new Refused('state_expired', 'the state cookie is older than 10 minutes');
      if (typeof query.state !== 'string' || !sameText(query.state, c.s)) throw new Refused('state_mismatch', 'the state in the callback is not the one in the cookie');
      // RFC 9207: when the service names itself in the callback, it must be the one this product uses
      if (query.iss !== undefined && query.iss !== issuer) throw new Refused('issuer_mismatch', 'the callback names another issuer');
      if (query.error !== undefined) throw new Refused('idp_error', 'the identity service answered ' + (safeCode(query.error) || 'an error'));
      if (typeof query.code !== 'string' || !query.code || query.code.length > 4096) throw new Refused('code_missing', 'the callback has no code');
      const t = await tokenRequest({ grant_type: 'authorization_code', code: query.code, redirect_uri: redirectUri, code_verifier: c.v }, 'code_rejected');
      let claims: Record<string, unknown>;
      try { claims = await idTokenClaims(t.idToken, c.n); }
      catch (err) { throw err instanceof UnknownKey ? new Refused('token_key', 'the token is signed with a key that is not on the key list') : err; }
      const identity = identityFrom(claims);
      // without it the session could never be checked again
      if (!t.refreshToken) throw new SsoError('the token request was answered without a refresh token');
      return { identity, idToken: t.idToken, refreshToken: t.refreshToken, returnTo: localPath(c.r) };
    },

    async refresh(refreshToken, expectedSub) {
      const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken }, 'session_over');
      let claims: Record<string, unknown>;
      try { claims = await idTokenClaims(t.idToken); }
      catch (err) {
        if (err instanceof UnknownKey) throw new SsoError('the refreshed id token is signed with a key that is not on the key list');
        if (err instanceof Refused && NOT_A_CLEAR_NO.has(err.reason)) throw new SsoError(`the refreshed id token did not pass (${err.reason}: ${err.detail})`);
        throw err;
      }
      if (typeof claims.sub !== 'string' || !sameText(claims.sub, expectedSub)) throw new Refused('subject_changed', 'the refreshed id token is for another person');
      return { identity: identityFrom(claims), idToken: t.idToken, refreshToken: t.refreshToken ?? refreshToken };
    },

    async logoutUrl(idToken, returnTo) {
      const back = publicUrl + localPath(returnTo);
      const u = new URL((await discovery()).endSession);
      u.searchParams.set('client_id', clientId);
      u.searchParams.set('post_logout_redirect_uri', back);
      if (idToken) u.searchParams.set('id_token_hint', idToken);
      return u.toString();
    },

    async verifyLogoutToken(token) {
      let claims: Record<string, unknown>;
      try { claims = await tokenFromService(token); }
      catch (err) { throw err instanceof UnknownKey ? new Refused('token_key', 'the logout token is signed with a key that is not on the key list') : err; }
      const t = nowSec();
      const { iat, exp } = claims;
      if (typeof iat !== 'number' || !Number.isFinite(iat) || iat > t + LEEWAY_SECONDS || iat < t - LOGOUT_TOKEN_WINDOW_SECONDS - LEEWAY_SECONDS) {
        throw new Refused('logout_token_time', 'iat is missing, in the future or older than 5 minutes');
      }
      if (typeof exp !== 'number' || !Number.isFinite(exp) || exp < t - LEEWAY_SECONDS || exp > t + LOGOUT_TOKEN_WINDOW_SECONDS + LEEWAY_SECONDS) {
        throw new Refused('logout_token_time', 'exp is missing, has passed or is more than 5 minutes ahead');
      }
      if (!isObject(claims.events) || !isObject(claims.events[BACKCHANNEL_EVENT])) throw new Refused('logout_token_events', 'events does not hold the back-channel logout event');
      if (claims.nonce !== undefined) throw new Refused('logout_token_nonce', 'a logout token must not have a nonce');
      const sub = text(claims.sub), sid = text(claims.sid);
      if (!sub && !sid) throw new Refused('logout_token_subject', 'neither sub nor sid');
      return { ...(sub ? { sub } : {}), ...(sid ? { sid } : {}) };
    },

    seal: (plain) => sealWith(storeKey, 'store', plain),
    unseal(sealed) {
      const plain = unsealWith(storeKey, 'store', sealed);
      if (plain === undefined) throw new Refused('sealed_invalid', 'a stored token could not be unlocked with the current client secret');
      return plain;
    },
  };
}
