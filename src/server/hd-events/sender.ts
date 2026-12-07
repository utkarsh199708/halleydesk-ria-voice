/* The background sender: takes outcome events from the outbox one at a time, oldest first,
   and posts each to the collector (POST <HD_EVENTS_URL>/v1/events).

   What the collector's answer means:
     201             accepted                                   -> delivered
     200             already has this event with this content   -> delivered
     409, 422, 403   will never succeed                         -> failed, not tried again
     401, 5xx, a time-out, no connection, any other answer      -> tried again later
   The wait grows from 30 seconds to an hour. An event still not delivered 7 days after it was
   written is given up; its row stays, marked failed.

   It runs on its own timer and holds no database transaction while it waits for the
   collector, so a collector that is down or slow costs a request or a live call nothing.
   Redirects are not followed. Logs carry the event name, its id and the answer code: never
   an event body, never the credential. */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { ServerDeps } from '../contracts.js';
import type { PlatformDb } from '../db/index.js';
import type { CredentialFn } from './credential.js';
import type { HdOutbox, OutboxRow } from './outbox.js';

export const RETRY_WAITS_SEC: readonly number[] = [30, 60, 120, 300, 600, 1200, 2400, 3600];
export const GIVE_UP_AFTER_MS = 7 * 24 * 3600 * 1000;

/** the part of fetch the sender uses (Node's own fetch fits) */
export type EventsFetch = (url: string, init: { method: 'POST'; headers: Record<string, string>; body: string; redirect: 'manual'; signal: AbortSignal }) => Promise<{
  status: number;
  text(): Promise<string>;
}>;

export interface SenderOptions {
  fetch?: EventsFetch;
  /** longest wait for the collector's answer, body included (default 5 seconds) */
  timeoutMs?: number;
  /** how often the outbox is looked at (default 5 seconds) */
  intervalMs?: number;
  /** most events sent in one pass (default 200) */
  maxPerPass?: number;
  /** when a row taken by a sender that stopped is taken again (default 2 minutes) */
  staleMs?: number;
}

export interface PassResult { delivered: number; failed: number; waiting: number }

type Verdict = 'delivered' | 'failed' | 'later';

export function verdictFor(status: number): Verdict {
  if (status === 200 || status === 201) return 'delivered';
  if (status === 409 || status === 422 || status === 403) return 'failed';
  return 'later';
}

/** the wait before the next try, after `attempts` tries that ended in "try again later" */
export function retryWaitSec(attempts: number): number {
  return RETRY_WAITS_SEC[Math.min(Math.max(0, attempts), RETRY_WAITS_SEC.length - 1)]!;
}

const FIELD_NAME = /^[A-Za-z0-9_.[\]-]{1,64}$/;

/** The field names a 422 answer lists, for the row's note and the log. Only short plain names are kept, never
    a value or a sentence, so nothing from an event can come back into a log this way.
    The collector lists each problem as one line that starts with the field, for example
    {"error":"invalid_event","problems":["data.policy_key: does not match the schema (pattern)"]}: of a line in a list
    only the text before the first ":" is looked at, and it too is kept only when it is a short plain name. */
export function problemFields(text: string): string[] {
  let json: unknown;
  try { json = JSON.parse(text); } catch { return []; }
  const out = new Set<string>();
  const take = (v: unknown): void => { if (typeof v === 'string' && FIELD_NAME.test(v)) out.add(v); };
  const takeLine = (line: string): void => take(line.split(':', 1)[0]!.trim());
  const walk = (v: unknown, depth: number): void => {
    if (depth > 3 || out.size >= 12) return;
    if (Array.isArray(v)) { for (const x of v.slice(0, 50)) { if (typeof x === 'string') takeLine(x); else walk(x, depth + 1); } return; }
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    for (const k of ['field', 'path', 'name', 'param']) take(o[k]);
    for (const k of ['problems', 'errors', 'fields', 'details']) {
      const inner = o[k];
      if (inner && typeof inner === 'object' && !Array.isArray(inner)) for (const name of Object.keys(inner).slice(0, 50)) take(name);
      walk(inner, depth + 1);
    }
  };
  walk(json, 0);
  return [...out].slice(0, 12);
}

const NOTE: Record<number, string> = {
  401: 'the collector did not accept the credential (HD_EVENTS_KEY)',
  403: 'the collector refused this event for this credential or tenant',
  409: 'the collector already holds an event with this id and other content',
  422: 'the collector found the event malformed',
};

export class HdEventsSender {
  private o: Required<Omit<SenderOptions, 'fetch'>>;
  private fetchFn: EventsFetch;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private current: Promise<PassResult> | null = null;
  private stopped = true;
  /* a wake can come from inside a command's call chain, which may be inside a transaction; a pass runs in the
     context the sender was made in, so its queries never join that transaction */
  private readonly detached = AsyncLocalStorage.snapshot();

  constructor(
    private outbox: HdOutbox,
    private db: PlatformDb,
    private endpoint: string,
    private credential: CredentialFn,
    private log: Pick<ServerDeps['log'], 'info' | 'warn' | 'error'>,
    private now: () => Date,
    o: SenderOptions = {},
  ) {
    this.fetchFn = o.fetch ?? ((url, init) => fetch(url, init));
    this.o = { timeoutMs: o.timeoutMs ?? 5000, intervalMs: o.intervalMs ?? 5000, maxPerPass: o.maxPerPass ?? 200, staleMs: o.staleMs ?? 120_000 };
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.schedule(200);
  }

  /** stop taking events; resolves when the request in progress, if any, has ended */
  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.current) await this.current.catch(() => undefined);
  }

  /** look at the outbox soon (after a command stored an event) */
  wake(): void {
    if (this.stopped || !this.outbox.dirty) return;
    this.schedule(250);
  }

  private schedule(ms: number): void {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.runOnce().finally(() => this.schedule(this.o.intervalMs));
    }, ms);
    // the sender never keeps the process alive
    this.timer.unref?.();
  }

  /** One pass: send what is due, oldest first, until nothing is due, an event must wait, or the pass is full.
      Never throws. */
  runOnce(): Promise<PassResult> {
    if (this.current) return this.current;
    this.current = this.detached(() => this.pass()).finally(() => { this.current = null; });
    return this.current;
  }

  private async pass(): Promise<PassResult> {
    const result: PassResult = { delivered: 0, failed: 0, waiting: 0 };
    this.outbox.dirty = false;
    try {
      for (let i = 0; i < this.o.maxPerPass; i++) {
        const row = await this.outbox.claim(this.db, this.o.staleMs);
        if (!row) break;
        const v = await this.sendOne(row);
        if (v === 'delivered') result.delivered++;
        else if (v === 'failed') result.failed++;
        // the collector is not answering as it should: leave the rest for a later pass
        else { result.waiting++; break; }
      }
    } catch (err) {
      this.log.error({ why: String((err as Error)?.message ?? err).slice(0, 200) }, 'the outcome events outbox could not be read; it is looked at again shortly');
    }
    return result;
  }

  private async sendOne(row: OutboxRow): Promise<Verdict> {
    const what = { event: row.eventName, id: row.eventId };
    let status: number | null = null;
    let note = '';
    let fields: string[] = [];
    const abort = new AbortController();
    const limit = setTimeout(() => abort.abort(), this.o.timeoutMs);
    try {
      const res = await this.fetchFn(this.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + await this.credential() },
        body: row.body,
        redirect: 'manual',
        signal: abort.signal,
      });
      status = res.status;
      if (status === 422) fields = problemFields((await res.text()).slice(0, 16 * 1024));
    } catch (err) {
      // only the kind of failure is kept: an error text may quote the request
      if (status === null) note = abort.signal.aborted ? 'no answer within ' + Math.round(this.o.timeoutMs / 100) / 10 + ' seconds' : 'the collector could not be reached' + errorCode(err);
    } finally {
      clearTimeout(limit);
    }

    const v: Verdict = status === null ? 'later' : verdictFor(status);
    if (status !== null) note = (NOTE[status] ?? 'the collector answered ' + status) + (fields.length ? ': ' + fields.join(', ') : '');
    if (v === 'delivered') {
      await this.outbox.delivered(this.db, row.seq, status!);
      this.log.info({ ...what, code: status }, status === 200 ? 'outcome event was already delivered' : 'outcome event delivered');
      return v;
    }
    if (v === 'failed') {
      await this.outbox.failed(this.db, row.seq, status, note);
      this.log.error({ ...what, code: status, ...(fields.length ? { fields } : {}) }, 'outcome event refused; it is not sent again: ' + note);
      return v;
    }
    const now = this.now().getTime();
    if (now - row.createdAt.getTime() >= GIVE_UP_AFTER_MS) {
      await this.outbox.failed(this.db, row.seq, status, 'not delivered in 7 days; last: ' + note);
      this.log.error({ ...what, code: status }, 'outcome event given up after 7 days: ' + note);
      return 'failed';
    }
    const waitSec = retryWaitSec(row.attempts);
    await this.outbox.retryLater(this.db, row.seq, status, note, new Date(now + waitSec * 1000));
    this.log.warn({ ...what, code: status, attempt: row.attempts + 1, inSec: waitSec }, 'outcome event not delivered; it is tried again: ' + note);
    return 'later';
  }
}

/** ' (ECONNREFUSED)' when the failure carries a plain system code, else '' */
function errorCode(err: unknown): string {
  const code = (err as { cause?: { code?: unknown }; code?: unknown })?.cause?.code ?? (err as { code?: unknown })?.code;
  return typeof code === 'string' && /^[A-Z0-9_]{3,40}$/.test(code) ? ' (' + code + ')' : '';
}
