/* What every messaging and payment provider shares: an injectable fetch, a time limit per
   request, and one error type that says whether trying again can help. Error texts never
   carry a phone number. */
import { maskPhoneNumbers } from '../vault.js';

export type FetchFn = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{
  status: number;
  text(): Promise<string>;
}>;

export const defaultFetch: FetchFn = (url, init) => fetch(url, init);

export class ProviderError extends Error {
  constructor(public provider: string, message: string, public retryable: boolean, public status?: number) {
    super(maskPhoneNumbers(provider + ': ' + message).slice(0, 600));
    this.name = 'ProviderError';
  }
}

/** 429 and server errors may pass; anything else will fail the same way again */
export const retryableStatus = (s: number): boolean => s === 429 || s >= 500;

export interface SendResult { status: number; json: unknown; text: string }

/** one HTTP request with a time limit; a network failure or a timeout is a ProviderError that may be retried */
export async function request(provider: string, fetchFn: FetchFn, url: string, init: { method: string; headers: Record<string, string>; body?: string }, timeoutMs = 15_000): Promise<SendResult> {
  let res: Awaited<ReturnType<FetchFn>>;
  try {
    res = await fetchFn(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    const why = (err as Error)?.name === 'TimeoutError' ? 'no answer within ' + Math.round(timeoutMs / 1000) + ' seconds' : 'could not be reached (' + String((err as Error)?.message ?? err).slice(0, 120) + ')';
    throw new ProviderError(provider, why, true);
  }
  const text = await res.text();
  let json: unknown;
  try { json = text ? JSON.parse(text) : undefined; } catch { json = undefined; }
  return { status: res.status, json, text };
}

/** the provider's own error words from a JSON reply, short and masked */
export function errorWords(json: unknown, text: string): string {
  const j = json as { error?: { message?: string; description?: string; code?: unknown } | string; message?: string } | undefined;
  const e = j?.error;
  const words = typeof e === 'string' ? e : e?.description ?? e?.message ?? j?.message ?? text;
  const code = typeof e === 'object' && e?.code !== undefined ? ' (code ' + String(e.code) + ')' : '';
  return maskPhoneNumbers(String(words ?? '').replace(/\s+/g, ' ').slice(0, 200)) + code;
}
