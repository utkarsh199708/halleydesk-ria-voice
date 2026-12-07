/* The routes of the Halley Desk shared sign-in (HD_SSO). The work is in ../auth/hd-sso.ts
   (the identity service) and ../auth/hd-session.ts (the account and the session).

     GET  /auth/hd/login?return_to=/path   send the browser to the identity service
     GET  /auth/hd/callback                the browser comes back; the product session starts
     POST /auth/hd/backchannel-logout      the identity service says a session is over
     GET  /auth/hd/logout                  sign out here, then at the identity service
     POST /auth/hd/logout                  the same, from the top bar's sign-out form (with its form token)
     GET  /auth/hd/bar                     what the Halley Desk top bar shows to this person (../auth/hd-bar.ts)

   With HD_SSO=off all of them answer 404 and nothing else happens. Every answer is `no-store`
   (set in app.ts for the whole /auth/hd/ path). The routes are `public`: the person has no
   product session yet, and the back-channel call comes from the identity service, not from a
   browser, so the same-origin rule for changes does not apply to it. What protects it is the
   signature on the logout token. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { buildBar, SIGN_OUT_FIELD } from '../auth/hd-bar.js';
import { Refused, SsoError, STATE_SECONDS } from '../auth/hd-sso.js';
import { hashToken } from '../auth/index.js';
import type { AppDeps } from './context.js';
import { sendJson } from './context.js';

export const STATE_COOKIE = 'hd_sso_state';
const PATH = '/auth/hd';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** a plain page: no script and no style, so it needs nothing from the web app and passes the content security policy */
function page(reply: FastifyReply, status: number, title: string, message: string, links: [href: string, label: string][]): FastifyReply {
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<meta name="robots" content="noindex"><title>' + esc(title) + '</title></head><body><main><h1>' + esc(title) + '</h1><p>' + esc(message) + '</p>' +
    links.map(([href, label]) => '<p><a href="' + esc(href) + '">' + esc(label) + '</a></p>').join('') + '</main></body></html>';
  return reply.status(status).type('text/html; charset=utf-8').send(html);
}

export function registerHdRoutes(app: FastifyInstance, deps: AppDeps, o: { cookieName: string; cookieOpts: { httpOnly: boolean; sameSite: 'lax'; secure: boolean; path: string }; now: () => Date }): void {
  const hd = deps.hd;
  const open = { config: { public: true } };
  if (!hd) {
    const gone = (_req: FastifyRequest, reply: FastifyReply) => reply.status(404).type('text/plain; charset=utf-8').send('Not found');
    for (const url of ['/login', '/callback', '/logout', '/bar']) app.get(PATH + url, open, gone);
    for (const url of ['/backchannel-logout', '/logout']) app.post(PATH + url, open, gone);
    return;
  }
  const { sso } = hd;
  const stateOpts = { httpOnly: true, sameSite: 'lax' as const, secure: sso.secureCookies, path: PATH };
  const refusedLinks: [string, string][] = [[PATH + '/logout', 'Sign out of Halley Desk'], [PATH + '/login', 'Try again']];
  const notNow = (reply: FastifyReply) => page(reply, 503, 'Halley Desk sign-in is not available right now',
    'Ria Voice could not reach the Halley Desk sign-in. Nothing is wrong with your account. Try again in a few minutes.', [[PATH + '/login', 'Try again']]);

  app.get(PATH + '/login', open, async (req, reply) => {
    try {
      const { url, stateCookie } = await sso.begin((req.query as Record<string, unknown>).return_to);
      reply.setCookie(STATE_COOKIE, stateCookie, { ...stateOpts, maxAge: STATE_SECONDS });
      return reply.redirect(url, 302);
    } catch (err) {
      if (!(err instanceof SsoError)) throw err;
      req.log.warn({ detail: err.message }, 'shared sign-in: the sign-in could not be started');
      return notNow(reply);
    }
  });

  app.get(PATH + '/callback', open, async (req, reply) => {
    // the state cookie is for one use: it goes whatever happens next
    reply.clearCookie(STATE_COOKIE, stateOpts);
    try {
      const signedIn = await sso.finish(req.query as Record<string, unknown>, req.cookies[STATE_COOKIE]);
      const { token, session } = await hd.signIn(signedIn, { ip: req.ip, userAgent: req.headers['user-agent'] });
      const maxAge = Math.max(1, Math.floor((Date.parse(session.expiresAt) - o.now().getTime()) / 1000));
      reply.setCookie(o.cookieName, token, { ...o.cookieOpts, maxAge });
      return reply.redirect(signedIn.returnTo, 302);
    } catch (err) {
      if (err instanceof Refused) {
        req.log.warn({ reason: err.reason, detail: err.detail }, 'shared sign-in: a sign-in was refused');
        return page(reply, 403, 'You were not signed in to Ria Voice', err.message, refusedLinks);
      }
      if (err instanceof SsoError) {
        req.log.warn({ detail: err.message }, 'shared sign-in: the sign-in could not be finished');
        return notNow(reply);
      }
      throw err;
    }
  });

  app.post(PATH + '/backchannel-logout', open, async (req, reply) => {
    const token = (req.body as { logout_token?: unknown } | undefined)?.logout_token;
    try {
      const ended = await hd.endBy(await sso.verifyLogoutToken(token));
      req.log.info({ ended }, 'shared sign-in: the identity service ended sessions');
      return reply.status(200).type('application/json; charset=utf-8').send('{"ok":true}');
    } catch (err) {
      if (err instanceof Refused) {
        req.log.warn({ reason: err.reason, detail: err.detail }, 'shared sign-in: a logout token was refused');
        return reply.status(400).type('application/json; charset=utf-8').send('{"error":"invalid_request"}');
      }
      if (err instanceof SsoError) {
        // the key list could not be read, so the token could not be judged: the caller may try again
        req.log.warn({ detail: err.message }, 'shared sign-in: a logout token could not be checked');
        return reply.status(503).header('retry-after', '30').type('application/json; charset=utf-8').send('{"error":"temporarily_unavailable"}');
      }
      throw err;
    }
  });

  /** end the session here, then send the browser to the identity service to sign out there */
  async function signOutAndLeave(req: FastifyRequest, reply: FastifyReply, status: 302 | 303): Promise<FastifyReply> {
    const { idToken } = await hd!.signOut(req.cookies[o.cookieName]);
    reply.clearCookie(o.cookieName, o.cookieOpts);
    let to = sso.publicUrl + '/';
    try { to = await sso.logoutUrl(idToken, '/'); }
    catch (err) {
      if (!(err instanceof SsoError)) throw err;
      req.log.warn({ detail: err.message }, 'shared sign-in: signed out here, but the identity service could not be reached to sign out there');
    }
    return reply.redirect(to, status);
  }

  app.get(PATH + '/logout', open, async (req, reply) => {
    /* A link on another site must not be able to sign a person out here. Browsers say where a navigation
       started; a request that says it started on another site only gets sent home. */
    const from = req.headers['sec-fetch-site'];
    if (from !== undefined && from !== 'same-origin' && from !== 'none') return reply.redirect('/', 302);
    return signOutAndLeave(req, reply, 302);
  });

  /* The top bar's "Sign out": a plain form, so it cannot carry the X-Requested-With header that changes need. What
     protects it instead is a form token made from this session's cookie with a key only this server holds
     (sso.formToken), and, where the browser says so, that the form was sent from this site. The Origin header is not
     used: with Referrer-Policy no-referrer a browser sends "Origin: null" on a form to the same site. */
  app.post(PATH + '/logout', open, async (req, reply) => {
    const from = req.headers['sec-fetch-site'];
    const cookie = req.cookies[o.cookieName];
    // no session here: nothing to sign out, and nothing a form from anywhere can be checked against
    if (!cookie) return reply.redirect('/', 303);
    const given = (req.body as Record<string, unknown> | undefined)?.[SIGN_OUT_FIELD];
    if ((from !== undefined && from !== 'same-origin') || !sso.formTokenMatches(hashToken(cookie), given)) {
      req.log.warn({ site: typeof from === 'string' ? from.slice(0, 20) : undefined }, 'shared sign-in: a sign-out form was refused');
      return page(reply, 403, 'You were not signed out', 'This sign-out did not come from a Ria Voice page. Open Ria Voice and use Sign out there.', [['/', 'Open Ria Voice']]);
    }
    // 303: after a POST the browser asks for the next address with GET
    return signOutAndLeave(req, reply, 303);
  });

  /* The top bar of the web app, for a person signed in through the shared sign-in. The session is checked as on
     every request (the five-minute check included), so the products are the ones the identity service last gave.
     No session, or a session made with a password: 401, and no bar is drawn. */
  app.get(PATH + '/bar', open, async (req, reply) => {
    const from = req.headers['sec-fetch-site'];
    if (from !== undefined && from !== 'same-origin') return sendJson(req, reply, 403, { ok: false, error: { code: 'cross_origin', message: "The bar is given only to this application's own pages." } }, 'hd-bar');
    const found = await hd.barFor(req.cookies[o.cookieName]);
    if (!found) return sendJson(req, reply, 401, { ok: false, error: { code: 'signed_out', message: 'Not signed in with Halley Desk.' } }, 'hd-bar');
    const bar = buildBar({ products: found.products, name: found.name, tenant: sso.tenant, settings: sso.bar, formToken: sso.formToken(found.tokenHash) });
    return sendJson(req, reply, 200, { ok: true, bar }, 'hd-bar');
  });
}
