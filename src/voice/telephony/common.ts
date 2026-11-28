/* Pieces every carrier adapter shares: request bodies, addresses, signatures, XML. */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { HttpIn, HttpOut } from '../contracts.js';
import { CarrierError, type FetchFn } from './types.js';

/** the global fetch, as the adapters' default */
export const globalFetch: FetchFn = (url, init) => fetch(url, init);

/** a per-call secret that ties an audio socket to the call it belongs to */
export function newToken(): string { return randomBytes(16).toString('hex'); }

/** constant-time comparison of two strings */
export function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function hmacBase64(algo: 'sha1' | 'sha256', key: string, data: string): string {
  return createHmac(algo, key).update(data, 'utf8').digest('base64');
}

/** a carrier's error text can echo the dialled number back: strip anything that looks like one */
export function scrubNumbers(text: string): string {
  return text.replace(/\+?\d[\d\s-]{5,}\d/g, '[number]');
}

/** the request parameters of a webhook, from a form-encoded or JSON body (or the query of a GET) */
export function webhookParams(req: HttpIn): Record<string, string> {
  const out: Record<string, string> = {};
  if (req.method.toUpperCase() === 'GET') return { ...req.query };
  const ct = (header(req, 'content-type') ?? '').toLowerCase();
  if (typeof req.rawBody === 'string' && !ct.includes('json')) {
    for (const [k, v] of new URLSearchParams(req.rawBody)) out[k] = v;
    return out;
  }
  const b = typeof req.body === 'string' ? safeJson(req.body) : req.body;
  if (b && typeof b === 'object' && !Array.isArray(b)) {
    for (const [k, v] of Object.entries(b as Record<string, unknown>)) {
      out[k] = typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : JSON.stringify(v);
    }
  } else if (typeof req.rawBody === 'string') {
    const j = safeJson(req.rawBody);
    if (j && typeof j === 'object') return webhookParams({ ...req, rawBody: undefined, body: j });
  }
  return out;
}

export function safeJson(s: string): unknown {
  try { return JSON.parse(s); } catch { return undefined; }
}

/** header by name, whatever its case */
export function header(req: HttpIn, name: string): string | undefined {
  const n = name.toLowerCase();
  for (const [k, v] of Object.entries(req.headers)) if (k.toLowerCase() === n) return v;
  return undefined;
}

/** the address the carrier called, as it signed it: the public address plus the path and query */
export function publicAddress(publicUrl: string, req: HttpIn): string {
  const base = publicUrl.replace(/\/+$/, '');
  const q = new URLSearchParams(req.query).toString();
  return base + req.path + (q ? '?' + q : '');
}

/** https://host -> wss://host */
export function socketBase(publicUrl: string): string {
  return publicUrl.replace(/\/+$/, '').replace(/^http(s?):\/\//, (_m, s: string) => 'ws' + s + '://');
}

export function xmlEscape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

export const xml = (body: string): HttpOut => ({ status: 200, headers: { 'content-type': 'application/xml' }, body: '<?xml version="1.0" encoding="UTF-8"?>' + body });
export const noContent: HttpOut = { status: 204 };
export const refused: HttpOut = { status: 403, body: 'Signature not valid' };
export const notFound: HttpOut = { status: 404, body: 'Not found' };

/** the parts of a webhook path after /voice/<carrier>/ : ['status', '<callId>', ...] */
export function pathParts(path: string, carrier: string): string[] {
  const prefix = '/voice/' + carrier + '/';
  if (!path.startsWith(prefix)) return [];
  return path.slice(prefix.length).split('/').filter(Boolean).map(decodeURIComponent);
}

/** send a request and return its body; a refusal becomes a CarrierError without any phone number in it */
export async function send(fetchFn: FetchFn, carrier: string, url: string, init: { method: string; headers: Record<string, string>; body?: string }): Promise<string> {
  let res;
  try {
    res = await fetchFn(url, init);
  } catch (e) {
    throw new CarrierError(carrier, 0, 'could not reach the carrier (' + scrubNumbers(e instanceof Error ? e.message : String(e)) + ')');
  }
  const text = await res.text().catch(() => '');
  if (!res.ok) throw new CarrierError(carrier, res.status, 'refused the request with status ' + res.status + (text ? ': ' + scrubNumbers(text.slice(0, 300)) : ''));
  return text;
}

export function basicAuth(user: string, pass: string): string {
  return 'Basic ' + Buffer.from(user + ':' + pass).toString('base64');
}

export function form(fields: [string, string][]): string {
  const p = new URLSearchParams();
  for (const [k, v] of fields) p.append(k, v);
  return p.toString();
}
