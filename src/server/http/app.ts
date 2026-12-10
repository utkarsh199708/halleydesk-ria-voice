/* The HTTP API (Fastify 5). See docs/API.md for every route. */
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pendingMigrations } from '../db/migrate.js';
import type { AppDeps, StatusPart } from './context.js';
import { actorOf, publicUser, sendJson } from './context.js';
import { HttpRefusal, toHttpError } from './errors.js';
import { registerDataRoutes } from './data.js';
import { registerEventRoutes } from './events.js';
import { registerExtraRoutes } from './extras.js';
import { registerHdRoutes } from './hd.js';
import { registerIntegrationRoutes } from './integrations-routes.js';
import { createLogger } from './logger.js';
import { compressReply } from './compress.js';
import { maskPhoneNumbers } from '../vault.js';
import { addressKey, allowedOrigins, browserCallPolicy, changeRefusal, noStore, RateLimiter, securityHeaders, UNSAFE_METHODS } from './security.js';
import { registerUserRoutes } from './users.js';
import { eraseOutside, type OutsideItem } from '../erase.js';

export type { AppDeps } from './context.js';

const HASHED_ASSET = /^\/app\.(js|css)\?v=[0-9a-f]{12}$/;
const REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;
/* Arguments that are words a person typed (notes, complaints, what the customer said, a
   reason). Records and the Activity log hold numbers only masked, so a full number typed
   into one of them is masked before the command sees it. Ids, references and amounts are
   not touched. */
const FREE_TEXT = new Set(['text', 'note', 'detail', 'reason', 'title', 'callingPausedReason']);
export function maskFreeText(args: unknown): unknown {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return args;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args as Record<string, unknown>)) out[k] = FREE_TEXT.has(k) && typeof v === 'string' ? maskPhoneNumbers(v) : v;
  return out;
}
/** the erasure: after the command, the server deletes what it listed outside the records (src/server/erase.ts) */
const ERASE = 'records.erase';
/** commands that have their own route, because the route does work around them (the import stores phone numbers) */
const OWN_ROUTE: Record<string, string> = { 'import.load': 'POST /api/import' };

export function sessionCookieName(publicUrl: string): string {
  // the __Host- prefix makes browsers refuse the cookie unless it is Secure, host-only and Path=/
  return publicUrl.startsWith('https:') ? '__Host-hd_session' : 'hd_session';
}

export async function createApp(given: AppDeps): Promise<FastifyInstance> {
  /* with the shared sign-in on, every look at a session also makes the five-minute check with the identity service */
  const deps: AppDeps = given.hd ? { ...given, auth: { ...given.auth, resolve: given.hd.resolve } } : given;
  const { config, auth, runner } = deps;
  /** told to the web app on every /api reply, so it knows whether to offer "Sign in with Halley Desk" */
  const sharedSignIn = deps.hd ? (deps.hd.sso.only ? 'only' : 'on') : undefined;
  const now = deps.now ?? (() => new Date());
  const https = config.publicUrl.startsWith('https:');
  /* calls taken in the browser over LiveKit open the CSP to that server and the microphone; with the shared sign-in on,
     "Sign out" in the top bar leads on to the identity service (form-action) */
  const headers = securityHeaders(https, { ...browserCallPolicy(config), ...(deps.hd ? { formAction: [deps.hd.sso.issuerOrigin] } : {}) });
  const origins = allowedOrigins(config.publicUrl, config.env, config.port);
  const cookieName = sessionCookieName(config.publicUrl);
  const status = (): StatusPart[] => deps.status?.() ?? [];
  // only the native runtime keeps audio; demo and simulated calls write no file, so they show no notice
  const recording = !config.demo && config.voice.mode === 'native' && config.voice.recordCalls;

  const app = Fastify({
    loggerInstance: (deps.logger ?? createLogger(config.logLevel)) as FastifyBaseLogger,
    bodyLimit: 1024 * 1024,
    trustProxy: deps.trustProxy ?? false,
    requestIdHeader: false,
    genReqId: (req) => {
      const h = req.headers['x-request-id'];
      return typeof h === 'string' && REQUEST_ID.test(h) ? h : randomUUID();
    },
    return503OnClosing: true,
  });

  await app.register(fastifyCookie);

  /* ---- bodies: keep the raw text for webhook signatures; JSON through Fastify's own safe parser ---- */
  const jsonParser = app.getDefaultJsonParser('error', 'error');
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    const text = body as string;
    req.rawBody = text;
    if (text.trim() === '') { done(null, undefined); return; }
    jsonParser(req, text, done);
  });
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (req, body, done) => {
    req.rawBody = body as string;
    done(null, Object.fromEntries(new URLSearchParams(body as string)));
  });
  app.addContentTypeParser(['text/plain', 'text/csv'], { parseAs: 'string' }, (req, body, done) => {
    req.rawBody = body as string;
    done(null, body);
  });
  app.addContentTypeParser('*', { parseAs: 'string' }, (req, body, done) => {
    req.rawBody = body as string;
    done(null, body);
  });

  /* ---- every reply: security headers and the request id ---- */
  app.addHook('onSend', async (req, reply, payload) => {
    reply.headers(headers);
    reply.header('x-request-id', req.id);
    if (req.url.startsWith('/api/')) { noStore(reply); if (sharedSignIn) reply.header('x-hd-sign-in', sharedSignIn); }
    else if (req.url.startsWith('/auth/hd/')) noStore(reply);
    // the page links app.js and app.css with a hash of their content, so a linked copy never changes
    else if (HASHED_ASSET.test(req.url) && reply.statusCode === 200) reply.header('cache-control', 'public, max-age=31536000, immutable');
    return compressReply(req, reply, payload);
  });

  /* ---- same-origin rule, session and role, in that order ---- */
  app.addHook('onRequest', async (req) => {
    const cfg = req.routeOptions.config;
    if (cfg.public) return;
    if (deps.isClosing?.() && !req.url.startsWith('/healthz')) {
      throw new HttpRefusal(503, 'restarting', 'The server is restarting. Try again in a minute.', 30);
    }
    if (UNSAFE_METHODS.has(req.method)) {
      const refusal = changeRefusal(req, origins);
      if (refusal) throw new HttpRefusal(403, 'cross_origin', refusal);
    }
    if (!cfg.session) return;
    const session = await auth.resolve(req.cookies[cookieName]);
    if (!session) throw new HttpRefusal(401, 'signed_out', 'Please sign in.');
    req.session = session;
    if (session.user.mustChangePassword && !cfg.duringPasswordChange) {
      throw new HttpRefusal(403, 'password_change_required', 'Choose a new password before you continue.');
    }
    if (cfg.roles && !cfg.roles.includes(session.user.role)) {
      throw new HttpRefusal(403, 'forbidden', 'Your role does not allow this.');
    }
  });

  app.setErrorHandler((err, req, reply) => {
    const h = toHttpError(err, req.id);
    if (h.internal) req.log.error({ err }, 'request failed');
    else if (h.status >= 500) req.log.warn({ code: h.code }, h.message);
    if (h.retryAfterSec) reply.header('retry-after', String(h.retryAfterSec));
    return sendJson(req, reply, h.status, { ok: false, error: { code: h.code, message: h.message } }, 'error');
  });

  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return sendJson(req, reply, 404, { ok: false, error: { code: 'not_found', message: 'There is nothing at this address.' } }, 'not_found');
    return reply.status(404).type('text/plain; charset=utf-8').send('Not found');
  });

  /* ---- sign-in ---- */
  const limits = deps.signInLimits ?? { perAddress: 30, perAccount: 10, windowMs: 15 * 60_000 };
  const byAddress = new RateLimiter(limits.perAddress, limits.windowMs);
  const byAccount = new RateLimiter(limits.perAccount, limits.windowMs);
  const loginBody = z.object({ email: z.string().max(254), password: z.string().max(1024) });
  const cookieOpts = { httpOnly: true, sameSite: 'lax' as const, secure: https, path: '/' };

  app.post('/api/login', async (req, reply) => {
    if (sharedSignIn === 'only') throw new HttpRefusal(403, 'shared_sign_in_only', 'Email and password sign-in is switched off here. Use Sign in with Halley Desk.');
    const body = loginBody.safeParse(req.body);
    if (!body.success) throw new HttpRefusal(400, 'bad_request', 'Enter your email address and password.');
    const email = body.data.email.trim().toLowerCase();
    for (const [limiter, key] of [[byAddress, 'ip:' + addressKey(req.ip)], [byAccount, 'acct:' + email]] as const) {
      const r = limiter.hit(key);
      if (!r.ok) throw new HttpRefusal(429, 'rate_limited', `Too many sign-in attempts. Try again in ${Math.ceil(r.retryAfterSec / 60)} minutes.`, r.retryAfterSec);
    }
    const { token, session } = await auth.login(email, body.data.password, { ip: req.ip, userAgent: req.headers['user-agent'] });
    byAccount.reset('acct:' + email);
    const maxAge = Math.max(1, Math.floor((Date.parse(session.expiresAt) - now().getTime()) / 1000));
    reply.setCookie(cookieName, token, { ...cookieOpts, maxAge });
    return sendJson(req, reply, 200, { ok: true, user: publicUser(session) }, 'login');
  });

  app.post('/api/logout', async (req, reply) => {
    await auth.logout(req.cookies[cookieName]);
    reply.clearCookie(cookieName, cookieOpts);
    return sendJson(req, reply, 200, { ok: true }, 'logout');
  });

  app.get('/api/me', { config: { session: true, duringPasswordChange: true } }, async (req, reply) =>
    sendJson(req, reply, 200, { ok: true, user: publicUser(req.session!) }, 'me'));

  const passwordBody = z.object({ current: z.string().max(1024), next: z.string().max(1024) });
  app.post('/api/password', { config: { session: true, duringPasswordChange: true } }, async (req, reply) => {
    const body = passwordBody.safeParse(req.body);
    if (!body.success) throw new HttpRefusal(400, 'bad_request', 'Give the current password and the new one.');
    await auth.changePassword(req.session!, body.data.current, body.data.next);
    const fresh = await auth.resolve(req.cookies[cookieName], { touch: false });
    return sendJson(req, reply, 200, { ok: true, user: fresh ? publicUser(fresh) : undefined }, 'password');
  });

  /* ---- the screens' state and the commands ---- */
  /* The change number is read before the snapshot: a change that commits while the state is built has a higher
     number, so the page asks for it again rather than miss it. */
  const changes = deps.bus.changes;
  const sync = () => (changes ? { version: changes.version, epoch: changes.epoch } : null);
  app.get('/api/state', { config: { session: true } }, async (req, reply) => {
    const actor = actorOf(req);
    const t = now();
    const at = sync();
    const state = await runner.read((store, rules) =>
      deps.composition.buildClientState(store, rules, actor, t, { demo: config.demo, status: status(), browserCalls: browserCalls(config), recording }));
    return sendJson(req, reply, 200, { ok: true, state, sync: at }, 'state');
  });

  /* What changed since the version the page holds, filtered for this person (state/index.ts clientDelta).
     `full: true` sends the page back to GET /api/state: the server restarted, the page is too far behind, or
     the change was to the whole list (the rules, a list import). */
  const deltaQuery = z.object({
    since: z.coerce.number().int().min(0),
    epoch: z.string().max(40),
    audit: z.coerce.number().int().min(0).default(0),
  });
  app.get('/api/state/delta', { config: { session: true } }, async (req, reply) => {
    const q = deltaQuery.safeParse(req.query);
    if (!q.success) throw new HttpRefusal(400, 'bad_request', 'Give since, epoch and audit as numbers from the last state.');
    const actor = actorOf(req);
    const t = now();
    const at = sync();
    const build = deps.composition.buildClientDelta;
    if (!changes || !at || !build) return sendJson(req, reply, 200, { ok: true, delta: { full: true }, sync: at }, 'delta');
    const since = changes.since(q.data.since, q.data.epoch);
    if (since.full) return sendJson(req, reply, 200, { ok: true, delta: { full: true, why: since.why }, sync: at }, 'delta');
    const delta = await runner.read((store, rules) =>
      build(store, rules, actor, t, { demo: config.demo, status: status(), browserCalls: browserCalls(config), recording }, { policies: since.policies, auditAfter: q.data.audit }));
    return sendJson(req, reply, 200, { ok: true, delta: delta ?? { full: true, why: 'too many Activity entries' }, sync: at }, 'delta');
  });

  app.get('/api/commands', { config: { session: true } }, async (req, reply) => {
    const role = actorOf(req).role;
    const mine = runner.list().filter((c) => c.allow === 'any' || c.allow.includes(role));
    return sendJson(req, reply, 200, { ok: true, commands: mine }, 'commands');
  });

  app.post<{ Params: { name: string } }>('/api/cmd/:name', { config: { session: true } }, async (req, reply) => {
    const name = req.params.name;
    if (!/^[A-Za-z][A-Za-z0-9_.-]{0,80}$/.test(name)) throw new HttpRefusal(404, 'not_found', 'There is no action with this name.');
    if (OWN_ROUTE[name]) throw new HttpRefusal(404, 'not_found', `This action is done through ${OWN_ROUTE[name]}.`);
    const actor = actorOf(req);
    const result = await runner.run(name, maskFreeText(req.body ?? {}), actor);
    if (name === ERASE) {
      /* the command has committed; what it listed outside the records is deleted now, and the reply says what was
         and what was not, so an administrator can run it again */
      const r = (result ?? {}) as { outside?: OutsideItem[] };
      const policyNo = String((result as { plan?: { policyNo?: unknown } } | undefined)?.plan?.policyNo ?? (req.body as { policyNo?: unknown } | undefined)?.policyNo ?? '');
      const server = await eraseOutside({ runner, vault: deps.vault, dataDir: config.dataDir, log: req.log }, actor, policyNo, Array.isArray(r.outside) ? r.outside : []);
      if (!server.complete) req.log.error({ policyNo, failed: server.failed.map((f) => f.what) }, 'an erasure left data outside the records; it can be run again');
      return sendJson(req, reply, 200, { ok: true, result: { ...(result as object), server } }, 'cmd:' + name);
    }
    return sendJson(req, reply, 200, { ok: true, result }, 'cmd:' + name);
  });

  registerHdRoutes(app, deps, { cookieName, cookieOpts, now });
  registerUserRoutes(app, deps);
  registerDataRoutes(app, deps, now);
  await registerIntegrationRoutes(app, deps, now);
  registerEventRoutes(app, deps, { cookieName, headers, now });
  await registerExtraRoutes(app, deps);

  /* ---- health ---- */
  app.get('/healthz', async (req, reply) => sendJson(req, reply, 200, { ok: true }, 'healthz'));
  app.get('/readyz', async (req, reply) => {
    const parts: StatusPart[] = [];
    let ready = true;
    try {
      await deps.db.query('SELECT 1');
      parts.push({ part: 'Database', ok: true, detail: deps.db.kind === 'pg' ? 'PostgreSQL reachable' : 'built-in database open' });
      const pending = await pendingMigrations(deps.db);
      if (pending.length) { ready = false; parts.push({ part: 'Database schema', ok: false, detail: 'not applied: ' + pending.join(', ') }); }
      else parts.push({ part: 'Database schema', ok: true, detail: 'up to date' });
    } catch (err) {
      ready = false;
      req.log.error({ err }, 'readiness check: database not reachable');
      parts.push({ part: 'Database', ok: false, detail: 'not reachable' });
    }
    try { parts.push(...status()); } catch (err) { req.log.error({ err }, 'readiness check: status() failed'); parts.push({ part: 'Operations', ok: false, detail: 'status could not be read' }); }
    /* Anyone can reach this address, and the details name providers, hosts, missing settings
       and the scheduler's last error. A health check needs only the status and which part is
       down; the details go to a signed-in administrator (and are in the start-up log). */
    const viewer = await auth.resolve(req.cookies[cookieName], { touch: false }).catch(() => undefined);
    const full = viewer?.user.role === 'admin' && !viewer.user.mustChangePassword;
    const shown = full ? parts : parts.map(({ part, ok }) => ({ part, ok }));
    return sendJson(req, reply, ready ? 200 : 503, { ok: ready, parts: shown }, 'readyz');
  });

  /* ---- the web app ---- */
  const webRoot = deps.webRoot ?? resolve(process.cwd(), 'src/web/dist');
  if (existsSync(resolve(webRoot, 'index.html'))) {
    await app.register(fastifyStatic, {
      root: webRoot,
      prefix: '/',
      index: ['index.html'],
      // the build writes .br and .gz beside each text file; the one the browser accepts is sent as it is
      preCompressed: true,
      // index.html is checked every time (ETag); app.js and app.css are linked by content hash (see onSend)
      // @fastify/static 10 hands the Fastify reply here, not the raw response
      setHeaders: (reply, path) => { reply.header('cache-control', /\.html(\.br|\.gz)?$/.test(path) ? 'no-cache' : 'public, max-age=3600'); },
    });
  } else {
    app.log.warn({ webRoot }, 'the web app is not built; only the API is served');
  }

  return app;
}

/** used by tests and tools: the session cookie from a Set-Cookie header */
export function cookieFrom(setCookie: string | string[] | undefined, name: string): string | undefined {
  const all = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  for (const c of all) {
    const m = new RegExp('^' + name.replace(/[^\w]/g, '\\$&') + '=([^;]*)').exec(c);
    if (m) return m[1];
  }
  return undefined;
}

/** calls taken in a person's own browser over LiveKit (no phone): the screens treat them as real conversations */
function browserCalls(config: import('../contracts.js').AppConfig): boolean {
  const v = config.voice;
  return v.mode === 'native' && v.carrier === 'livekit' && (v.livekit?.mode ?? 'browser') === 'browser';
}
