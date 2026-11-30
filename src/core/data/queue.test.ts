import { describe, expect, it } from 'vitest';
import { defaultRules } from '../types.js';
import { planQueue, queueStartedText } from './queue.js';
import { call, lead, link, NOW, policy } from './test/fixtures.js';

describe('call queue', () => {
  it('passes by those Ria may not call, with the reasons, and orders the rest by where a call helps most', () => {
    const ps = [
      policy('P-0001', { dnc: true, status: 'Do not call' }),
      policy('P-0002', { link: link('L1', 16000, 'open'), status: 'Link sent' }),
      policy('P-0003', { paused: { by: 'Deepa Rani', at: '' } }),
      policy('P-0004', { phoneIssue: 'Phone number is not a 10-digit mobile number' }),
      policy('P-0005', { renewal: 30000, last: 29000, expiry: '2026-12-10' }),
      policy('P-0006', { renewal: 3000, last: 2900, expiry: '2026-11-25' }),
      policy('P-0007', { status: 'Callback booked' }),
      policy('P-0008'),
    ];
    const calls = [call('C-8', 'P-0008', { at: '2026-11-21T09:30:00+05:30', outcome: 'no_answer_voicemail', connected: false })];
    const plan = planQueue(ps, { now: NOW, rules: defaultRules(), calls, leads: [lead('P-0002')] });
    expect(plan.order.map((p) => p.no)).toEqual(['P-0005', 'P-0006']);
    expect(plan.skipped).toEqual({ 'do not call': 1, 'payment link open': 1, paused: 1, 'no valid number': 1, 'callback booked': 1, 'contacted today': 1 });
    expect(queueStartedText(plan)).toBe('Call queue started: 2 calls. Passed by: 1 on the do-not-call list, 1 with a payment link open, 1 paused, 1 with a callback booked, 1 with no valid number, 1 contacted today');
  });
  it('a POSP queue holds only their own customers', () => {
    const ps = [policy('P-0001'), policy('P-0002', { agent: 'Arun Kumar Pandian' })];
    const plan = planQueue(ps, { now: NOW, rules: defaultRules(), calls: [], leads: [], actor: { id: 'u', name: 'Vasanth Raj', role: 'posp' } });
    expect(plan.order.map((p) => p.no)).toEqual(['P-0001']);
    expect(plan.skipped).toEqual({});
  });
  it('leaves the comparison group out', () => {
    const rules = { ...defaultRules(), holdoutPct: 100 };
    const plan = planQueue([policy('P-0001')], { now: NOW, rules, calls: [], leads: [] });
    expect(plan.order).toEqual([]);
  });
});
