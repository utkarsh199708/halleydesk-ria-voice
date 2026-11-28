/* The outbox and the scheduler's queue on PostgreSQL.

   claim() takes due jobs with FOR UPDATE SKIP LOCKED inside one UPDATE, so several
   workers (or several server processes) never take the same job. A job whose worker
   stopped without reporting is taken again once its lock is older than lockTimeoutMs;
   that counts as an attempt. */
import { randomUUID } from 'node:crypto';
import type { Effect } from '../../core/kernel.js';
import type { Db, Job, JobQueue, QueuedJob } from '../contracts.js';
import { maskPhoneNumbers } from '../vault.js';
import { asDate } from './index.js';
import { istIso } from './time.js';

export interface JobQueueOptions {
  lockTimeoutMs?: number;
  workerId?: string;
}

const MAX_ERROR = 2000;
/** errors come from providers and may quote what was sent: never keep a phone number */
const cleanError = (s: string) => maskPhoneNumbers(String(s)).slice(0, MAX_ERROR);

function policyOf(job: Job): string | null {
  if (job.kind === 'report') return job.report.policyNo || null;
  if (job.kind !== 'effect') return null;
  const e = job.effect as Effect & { policyNo?: string };
  return typeof e.policyNo === 'string' ? e.policyNo : null;
}

export class PgJobQueue implements JobQueue {
  private lockTimeoutMs: number;
  readonly workerId: string;
  constructor(private db: Db, opts: JobQueueOptions = {}) {
    this.lockTimeoutMs = opts.lockTimeoutMs ?? 5 * 60_000;
    this.workerId = opts.workerId ?? 'worker-' + randomUUID().slice(0, 8);
  }

  async enqueue(job: Job, opts: { runAt?: Date; key?: string } = {}): Promise<void> {
    const runAt = (opts.runAt ?? new Date()).toISOString();
    // ON CONFLICT DO NOTHING without a target also covers the partial unique index on idem_key
    await this.db.query(
      `INSERT INTO jobs (kind, payload, effect_type, policy_no, run_at, idem_key)
       VALUES ($1, $2::jsonb, $3, $4, $5::timestamptz, $6) ON CONFLICT DO NOTHING`,
      [job.kind, JSON.stringify(job), job.kind === 'effect' ? job.effect.type : null, policyOf(job), runAt, opts.key ?? null],
    );
  }

  async claim(limit: number, now: Date): Promise<QueuedJob[]> {
    if (!Number.isInteger(limit) || limit < 1) return [];
    const stale = new Date(now.getTime() - this.lockTimeoutMs).toISOString();
    const { rows } = await this.db.query<{ id: string; payload: Job; attempts: number; run_at: unknown }>(
      `UPDATE jobs SET
         status = 'running', locked_at = $1::timestamptz, locked_by = $2, updated_at = now(),
         attempts = attempts + CASE WHEN status = 'running' THEN 1 ELSE 0 END,
         last_error = CASE WHEN status = 'running' THEN 'the worker stopped before finishing; taken again' ELSE last_error END
       WHERE id IN (
         SELECT id FROM jobs
         WHERE (status = 'pending' AND run_at <= $1::timestamptz)
            OR (status = 'running' AND locked_at < $3::timestamptz)
         ORDER BY run_at, id
         LIMIT $4
         FOR UPDATE SKIP LOCKED)
       RETURNING id::text AS id, payload, attempts, run_at`,
      [now.toISOString(), this.workerId, stale, limit],
    );
    return rows
      .map((r) => ({ id: r.id, job: r.payload, attempts: Number(r.attempts), runAt: istIso(asDate(r.run_at)!) }))
      .sort((a, b) => a.runAt.localeCompare(b.runAt) || Number(a.id) - Number(b.id));
  }

  async done(id: string): Promise<void> {
    await this.db.query(`UPDATE jobs SET status = 'done', locked_at = NULL, locked_by = NULL, updated_at = now() WHERE id = $1::bigint`, [id]);
  }

  async retry(id: string, error: string, runAt: Date): Promise<void> {
    await this.db.query(
      `UPDATE jobs SET status = 'pending', attempts = attempts + 1, last_error = $2, run_at = $3::timestamptz,
         locked_at = NULL, locked_by = NULL, updated_at = now() WHERE id = $1::bigint`,
      [id, cleanError(error), runAt.toISOString()]);
  }

  async fail(id: string, error: string): Promise<void> {
    await this.db.query(
      `UPDATE jobs SET status = 'failed', attempts = attempts + 1, last_error = $2, locked_at = NULL, locked_by = NULL, updated_at = now()
       WHERE id = $1::bigint`, [id, cleanError(error)]);
  }

  async cancelForPolicy(policyNo: string, types: Effect['type'][]): Promise<number> {
    if (!types.length) return 0;
    const { rows } = await this.db.query<{ id: string }>(
      `UPDATE jobs SET status = 'cancelled', updated_at = now()
       WHERE status = 'pending' AND kind = 'effect' AND policy_no = $1 AND effect_type = ANY($2::text[])
       RETURNING id::text AS id`, [policyNo, types]);
    return rows.length;
  }

  async pendingCount(): Promise<number> {
    const { rows } = await this.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM jobs WHERE status = 'pending'`);
    return Number(rows[0]?.n ?? 0);
  }
}
