/* Replies of the routes contributed here, in the shape the rest of the API uses
   ({ ok, ... } or { ok: false, error: { code, message } }), with any phone number masked:
   these routes do not pass through the platform's own reply filter. */
import { CommandError } from '../../core/kernel.js';
import { NotConfiguredError, type HttpOut } from '../../voice/contracts.js';
import { scrubPhones } from '../vault.js';
import type { OpsContext } from '../scheduler/context.js';
import { errorLine } from '../scheduler/retry.js';

const JSON_TYPE = { 'content-type': 'application/json; charset=utf-8' };

export function json(status: number, body: unknown): HttpOut {
  const clean = scrubPhones(body) as Record<string, unknown>;
  // `secrets` never leaves the server, whoever put it there
  if (clean && typeof clean === 'object') delete clean.secrets;
  return { status, headers: JSON_TYPE, body: JSON.stringify(clean) };
}

export const text = (status: number, body: string): HttpOut => ({ status, headers: { 'content-type': 'text/plain; charset=utf-8' }, body });

export const refuse = (status: number, code: string, message: string): HttpOut => json(status, { ok: false, error: { code, message } });

const STATUS: Record<string, number> = { bad_request: 400, forbidden: 403, not_found: 404, conflict: 409, blocked: 409 };

/** a thrown error as a reply; faults of the system are logged and answered without detail */
export function fromError(ctx: OpsContext, err: unknown, route: string): HttpOut {
  if (err instanceof CommandError) return refuse(STATUS[err.code] ?? 400, err.code, err.message);
  if (err instanceof NotConfiguredError) return refuse(503, 'not_configured', err.message + '. Ask your administrator.');
  ctx.log.error({ route, err: errorLine(err) }, 'a request to an operations route failed');
  return refuse(500, 'internal', 'Something went wrong on the server. Try again; if it keeps happening, tell your administrator.');
}

/** the body as an object, whether the platform parsed it already or left the text */
export function bodyObject(body: unknown, raw?: string): Record<string, unknown> {
  if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>;
  const t = typeof body === 'string' ? body : raw;
  if (t) { try { const v = JSON.parse(t); if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>; } catch { /* not JSON */ } }
  return {};
}
