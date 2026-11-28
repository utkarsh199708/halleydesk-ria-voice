/* What a client is told when something goes wrong. Errors a person can fix carry their
   plain-language message; errors of the system say only that something went wrong and give
   the request id, and the details go to the log. */
import { ZodError } from 'zod';
import { CommandError } from '../../core/kernel.js';
import { AuthError, HashBusyError } from '../auth/index.js';
import { readableZodError } from '../runner.js';

export interface HttpError { status: number; code: string; message: string; retryAfterSec?: number; internal: boolean }

const COMMAND_STATUS: Record<CommandError['code'], number> = {
  bad_request: 400, forbidden: 403, not_found: 404, conflict: 409, blocked: 409,
};

export class HttpRefusal extends Error {
  constructor(public status: number, public code: string, message: string, public retryAfterSec?: number) { super(message); this.name = 'HttpRefusal'; }
}

export function toHttpError(err: unknown, requestId: string): HttpError {
  if (err instanceof HttpRefusal) return { status: err.status, code: err.code, message: err.message, retryAfterSec: err.retryAfterSec, internal: false };
  if (err instanceof CommandError) return { status: COMMAND_STATUS[err.code] ?? 400, code: err.code, message: err.message, internal: false };
  if (err instanceof AuthError) {
    if (err.code === 'locked') return { status: 429, code: 'locked', message: err.message, retryAfterSec: err.retryAfterSec, internal: false };
    if (err.code === 'disabled') return { status: 403, code: 'disabled', message: err.message, internal: false };
    if (err.code === 'signed_out') return { status: 401, code: 'signed_out', message: err.message, internal: false };
    return { status: 401, code: 'wrong_password', message: err.message, internal: false };
  }
  if (err instanceof HashBusyError) return { status: 503, code: 'busy', message: err.message, retryAfterSec: 5, internal: false };
  if (err instanceof ZodError) return { status: 400, code: 'bad_request', message: readableZodError(err), internal: false };
  const e = err as { name?: string; message?: string; statusCode?: number; code?: string };
  // thrown by providers that have no account or key; the message names what is missing and nothing else
  if (e?.name === 'NotConfiguredError') return { status: 503, code: 'not_configured', message: String(e.message), internal: false };
  if (typeof e?.statusCode === 'number' && e.statusCode >= 400 && e.statusCode < 500) {
    if (e.statusCode === 413) return { status: 413, code: 'too_large', message: 'The request is too large.', internal: false };
    if (e.statusCode === 415) return { status: 415, code: 'unsupported_type', message: 'Send the request as JSON.', internal: false };
    if (e.statusCode === 404) return { status: 404, code: 'not_found', message: 'There is nothing at this address.', internal: false };
    if (e.statusCode === 429) return { status: 429, code: 'rate_limited', message: 'Too many requests. Wait a moment and try again.', internal: false };
    return { status: e.statusCode, code: 'bad_request', message: 'The request could not be read. Check that it is valid JSON.', internal: false };
  }
  return { status: 500, code: 'internal', message: `Something went wrong on the server. If it happens again, give this reference to your administrator: ${requestId}.`, internal: true };
}
