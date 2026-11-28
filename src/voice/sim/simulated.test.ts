import { describe, expect, it } from 'vitest';
import type { CallReport, CallRequest } from '../../core/kernel.js';
import { createDialogue } from '../../core/script/index.js';
import { samplePolicies } from '../../core/sample/index.js';
import { buildSlots, istMoment } from '../../core/time.js';
import { defaultRules, type DialogueInput } from '../../core/types.js';
import { VirtualClock } from '../runtime/clock.js';
import { FakeDialogue } from './fakes.js';
import { sampleInput } from './harness.js';
import { SimulatedVoiceRuntime, type SimCustomer } from './simulated.js';

const req = (callId: string, policyNo = 'HD-MOT-2026-00102', input = sampleInput(policyNo)): CallRequest => ({ callId, policyNo, to: '+919876543210', input });

function sim(customer: (r: CallRequest) => SimCustomer, real = false, pace: 'instant' | 'realtime' = 'instant') {
  const clock = new VirtualClock();
  const reports: CallReport[] = [];
  const events: { callId: string; type: string; data: unknown }[] = [];
  const rt = new SimulatedVoiceRuntime({
    createDialogue: real ? createDialogue : (i) => new FakeDialogue({ lang: i.lang }),
    customerFor: customer, clock, pace,
  });
  rt.onFinished(async (r) => { reports.push(r); });
  rt.onEvent((e) => events.push(e));
  return { rt, reports, events, clock };
}

const now = istMoment('2026-11-23', 11 * 60);
const rules = defaultRules();
const policies = samplePolicies(now);
const realInput = (no: string): DialogueInput => ({
  policy: policies.find((p) => p.no === no)!, rules, lang: 'en', now, attempt: 1, reason: 'first', slots: buildSlots(now, rules),
  handoverTo: 'Kowsalya Ravi', langs: ['en', 'ta'], checks: { dnc: true, window: true },
});

describe('the simulator', () => {
  it('plays a scripted customer and reports like a real call, with zero usage', async () => {
    const s = sim(() => ({ kind: 'scripted', replies: ['me', 'renew', 'wa'] }));
    await s.rt.start(req('S1'));
    const r = s.reports[0];
    expect(r).toMatchObject({ callId: 'S1', status: 'completed', result: { outcome: 'renewal_agreed' } });
    expect(r.usage).toEqual({ telephonySec: 0, sttSec: 0, ttsChars: 0, ttsCachedChars: 0, llmCalls: 0 });
    expect(r.durationSec).toBeGreaterThan(10);
    expect(r.startedAt < r.answeredAt! && r.answeredAt! < r.endedAt).toBe(true);
    expect(r.startedAt).toMatch(/\+05:30$/);
    expect(r.transcript.filter((t) => t.who === 'cust').map((t) => t.intent)).toEqual(['me', 'renew', 'wa']);
    expect(s.events.map((e) => e.type)).toEqual(expect.arrayContaining(['ringing', 'answered', 'line', 'heard', 'ended']));
    expect(JSON.stringify(s.reports) + JSON.stringify(s.events)).not.toContain('9876543210');
  });

  it('plays the scripted outcomes before an answer: no answer, busy, failed and voicemail', async () => {
    const kinds = ['no_answer', 'busy', 'failed', 'voicemail'] as const;
    const s = sim((r) => ({ kind: 'scripted', replies: [kinds[Number(r.callId)]] }));
    for (let i = 0; i < kinds.length; i++) await s.rt.start(req(String(i)));
    expect(s.reports.map((r) => r.status)).toEqual(['no_answer', 'busy', 'failed', 'voicemail']);
    const vm = s.reports[3];
    expect(vm.result?.outcome).toBe('no_answer_voicemail');
    // only the voicemail message was said
    expect(vm.transcript.filter((t) => t.who === 'agent').map((t) => t.key)).toEqual(['voicemail']);
  });

  it('plays silence, unclear answers and a hang-up', async () => {
    const s = sim(() => ({ kind: 'scripted', replies: ['silence', { unclear: 'what?' }, 'me', 'hangup'] }));
    await s.rt.start(req('S2'));
    const d = s.reports[0];
    expect(d.status).toBe('completed');
    expect(d.result?.outcome).toBe('callback_requested');
  });

  it('repeats a seeded random customer exactly, and varies with the seed', async () => {
    const outcomes = async (seed: number): Promise<string[]> => {
      const s = sim(() => ({ kind: 'random', seed }), true);
      for (let i = 0; i < 30; i++) await s.rt.start(req('R' + i, policies[i % policies.length].no, realInput(policies[i % policies.length].no)));
      return s.reports.map((r) => r.status + ':' + (r.result?.outcome ?? '-') + ':' + r.durationSec);
    };
    const a = await outcomes(7);
    const b = await outcomes(7);
    const c = await outcomes(8);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    expect(new Set(a.map((x) => x.split(':')[0])).size).toBeGreaterThan(1);
  });

  it('plays out on the clock in real-time mode, so the Live call screen can follow it', async () => {
    const s = sim(() => ({ kind: 'scripted', replies: ['me', 'renew', 'wa'] }), false, 'realtime');
    await s.rt.start(req('T1'));
    expect(s.reports).toHaveLength(0);
    expect(s.rt.active()).toBe(1);
    await s.clock.run(() => s.reports.length === 1);
    expect(s.reports[0].result?.outcome).toBe('renewal_agreed');
    expect(s.rt.active()).toBe(0);
  });

  it('lets a person play the customer, step by step, from what the script expects', async () => {
    const s = sim(() => ({ kind: 'manual' }), true);
    await s.rt.start(req('M1', 'HD-MOT-2026-00101', realInput('HD-MOT-2026-00101')));
    const m = s.rt.manual('M1')!;
    let v = m.view();
    expect(v.say.map((l) => l.key)).toEqual(['open1', 'open2']);
    expect(v.expect.map((x) => x.id)).toContain('me');
    expect(() => m.reply('renew')).toThrow(/not one Ria expects/);
    v = m.reply('me');
    v = m.reply('go');
    v = m.reply('renew');
    v = m.reply(v.expect.find((x) => x.id === 'wa') ? 'wa' : v.expect[0].id);
    expect(v.ended).toBe(true);
    expect(v.outcome).toBe('renewal_agreed');
    expect(s.reports).toHaveLength(1);
    expect(s.reports[0].usage.sttSec).toBe(0);
    expect(() => m.reply('me')).toThrow(/has ended/);
    expect(s.rt.manual('M1')).toBeUndefined();
  });

  it('understands a callback time the person types in their own words, as a real call would', async () => {
    const s = sim(() => ({ kind: 'manual' }), true);
    await s.rt.start(req('M3', 'HD-MOT-2026-00101', realInput('HD-MOT-2026-00101')));
    const m = s.rt.manual('M3')!;
    m.reply('me');
    let v = m.reply('busy');
    expect(v.expect.some((x) => x.id === 'time')).toBe(true);
    v = m.reply('time', { time: 'tomorrow after six' });
    expect(v.say.map((l) => l.text).join(' ')).toMatch(/6:30 PM/);
    v = m.reply('right');
    expect([v.ended, v.outcome]).toEqual([true, 'callback_requested']);
    const slot = s.reports[0].result!.slot!;
    expect([slot.day, slot.h, slot.m]).toEqual([1, 18, 30]);
    expect(s.reports[0].transcript.some((x) => x.text === 'tomorrow after six')).toBe(true);
  });

  it('stopping a played call is a stop by the person, not the customer hanging up', async () => {
    const s = sim(() => ({ kind: 'manual' }), true);
    await s.rt.start(req('M4', 'HD-MOT-2026-00101', realInput('HD-MOT-2026-00101')));
    s.rt.manual('M4')!.reply('me');
    await s.rt.stop('M4');
    expect(s.reports).toHaveLength(1);
    expect(s.reports[0].failure).toBe('Stopped from the Live call screen.');
  });

  it('lets the person hang up or switch language, and reports once', async () => {
    const s = sim(() => ({ kind: 'manual' }), true);
    await s.rt.start(req('M2', 'HD-MOT-2026-00101', realInput('HD-MOT-2026-00101')));
    const m = s.rt.manual('M2')!;
    expect(m.setLang('ta').ok).toBe(true);
    expect(m.setLang('xx').ok).toBe(false);
    m.hangup();
    await s.rt.stop('M2');
    expect(s.reports).toHaveLength(1);
    expect(s.reports[0].langsUsed).toEqual(['en', 'ta']);
  });
});
