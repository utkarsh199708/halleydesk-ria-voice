/* Records the operations part keeps for itself in the document store, and two small database
   helpers: a lock per key for the length of one transaction, and "write once" markers.

   The markers are what makes the loop safe to run twice and from two server processes: a
   call is dialled only by the worker that wrote its dial marker first, an inbound webhook
   is applied only once, and a payment link is made only once. */
import type { Channel } from '../../core/types.js';
import type { LangCode } from '../../core/kernel.js';
import type { Db } from '../contracts.js';
import type { PlatformDb } from '../db/index.js';

/** what happened to one outgoing message (one send_message job) */
export interface MessageDelivery {
  /** the job id: one record per message the core asked for */
  id: string;
  policyNo: string;
  channel: Channel;
  template: string;
  lang: LangCode;
  provider: string;
  /** the provider's message id once it accepted the message */
  providerId: string | null;
  status: 'sending' | 'retrying' | 'sent' | 'delivered' | 'read' | 'failed' | 'skipped';
  /** why it was skipped or failed, in plain words, numbers masked */
  reason: string | null;
  /** masked number, or '' when none was stored */
  to: string;
  at: string;
  updatedAt: string;
  history: { status: MessageDelivery['status']; at: string; note?: string }[];
}

/** the public address of a payment link, as the payment provider made it */
export interface PaymentLinkAddress {
  /** the core's link id, e.g. PL-000012 */
  id: string;
  policyNo: string;
  url: string;
  provider: string;
  providerRef: string | null;
  at: string;
}

/** written just before a call is dialled; a second worker that finds it does not dial */
export interface DialMarker { id: string; policyNo: string; jobId: string; at: string }

/** an inbound webhook event already applied */
export interface InboundMarker { id: string; at: string }

declare module '../../core/kernel.js' {
  interface DocKinds {
    messageDelivery: MessageDelivery;
    paymentLinkAddress: PaymentLinkAddress;
    opsDial: DialMarker;
    opsInbound: InboundMarker;
  }
}

declare module '../../core/types.js' {
  interface CallRecord {
    /** set when the retention rule removed the transcript */
    transcriptRemovedAt?: string;
  }
}

/** Run fn inside one transaction holding a lock on `key`. Commands run through the runner inside
    fn join this transaction (the platform's transactions follow the async call chain), so two
    workers doing the same thing for the same policy run one after the other. */
export async function withLock<T>(db: PlatformDb, key: string, fn: () => Promise<T>): Promise<T> {
  return db.tx(async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [key]);
    return fn();
  });
}

/** insert a record only if none exists under (kind, id); true when this call wrote it */
export async function claimMarker(db: Db, kind: 'opsDial' | 'opsInbound', id: string, data: object): Promise<boolean> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO docs (kind, id, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (kind, id) DO NOTHING RETURNING id`,
    [kind, id, JSON.stringify(data)]);
  return rows.length === 1;
}

export async function dropMarker(db: Db, kind: 'opsDial' | 'opsInbound', id: string): Promise<void> {
  await db.query('DELETE FROM docs WHERE kind = $1 AND id = $2', [kind, id]);
}

/** jobs not yet finished that name this call (a start_call or a report still to apply) */
export async function openJobsForCall(db: Db, callId: string): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM jobs WHERE status IN ('pending', 'running')
       AND ((kind = 'effect' AND (payload -> 'effect' ->> 'callId') = $1) OR (kind = 'report' AND (payload -> 'report' ->> 'callId') = $1))`, [callId]);
  return Number(rows[0]?.n ?? 0);
}

/** start_call jobs cancelled before they ran (do not call, or the planned calls were cancelled) */
export async function cancelledStart(db: Db, callId: string): Promise<boolean> {
  const { rows } = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM jobs WHERE status = 'cancelled' AND effect_type = 'start_call'
       AND (payload -> 'effect' ->> 'callId') = $1`, [callId]);
  return Number(rows[0]?.n ?? 0) > 0;
}

export async function waitingStartJobs(db: Db): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM jobs WHERE status IN ('pending', 'running') AND effect_type = 'start_call'`);
  return Number(rows[0]?.n ?? 0);
}

/** Put a job back without counting an attempt: used when every line is busy, which is not a
    failure of the job. */
export async function postpone(db: Db, id: string, runAt: Date, note: string): Promise<void> {
  await db.query(
    `UPDATE jobs SET status = 'pending', run_at = $2::timestamptz, last_error = $3, locked_at = NULL, locked_by = NULL, updated_at = now()
     WHERE id = $1::bigint`, [id, runAt.toISOString(), note.slice(0, 500)]);
}
