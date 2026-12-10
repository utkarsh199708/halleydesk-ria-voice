/* Request protection: security headers, the same-origin rule for changes, and sign-in
   rate limits. */
import type { FastifyReply, FastifyRequest } from 'fastify';

/* The web app is served as separate script and style files, so no inline script is needed.
   Inline style attributes are allowed (style-src-attr) because a few screens set widths
   that way; <style> elements and inline scripts are not.
   `formAction`: other origins a form may lead to. With the Halley Desk shared sign-in on, the top bar's "Sign out"
   form is answered with a redirect to the identity service, and a browser blocks that redirect unless its origin is
   allowed here. */
export function contentSecurityPolicy(https: boolean, formAction: readonly string[] = []): string {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "media-src 'self' blob:",
    "connect-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    ["form-action 'self'", ...formAction].join(' '),
    ...(https ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
}

export function securityHeaders(https: boolean, o: { formAction?: readonly string[] } = {}): Record<string, string> {
  return {
    'content-security-policy': contentSecurityPolicy(https, o.formAction),
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-resource-policy': 'same-origin',
    'permissions-policy': 'camera=(), microphone=(self), geolocation=(), payment=(), usb=()',
    ...(https ? { 'strict-transport-security': 'max-age=31536000; includeSubDomains' } : {}),
  };
}

export const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** the origins a browser may send changes from */
export function allowedOrigins(publicUrl: string, env: string, port: number): Set<string> {
  const set = new Set([new URL(publicUrl).origin]);
  if (env !== 'production') {
    set.add(`http://localhost:${port}`);
    set.add(`http://127.0.0.1:${port}`);
  }
  return set;
}

/* A browser always sends Origin or Sec-Fetch-Site with a POST; a request with neither comes
   from a program (the admin tool, curl), which carries no ambient cookie, so the rule is
   only applied when the browser markers are there. The X-Requested-With header is required
   in every case: a form on another site cannot set it, and a script on another site cannot
   send it without a CORS preflight, which this server never approves. */
export function changeRefusal(req: FastifyRequest, origins: Set<string>): string | undefined {
  const origin = req.headers.origin;
  if (origin !== undefined) {
    if (!origins.has(origin)) return 'Changes are accepted only from this application\'s own pages.';
  } else {
    const site = req.headers['sec-fetch-site'];
    if (site !== undefined && site !== 'same-origin') return 'Changes are accepted only from this application\'s own pages.';
  }
  if (req.headers['x-requested-with'] !== 'fetch') return 'The request is missing the X-Requested-With: fetch header.';
  return undefined;
}

/* One person on IPv6 usually holds a whole /64; counting each address apart would let them
   step around the per-address limit. */
export function addressKey(ip: string): string {
  const v4mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (v4mapped) return v4mapped[1]!;
  if (!ip.includes(':')) return ip;
  const [head, tail = ''] = ip.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = ip.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left;
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}

/* Downloads are GETs, but each one writes an Activity entry. A link or a page on another site
   can make the browser open them (top-level navigation carries the SameSite=Lax cookie), which
   would fill the Activity log with downloads nobody asked for. The screens fetch them with the
   same header the changes carry, which another site cannot send. */
export function downloadRefusal(req: FastifyRequest): string | undefined {
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin') return 'Downloads are made only from this application\'s own pages.';
  if (req.headers['x-requested-with'] !== 'fetch') return 'The request is missing the X-Requested-With: fetch header.';
  return undefined;
}

/** a fixed-window counter in memory (one process), holding at most `maxKeys` keys */
export class RateLimiter {
  private hits = new Map<string, { n: number; resetAt: number }>();
  private lastSweep = 0;
  constructor(private max: number, private windowMs: number, private now: () => number = Date.now, private maxKeys = 50_000) {}

  /** count one attempt; returns the seconds to wait when the limit is reached */
  hit(key: string): { ok: true } | { ok: false; retryAfterSec: number } {
    const t = this.now();
    // sweep expired keys at most once a second, so a flood of new keys cannot make every hit walk the map
    if (this.hits.size > 10_000 && t - this.lastSweep > 1000) {
      this.lastSweep = t;
      for (const [k, v] of this.hits) if (v.resetAt <= t) this.hits.delete(k);
    }
    // still full of live keys: forget the oldest (Map order is insertion order)
    while (this.hits.size >= this.maxKeys) this.hits.delete(this.hits.keys().next().value!);
    let h = this.hits.get(key);
    if (!h || h.resetAt <= t) { h = { n: 0, resetAt: t + this.windowMs }; this.hits.set(key, h); }
    h.n++;
    if (h.n > this.max) return { ok: false, retryAfterSec: Math.ceil((h.resetAt - t) / 1000) };
    return { ok: true };
  }
  reset(key: string): void { this.hits.delete(key); }
}

export function noStore(reply: FastifyReply): void {
  reply.header('cache-control', 'no-store');
}
