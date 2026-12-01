/* The one way the server calls an administrator's API connection: as a tool during a prompted
   call, to fetch inputs at call start, to send results after a call, and for the Test button.

   What it guarantees, whoever calls it:
   - arguments are checked against the connection's parameters (types, required) and only the
     declared parameters are sent; GET puts them in the query string, other methods send JSON;
   - the key (bearer, a named header, or basic 'user:password') is opened from its sealed form
     only here, only for the request, and is never logged;
   - only http and https; outside demo mode only https; the host's addresses are resolved and
     a private, loopback, link-local, carrier-grade NAT, multicast or metadata address is
     refused (address-guard.ts), and the connection is then made to the checked addresses only;
   - in demo mode the server's own sample endpoint (/api/sample/... on localhost) is called
     on the server's own address instead;
   - redirects are not followed (a 3xx is reported), header values with line breaks are refused,
     the whole request has the connection's time limit, and at most 64 KB of the answer is read;
   - the log gets the host, the status and the time; never the key, the path, the query or the
     answer. Every failure is one plain sentence in `detail`. */
import { lookup as dnsLookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';
import type { ConnectionDoc, ConnectionFields } from '../../core/agents/types.js';
import { blockedReason } from './address-guard.js';

export const MAX_RESPONSE_BYTES = 64 * 1024;

export interface ExecLog {
  info(o: object, m?: string): void;
  warn(o: object, m?: string): void;
}

export interface HttpExecutorDeps {
  /** opens a sealed key (owner A's createSecrets(dataKey).open) */
  openSecret(sealed: string): string;
  /** demo mode: http is allowed and the server's own sample endpoint may be called */
  demo: boolean;
  /** tests put a fake here; without it requests go out over node:http(s) to the checked addresses */
  fetchImpl?: typeof fetch;
  /** tests put a fake here; default: the system resolver, every address */
  resolveHost?: (host: string) => Promise<string[]>;
  /** where this server answers itself, e.g. http://127.0.0.1:8080 (demo sample endpoint) */
  selfBase?: string;
  /** host names, besides localhost, 127.0.0.1 and ::1, that mean this server (the PUBLIC_URL host) */
  selfHosts?: string[];
  log: ExecLog;
}

/** a saved connection, or the fields of one being edited (Test before saving) */
export type ExecConnection = ConnectionDoc | (ConnectionFields & { id?: string; secretSealed?: string | null });

export interface ExecOptions {
  callId?: string;
  /** a key typed on the screen and not saved yet (Test before saving); wins over the sealed one */
  plainSecret?: string;
  /** a ready JSON body sent as it is, instead of the parameters (after-call results, the language-model test) */
  jsonBody?: string;
  /** more headers (after-call signature); checked like the connection's own */
  extraHeaders?: Record<string, string>;
}

export interface ExecResult {
  ok: boolean;
  /** the HTTP status; null when no answer came */
  status: number | null;
  ms: number;
  /** the parsed JSON answer, or null when the answer is not JSON */
  body: unknown;
  /** the answer as text, at most 64 KB */
  text: string;
  /** one plain sentence */
  detail: string;
  /** true when the answer was longer than 64 KB and was cut */
  truncated?: boolean;
  /** true when the request was refused here and nothing was sent (bad arguments, a private address, no key) */
  refused?: boolean;
}

export interface HttpExecutor {
  run(conn: ExecConnection, args: Record<string, unknown>, opts?: ExecOptions): Promise<ExecResult>;
}

type ArgValue = string | number | boolean;

/** the arguments as the connection declares them, or the sentence saying what is wrong */
export function checkArgs(params: ConnectionFields['params'], args: Record<string, unknown>): { ok: true; values: Record<string, ArgValue> } | { ok: false; detail: string } {
  const values: Record<string, ArgValue> = {};
  for (const p of params) {
    const v = args[p.key];
    if (v === undefined || v === null || v === '') {
      if (p.required) return { ok: false, detail: `The value "${p.key}" is required.` };
      continue;
    }
    if (p.type === 'string') {
      if (typeof v === 'string') values[p.key] = v;
      else if (typeof v === 'number' || typeof v === 'boolean') values[p.key] = String(v);
      else return { ok: false, detail: `The value "${p.key}" must be text.` };
      if (String(values[p.key]).length > 2000) return { ok: false, detail: `The value "${p.key}" is longer than 2,000 characters.` };
    } else if (p.type === 'number') {
      if (typeof v === 'number' && Number.isFinite(v)) values[p.key] = v;
      else if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) values[p.key] = Number(v.trim());
      else return { ok: false, detail: `The value "${p.key}" must be a number.` };
    } else {
      if (typeof v === 'boolean') values[p.key] = v;
      else if (typeof v === 'string' && /^(true|yes)$/i.test(v.trim())) values[p.key] = true;
      else if (typeof v === 'string' && /^(false|no)$/i.test(v.trim())) values[p.key] = false;
      else return { ok: false, detail: `The value "${p.key}" must be true or false.` };
    }
  }
  return { ok: true, values };
}

const TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,60}$/;
// eslint-disable-next-line no-control-regex
const BREAKS = /[\r\n\u0000]/;
/** headers the request itself owns */
const RESERVED = new Set(['host', 'content-length', 'transfer-encoding', 'connection', 'upgrade', 'te', 'trailer', 'keep-alive', 'expect', 'proxy-authorization', 'proxy-connection']);

/** '3 s', '0.5 s', '2.5 s' */
export function seconds(ms: number): string {
  return (ms % 1000 === 0 ? String(ms / 1000) : (ms / 1000).toFixed(1)) + ' s';
}

function statusDetail(status: number, ms: number): string {
  if (status >= 200 && status < 300) return `Answered ${status} in ${ms} ms.`;
  if (status >= 300 && status < 400) return `Answered ${status}: it sends the request on to another address, which is not followed. Put the final address in the connection.`;
  if (status === 401) return 'Answered 401: the key was not accepted.';
  if (status === 403) return 'Answered 403: the key does not allow this request.';
  if (status === 404) return 'Answered 404: nothing was found at this address.';
  if (status === 405) return 'Answered 405: this address does not take this method. Check GET or POST.';
  if (status === 400 || status === 422) return `Answered ${status}: the server did not accept the values sent.`;
  if (status === 408) return 'Answered 408: the server gave up waiting for the request.';
  if (status === 429) return 'Answered 429: too many requests. Try again in a while.';
  if (status >= 500) return `Answered ${status}: the server had a problem with the request.`;
  return `Answered ${status}.`;
}

function networkDetail(err: unknown, host: string): string {
  const e = err as { code?: string; cause?: { code?: string } } | undefined;
  const code = String(e?.cause?.code ?? e?.code ?? '');
  if (code === 'ECONNREFUSED') return 'The server refused the connection.';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'EAI_NONAME') return `The address ${host} could not be found.`;
  if (code === 'ECONNRESET' || code === 'UND_ERR_SOCKET' || code === 'EPIPE') return 'The server closed the connection before answering.';
  if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') return 'The server cannot be reached from here.';
  if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS/.test(code)) return 'The server\'s security certificate could not be trusted.';
  return 'The server could not be reached.';
}

async function systemResolve(host: string): Promise<string[]> {
  const all = await dnsLookup(host, { all: true, verbatim: true });
  return all.map((a) => a.address);
}

/* Requests go to the addresses that were checked: the socket's lookup answers with them instead of asking the
   resolver again, so a name cannot resolve to a public address for the check and a private one for the
   connection. No connection pool, so a socket opened for another host is never reused. */
export function pinnedFetch(addresses: string[]): typeof fetch {
  const list = addresses.map((address) => ({ address, family: isIP(address) as 4 | 6 }));
  const pinned = (url: string | URL | Request, init?: RequestInit): Promise<Response> => new Promise((resolve, reject) => {
    const u = new URL(typeof url === 'string' || url instanceof URL ? url : url.url);
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(u, {
      method: init?.method ?? 'GET',
      headers: init?.headers as Record<string, string> | undefined,
      agent: false,
      ...(init?.signal ? { signal: init.signal } : {}),
      // node calls this with { all: true } when it tries several addresses, and without it otherwise
      lookup: ((_host: string, opts: { all?: boolean }, cb: (err: Error | null, address: unknown, family?: number) => void) => {
        if (opts?.all) cb(null, list);
        else cb(null, list[0]!.address, list[0]!.family);
      }) as never,
    }, (res) => {
      const headers = new Headers();
      for (const [k, v] of Object.entries(res.headers)) {
        if (v === undefined) continue;
        if (Array.isArray(v)) for (const x of v) headers.append(k, x);
        else headers.set(k, String(v));
      }
      const status = res.statusCode ?? 0;
      const noBody = [101, 204, 205, 304].includes(status) || init?.method === 'HEAD';
      if (noBody) res.resume();
      try {
        resolve(new Response(noBody ? null : (Readable.toWeb(res) as ReadableStream<Uint8Array>), { status, statusText: res.statusMessage ?? '', headers }));
      } catch (err) {
        res.destroy();
        reject(err);
      }
    });
    req.on('error', reject);
    if (typeof init?.body === 'string') req.write(init.body);
    req.end();
  });
  return pinned as typeof fetch;
}

/** a request to an address the guard refused; the message is one plain sentence and names no secret */
export class RefusedAddressError extends Error {
  constructor(message: string) { super(message); this.name = 'RefusedAddressError'; }
}

/**
 * fetch with the same address rules as the executor, for requests the executor does not make itself (a prompted
 * agent's language-model connection, called by the voice runtime's chat client): https only outside demo mode, no
 * private, loopback, link-local or metadata address, the connection pinned to the checked addresses, and no
 * redirects followed. Refusals throw RefusedAddressError.
 */
export function createGuardedFetch(o: { demo: boolean; resolveHost?: (host: string) => Promise<string[]>; fetchImpl?: typeof fetch }): typeof fetch {
  const resolveHost = o.resolveHost ?? systemResolve;
  const guarded = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new RefusedAddressError('Only http and https addresses can be called.');
    if (!o.demo && url.protocol !== 'https:') throw new RefusedAddressError('Only https addresses can be called. Use an address that starts with https://.');
    if (url.username || url.password) throw new RefusedAddressError('Put the key in the connection\'s key setting, not in the address.');
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const addresses = isIP(host) ? [host] : await resolveHost(host);
    if (!addresses.length) throw new RefusedAddressError(`The address ${host} could not be found.`);
    if (addresses.some((a) => blockedReason(a) !== null)) throw new RefusedAddressError('This address is on a private network and cannot be called.');
    const doFetch = o.fetchImpl ?? pinnedFetch(addresses);
    return doFetch(url.toString(), { ...init, redirect: 'manual' });
  };
  return guarded as typeof fetch;
}

/** reads at most `max` bytes of the answer and stops there */
async function readCapped(res: Response, max: number): Promise<{ text: string; truncated: boolean }> {
  if (!res.body) return { text: '', truncated: false };
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let n = 0;
  let text = '';
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const room = max - n;
    if (value.byteLength > room) {
      text += decoder.decode(value.subarray(0, room), { stream: true });
      truncated = true;
      break;
    }
    n += value.byteLength;
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  if (truncated) await reader.cancel().catch(() => undefined);
  return { text, truncated };
}

const LOCAL_NAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function createHttpExecutor(deps: HttpExecutorDeps): HttpExecutor {
  const resolveHost = deps.resolveHost ?? systemResolve;
  const selfHosts = new Set([...LOCAL_NAMES, ...(deps.selfHosts ?? []).map((h) => h.toLowerCase())]);

  return {
    async run(conn, args, opts = {}) {
      const t0 = performance.now();
      const elapsed = () => Math.round(performance.now() - t0);
      const refuse = (detail: string): ExecResult => ({ ok: false, status: null, ms: elapsed(), body: null, text: '', detail, refused: true });

      /* ---- what is sent ---- */
      let values: Record<string, ArgValue> = {};
      if (opts.jsonBody === undefined) {
        const checked = checkArgs(conn.params ?? [], args ?? {});
        if (!checked.ok) return refuse(checked.detail);
        values = checked.values;
      }

      /* ---- where it goes ---- */
      let url: URL;
      try { url = new URL(conn.url); } catch { return refuse('The address is not a complete web address.'); }
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return refuse('Only http and https addresses can be called.');
      if (url.username || url.password) return refuse('Put the key in the connection\'s key setting, not in the address.');
      const self = deps.demo && !!deps.selfBase && selfHosts.has(url.hostname.toLowerCase()) && url.pathname.startsWith('/api/sample/');
      if (self) url = new URL(url.pathname + url.search, deps.selfBase);
      else if (!deps.demo && url.protocol !== 'https:') return refuse('Only https addresses can be called. Use an address that starts with https://.');

      /* ---- headers ---- */
      const headers: Record<string, string> = { accept: 'application/json, text/plain;q=0.9, */*;q=0.5', 'user-agent': 'ria-voice-connection/1' };
      const own = { ...(conn.headers ?? {}), ...(opts.extraHeaders ?? {}) };
      for (const [name, value] of Object.entries(own)) {
        if (!TOKEN.test(name)) return refuse(`The header name "${name.slice(0, 60)}" is not valid.`);
        if (RESERVED.has(name.toLowerCase())) return refuse(`The header ${name} is set by the server and cannot be set on a connection.`);
        if (BREAKS.test(value)) return refuse(`The header ${name} contains a line break, which is not allowed.`);
        headers[name.toLowerCase()] = value;
      }
      if (conn.auth.type !== 'none') {
        let secret = opts.plainSecret;
        if (secret === undefined && conn.secretSealed) {
          try { secret = deps.openSecret(conn.secretSealed); } catch {
            return refuse('The saved key could not be opened with this server\'s data key. Enter the key again and save.');
          }
        }
        if (!secret) return refuse('No key is saved for this connection. Add the key, then try again.');
        if (BREAKS.test(secret)) return refuse('The key contains a line break, which is not allowed.');
        if (conn.auth.type === 'bearer') headers.authorization = 'Bearer ' + secret;
        else if (conn.auth.type === 'basic') headers.authorization = 'Basic ' + Buffer.from(secret, 'utf8').toString('base64');
        else {
          const name = conn.auth.headerName.trim();
          if (!TOKEN.test(name) || RESERVED.has(name.toLowerCase())) return refuse('The header name for the key is missing or not valid.');
          headers[name.toLowerCase()] = secret;
        }
      }
      let body: string | undefined;
      if (opts.jsonBody !== undefined) {
        body = opts.jsonBody;
        headers['content-type'] = 'application/json';
      } else if (conn.method === 'GET') {
        for (const [k, v] of Object.entries(values)) url.searchParams.set(k, String(v));
      } else {
        body = JSON.stringify(values);
        headers['content-type'] = 'application/json';
      }

      /* ---- the address check ---- */
      const host = url.hostname.replace(/^\[|\]$/g, '');
      let addresses: string[] = [];
      if (!self) {
        if (isIP(host)) addresses = [host];
        else {
          try { addresses = await resolveHost(host); } catch (err) {
            deps.log.warn({ connection: conn.id, host, callId: opts.callId }, 'API connection: the host name could not be resolved');
            return { ok: false, status: null, ms: elapsed(), body: null, text: '', detail: networkDetail(err ?? { code: 'ENOTFOUND' }, host) };
          }
          if (!addresses.length) return { ok: false, status: null, ms: elapsed(), body: null, text: '', detail: `The address ${host} could not be found.` };
        }
        const bad = addresses.map(blockedReason).find((r) => r !== null);
        if (bad) {
          deps.log.warn({ connection: conn.id, host, range: bad, callId: opts.callId }, 'API connection refused: the address is not a public one');
          return refuse('This address is on a private network and cannot be called.');
        }
      }

      /* ---- the request ---- */
      const timeoutMs = conn.timeoutMs ?? 3_000;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const doFetch = deps.fetchImpl ?? (self ? fetch : pinnedFetch(addresses));
      let status: number | null = null;
      try {
        const res = await doFetch(url.toString(), { method: conn.method, headers, ...(body !== undefined ? { body } : {}), redirect: 'manual', signal: controller.signal });
        status = res.status;
        const { text, truncated } = await readCapped(res, MAX_RESPONSE_BYTES);
        const ms = elapsed();
        let parsed: unknown = null;
        let jsonBad = false;
        if (/json/i.test(res.headers.get('content-type') ?? '') && !truncated && text.trim() !== '') {
          try { parsed = JSON.parse(text); } catch { jsonBad = true; }
        }
        const ok = status >= 200 && status < 300;
        let detail = statusDetail(status, ms);
        if (truncated) detail += ' The answer was longer than 64 KB and was cut there.';
        else if (ok && jsonBad) detail += ' The answer says it is JSON but could not be read as JSON.';
        deps.log.info({ connection: conn.id, host: url.host, status, ms, callId: opts.callId }, 'API connection called');
        return { ok, status, ms, body: parsed, text, detail, ...(truncated ? { truncated: true } : {}) };
      } catch (err) {
        const ms = elapsed();
        const timedOut = controller.signal.aborted;
        const detail = timedOut ? `The server did not answer within ${seconds(timeoutMs)}.` : networkDetail(err, url.hostname);
        deps.log.warn({ connection: conn.id, host: url.host, status, ms, callId: opts.callId, failure: timedOut ? 'timeout' : String((err as { cause?: { code?: string }; code?: string })?.cause?.code ?? (err as { code?: string })?.code ?? 'network') }, 'API connection failed');
        return { ok: false, status, ms, body: null, text: '', detail };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
