/* The Halley Desk top bar (docs/halley-desk-sign-in.md, section 10): the data the server gives
   (GET /auth/hd/bar), the sign-out form (POST /auth/hd/logout), the security headers it needs, its
   settings, the markup the web app writes from the data (web-src/js/live/topbar.js, run here against a
   small stand-in for the browser's DOM), and that nothing of it happens with the shared sign-in off.
   Sample data only. */
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Script, createContext } from 'node:vm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import type { Actor } from '../../src/core/kernel.js';
import { commands as coreCommands } from '../../src/core/commands.js';
import { defaultRules } from '../../src/core/types.js';
import { buildBar } from '../../src/server/auth/hd-bar.js';
import { createAuth, hashToken, type Auth } from '../../src/server/auth/index.js';
import { createHdSessions } from '../../src/server/auth/hd-session.js';
import { createHdSso, readHdSsoSettings, type HdBarSettings } from '../../src/server/auth/hd-sso.js';
import { createBus } from '../../src/server/bus.js';
import type { PlatformDb } from '../../src/server/db/index.js';
import { cookieFrom, createApp } from '../../src/server/http/app.js';
import { createLogger } from '../../src/server/http/logger.js';
import { contentSecurityPolicy } from '../../src/server/http/security.js';
import { createRunner } from '../../src/server/runner.js';
import { createVault } from '../../src/server/vault.js';
import { engines, FAST_SCRYPT, TEST_KEY, testConfig } from './helpers.js';
import { startStandIn, type StandIn } from './hd-idp.js';

type Claims = Record<string, unknown>;
const SYS: Actor = { id: 'system', name: 'Automatic', role: 'system' };
const PW = 'pw ' + randomBytes(12).toString('hex');
const ORIGIN = 'http://localhost:8080';
const ROOT = join(__dirname, '..', '..');
/** the sha256 of home/topbar/topbar.css, the shared stylesheet this product copies unchanged */
const TOPBAR_CSS_SHA256 = '022077c48f9ee48eaf7f984cb176c9d0529b15fce39ea1885cbfb6ed7efa185c';

const BAR: HdBarSettings = {
  home: 'http://localhost:4370',
  products: { 'ria-voice': 'http://localhost:8080', 'reconmate-runs': 'http://localhost:4340', 'reconmate-payouts': 'http://localhost:4350/auth/hd/login' },
};

let idp: StandIn;
beforeAll(async () => { idp = await startStandIn(); });
afterAll(async () => { await idp.close(); });
beforeEach(() => { idp.reset(); });

interface World { app: FastifyInstance; db: PlatformDb; auth: Auth; close(): Promise<void> }
const open: World[] = [];
afterEach(async () => { for (const w of open.splice(0)) await w.close(); });

async function world(o: { on?: boolean; bar?: HdBarSettings } = {}): Promise<World> {
  const on = o.on !== false;
  const db = await engines[0]!.open();
  const bus = createBus();
  const logger = createLogger('info', { write: () => undefined });
  const runner = createRunner({ db, commands: coreCommands, bus, now: idp.now, defaultRules });
  const auth = createAuth({ db, now: idp.now, record: runner.record, scrypt: FAST_SCRYPT, ...(on ? { shared: { only: false } } : {}) });
  const hd = on ? createHdSessions({
    db, auth, now: idp.now, record: runner.record, log: logger,
    sso: createHdSso({ ...idp.settings, ...(o.bar ? { bar: o.bar } : {}) }, { now: idp.now, timeoutMs: 5000 }),
  }) : undefined;
  const app = await createApp({
    config: testConfig({ logLevel: 'info' }), db, runner, vault: createVault(db, TEST_KEY), bus, auth, ...(hd ? { hd } : {}),
    composition: { commands: coreCommands, exportsByName: {}, buildClientState: async () => ({}), mayAct: () => true },
    logger, webRoot: '/nonexistent', now: idp.now,
  });
  const w: World = { app, db, auth, close: async () => { await app.close(); await db.close(); } };
  open.push(w);
  return w;
}

async function signIn(w: World, person: Claims = {}): Promise<string> {
  const r0 = await w.app.inject({ method: 'GET', url: '/auth/hd/login' });
  const state = cookieFrom(r0.headers['set-cookie'], 'hd_sso_state')!;
  const q = idp.approve(String(r0.headers.location), person);
  const r = await w.app.inject({ method: 'GET', url: `/auth/hd/callback?code=${q.code}&state=${q.state}`, headers: { cookie: 'hd_sso_state=' + state } });
  expect(r.statusCode, r.body).toBe(302);
  return cookieFrom(r.headers['set-cookie'], 'hd_session')!;
}
const bar = (w: World, session?: string, headers: Record<string, string> = {}) =>
  w.app.inject({ method: 'GET', url: '/auth/hd/bar', headers: { ...(session ? { cookie: 'hd_session=' + session } : {}), ...headers } });
const signOut = (w: World, session: string | undefined, body: string, headers: Record<string, string> = {}) =>
  w.app.inject({ method: 'POST', url: '/auth/hd/logout', payload: body, headers: { 'content-type': 'application/x-www-form-urlencoded', ...(session ? { cookie: 'hd_session=' + session } : {}), ...headers } });
const sessions = async (w: World) => Number((await w.db.query<{ n: number }>('SELECT count(*)::int AS n FROM sessions')).rows[0]!.n);

const SAMPLE: Claims = { sub: 'sub-sample', sid: 'sid-sample', name: 'Sample Desk', email: 'desk@demo-motors.example', roles: ['operations'] };

describe('GET /auth/hd/bar', () => {
  it('gives Home, then the person\'s products in the fixed order, this one current, and leaves out the others', async () => {
    const w = await world({ bar: { ...BAR, tenantName: 'Demo Motors' } });
    // in another order, with an unknown product, and without SolutionAI, Ria Renewals and Ria
    const s = await signIn(w, { ...SAMPLE, products: ['reconmate-payouts', 'something-else', 'ria-voice', 'reconmate-runs'] });
    const r = await bar(w, s);
    expect(r.statusCode).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    const b = r.json().bar;
    expect(b.home).toBe('http://localhost:4370');
    expect(b.currentName).toBe('Ria Voice');
    expect(b.items).toEqual([
      { id: 'ria-voice', name: 'Ria Voice', url: 'http://localhost:8080', current: true },
      { id: 'reconmate-runs', name: 'Reconmate Runs', url: 'http://localhost:4340', current: false },
      { id: 'reconmate-payouts', name: 'Reconmate Payouts', url: 'http://localhost:4350/auth/hd/login', current: false },
    ]);
    expect(b.name).toBe('Sample Desk');
    expect(b.tenant).toBe('Demo Motors');
    expect(b.signOut).toEqual({ action: '/auth/hd/logout', field: 'csrf', token: expect.any(String) });
    // a product the person lacks is nowhere in what is sent, not even its address
    for (const absent of ['SolutionAI', 'Ria Renewals', 'solutionai', 'renewals', 'something-else']) expect(r.body).not.toContain(absent);
  });

  it('gives a product with no address as "not set up" (no address), and shows the tenant alias without a name', async () => {
    const w = await world({ bar: BAR });
    const s = await signIn(w, { ...SAMPLE, products: ['solutionai', 'ria-voice'] });
    const b = (await bar(w, s)).json().bar;
    expect(b.items).toEqual([
      { id: 'ria-voice', name: 'Ria Voice', url: 'http://localhost:8080', current: true },
      { id: 'solutionai', name: 'SolutionAI', url: null, current: false },
    ]);
    expect(b.tenant).toBe('demo-motors');
  });

  it('has no home address when HD_HOME_URL is not set', async () => {
    const w = await world();
    const s = await signIn(w, SAMPLE);
    const b = (await bar(w, s)).json().bar;
    expect(b.home).toBeNull();
    expect(b.items.map((i: { url: unknown }) => i.url)).toEqual([null, null]);
  });

  it('reads the products again at the five-minute check', async () => {
    const w = await world({ bar: BAR });
    const person: Claims = { ...SAMPLE, products: ['ria-voice'] };
    const s = await signIn(w, person);
    expect((await bar(w, s)).json().bar.items.map((i: { id: string }) => i.id)).toEqual(['ria-voice']);
    person.products = ['ria-voice', 'reconmate-runs'];
    idp.clock.advance(5 * 60_000 + 1000);
    expect((await bar(w, s)).json().bar.items.map((i: { id: string }) => i.id)).toEqual(['ria-voice', 'reconmate-runs']);
  });

  it('answers 401 without a session, for a session made with a password, and to another site', async () => {
    const w = await world({ bar: BAR });
    expect((await bar(w)).statusCode).toBe(401);
    expect((await bar(w, 'not-a-session')).statusCode).toBe(401);
    await w.auth.createUser(SYS, { email: 'asha@demo-motors.example', name: 'Asha Demo', role: 'admin', password: PW });
    await w.db.query('UPDATE users SET must_change_password = false');
    const login = await w.app.inject({ method: 'POST', url: '/api/login', headers: { origin: ORIGIN, 'x-requested-with': 'fetch' }, payload: { email: 'asha@demo-motors.example', password: PW } });
    expect(login.statusCode).toBe(200);
    expect((await bar(w, cookieFrom(login.headers['set-cookie'], 'hd_session'))).statusCode).toBe(401);
    const s = await signIn(w, SAMPLE);
    expect((await bar(w, s, { 'sec-fetch-site': 'cross-site' })).statusCode).toBe(403);
    expect((await bar(w, s, { 'sec-fetch-site': 'same-origin' })).statusCode).toBe(200);
  });
});

describe('POST /auth/hd/logout (the bar\'s "Sign out")', () => {
  it('with the session\'s form token: ends the session here and sends the browser on to the identity service', async () => {
    const w = await world();
    const s = await signIn(w, SAMPLE);
    const token = (await bar(w, s)).json().bar.signOut.token;
    // Chromium with Referrer-Policy no-referrer sends Origin: null on a form to the same site; that must not matter
    const r = await signOut(w, s, 'csrf=' + encodeURIComponent(token), { 'sec-fetch-site': 'same-origin', origin: 'null' });
    expect(r.statusCode).toBe(303);
    expect(String(r.headers.location).startsWith(idp.issuer)).toBe(true);
    expect(await sessions(w)).toBe(0);
  });

  it('refuses a form without the token, with another session\'s token, or from another site, and ends nothing', async () => {
    const w = await world();
    const s = await signIn(w, SAMPLE);
    const other = await signIn(w, { ...SAMPLE, sid: 'sid-other' });
    const mine = (await bar(w, s)).json().bar.signOut.token;
    const theirs = (await bar(w, other)).json().bar.signOut.token;
    expect(theirs).not.toBe(mine);
    for (const [body, headers] of [['', {}], ['csrf=', {}], ['csrf=' + encodeURIComponent(theirs), {}], ['csrf=' + encodeURIComponent(mine), { 'sec-fetch-site': 'cross-site' }]] as const) {
      const r = await signOut(w, s, body, headers);
      expect(r.statusCode, body).toBe(403);
    }
    expect(await sessions(w)).toBe(2);
    // without a session there is nothing to sign out
    const none = await signOut(w, undefined, 'csrf=x');
    expect([none.statusCode, none.headers.location]).toEqual([303, '/']);
  });

  it('leaves the GET sign-out as it was', async () => {
    const w = await world();
    const s = await signIn(w, SAMPLE);
    const r = await w.app.inject({ method: 'GET', url: '/auth/hd/logout', headers: { cookie: 'hd_session=' + s } });
    expect(r.statusCode).toBe(302);
    expect(await sessions(w)).toBe(0);
  });
});

describe('security headers', () => {
  it('lets a form lead on to the identity service only while the shared sign-in is on', async () => {
    const on = await world();
    const csp = String((await on.app.inject({ method: 'GET', url: '/healthz' })).headers['content-security-policy']);
    expect(csp.split('; ')).toContain("form-action 'self' " + new URL(idp.issuer).origin);
    expect(csp).toContain("style-src 'self'");
    const off = await world({ on: false });
    const offCsp = String((await off.app.inject({ method: 'GET', url: '/healthz' })).headers['content-security-policy']);
    expect(offCsp).toBe(contentSecurityPolicy(false));
    expect(offCsp.split('; ')).toContain("form-action 'self'");
  });
});

describe('the settings', () => {
  const base = { HD_SSO: 'on', HD_SSO_ISSUER: 'http://localhost:4300/realms/halleydesk', HD_SSO_CLIENT_ID: 'ria-voice', HD_SSO_CLIENT_SECRET: 'x'.repeat(40), HD_SSO_TENANT: 'demo-motors', HD_SSO_PUBLIC_URL: 'http://localhost:8080' };
  it('reads the addresses and the tenant name, and leaves out what is not set', () => {
    const r = readHdSsoSettings({ ...base, HD_HOME_URL: 'http://localhost:4370', HD_HOME_URL_RECONMATE_RUNS: 'https://runs.demo-motors.example/auth/hd/login', HD_SSO_TENANT_NAME: 'Demo Motors' });
    expect(r.problems).toEqual([]);
    expect(r.settings!.bar).toEqual({ home: 'http://localhost:4370', products: { 'reconmate-runs': 'https://runs.demo-motors.example/auth/hd/login' }, tenantName: 'Demo Motors' });
  });
  it('refuses plain http away from this machine, and names the setting without its value', () => {
    const r = readHdSsoSettings({ ...base, HD_HOME_URL_RIA: 'http://ria.demo-motors.example', HD_HOME_URL: 'not an address' });
    expect(r.settings).toBeUndefined();
    expect(r.problems.join('\n')).toContain('HD_HOME_URL_RIA must start with https://');
    expect(r.problems.join('\n')).toContain('HD_HOME_URL must be a full web address');
    expect(r.problems.join('\n')).not.toContain('ria.demo-motors.example');
  });
  it('reads none of them with the shared sign-in off', () => {
    const r = readHdSsoSettings({ HD_HOME_URL: 'nonsense', HD_HOME_URL_RIA_VOICE: 'http://far.example' });
    expect(r).toEqual({ problems: [], notes: [] });
  });
});

describe('HD_SSO=off', () => {
  it('answers 404 to the bar and to the sign-out form, and asks nobody', async () => {
    const calls = vi.spyOn(globalThis, 'fetch');
    try {
      const w = await world({ on: false });
      expect((await bar(w)).statusCode).toBe(404);
      const r = await signOut(w, 'anything', 'csrf=x', { origin: ORIGIN, 'x-requested-with': 'fetch' });
      expect([r.statusCode, r.body]).toEqual([404, 'Not found']);
      expect(idp.count('all')).toBe(0);
      expect(calls).not.toHaveBeenCalled();
    } finally { calls.mockRestore(); }
  });
});

describe('the copied stylesheet', () => {
  it('is byte for byte the shared topbar.css', () => {
    const sha = createHash('sha256').update(readFileSync(join(ROOT, 'web-src', 'topbar', 'topbar.css'))).digest('hex');
    expect(sha).toBe(TOPBAR_CSS_SHA256);
  });
  it('is not part of the page\'s own stylesheet, which links nothing new', () => {
    const build = readFileSync(join(ROOT, 'tools', 'build-web.mjs'), 'utf8');
    const list = /const CSS = \[([^\]]*)\]/.exec(build)![1]!;
    expect(list).not.toContain('topbar');
    expect(readFileSync(join(ROOT, 'web-src', 'shell.html'), 'utf8')).not.toContain('hd-');
  });
});

/* ---------- the web app's side, against a small stand-in for the DOM ---------- */

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
class Node_ {
  children: Node_[] = []; parent: Node_ | null = null; attrs = new Map<string, string>(); hidden = false; dataset: Record<string, string> = {};
  open = false; offsetHeight = 61;
  classes = new Set<string>();
  classList = { add: (c: string) => this.classes.add(c), remove: (c: string) => this.classes.delete(c) };
  props = new Map<string, string>();
  style = { setProperty: (k: string, v: string) => this.props.set(k, v), removeProperty: (k: string) => this.props.delete(k) };
  constructor(public tag: string, public text?: string) {}
  setAttribute(k: string, v: string) { this.attrs.set(k, String(v)); }
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  hasAttribute(k: string) { return this.attrs.has(k); }
  removeAttribute(k: string) { this.attrs.delete(k); }
  get id() { return this.attrs.get('id') ?? ''; }
  get firstChild() { return this.children[0] ?? null; }
  appendChild(n: Node_) { n.parent = this; this.children.push(n); return n; }
  insertBefore(n: Node_, ref: Node_ | null) { n.parent = this; const i = ref ? this.children.indexOf(ref) : -1; if (i < 0) this.children.push(n); else this.children.splice(i, 0, n); return n; }
  remove() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; }
  replaceWith(n: Node_) { const p = this.parent!; p.children[p.children.indexOf(this)] = n; n.parent = p; this.parent = null; }
  *walk(): Generator<Node_> { for (const c of this.children) { yield c; yield* c.walk(); } }
  querySelector(sel: string) { const [tag, cls] = sel.split('.'); for (const n of this.walk()) if (n.tag === tag && (!cls || (n.attrs.get('class') ?? '').split(' ').includes(cls))) return n; return null; }
  get outerHTML(): string {
    if (this.tag === '#text') return esc(this.text!);
    const a = [...this.attrs].map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
    return `<${this.tag}${a}>` + (this.tag === 'input' ? '' : this.children.map((c) => c.outerHTML).join('') + `</${this.tag}>`);
  }
}
function page() {
  const head = new Node_('head'), body = new Node_('body');
  const skip = new Node_('a'); skip.setAttribute('class', 'skip'); skip.setAttribute('href', '#main'); body.appendChild(skip);
  const app = new Node_('div'); app.setAttribute('id', 'app'); body.appendChild(app);
  const main = new Node_('main'); main.setAttribute('id', 'main'); app.appendChild(main);
  const all = () => [...head.walk(), ...body.walk()];
  const document = {
    head, body,
    createElement: (t: string) => new Node_(t),
    createTextNode: (s: string) => new Node_('#text', s),
    getElementById: (id: string) => all().find((n) => n.id === id) ?? null,
    querySelector: (sel: string) => body.querySelector(sel),
  };
  const fetch = vi.fn();
  const ctx = createContext({ document, window: {}, fetch, setTimeout: () => 1, clearTimeout: () => undefined, LIVE: { user: null as unknown } });
  new Script(readFileSync(join(ROOT, 'web-src', 'js', 'live', 'topbar.js'), 'utf8')).runInContext(ctx);
  return { ctx, document, body, head, fetch, main, skip };
}
const sampleBar = (over: Record<string, unknown> = {}) => buildBar({
  products: ['reconmate-payouts', 'ria-voice', 'solutionai'], name: 'Sample Finance', tenant: 'demo-motors',
  settings: { ...BAR, tenantName: 'Demo Motors' }, formToken: 'the-form-token', ...over,
});

describe('the markup the web app writes', () => {
  it('is the shared sample\'s markup, filled in for this person', () => {
    const p = page();
    const html = (p.ctx as any).hdBarMarkup(JSON.parse(JSON.stringify(sampleBar()))).outerHTML;
    expect(html).toBe(
      '<header class="hd-topbar" id="hdTopbar"><div class="hd-topbar__row">' +
      '<a class="hd-topbar__mark" href="http://localhost:4370"><span class="hd-topbar__glyph" aria-hidden="true"></span>Halley Desk</a>' +
      '<nav class="hd-topbar__switcher" aria-label="Products"><details>' +
      '<summary><span class="hd-visually-hidden">Switch product. You are in </span>Ria Voice</summary><ul>' +
      '<li><a href="http://localhost:4370">Home</a></li>' +
      '<li><a href="http://localhost:8080" aria-current="true">Ria Voice</a></li>' +
      '<li><span class="hd-topbar__pending">SolutionAI <span class="hd-topbar__note">not set up yet</span></span></li>' +
      '<li><a href="http://localhost:4350/auth/hd/login">Reconmate Payouts</a></li>' +
      '</ul></details></nav>' +
      '<p class="hd-topbar__who"><span class="hd-topbar__name"><span class="hd-visually-hidden">Signed in as </span>Sample Finance</span><span class="hd-topbar__tenant">Demo Motors</span></p>' +
      '<form class="hd-topbar__signout" method="post" action="/auth/hd/logout"><input type="hidden" name="csrf" value="the-form-token"><button type="submit">Sign out</button></form>' +
      '</div></header>');
    expect(html.match(/aria-current/g)).toHaveLength(1);
    expect(html).not.toContain('Reconmate Runs');
  });

  it('gives a plain mark and no Home without a home address', () => {
    const p = page();
    const html = (p.ctx as any).hdBarMarkup(JSON.parse(JSON.stringify(sampleBar({ settings: { products: {} } })))).outerHTML;
    expect(html).toContain('<span class="hd-topbar__mark"><span class="hd-topbar__glyph" aria-hidden="true"></span>Halley Desk</span>');
    expect(html).not.toContain('>Home<');
    expect(html).toContain('<span class="hd-topbar__pending">Ria Voice <span class="hd-topbar__note">not set up yet</span></span>');
    expect(html).not.toContain('aria-current');
  });

  it('writes names and the tenant as text, never as markup', () => {
    const p = page();
    const evil = '<img src=x onerror=alert(1)> "Sample" & Co';
    const header = (p.ctx as any).hdBarMarkup(JSON.parse(JSON.stringify(sampleBar({ name: evil, settings: { ...BAR, tenantName: evil } }))));
    const tags = [...header.walk()].map((n: Node_) => n.tag);
    expect(tags).not.toContain('img');
    expect(header.outerHTML).toContain('&lt;img src=x onerror=alert(1)&gt; &quot;Sample&quot; &amp; Co');
  });

  it('links only http and https addresses', () => {
    const p = page();
    const b = JSON.parse(JSON.stringify(sampleBar()));
    b.items[0].url = 'javascript:alert(1)';
    const html = (p.ctx as any).hdBarMarkup(b).outerHTML;
    expect(html).not.toContain('javascript:');
  });

  it('draws the bar first in the page, with its skip link and stylesheets, and takes it all away again', async () => {
    const p = page();
    p.fetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: true, bar: JSON.parse(JSON.stringify(sampleBar())) }) });
    (p.ctx as any).LIVE.user = { id: 'u1', sso: true };
    await (p.ctx as any).hdBarLoad();
    expect(p.fetch).toHaveBeenCalledTimes(1);
    expect(p.fetch.mock.calls[0]![0]).toBe('/auth/hd/bar');
    expect(p.body.children.map((n) => n.attrs.get('class'))).toEqual(['hd-skip', 'hd-topbar', 'skip', undefined]);
    expect(p.skip.hidden).toBe(true);
    expect(p.main.getAttribute('tabindex')).toBe('-1');
    expect(p.head.children.map((n) => n.attrs.get('href'))).toEqual(['topbar/topbar.css', 'topbar/fit.css']);
    expect(p.body.classes.has('rv-hd-bar')).toBe(true);
    (p.ctx as any).hdBarRemove();
    expect(p.body.children.map((n) => n.attrs.get('class'))).toEqual(['skip', undefined]);
    expect(p.skip.hidden).toBe(false);
    expect(p.main.hasAttribute('tabindex')).toBe(false);
    expect(p.body.classes.has('rv-hd-bar')).toBe(false);
  });

  it('draws no bar when the server answers 401', async () => {
    const p = page();
    p.fetch.mockResolvedValue({ ok: false, status: 401, json: async () => ({ ok: false }) });
    (p.ctx as any).LIVE.user = { id: 'u1', sso: true };
    await (p.ctx as any).hdBarLoad();
    expect(p.body.children.map((n) => n.attrs.get('class'))).toEqual(['skip', undefined]);
    expect(p.head.children).toHaveLength(0);
  });

  it('with the shared sign-in off (a person who did not sign in through it): no request, no element, no stylesheet', async () => {
    for (const user of [null, { id: 'u1' }, { id: 'u1', sso: false }]) {
      const p = page();
      (p.ctx as any).LIVE.user = user;
      await (p.ctx as any).hdBarLoad();
      expect(p.fetch).not.toHaveBeenCalled();
      expect(p.body.children.map((n) => n.attrs.get('class'))).toEqual(['skip', undefined]);
      expect(p.head.children).toHaveLength(0);
      expect(p.main.hasAttribute('tabindex')).toBe(false);
      expect(p.body.classes.size).toBe(0);
      expect(p.body.props.size).toBe(0);
    }
  });
});
