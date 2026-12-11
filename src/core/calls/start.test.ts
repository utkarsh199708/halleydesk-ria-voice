import { describe, expect, it, vi } from 'vitest';
import { RIA, SYSTEM, type Actor } from '../kernel.js';
import { makeCtx } from '../testing/ctx.js';
import { MemoryStore } from '../testing/memory-store.js';
import { defaultRules, type Policy } from '../types.js';
import { hasPack } from '../langs/index.js';
import { applyReport } from './outcomes.js';
import { buildDialogueInput, runPlanned, startCallCommand, stopCallCommand } from './start.js';
import { pastCall, policy, report, result } from './testkit.js';

vi.mock('../people/handover.js', () => ({ raiseHandover: vi.fn(async () => ({ id: 'H1', target: 'Deepa Rani' })) }));
vi.mock('../people/routing.js', () => ({ transferTarget: vi.fn(async () => 'Vasanth Raj') }));

const NO = 'HD-MOT-2026-00102';
const POSP: Actor = { id: 'u3', name: 'Arun Kumar Pandian', role: 'posp' };
const DESK: Actor = { id: 'u2', name: 'Lalitha Sekar', role: 'desk' };
const T = (s: string): Date => new Date(s + '+05:30');

function storeWith(over: Partial<Policy> = {}): MemoryStore {
  return new MemoryStore({ docs: { policy: { [NO]: policy(over) } } });
}

describe('calls.start', () => {
  it('builds the dialogue input, allocates the call id in the demo format and records the start', async () => {
    const store = storeWith();
    const t = makeCtx({ now: T('2026-11-02T16:05:09'), store, actor: DESK });
    const r = await startCallCommand.run(t.ctx, { policyNo: NO });
    expect(r).toEqual({ callId: 'C-261102-1605-00102', lang: 'ta' });
    expect(t.effects).toEqual([{ type: 'start_call', policyNo: NO, callId: 'C-261102-1605-00102', lang: 'ta', reason: 'manual' }]);
    expect(await store.get('callStart', r.callId)).toMatchObject({ by: 'Lalitha Sekar', state: 'dialling', reason: 'manual', attempt: 1 });
    await expect(startCallCommand.run(t.ctx, { policyNo: NO })).rejects.toThrow('already in progress');
  });

  it('a demo call in a browser (nobody dialled) may start outside calling hours; the input says it was outside them', async () => {
    const store = storeWith();
    const t = makeCtx({ now: T('2026-11-02T21:30:00'), store, actor: DESK });
    const ctx = { ...t.ctx, browserDemo: true };
    const r = await startCallCommand.run(ctx, { policyNo: NO });
    expect(r.callId).toBe('C-261102-2130-00102');
    const input = await buildDialogueInput(ctx, policy(), { callId: r.callId });
    expect(input.checks).toEqual({ dnc: true, window: false });
    // do-not-call still stops it, and nothing changes without the flag
    await expect(startCallCommand.run({ ...makeCtx({ now: T('2026-11-02T21:30:00'), store: storeWith({ dnc: true }), actor: DESK }).ctx, browserDemo: true }, { policyNo: NO }))
      .rejects.toThrow('do-not-call');
    await expect(startCallCommand.run(makeCtx({ now: T('2026-11-02T21:30:00'), store: storeWith(), actor: DESK }).ctx, { policyNo: NO }))
      .rejects.toThrow('Outside calling hours');
  });

  it('refuses outside calling hours, for do-not-call customers, and for customers the person does not see', async () => {
    await expect(startCallCommand.run(makeCtx({ now: T('2026-11-02T19:30:00'), store: storeWith(), actor: DESK }).ctx, { policyNo: NO }))
      .rejects.toThrow('Outside calling hours (10 AM to 7 PM IST), so Ria has not dialled Priya Devi. Call inside the hours.');
    await expect(startCallCommand.run(makeCtx({ now: T('2026-11-02T11:00:00'), store: storeWith({ dnc: true }), actor: DESK }).ctx, { policyNo: NO }))
      .rejects.toThrow('Blocked: Priya Devi is on the do-not-call list.');
    await expect(startCallCommand.run(makeCtx({ now: T('2026-11-02T11:00:00'), store: storeWith(), actor: POSP }).ctx, { policyNo: NO }))
      .rejects.toThrow('not one of yours');
    const nine = Object.fromEntries(Array.from({ length: 9 }, (_, i) => { const c = pastCall(NO, '2026-11-01T1' + i + ':00:00+05:30', 'no_answer_voicemail'); return [c.id, c]; }));
    const full = new MemoryStore({ docs: { policy: { [NO]: policy() }, call: nine } });
    await expect(startCallCommand.run(makeCtx({ now: T('2026-11-02T11:00:00'), store: full, actor: DESK }).ctx, { policyNo: NO }))
      .rejects.toThrow('has had 9 calls this cycle');
  });

  it('starts in the customer\'s language when it has a pack, otherwise the default', async () => {
    const ctx = makeCtx({ now: T('2026-11-02T11:00:00'), store: storeWith() }).ctx;
    expect((await buildDialogueInput(ctx, policy({ lang: 'ta' }))).lang).toBe('ta');
    expect((await buildDialogueInput(ctx, policy({ lang: 'xx' }))).lang).toBe('en');
    const off = { ...defaultRules(), languages: { enabled: ['en'], default: 'en', requireApproval: false } };
    expect((await buildDialogueInput({ ...ctx, rules: off }, policy({ lang: 'ta' }))).lang).toBe('en');
    const input = await buildDialogueInput(ctx, policy(), { callId: 'C-1' });
    expect(input).toMatchObject({ callId: 'C-1', handoverTo: 'Vasanth Raj', langs: defaultRules().languages.enabled.filter(hasPack), attempt: 1, reason: 'first', checks: { dnc: true, window: true } });
    expect(input.slots.length).toBeGreaterThan(0);
  });

  it('the Activity entry of the finished call names who started it', async () => {
    const store = storeWith();
    const t = makeCtx({ now: T('2026-11-02T11:00:00'), store, actor: DESK });
    const { callId } = await startCallCommand.run(t.ctx, { policyNo: NO });
    const done = makeCtx({ now: T('2026-11-02T11:00:10'), store, actor: RIA });
    await applyReport(done.ctx, report(NO, '2026-11-02T11:00:00+05:30', { callId, result: result('renewal_agreed', { channel: 'whatsapp' }) }));
    expect(done.audits[0].text).toBe('Called Priya Devi in Tamil, 0:05. Renewal agreed. Started by Lalitha Sekar.');
    expect((await store.get('callStart', callId))!.state).toBe('finished');
  });
});

describe('calls.start double-start guard (RR-220)', () => {
  it('refuses a second start while the first call is stopping', async () => {
    const store = storeWith();
    const t = makeCtx({ now: T('2026-11-02T11:00:00'), store, actor: DESK });
    const { callId } = await startCallCommand.run(t.ctx, { policyNo: NO });
    await stopCallCommand.run(t.ctx, { callId });
    await expect(startCallCommand.run(t.ctx, { policyNo: NO })).rejects.toThrow('already in progress');
  });
});

describe('calls.stop', () => {
  it('marks a live call to be stopped once', async () => {
    const store = storeWith();
    const t = makeCtx({ now: T('2026-11-02T11:00:00'), store, actor: DESK });
    const { callId } = await startCallCommand.run(t.ctx, { policyNo: NO });
    expect(await stopCallCommand.run(t.ctx, { callId })).toEqual({ callId, stop: true });
    expect((await store.get('callStart', callId))!.state).toBe('stopping');
    await expect(stopCallCommand.run(t.ctx, { callId: 'C-nope' })).rejects.toThrow('No call C-nope');
  });
});

describe('calls.runPlanned (scheduler)', () => {
  it('does nothing before the planned time, and starts the planned call when due', async () => {
    const store = storeWith();
    const early = makeCtx({ now: T('2026-11-02T09:00:00'), store, actor: SYSTEM });
    expect(await runPlanned(early.ctx, NO)).toMatchObject({ done: 'nothing', next: { kind: 'call', at: '2026-11-02T10:00:00+05:30' } });
    expect(early.effects).toEqual([]);
    const due = makeCtx({ now: T('2026-11-02T10:00:00'), store, actor: SYSTEM });
    const r = await runPlanned(due.ctx, NO);
    expect(r.done).toBe('call');
    expect(due.effects[0]).toMatchObject({ type: 'start_call', reason: 'queue' });
  });

  it('sends the payment reminder once, then hands the unpaid link to the owner', async () => {
    const store = storeWith();
    await applyReport(makeCtx({ now: T('2026-11-02T11:00:00'), store, actor: RIA }).ctx, report(NO, '2026-11-02T11:00:00+05:30', { result: result('renewal_agreed', { channel: 'whatsapp' }) }));
    const day = makeCtx({ now: T('2026-11-03T11:00:00'), store, actor: SYSTEM });
    expect((await runPlanned(day.ctx, NO)).done).toBe('message');
    expect(day.effects.map(e => e.type)).toEqual(['send_message']);
    expect((await runPlanned(day.ctx, NO)).done).toBe('nothing');
    const t3 = makeCtx({ now: T('2026-11-29T09:00:00'), store, actor: SYSTEM });
    expect((await runPlanned(t3.ctx, NO)).done).toBe('hand_to_owner');
    expect(t3.effects).toEqual([{ type: 'notify', to: 'Vasanth Raj', kind: 'task', policyNo: NO, text: 'Help Priya complete the payment: Agreed to renew and the payment link is still unpaid. The policy expires in 3 days.' }]);
    expect((await runPlanned(t3.ctx, NO)).done).toBe('nothing');
  });
});
