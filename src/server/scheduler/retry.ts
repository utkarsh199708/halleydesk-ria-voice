/* When a job that failed is tried again, and when it is given up.

   - A provider that is not configured (NotConfiguredError) is given up at once: trying again
     cannot help, and a person must add the account or key.
   - A refusal the provider says is final (ProviderError with retryable false), and a command
     that refuses the request (bad request, not found, forbidden), are given up at once.
   - Anything else is tried again after 30 seconds, 2 minutes, 10 minutes, 30 minutes and
     2 hours, then given up. */
import { CommandError } from '../../core/kernel.js';
import { NotConfiguredError } from '../../voice/contracts.js';
import { ProviderError } from '../providers/http.js';
import { maskPhoneNumbers } from '../vault.js';

export const RETRY_DELAYS_SEC: readonly number[] = [30, 120, 600, 1800, 7200];

/** a failure the scheduler knows cannot be helped by trying again (the message says what to do) */
export class GiveUpError extends Error {
  constructor(message: string) { super(message); this.name = 'GiveUpError'; }
}

export type Verdict = { retry: true; delaySec: number } | { retry: false; why: 'not_configured' | 'refused' | 'final' | 'attempts' };

export function verdict(err: unknown, attemptsSoFar: number, delays: readonly number[] = RETRY_DELAYS_SEC): Verdict {
  if (err instanceof NotConfiguredError) return { retry: false, why: 'not_configured' };
  if (err instanceof GiveUpError) return { retry: false, why: 'final' };
  if (err instanceof ProviderError && !err.retryable) return { retry: false, why: 'refused' };
  if (err instanceof CommandError && (err.code === 'bad_request' || err.code === 'not_found' || err.code === 'forbidden')) return { retry: false, why: 'refused' };
  if (attemptsSoFar >= delays.length) return { retry: false, why: 'attempts' };
  return { retry: true, delaySec: delays[attemptsSoFar]! };
}

/** an error as one line for the job record and the Activity log, without a phone number or a stack */
export function errorLine(err: unknown): string {
  const m = err instanceof Error ? err.message : String(err);
  return maskPhoneNumbers(m.replace(/\s+/g, ' ').trim()).slice(0, 400) || 'unknown error';
}

/** "Add the account, then ..." */
export function whatToDo(v: Verdict & { retry: false }): string {
  if (v.why === 'not_configured') return 'Add the missing setting and restart the server; this was not tried again.';
  if (v.why === 'refused') return 'It was refused, so it was not tried again.';
  if (v.why === 'final') return 'It was not tried again.';
  return 'It was tried ' + (RETRY_DELAYS_SEC.length + 1) + ' times over about 3 hours.';
}
