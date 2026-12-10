/* The outbox of outcome events (table hd_events_outbox, migration 010).

   record() is called inside the transaction that saves the business change, so an event
   exists exactly when its fact was saved. It can never fail that change: a fact that cannot
   be made into a valid event is logged and skipped, and the insert runs behind a savepoint.
   The same fact stated twice has the same event id and is stored once.

   The rest is what the sender needs: take the next row that is due, and mark it delivered,
   waiting for another try, or failed. Rows are kept after delivery and after giving up. */
import type { OutcomeFact } from '../../core/types.outcomes.js';
import type { Db, ServerDeps } from '../contracts.js';
import { asDate, type PlatformDb } from '../db/index.js';
import { buildEvent, MAX_EVENT_BYTES, type OutcomeEvent } from './contract.js';
import type { HdEventsSettings } from './settings.js';

export interface OutboxRow {
  seq: string;
  eventId: string;
  eventName: string;
  /** the JSON to send, exactly as stored */
  body: string;
  /** tries so far that ended in "try again later" */
  attempts: number;
  createdAt: Date;
}

export type OutboxStatus = 'pending' | 'sending' | 'delivered' | 'failed';
export type OutboxCounts = Record<OutboxStatus, number>;

/** what the command runner needs: store the facts a command stated, inside its transaction */
export interface OutcomeSink {
  record(db: Db, facts: readonly OutcomeFact[]): Promise<number>;
}

const INSERT_BATCH = 200;
const MAX_NOTE = 300;

export class HdOutbox implements OutcomeSink {
  /** true once this process stored a row the sender has not looked for yet */
  dirty = false;

  constructor(
    private settings: Pick<HdEventsSettings, 'tenant' | 'hashSecret'>,
    private log: Pick<ServerDeps['log'], 'error'>,
    private now: () => Date,
  ) {}

  /** Build and store the events for these facts. Returns how many rows were written. Never throws. */
  async record(db: Db, facts: readonly OutcomeFact[]): Promise<number> {
    const rows: { event: OutcomeEvent; body: string }[] = [];
    const seen = new Set<string>();
    for (const fact of facts) {
      try {
        const event = buildEvent(fact, this.settings);
        const body = JSON.stringify(event);
        if (Buffer.byteLength(body, 'utf8') > MAX_EVENT_BYTES) throw new Error('the event is larger than 16 KB');
        if (seen.has(event.event_id)) continue;
        seen.add(event.event_id);
        rows.push({ event, body });
      } catch (err) {
        // the message names a field, never a value
        this.log.error({ event: fact.event, why: (err as Error).message }, 'an outcome event could not be built and was not stored');
      }
    }
    if (!rows.length) return 0;
    const at = this.now().toISOString();
    const inTx = typeof (db as PlatformDb).inTransaction === 'function' && (db as PlatformDb).inTransaction();
    let written = 0;
    try {
      // a failed insert must not undo the business change it rides with
      if (inTx) await db.query('SAVEPOINT hd_events_outbox_write');
      for (let i = 0; i < rows.length; i += INSERT_BATCH) {
        const batch = rows.slice(i, i + INSERT_BATCH);
        const params: unknown[] = [at];
        const values = batch.map((r) => {
          params.push(r.event.event_id, r.event.event_name, r.body);
          const n = params.length;
          return `($${n - 2}::uuid, $${n - 1}, $${n}, $1::timestamptz, $1::timestamptz)`;
        });
        const { rows: done } = await db.query<{ seq: string }>(
          `INSERT INTO hd_events_outbox (event_id, event_name, body, next_try_at, created_at) VALUES ${values.join(', ')}
           ON CONFLICT (event_id) DO NOTHING RETURNING seq::text AS seq`, params);
        written += done.length;
      }
      if (inTx) await db.query('RELEASE SAVEPOINT hd_events_outbox_write');
    } catch (err) {
      written = 0;
      this.log.error({ events: rows.length, why: String((err as Error).message).slice(0, 200) }, 'outcome events could not be stored; the change they belong to is saved without them');
      if (inTx) {
        try { await db.query('ROLLBACK TO SAVEPOINT hd_events_outbox_write'); } catch { /* the transaction itself is failing; its owner reports that */ }
      }
    }
    if (written) this.dirty = true;
    return written;
  }

  /** Take the oldest row that is due, so that no other sender takes it too. A row whose sender stopped without
      reporting is taken again once its lock is older than staleMs. */
  async claim(db: Db, staleMs: number): Promise<OutboxRow | undefined> {
    const now = this.now();
    const { rows } = await db.query<{ seq: string; event_id: string; event_name: string; body: string; attempts: number; created_at: unknown }>(
      `UPDATE hd_events_outbox SET status = 'sending', locked_at = $1::timestamptz
       WHERE seq = (
         SELECT seq FROM hd_events_outbox
         WHERE (status = 'pending' AND next_try_at <= $1::timestamptz)
            OR (status = 'sending' AND locked_at < $2::timestamptz)
         ORDER BY seq LIMIT 1 FOR UPDATE SKIP LOCKED)
       RETURNING seq::text AS seq, event_id::text AS event_id, event_name, body, attempts, created_at`,
      [now.toISOString(), new Date(now.getTime() - staleMs).toISOString()]);
    const r = rows[0];
    return r ? { seq: r.seq, eventId: r.event_id, eventName: r.event_name, body: r.body, attempts: Number(r.attempts), createdAt: asDate(r.created_at) ?? now } : undefined;
  }

  async delivered(db: Db, seq: string, code: number): Promise<void> {
    await db.query(
      `UPDATE hd_events_outbox SET status = 'delivered', delivered_at = $2::timestamptz, last_code = $3, last_error = NULL, locked_at = NULL
       WHERE seq = $1::bigint`, [seq, this.now().toISOString(), code]);
  }

  async retryLater(db: Db, seq: string, code: number | null, note: string, nextTryAt: Date): Promise<void> {
    await db.query(
      `UPDATE hd_events_outbox SET status = 'pending', attempts = attempts + 1, next_try_at = $2::timestamptz, last_code = $3, last_error = $4, locked_at = NULL
       WHERE seq = $1::bigint`, [seq, nextTryAt.toISOString(), code, note.slice(0, MAX_NOTE)]);
  }

  /** give up; the row is kept for a person to look at */
  async failed(db: Db, seq: string, code: number | null, note: string): Promise<void> {
    await db.query(
      `UPDATE hd_events_outbox SET status = 'failed', last_code = $2, last_error = $3, locked_at = NULL WHERE seq = $1::bigint`,
      [seq, code, note.slice(0, MAX_NOTE)]);
  }

  async counts(db: Db): Promise<OutboxCounts> {
    const out: OutboxCounts = { pending: 0, sending: 0, delivered: 0, failed: 0 };
    const { rows } = await db.query<{ status: OutboxStatus; n: number }>('SELECT status, count(*)::int AS n FROM hd_events_outbox GROUP BY status');
    for (const r of rows) out[r.status] = Number(r.n);
    return out;
  }
}
