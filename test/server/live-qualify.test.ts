/* RR-294 / RR-296: the Live call screen gets slot_updated and score_changed as answers are understood. */
import { describe, expect, it } from 'vitest';
import { LiveQualify } from '../../src/server/wiring/live-qualify.js';
import { defaultRules } from '../../src/core/types.js';
import { policy } from '../../src/core/calls/testkit.js';
import type { ServerEvent } from '../../src/server/contracts.js';

describe('live qualification events', () => {
  it('publishes the slot with its confidence and turn, then the score, on the same answer', async () => {
    const out: ServerEvent[] = [];
    const lq = new LiveQualify({
      publish: (e) => out.push(e), policyNoOf: () => 'HD-MOT-2026-00102', now: () => new Date('2026-11-22T05:00:00Z'),
      load: async () => ({ policy: policy(), rules: defaultRules() }),
    });
    await lq.onEvent({ callId: 'C-1', type: 'line', data: { key: 'open2' } });
    await lq.onEvent({ callId: 'C-1', type: 'heard', data: { intent: 'me', confidence: 0.94, text: 'Yes, my number is 9876543210', at: 4 } });
    const ev = out.map((e) => [(e as { event: string }).event, (e as { data: Record<string, unknown> }).data] as const);
    expect(ev.map((x) => x[0])).toEqual(['slot_updated', 'slot_updated', 'score_changed']);
    expect(ev[0][1]).toMatchObject({ key: 'right_person', value: true, confidence: 0.94, turn: 'h1', action: 'accepted' });
    expect(String(ev[0][1].quote)).not.toContain('9876543210');
    expect(ev[2][1]).toMatchObject({ score: 25, label: 'Cold', was: null, qualified: 'pending' });
    const firstReasons = ev[2][1].reasons as Array<{ points: number; reason: string; text: string }>;
    expect(firstReasons.length).toBeGreaterThan(0);
    expect(firstReasons.every((r) => typeof r.reason === 'string' && r.reason === r.text && r.reason.length > 0)).toBe(true);
    await lq.onEvent({ callId: 'C-1', type: 'heard', data: { intent: 'renew', confidence: 0.5, text: 'ok', at: 9 } });
    const last = out.slice(-3).map((e) => (e as { data: Record<string, unknown> }).data);
    expect(last[0]).toMatchObject({ key: 'wants_renewal', action: 'reask' });
    expect(last[2]).toMatchObject({ was: 25, qualified: 'qualified' });
  });
  it('an answer that means nothing publishes nothing', async () => {
    const out: ServerEvent[] = [];
    const lq = new LiveQualify({ publish: (e) => out.push(e), policyNoOf: () => 'P', now: () => new Date(), load: async () => ({ policy: null, rules: defaultRules() }) });
    await lq.onEvent({ callId: 'C-2', type: 'heard', data: { intent: null, confidence: 0, text: 'hmm' } });
    expect(out).toEqual([]);
  });
});
