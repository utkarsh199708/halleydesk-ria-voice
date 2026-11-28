/* The rules of the queue: the line limit, never twice, retries and giving up, reports never
   lost, handovers that expire, and a stop that waits for calls in progress. */
import { afterEach, describe, expect, it } from 'vitest';
import { SYSTEM } from '../../src/core/kernel.js';
import { NotConfiguredError } from '../../src/voice/contracts.js';
import { ProviderError } from '../../src/server/providers/http.js';
import { RETRY_DELAYS_SEC } from '../../src/server/scheduler/retry.js';
import type { PlatformRunner } from '../../src/server/runner.js';
import { DESK, FakeClock, FIXED_NOW, HoldingVoice, importList, jobRows, world, type World } from './helpers.js';

const open: World[] = [];
afterEach(async () => { while (open.length) await open.pop()!.close(); });
async function make(...a: Parameters<typeof world>): Promise<World> { const w = await world(...a); open.push(w); return w; }

function holding(): { voice: HoldingVoice; clock: FakeClock } {
  const clock = new FakeClock(FIXED_NOW.getTime());
  return { voice: new HoldingVoice(clock), clock };
}

describe('calls at once', () => {
  it('starts no more calls than voice.maxConcurrentCalls; the next waits without using up an attempt', async () => {
    const { voice } = holding();
    const w = await make({ overrides: { voice: { runtime: voice } } });
    await importList(w, [
      { no: 'HD-C-0001', name: 'One A', phone: '9876500001', expiresInDays: 5 },
      { no: 'HD-C-0002', name: 'Two B', phone: '9876500002', expiresInDays: 5 },
    ]);
    await w.runner.run('calls.start', { policyNo: 'HD-C-0001' }, DESK);
    await w.runner.run('calls.start', { policyNo: 'HD-C-0002' }, DESK);
    await w.ops.scheduler.runOnce();
    expect(voice.started.map((r) => r.policyNo)).toEqual(['HD-C-0001']);
    const waiting = (await jobRows(w.db)).find((j) => j.effect_type === 'start_call' && j.policy_no === 'HD-C-0002')!;
    expect([waiting.status, waiting.attempts]).toEqual(['pending', 0]);
    expect(waiting.last_error).toMatch(/lines are busy/);

    await voice.finish(voice.started[0]!.callId);
    w.clock.advance(25_000);
    await w.ops.scheduler.runOnce();
    expect(voice.started.map((r) => r.policyNo)).toEqual(['HD-C-0001', 'HD-C-0002']);
  });
});

describe('the plan tick', () => {
  it('starts only as many planned calls as there are free lines, soonest expiry first, and the rest later', async () => {
    const { voice } = holding();
    const w = await make({ overrides: { voice: { runtime: voice } } });
    await importList(w, [
      { no: 'HD-Q-0001', name: 'Later One', phone: '9876500101', expiresInDays: 6 },
      { no: 'HD-Q-0002', name: 'Soon One', phone: '9876500102', expiresInDays: 3 },
      { no: 'HD-Q-0003', name: 'Mid One', phone: '9876500103', expiresInDays: 5 },
    ]);
    await w.ops.scheduler.runOnce();
    expect(voice.started.map((r) => r.policyNo)).toEqual(['HD-Q-0002']);
    expect(await w.store.list('callStart')).toHaveLength(1);
    await voice.finish(voice.started[0]!.callId);
    w.clock.advance(61_000);
    await w.ops.scheduler.runOnce();
    expect(voice.started.map((r) => r.policyNo)).toEqual(['HD-Q-0002', 'HD-Q-0003']);
  });
});

describe('a start_call job', () => {
  it('is never carried out twice: not when its lock times out, not when two servers run the loop', async () => {
    const { voice } = holding();
    const w = await make({ overrides: { voice: { runtime: voice } }, config: { voice: { mode: 'simulated', maxConcurrentCalls: 3, ttsModel: 'bulbul:v3', ttsSpeaker: 'ishita', ttsPace: 1, recordCalls: false } } });
    await importList(w, [{ no: 'HD-D-0001', name: 'Dup One', phone: '9876500011', expiresInDays: 5 }]);
    await w.runner.run('calls.start', { policyNo: 'HD-D-0001' }, DESK);
    await w.ops.scheduler.runOnce();
    expect(voice.started).toHaveLength(1);
    // as if the worker had stopped after dialling and before marking the job done
    await w.db.query(`UPDATE jobs SET status = 'running', locked_at = $1::timestamptz WHERE effect_type = 'start_call'`, [new Date(w.clock.t - 10 * 60_000).toISOString()]);
    await w.ops.scheduler.runOnce();
    expect(voice.started).toHaveLength(1);
    expect(w.logs.some((l) => l.msg === 'this call was dialled once already; it is not dialled again')).toBe(true);

    // a second server process on the same database
    const second = holding();
    const w2 = await make({ db: w.db, runner: w.runner, overrides: { voice: { runtime: second.voice } }, config: { voice: { mode: 'simulated', maxConcurrentCalls: 3, ttsModel: 'bulbul:v3', ttsSpeaker: 'ishita', ttsPace: 1, recordCalls: false } } });
    await importList(w, [{ no: 'HD-D-0002', name: 'Dup Two', phone: '9876500012', expiresInDays: 5 }]);
    await w.runner.run('calls.start', { policyNo: 'HD-D-0002' }, DESK);
    await Promise.all([w.ops.scheduler.runOnce(), w2.ops.scheduler.runOnce()]);
    const dialled = [...voice.started, ...second.voice.started].filter((r) => r.policyNo === 'HD-D-0002');
    expect(dialled).toHaveLength(1);
  });
});

describe('a provider that fails', () => {
  async function queuedMessage(w: World): Promise<void> {
    await importList(w, [{ no: 'HD-F-0001', name: 'Fail Case', phone: '9876500021', expiresInDays: 25 }]);
    await w.jobs.enqueue({ kind: 'effect', effect: { type: 'send_message', channel: 'whatsapp', policyNo: 'HD-F-0001', template: 'missed', lang: 'en', vars: { customer_name: 'Fail Case', broker_name: 'SSG', expiry_date: '25 November' }, reason: 'test' }, by: SYSTEM }, { runAt: w.clock.now() });
  }

  it('is tried again with growing delays, then given up with an Activity entry a person can act on', async () => {
    const w = await make();
    await queuedMessage(w);
    w.wa.fail = new ProviderError('WhatsApp', 'the service is busy (status 503)', true, 503);
    await w.ops.scheduler.runOnce();
    for (const d of RETRY_DELAYS_SEC) {
      const j = (await jobRows(w.db)).find((x) => x.effect_type === 'send_message')!;
      expect(j.status).toBe('pending');
      w.clock.advance(d * 1000 - 1000);
      await w.ops.scheduler.runOnce();
      expect(w.wa.attempts).toBe(RETRY_DELAYS_SEC.indexOf(d) + 1);
      w.clock.advance(1000);
      await w.ops.scheduler.runOnce();
    }
    expect(w.wa.attempts).toBe(RETRY_DELAYS_SEC.length + 1);
    const j = (await jobRows(w.db)).find((x) => x.effect_type === 'send_message')!;
    expect(j.status).toBe('failed');
    expect(j.last_error).toMatch(/WhatsApp: the service is busy/);
    const d = await w.store.list('messageDelivery', { where: { policyNo: 'HD-F-0001' } });
    expect(d.map((x) => x.status)).toEqual(['failed']);
    const act = (await w.store.listAudit({ policyNo: 'HD-F-0001' })).map((a) => a.text);
    expect(act.some((t) => /^The WhatsApp message "Missed call" to Fail Case could not be sent: WhatsApp: the service is busy \(status 503\)\. It was tried 6 times over about 3 hours\. Send it by hand if it is still needed\.$/.test(t))).toBe(true);
  });

  it('that is not configured fails at once, saying what is missing, without a retry loop', async () => {
    const w = await make();
    await queuedMessage(w);
    w.wa.fail = new NotConfiguredError('WhatsApp (META_TOKEN and META_PHONE_NUMBER_ID)');
    await w.ops.scheduler.runOnce();
    w.clock.advance(3 * 3600_000);
    await w.ops.scheduler.runOnce();
    expect(w.wa.attempts).toBe(1);
    expect((await jobRows(w.db)).find((x) => x.effect_type === 'send_message')!.status).toBe('failed');
    const act = (await w.store.listAudit({ policyNo: 'HD-F-0001' })).map((a) => a.text);
    expect(act.some((t) => /could not be sent: WhatsApp \(META_TOKEN and META_PHONE_NUMBER_ID\) is not configured\. Add the missing setting/.test(t))).toBe(true);
  });
});

describe('a call report', () => {
  it('that cannot be applied is kept as a job and applied later', async () => {
    let failNext = true;
    const wrap = (r: PlatformRunner): PlatformRunner => ({
      ...r,
      run: async (name, args, actor) => {
        if (name === 'calls.applyReport' && failNext) { failNext = false; throw new Error('the database connection was lost'); }
        return r.run(name, args, actor);
      },
    });
    const w = await make({ wrapRunner: wrap });
    await importList(w, [{ no: 'HD-R-0001', name: 'Report Kept', phone: '9876500031', expiresInDays: 5 }]);
    await w.runner.run('calls.start', { policyNo: 'HD-R-0001' }, DESK);
    await w.ops.scheduler.runOnce();
    expect(await w.store.list('call')).toEqual([]);
    const kept = (await jobRows(w.db)).find((j) => j.kind === 'report')!;
    expect(kept.status).toBe('pending');
    expect(w.logs.some((l) => l.level === 'error' && (l.obj as { callId?: string }).callId && /kept and tried again/.test(l.msg ?? ''))).toBe(true);
    w.clock.advance(31_000);
    await w.ops.scheduler.runOnce();
    const calls = await w.store.list('call', { where: { policyNo: 'HD-R-0001' } });
    expect(calls.map((c) => c.outcome)).toEqual(['renewal_agreed']);
    expect(w.wa.sent).toHaveLength(1);
  });

  it('with status failed is a failed call even when it carries a result', async () => {
    const w = await make();
    await importList(w, [{ no: 'HD-R-0002', name: 'Fail Result', phone: '9876500032', expiresInDays: 5 }]);
    const { callId } = await w.runner.run('calls.start', { policyNo: 'HD-R-0002' }, DESK) as { callId: string };
    const at = '2026-11-20T10:00:00+05:30';
    const result = { outcome: 'renewal_agreed', stage: 'CALL_ENDED', lang: 'en', langsUsed: ['en'], identityConfirmed: true, quote: null, agreedPremium: 16000, agreedInsurer: 'A', slot: null, channel: 'whatsapp', doNotCall: false, humanAsked: false, handover: null, objection: false, detailsRequested: false, discountAsked: false, cardOffered: false, elseIns: null, elseExp: null, newVehicle: null, hungUp: false, voicemail: false, intents: [] };
    await w.ops.ctx.report({ callId, policyNo: 'HD-R-0002', status: 'failed', failure: 'the audio stream closed; caller 9876500032', startedAt: at, endedAt: at, durationSec: 4, langsUsed: ['en'], result: result as never, transcript: [], usage: { telephonySec: 4, sttSec: 0, ttsChars: 0, ttsCachedChars: 0, llmCalls: 0 } });
    const c = (await w.store.list('call', { where: { policyNo: 'HD-R-0002' } }))[0]!;
    expect(c.outcome).toBe('call_failed');
    expect(c.failure).toBe('the audio stream closed; caller 98XXX XX032');
  });

  it('keeps a number the customer read out masked in the transcript', async () => {
    const w = await make();
    await importList(w, [{ no: 'HD-R-0003', name: 'Read Out', phone: '9876500033', expiresInDays: 5 }]);
    const { callId } = await w.runner.run('calls.start', { policyNo: 'HD-R-0003' }, DESK) as { callId: string };
    const at = '2026-11-20T10:00:00+05:30';
    await w.ops.ctx.report({ callId, policyNo: 'HD-R-0003', status: 'no_answer', startedAt: at, endedAt: at, durationSec: 0, langsUsed: ['en'],
      transcript: [{ t: 'line', who: 'customer', text: 'my other number is 98765 00034' } as never], usage: { telephonySec: 0, sttSec: 0, ttsChars: 0, ttsCachedChars: 0, llmCalls: 0 } });
    const stored = JSON.stringify(await w.store.get('call', callId));
    expect(stored).not.toContain('98765 00034');
    expect(stored).toContain('98XXX XX034');
    expect(await w.store.list('lead', { where: { policyNo: 'HD-R-0002', temp: 'hot' } })).toEqual([]);
  });
});

describe('handovers', () => {
  it('nobody accepted in time become an urgent task for the backup', async () => {
    const w = await make({ customer: () => ({ kind: 'scripted', replies: ['me', 'human'] }) });
    await importList(w, [{ no: 'HD-H-0001', name: 'Hand Over', phone: '9876500041', expiresInDays: 5 }]);
    await w.ops.scheduler.runOnce();
    const [h] = await w.store.list('handover', { where: { policyNo: 'HD-H-0001' } });
    expect(h?.status).toBe('waiting');
    expect(w.events.some((e) => e.type === 'handover' && e.policyNo === 'HD-H-0001')).toBe(true);
    w.clock.advance(30_000);
    await w.ops.scheduler.runOnce();
    expect((await w.store.get('handover', h!.id))?.status).toBe('waiting');
    w.clock.advance(31_000);
    await w.ops.scheduler.runOnce();
    expect((await w.store.get('handover', h!.id))?.status).toBe('missed');
    const act = (await w.store.listAudit({ policyNo: 'HD-H-0001' })).map((a) => a.text);
    expect(act.filter((t) => /was not accepted within/.test(t))).toHaveLength(1);
    // a second pass changes nothing
    await w.ops.scheduler.runOnce();
    expect((await w.store.listAudit({ policyNo: 'HD-H-0001' })).filter((a) => /was not accepted within/.test(a.text))).toHaveLength(1);
  });
});

describe('stop()', () => {
  it('stops taking work and waits for a call in progress to report', async () => {
    const { voice } = holding();
    const w = await world({ overrides: { voice: { runtime: voice }, stopTimeoutMs: 5000 } });
    await importList(w, [{ no: 'HD-S-0001', name: 'Stop Wait', phone: '9876500051', expiresInDays: 5 }]);
    await w.runner.run('calls.start', { policyNo: 'HD-S-0001' }, DESK);
    await w.ops.scheduler.runOnce();
    expect(voice.active()).toBe(1);
    let stopped = false;
    const stopping = w.ops.stop().then(() => { stopped = true; });
    await new Promise((r) => setTimeout(r, 150));
    expect(stopped).toBe(false);
    // no new call is dialled while stopping
    await w.runner.run('calls.start', { policyNo: 'HD-S-0001' }, DESK).catch(() => undefined);
    await voice.finish(voice.started[0]!.callId);
    await stopping;
    expect(stopped).toBe(true);
    expect((await w.store.list('call', { where: { policyNo: 'HD-S-0001' } })).map((c) => c.outcome)).toEqual(['no_answer_voicemail']);
    expect(voice.started).toHaveLength(1);
    await w.db.close();
  });

  it('gives up waiting after its time limit', async () => {
    const { voice } = holding();
    const w = await world({ overrides: { voice: { runtime: voice }, stopTimeoutMs: 300 } });
    await importList(w, [{ no: 'HD-S-0002', name: 'Never Ends', phone: '9876500052', expiresInDays: 5 }]);
    await w.runner.run('calls.start', { policyNo: 'HD-S-0002' }, DESK);
    await w.ops.scheduler.runOnce();
    const t0 = Date.now();
    await w.ops.stop();
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(w.logs.some((l) => /still in progress when the server stopped/.test(l.msg ?? ''))).toBe(true);
    await w.db.close();
  });
});

describe('ticks', () => {
  it('keep one plan tick and one retention tick waiting, whoever runs the loop', async () => {
    const w = await make();
    await w.ops.scheduler.runOnce();
    await w.ops.scheduler.runOnce();
    const ticks = (await jobRows(w.db)).filter((j) => j.kind === 'tick' && j.status === 'pending');
    expect(ticks).toHaveLength(2);
  });
});
