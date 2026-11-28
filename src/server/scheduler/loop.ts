/* The scheduler: one loop that carries out the jobs that are due.

   Every `intervalMs` (default 15 seconds), and soon after any command changed something, it
   claims due jobs from the queue (several processes may run it: a job is claimed by one of
   them only) and carries them out one after another. Every `handoverEveryMs` (default 5
   seconds) it also expires handovers nobody accepted. The plan and retention ticks are jobs
   it enqueues for itself, with a key, so only one of each is ever waiting. */
import type { QueuedJob } from '../contracts.js';
import { SYSTEM, type Effect } from '../../core/kernel.js';
import type { OpsContext } from './context.js';
import { putDelivery, runEffect, type Handled } from './effects.js';
import { postpone } from './records.js';
import { hangUpBlocked, spreadNewRequests } from './guards.js';
import { errorLine, verdict, whatToDo } from './retry.js';
import { checkScripts, closeStaleStarts, expireHandovers, languageStatus, plan, retention, syncTeam, TICK_EVERY_MS, type LanguageStatus } from './ticks.js';
import { PgStore } from '../db/store.js';
import { MESSAGE_NAMES } from '../../core/langs/index.js';
import { isMessageKey } from '../providers/messaging/templates.js';

export interface LoopOptions {
  intervalMs?: number;
  handoverEveryMs?: number;
  /** jobs claimed at a time */
  batch?: number;
  planEveryMs?: number;
  retentionEveryMs?: number;
  scriptsEveryMs?: number;
  /** first retention run after start */
  retentionFirstMs?: number;
}

export interface LoopState {
  running: boolean;
  lastPassAt: Date | null;
  lastError: string | null;
  dbOk: boolean | null;
  waiting: number | null;
  languages: LanguageStatus | null;
  /** why all calling is paused, as the last plan tick found it; null when calling is on */
  callingPaused: string | null;
}

type TickName = 'plan' | 'handover_expiry' | 'retention';

export class Scheduler {
  private o: Required<LoopOptions>;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private current: Promise<void> | null = null;
  private stopped = true;
  private lastClaim = 0;
  private woken = false;
  private lastScripts = -Infinity;
  private unsubscribe: (() => void) | null = null;
  readonly state: LoopState = { running: false, lastPassAt: null, lastError: null, dbOk: null, waiting: null, languages: null, callingPaused: null };

  constructor(private ctx: OpsContext, o: LoopOptions = {}) {
    this.o = {
      intervalMs: o.intervalMs ?? 15_000,
      handoverEveryMs: o.handoverEveryMs ?? 5_000,
      batch: o.batch ?? 20,
      planEveryMs: o.planEveryMs ?? TICK_EVERY_MS.plan,
      retentionEveryMs: o.retentionEveryMs ?? TICK_EVERY_MS.retention,
      scriptsEveryMs: o.scriptsEveryMs ?? 5 * 60_000,
      retentionFirstMs: o.retentionFirstMs ?? 10 * 60_000,
    };
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.state.running = true;
    // a person's command (a call started from the screen) is carried out at once, not at the next interval
    this.unsubscribe = this.ctx.bus.subscribe((e) => { if (e.type === 'changed') this.wake(); });
    this.woken = true;
    this.schedule(50);
  }

  /** stop taking work; resolves when the pass in progress has finished */
  async stop(): Promise<void> {
    this.stopped = true;
    this.state.running = false;
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.current) await this.current.catch(() => undefined);
  }

  wake(): void {
    if (this.stopped) return;
    this.woken = true;
    this.schedule(200);
  }

  private schedule(ms: number): void {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; void this.pass(); }, ms);
    this.timer.unref?.();
  }

  private async pass(): Promise<void> {
    if (this.current) { this.woken = true; return; }
    this.current = this.passInner().finally(() => { this.current = null; });
    await this.current;
    this.schedule(this.woken ? 200 : this.o.handoverEveryMs);
  }

  private async passInner(): Promise<void> {
    const t = this.ctx.now().getTime();
    const claim = this.woken || t - this.lastClaim >= this.o.intervalMs;
    try {
      await expireHandovers(this.ctx);
      if (claim) {
        this.woken = false;
        this.lastClaim = t;
        await this.runDue(false);
      }
      this.state.dbOk = true;
      this.state.lastError = null;
    } catch (err) {
      this.state.dbOk = false;
      this.state.lastError = errorLine(err);
      this.ctx.log.error({ err: errorLine(err) }, 'the scheduler pass failed; it runs again shortly');
    }
    this.state.lastPassAt = this.ctx.now();
  }

  /** one full pass, for tests and tools: handovers, then every job that is due, until none is left */
  async runOnce(): Promise<number> {
    await expireHandovers(this.ctx);
    const n = await this.runDue(true);
    this.state.lastPassAt = this.ctx.now();
    return n;
  }

  private async ensureTicks(): Promise<void> {
    const now = this.ctx.now().getTime();
    await this.ctx.jobs.enqueue({ kind: 'tick', name: 'plan' }, { runAt: new Date(now), key: 'tick:plan' });
    await this.ctx.jobs.enqueue({ kind: 'tick', name: 'retention' }, { runAt: new Date(now + this.o.retentionFirstMs), key: 'tick:retention' });
  }

  private async runDue(force: boolean): Promise<number> {
    await this.ensureTicks();
    let done = 0;
    // jobs a pass creates (the report's messages, the next step) are taken in the same pass
    for (let round = 0; round < 10; round++) {
      if (this.stopped && !force) break;
      const claimed = await this.ctx.jobs.claim(this.o.batch, this.ctx.now());
      if (!claimed.length) break;
      for (const q of claimed) { await this.runJob(q); done++; }
    }
    this.state.waiting = await this.ctx.jobs.pendingCount();
    return done;
  }

  private async runJob(q: QueuedJob): Promise<void> {
    if (q.job.kind === 'tick') { await this.runTick(q, q.job.name); return; }
    let r: Handled;
    try {
      r = await runEffect(this.ctx, q);
    } catch (err) {
      await this.failed(q, err);
      return;
    }
    if (r && 'postponeUntil' in r) await postpone(this.ctx.db, q.id, r.postponeUntil, r.note);
    else await this.ctx.jobs.done(q.id);
  }

  private async runTick(q: QueuedJob, name: TickName): Promise<void> {
    const now = this.ctx.now().getTime();
    try {
      if (name === 'plan') {
        await syncTeam(this.ctx);
        if (now - this.lastScripts >= this.o.scriptsEveryMs) {
          this.lastScripts = now;
          await checkScripts(this.ctx);
          this.state.languages = await languageStatus(this.ctx);
        }
        await closeStaleStarts(this.ctx);
        // backstops for the checks the server makes after each change (guards.ts)
        await hangUpBlocked(this.ctx);
        await spreadNewRequests(this.ctx);
        this.state.callingPaused = (await plan(this.ctx)).paused ?? null;
      } else if (name === 'retention') {
        await retention(this.ctx);
      } else {
        await expireHandovers(this.ctx);
      }
    } catch (err) {
      this.ctx.log.error({ tick: name, err: errorLine(err) }, 'a scheduled check failed; it runs again in a minute');
      await postpone(this.ctx.db, q.id, new Date(now + 60_000), errorLine(err));
      return;
    }
    await this.ctx.jobs.done(q.id);
    if (name === 'handover_expiry') return;
    const every = name === 'plan' ? this.o.planEveryMs : this.o.retentionEveryMs;
    await this.ctx.jobs.enqueue({ kind: 'tick', name }, { runAt: new Date(now + every), key: 'tick:' + name });
  }

  private async failed(q: QueuedJob, err: unknown): Promise<void> {
    const job = q.job;
    const what = job.kind === 'effect' ? job.effect.type : job.kind;
    const policyNo = job.kind === 'effect' ? (job.effect as { policyNo?: string }).policyNo : job.kind === 'report' ? job.report.policyNo : undefined;
    const line = errorLine(err);
    const v = verdict(err, q.attempts);
    if (v.retry) {
      await this.ctx.jobs.retry(q.id, line, new Date(this.ctx.now().getTime() + v.delaySec * 1000));
      this.ctx.log.warn({ job: q.id, effect: what, policyNo, attempt: q.attempts + 1, inSec: v.delaySec }, 'a job failed and will be tried again: ' + line);
      return;
    }
    await this.ctx.jobs.fail(q.id, line);
    this.ctx.log.error({ job: q.id, effect: what, policyNo }, 'a job was given up: ' + line);
    const said = /[.!?]$/.test(line) ? line : line + '.';
    try {
      if (job.kind === 'effect') await this.giveUp(q, job.effect, said, whatToDo(v));
      else if (job.kind === 'report') await this.giveUpReport(q, job.report.callId, job.report.policyNo, said);
    } catch (err2) {
      this.ctx.log.error({ job: q.id, err: errorLine(err2) }, 'the Activity entry for a job that was given up could not be written');
    }
  }

  private async nameOf(policyNo: string | undefined): Promise<string> {
    return policyNo ? (await this.ctx.runner.read((s) => s.get('policy', policyNo)))?.name ?? policyNo : '';
  }

  private async giveUpReport(q: QueuedJob, callId: string, policyNo: string, line: string): Promise<void> {
    const name = await this.nameOf(policyNo);
    await this.ctx.ops.record(SYSTEM, 'call', 'The result of call ' + callId + ' to ' + name + ' could not be recorded: ' + line + ' The report is kept with job ' + q.id + ' for the administrator to check.', policyNo);
  }

  /** an Activity entry a person can act on, and the records that must not stay open */
  private async giveUp(q: QueuedJob, e: Effect, line: string, todo: string): Promise<void> {
    const policyNo = (e as { policyNo?: string }).policyNo;
    const name = await this.nameOf(policyNo);
    const say = (action: string, text: string) => this.ctx.ops.record(SYSTEM, action, text, policyNo);
    switch (e.type) {
      case 'start_call':
        await this.ctx.ops.run('ops.closeStart', { callId: e.callId, reason: ('it could not be started: ' + line + ' ' + todo).slice(0, 400) }, SYSTEM);
        return;
      case 'send_message': {
        const store = new PgStore(this.ctx.db);
        const d = await store.get('messageDelivery', q.id);
        if (d) await putDelivery(this.ctx, d, 'failed', line);
        const title = isMessageKey(e.template) ? MESSAGE_NAMES[e.template] : e.template;
        await say('message', 'The ' + (e.channel === 'sms' ? 'SMS' : 'WhatsApp') + ' message "' + title + '" to ' + name + ' could not be sent: ' + line + ' ' + todo + ' Send it by hand if it is still needed.');
        return;
      }
      case 'create_payment_link':
        await say('link', 'Payment link ' + e.linkId + ' for ' + name + ' could not be made: ' + line + ' ' + todo + ' Share a payment link with the customer by hand.');
        return;
      case 'schedule_call':
        await say('call', 'The planned call to ' + name + ' could not be carried out: ' + line + ' ' + todo);
        return;
      default:
        return;
    }
  }
}
