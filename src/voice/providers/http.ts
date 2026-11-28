/* HTTP to voice providers: timeouts, bounded retries and errors that carry no personal data.

   Retry rule (from the provider's own guidance): retry 429 and 5xx with exponential backoff,
   honour Retry-After, never retry other 4xx (a bad request, a bad key or an empty wallet does
   not get better by asking again). A connection that fails before any response is retried
   like a 5xx. A timeout is not retried by default: on a live call a second wait of the same
   length is worse than giving up and letting the session say "sorry, could you say that
   again". */

export type FetchFn = typeof globalThis.fetch;

/** pino-compatible subset; only metadata is ever passed, never what was said */
export interface VoiceLogger {
  debug?(obj: object, msg: string): void;
  info?(obj: object, msg: string): void;
  warn?(obj: object, msg: string): void;
  error?(obj: object, msg: string): void;
}

export interface HttpPolicy {
  fetch?: FetchFn;
  /** per attempt */
  timeoutMs?: number;
  /** extra attempts after the first */
  retries?: number;
  backoffMs?: number;
  maxBackoffMs?: number;
  retryTimeouts?: boolean;
  logger?: VoiceLogger;
  /** injectable for tests */
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export class ProviderError extends Error {
  constructor(
    public provider: string,
    public operation: string,
    message: string,
    public status?: number,
    public code?: string,
    public retryable = false,
    public attempts = 1,
  ) {
    super(provider + ' ' + operation + ': ' + message);
    this.name = 'ProviderError';
  }
}

export interface HttpResult { status: number; body: string; ms: number; attempts: number }

const defaultSleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/** codes behind a 429 that waiting will not clear */
const NO_RETRY_CODES = new Set(['seat_budget_exhausted_error', 'insufficient_quota_error']);

export function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

/** pull `{error:{message,code}}` (Sarvam and OpenAI shapes) out of an error body */
export function parseErrorBody(body: string): { message?: string; code?: string } {
  try {
    const j: unknown = JSON.parse(body);
    if (j && typeof j === 'object') {
      const e = (j as Record<string, unknown>).error ?? j;
      if (e && typeof e === 'object') {
        const r = e as Record<string, unknown>;
        const message = typeof r.message === 'string' ? r.message : typeof r.detail === 'string' ? r.detail : undefined;
        const code = typeof r.code === 'string' ? r.code : typeof r.type === 'string' ? r.type : undefined;
        return { message, code };
      }
      if (typeof e === 'string') return { message: e };
    }
  } catch { /* not JSON */ }
  return {};
}

/** remove every occurrence of the given strings (what was spoken or heard) from a message */
export function redact(message: string, secrets: string[]): string {
  let m = message;
  for (const s of secrets) {
    if (s && s.length >= 3) m = m.split(s).join('[text]');
  }
  return m.length > 400 ? m.slice(0, 400) + '...' : m;
}

function describeStatus(status: number, code: string | undefined): string {
  if (status === 401 || status === 403) return 'the API key was refused';
  if (status === 402 || code === 'insufficient_quota_error') return 'the account has no credits left';
  if (status === 429) return code === 'seat_budget_exhausted_error' ? 'the spend budget for this key is used up' : 'rate limit reached';
  if (status >= 500) return 'the provider had a server error';
  return 'the request was refused';
}

export async function requestWithRetry(
  provider: string,
  operation: string,
  url: string,
  makeInit: () => RequestInit,
  policy: HttpPolicy,
  redactions: string[] = [],
): Promise<HttpResult> {
  const fetchFn = policy.fetch ?? globalThis.fetch;
  const timeoutMs = policy.timeoutMs ?? 15000;
  const retries = Math.max(0, Math.min(5, policy.retries ?? 2));
  const base = policy.backoffMs ?? 300;
  const maxBackoff = policy.maxBackoffMs ?? 3000;
  const sleep = policy.sleep ?? defaultSleep;
  const now = policy.now ?? (() => performance.now());
  const t0 = now();
  let attempt = 0;
  for (;;) {
    attempt++;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    let status: number;
    let body: string;
    let retryAfter: string | null = null;
    try {
      const res = await fetchFn(url, { ...makeInit(), signal: ctl.signal });
      status = res.status;
      retryAfter = res.headers.get('retry-after');
      body = await res.text();
    } catch (err) {
      clearTimeout(timer);
      const timedOut = ctl.signal.aborted;
      const canRetry = attempt <= retries && (!timedOut || policy.retryTimeouts === true);
      policy.logger?.warn?.({ provider, operation, attempt, timedOut }, timedOut ? 'provider request timed out' : 'provider connection failed');
      if (!canRetry) {
        throw new ProviderError(provider, operation, timedOut ? 'no answer within ' + timeoutMs + ' ms' : 'could not connect (' + redact(String((err as Error)?.message ?? err), redactions) + ')', undefined, timedOut ? 'timeout' : 'network', true, attempt);
      }
      await sleep(backoff(attempt, base, maxBackoff, null));
      continue;
    }
    clearTimeout(timer);
    if (status >= 200 && status < 300) return { status, body, ms: now() - t0, attempts: attempt };
    const { message, code } = parseErrorBody(body);
    const retryable = isRetryableStatus(status) && !(code && NO_RETRY_CODES.has(code));
    policy.logger?.warn?.({ provider, operation, attempt, status, code }, 'provider returned an error');
    if (!retryable || attempt > retries) {
      const detail = message ? ' (' + redact(message, redactions) + ')' : '';
      throw new ProviderError(provider, operation, describeStatus(status, code) + ', HTTP ' + status + detail, status, code, retryable, attempt);
    }
    await sleep(backoff(attempt, base, maxBackoff, retryAfter));
  }
}

function backoff(attempt: number, base: number, max: number, retryAfter: string | null): number {
  if (retryAfter) {
    const s = Number(retryAfter);
    if (Number.isFinite(s) && s >= 0) return Math.min(max, s * 1000);
  }
  return Math.min(max, base * 2 ** (attempt - 1));
}
