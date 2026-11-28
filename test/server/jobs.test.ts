import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { SYSTEM } from '../../src/core/kernel.js';
import type { Job } from '../../src/server/contracts.js';
import type { PlatformDb } from '../../src/server/db/index.js';
import { PgJobQueue } from '../../src/server/db/jobs.js';
import { engines } from './helpers.js';

const T0 = new Date('2026-11-20T04:30:00.000Z');
const later = (ms: number) => new Date(T0.getTime() + ms);
const call = (policyNo: string): Job => ({ kind: 'effect', effect: { type: 'start_call', policyNo, callId: 'C-' + policyNo, reason: 'queue' }, by: SYSTEM });
const msg = (policyNo: string): Job => ({ kind: 'effect', effect: { type: 'send_message', channel: 'sms', policyNo, template: 't', lang: 'en', vars: {}, reason: 'r' }, by: SYSTEM });

describe.each(engines)('job queue on $name', (engine) => {
  let db: PlatformDb;
  const dbs: PlatformDb[] = [];
  beforeEach(async () => { db = await engine.open(); dbs.push(db); });
  afterAll(async () => { for (const d of dbs) await d.close(); });

  it('gives each due job to one claimer only, also when they claim at the same time', async () => {
    const q = new PgJobQueue(db);
    for (let i = 0; i < 20; i++) await q.enqueue(call('P' + i), { runAt: T0 });
    const a = new PgJobQueue(db, { workerId: 'a' });
    const b = new PgJobQueue(db, { workerId: 'b' });
    const [x, y] = await Promise.all([a.claim(12, T0), b.claim(12, T0)]);
    const ids = [...x, ...y].map((j) => j.id);
    expect(ids.length).toBe(20);
    expect(new Set(ids).size).toBe(20);
    expect(await a.claim(5, T0)).toEqual([]);
  });

  it('does not hand out jobs before their time, and returns them in time order', async () => {
    const q = new PgJobQueue(db);
    await q.enqueue(call('late'), { runAt: later(60_000) });
    await q.enqueue(call('early'), { runAt: T0 });
    expect((await q.claim(10, T0)).map((j) => (j.job as { effect: { policyNo: string } }).effect.policyNo)).toEqual(['early']);
    const next = await q.claim(10, later(60_000));
    expect(next).toHaveLength(1);
    expect(next[0]!.runAt).toBe('2026-11-20T10:01:00.000+05:30');
  });

  it('ignores a second job with the same key while the first is pending, and accepts it once done', async () => {
    const q = new PgJobQueue(db);
    await q.enqueue(call('P1'), { runAt: T0, key: 'start_call:P1' });
    await q.enqueue(call('P1'), { runAt: T0, key: 'start_call:P1' });
    expect(await q.pendingCount()).toBe(1);
    const [j] = await q.claim(5, T0);
    await q.enqueue(call('P1'), { runAt: T0, key: 'start_call:P1' });
    expect(await q.pendingCount()).toBe(0); // still running: the key is taken
    await q.done(j!.id);
    await q.enqueue(call('P1'), { runAt: T0, key: 'start_call:P1' });
    expect(await q.pendingCount()).toBe(1);
  });

  it('retries later with the attempt counted, and keeps failed jobs for inspection without phone numbers', async () => {
    const q = new PgJobQueue(db);
    await q.enqueue(msg('P1'), { runAt: T0 });
    const [j] = await q.claim(1, T0);
    expect(j!.attempts).toBe(0);
    await q.retry(j!.id, 'provider said: invalid number +919876543210', later(30_000));
    expect(await q.claim(1, later(10_000))).toEqual([]);
    const [again] = await q.claim(1, later(30_000));
    expect(again!.id).toBe(j!.id);
    expect(again!.attempts).toBe(1);
    await q.fail(again!.id, 'gave up after 98765 43210 was refused');
    expect(await q.pendingCount()).toBe(0);
    const { rows } = await db.query<{ status: string; attempts: number; last_error: string }>('SELECT status, attempts, last_error FROM jobs WHERE id = $1', [j!.id]);
    expect(rows[0]).toMatchObject({ status: 'failed', attempts: 2 });
    expect(rows[0]!.last_error).not.toMatch(/9876543210|98765 43210/);
    expect(rows[0]!.last_error).toContain('98XXX XX210');
  });

  it('takes a job again when its worker stopped without reporting', async () => {
    const q = new PgJobQueue(db, { lockTimeoutMs: 60_000, workerId: 'gone' });
    await q.enqueue(call('P1'), { runAt: T0 });
    const [j] = await q.claim(1, T0);
    const other = new PgJobQueue(db, { lockTimeoutMs: 60_000, workerId: 'other' });
    expect(await other.claim(1, later(30_000))).toEqual([]);
    const [taken] = await other.claim(1, later(61_000));
    expect(taken!.id).toBe(j!.id);
    expect(taken!.attempts).toBe(1);
  });

  it('cancels pending jobs of chosen types for one policy only', async () => {
    const q = new PgJobQueue(db);
    await q.enqueue(call('P1'), { runAt: T0 });
    await q.enqueue(msg('P1'), { runAt: T0 });
    await q.enqueue(call('P2'), { runAt: T0 });
    await q.enqueue({ kind: 'tick', name: 'plan' }, { runAt: T0 });
    expect(await q.cancelForPolicy('P1', ['start_call', 'send_message'])).toBe(2);
    expect(await q.cancelForPolicy('P1', [])).toBe(0);
    const left = await q.claim(10, T0);
    expect(left.map((j) => j.job.kind === 'effect' ? (j.job.effect as { policyNo?: string }).policyNo : j.job.kind === 'tick' ? j.job.name : j.job.kind).sort()).toEqual(['P2', 'plan']);
  });
});
