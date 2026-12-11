/* RR-313 to RR-316: the post-call summary on the server, from the side-channel events of a call. */
import { describe, expect, it } from 'vitest';
import type { CallReport } from '../../src/core/kernel.js';
import type { PostCallSummary } from '../../src/core/calls/post-call.js';
import type { ChatModel } from '../../src/voice/contracts.js';
import type { ServerEvent } from '../../src/server/contracts.js';
import { createBus } from '../../src/server/bus.js';
import { sideEvent } from '../../src/server/http/call-events.js';
import { PostCallSummaries, latencyOf, type LeadFacts } from '../../src/server/summary/index.js';

const LEAD: LeadFacts = { name: 'Ravi Sharma', business: 'Sharma Traders', city: 'Pune', category: 'Packers and movers', source: 'Website form' };

function report(over: Partial<CallReport> = {}): CallReport {
  return {
    callId: 'C1', policyNo: 'P1', status: 'completed', startedAt: '2026-12-10T10:00:00+05:30', endedAt: '2026-12-10T10:01:30+05:30',
    durationSec: 90, langsUsed: ['en'], usage: {} as CallReport['usage'],
    transcript: [
      { t: 'line', who: 'agent', text: 'Hello, I am Ria, an AI assistant.' },
      { t: 'line', who: 'cust', text: 'Haan, I saw the lead on my phone yesterday.' },
      { t: 'line', who: 'agent', text: 'Would you like more leads like that?' },
      { t: 'line', who: 'cust', text: 'Yes, I want more, I own the business, budget is 3000 a month.' },
    ],
    ...over,
  };
}

function world(model: ChatModel | null, o: { timeoutMs?: number } = {}) {
  let ms = Date.parse('2026-12-10T10:00:00+05:30');
  const bus = createBus();
  const events: ServerEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const stored = new Map<string, PostCallSummary>();
  const warnings: string[] = [];
  const svc = new PostCallSummaries({
    bus, now: () => new Date(ms), model, readLead: async () => LEAD, ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}),
    log: { warn: (_o, m) => { warnings.push(m); }, error: (_o, m) => { warnings.push(m); } },
    store: { put: async (_k, id, doc) => { stored.set(id, doc); } },
  });
  bus.subscribe((e) => svc.observe(e));
  return { bus, events, stored, svc, warnings, tick: (s: number) => { ms += s * 1000; } };
}

function model(text: string | Error, delayMs = 0): ChatModel {
  return {
    name: 'fake-large',
    complete: () => new Promise((res, rej) => setTimeout(() => (text instanceof Error ? rej(text) : res({ text, ms: delayMs })), delayMs)),
  };
}

function playCall(w: ReturnType<typeof world>) {
  w.bus.publish({ type: 'call', callId: 'C1', policyNo: 'P1', event: 'answered', data: {} });
  w.bus.publish(sideEvent('C1', 'P1', 'turn_latency', { latencyMs: 120, cached: true }));
  w.tick(20);
  w.bus.publish(sideEvent('C1', 'P1', 'slot_updated', { slot: 'saw_lead', value: true, quote: 'I saw the lead', confidence: 0.95 }));
  w.bus.publish(sideEvent('C1', 'P1', 'score_changed', { score: 10, delta: 10, reason: 'saw the lead' }));
  w.bus.publish(sideEvent('C1', 'P1', 'turn_latency', { stages: { speech_end: 1000, tts_first_audio: 1640 } }));
  w.tick(38);
  w.bus.publish(sideEvent('C1', 'P1', 'slot_updated', { key: 'wants_renewal', value: true, quote: 'I want more' }));
  w.bus.publish(sideEvent('C1', 'P1', 'slot_updated', { slot: 'is_decision_maker', value: true, quote: 'I own the business',
    qualification: { status: 'qualified', rule: 'saw the lead, wants more leads and is the decision maker' } }));
  w.bus.publish(sideEvent('C1', 'P1', 'score_changed', { score: 45, delta: 35, reason: 'wants more leads and decision maker' }));
  w.bus.publish(sideEvent('C1', 'P1', 'turn_latency', { latencyMs: 820 }));
  w.bus.publish(sideEvent('C1', 'P1', 'card_show', { outcome: 'QUALIFIED_ADVISOR' }));
}

describe('post-call summary', () => {
  it('uses the model lines, checked against the call, and pushes the summary on the side channel', async () => {
    const w = world(model('Ravi Sharma runs Sharma Traders in Pune.\nHe saw the lead and wants more leads.\nHe owns the business.\nBudget is 3000 a month.\nHe will pay 9000 next year.'));
    playCall(w);
    const s = (await w.svc.finish(report()))!;
    expect(s.source).toBe('model');
    expect(s.notice).toBeNull();
    expect(s.lines).toHaveLength(4); // the 9000 line names a fact the call does not hold
    expect(s.lines.join(' ')).not.toContain('9000');
    expect(s.outcome).toMatchObject({ code: 'QUALIFIED_ADVISOR', timeText: 'Qualified in 58 s' });
    expect(s.outcome.rule).toContain('decision maker');
    expect(s.score).toMatchObject({ score: 45, label: 'Warm' });
    expect(s.score!.reasons.reduce((a, r) => a + r.points, 0)).toBe(45);
    expect(s.stats).toMatchObject({ durationSec: 90, turns: 4, avgLatencyMs: 730, p95LatencyMs: 820 });
    expect(s.slots.map((x) => x.slot)).toEqual(['right_person', 'wants_renewal', 'decision_maker']);
    expect(w.stored.get('C1')).toEqual(s);
    const pushed = w.events.find((e) => e.type === 'call' && e.event === 'call_summary');
    expect(pushed).toMatchObject({ callId: 'C1', data: { lines: s.lines } });
  });

  it('model failure shows the slots and the outcome with a notice', async () => {
    const w = world(model(new Error('503')));
    playCall(w);
    const s = (await w.svc.finish(report()))!;
    expect(s.source).toBe('data');
    expect(s.notice).toMatch(/did not answer/);
    expect(s.lines).toContain('Outcome: Qualified, advisor offered.');
    expect(s.lines).toContain('Spoke to the policyholder: Yes.');
  });

  it('a slow model is cut off so the summary is ready within 10 s', async () => {
    const w = world(model('late', 200), { timeoutMs: 30 });
    const t0 = Date.now();
    const s = (await w.svc.finish(report()))!;
    expect(Date.now() - t0).toBeLessThan(150);
    expect(s.source).toBe('data');
    expect(s.lines.length).toBeGreaterThanOrEqual(3);
  });

  it('without a model, a declined call still gets a summary and says the model is not connected', async () => {
    const w = world(null);
    const s = (await w.svc.finish(report({ transcript: [{ t: 'line', who: 'agent', text: 'Hello' }], durationSec: 6, result: { outcome: 'not_interested' } as CallReport['result'] })))!;
    expect(s.notice).toMatch(/not connected/);
    expect(s.lines.length).toBeGreaterThanOrEqual(3);
    expect(s.outcome.label).toBe('Not interested');
    expect(s.score).toBeNull();
  });

  it('too few lines that hold up fall back to the data lines', async () => {
    const w = world(model('He runs Mehta Logistics in Delhi.\nHe wants 40 leads.'));
    const s = (await w.svc.finish(report()))!;
    expect(s.source).toBe('data');
    expect(s.notice).toMatch(/does not match|did not give/);
  });

  it('live score_changed reasons sent as text become real score lines, not Score raised', async () => {
    const w = world(null);
    w.bus.publish({ type: 'call', callId: 'C1', policyNo: 'P1', event: 'answered', data: {} });
    w.bus.publish(sideEvent('C1', 'P1', 'score_changed', {
      score: 25,
      reasons: [
        { key: 'fresh', points: 15, text: 'New lead, added under 5 minutes ago' },
        { key: 'right_person', points: 10, text: 'Spoke to the policyholder' },
      ],
    }));
    w.bus.publish(sideEvent('C1', 'P1', 'score_changed', {
      score: 45, delta: 20,
      reasons: [
        { key: 'fresh', points: 15, text: 'New lead, added under 5 minutes ago' },
        { key: 'right_person', points: 10, text: 'Spoke to the policyholder' },
        { key: 'wants_renewal', points: 20, text: 'Wants to renew' },
      ],
    }));
    const s = (await w.svc.finish(report()))!;
    expect(s.score).toMatchObject({ score: 45, label: 'Warm' });
    expect(s.score!.reasons.map((r) => r.reason)).toEqual([
      'New lead, added under 5 minutes ago',
      'Spoke to the policyholder',
      'Wants to renew',
    ]);
    expect(s.score!.reasons.some((r) => r.reason === 'Score raised' || r.reason === 'Score lowered')).toBe(false);
  });
});

describe('turn latency', () => {
  it('reads the total, or the time from speech end to first audio', () => {
    expect(latencyOf({ latencyMs: 612 })).toEqual({ ms: 612, cached: false });
    expect(latencyOf({ speech_end: 100, tts_first_audio: 712, cached: true })).toEqual({ ms: 612, cached: true });
    expect(latencyOf({ sttMs: 400 })).toBeNull();
  });
});
