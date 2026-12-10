/* RR-301 advisor offer, RR-302 advisor brief, RR-303 callback in words. */
import { describe, expect, it } from 'vitest';
import { defaultRules, type Rules } from '../types.js';
import { istMoment } from '../time.js';
import { MemoryStore } from '../testing/memory-store.js';
import { makeCtx } from '../testing/ctx.js';
import { lead as mkLead, pastCall, policy } from '../calls/testkit.js';
import type { StaffMember } from '../types.people.js';
import { qualifyCall } from '../scoring/lead-qual.js';
import { advisorBrief, advisorOffer, callbackFromWords, callbackWithinTwoHours, freeAdvisor, offerAnswer } from './advisor.js';
import { answerAdvisorOffer } from './qualify-commands.js';

const rules = defaultRules();
const now = istMoment('2026-11-22', 15 * 60 + 10); // 3:10 PM India time
const member = (name: string, away = false): StaffMember => ({ id: name, name, role: 'desk', title: '', away, active: true, addedAt: '' });
const qualifiedLog = [
  { t: 'line' as const, who: 'cust' as const, text: 'Yes speaking', intent: 'me', at: 4 },
  { t: 'line' as const, who: 'cust' as const, text: 'Yes renew it', intent: 'renew', at: 15 },
];

describe('RR-301 offer advisor', () => {
  it('a qualified customer is offered the advisor who is free, with the approved transfer line', () => {
    const o = advisorOffer({ state: 'qualified' }, { rules, now, advisor: 'Deepa Rani' });
    expect(o).toEqual({ action: 'offer_advisor', advisor: 'Deepa Rani', line: 'human1' });
  });
  it('an unqualified customer is not offered one automatically', () => {
    expect(advisorOffer({ state: 'not_qualified' }, { rules, now, advisor: 'Deepa Rani' }).action).toBe('none');
    expect(advisorOffer({ state: 'pending' }, { rules, now, advisor: 'Deepa Rani' }).action).toBe('none');
  });
  it('accept shows the Connecting card and states advisor_agreed; decline offers a callback', () => {
    const o = advisorOffer({ state: 'qualified' }, { rules, now, advisor: 'Deepa Rani' });
    const yes = offerAnswer(true, o, { rules, now, customer: 'Priya Devi' });
    expect(yes.card).toMatchObject({ kind: 'connecting', title: 'Connecting…' });
    expect(yes.card!.text).toContain('no phone is dialled');
    expect(yes.slot).toEqual({ key: 'advisor_agreed', value: true });
    const no = offerAnswer(false, o, { rules, now, customer: 'Priya Devi' });
    expect(no.card).toBeNull();
    expect(no.next.action).toBe('offer_callback');
  });
  it('the accepted offer adds 10 to the score', async () => {
    const p = policy({ leadId: 'L1' });
    const q = qualifyCall({ id: 'C-1', log: qualifiedLog, result: null, outcome: 'callback_requested' }, { policy: p, rules, now });
    const store = new MemoryStore({ docs: {
      policy: { [p.no]: p }, lead: { L1: mkLead({ qualification: q }) },
      call: { 'C-1': pastCall(p.no, '2026-11-22T15:00:00+05:30', 'callback_requested', { id: 'C-1', log: qualifiedLog }) },
    } });
    const t = makeCtx({ now, store });
    const before = (await answerAdvisorOffer.run(t.ctx, { leadId: 'L1', accepted: false })).lead.qualification!.score.score;
    const r = await answerAdvisorOffer.run(t.ctx, { leadId: 'L1', accepted: true });
    expect(r.card?.title).toBe('Connecting…');
    expect(r.lead.qualification!.score.score).toBe(before + 10);
  });
  it('nobody free: a callback within two hours is offered instead', () => {
    expect(freeAdvisor([member('A', true), member('B', true)], rules, 'A')).toBeNull();
    const o = advisorOffer({ state: 'qualified' }, { rules, now, advisor: null });
    expect(o.action).toBe('offer_callback');
    if (o.action !== 'offer_callback') return;
    const mins = (Date.parse(o.slot.at) - now.getTime()) / 60000;
    expect(mins).toBeGreaterThan(0);
    expect(mins).toBeLessThanOrEqual(120);
  });
});

describe('RR-302 advisor brief', () => {
  const p = policy();
  const q = qualifyCall({ id: 'C-1', log: qualifiedLog, result: null, outcome: 'callback_requested' }, { policy: p, rules, now });
  it('values match the slots and the score; unknown fields say unknown', () => {
    const b = advisorBrief(p, { summary: 'Agreed to renew.', qualification: q }, rules);
    expect(b.lines.length).toBeGreaterThanOrEqual(3);
    expect(b.lines.length).toBeLessThanOrEqual(4);
    expect(b.score).toBe(q.score.score);
    expect(b.slots.find((s) => s.key === 'wants_renewal')?.value).toBe('Yes');
    expect(b.slots.find((s) => s.key === 'budget')?.value).toBe('₹16,600');
    expect(b.slots.find((s) => s.key === 'preferred_contact_time')).toMatchObject({ value: 'Unknown', known: false });
    expect(JSON.stringify(b)).not.toMatch(/undefined|null|NaN/);
  });
  it('the plan comes from the fact sheet, and says so when there is none', () => {
    const withFacts: Rules = { ...rules, facts: { ...rules.facts, plans: 'Comprehensive with zero depreciation from Insurer B\nThird party only' } };
    expect(advisorBrief(p, null, withFacts).plan).toBe('Comprehensive with zero depreciation from Insurer B');
    expect(advisorBrief(p, null, rules).plan).toMatch(/No plan on the fact sheet/);
    expect(advisorBrief(p, null, rules).score).toBeNull();
  });
});

describe('RR-303 callback in words', () => {
  it('"Busy, call me at 6" books 6 PM today', () => {
    const r = callbackFromWords('Busy, call me at 6', now, rules);
    expect(r.kind).toBe('booked');
    if (r.kind === 'booked') { expect([r.slot.h, r.slot.m, r.slot.day]).toEqual([18, 0, 0]); expect(r.slot.en).toBe('Today, 6:00 PM'); }
  });
  it('an ambiguous time gets a clarifying question', () => {
    expect(callbackFromWords('call me later sometime', now, rules).kind).toBe('clarify');
    expect(callbackFromWords('call me at 11 pm', now, rules).kind).toBe('clarify');
  });
  it('a time already past today confirms the day', () => {
    const r = callbackFromWords('call me at 11 am', now, rules);
    expect(r.kind).toBe('confirm_day');
    if (r.kind === 'confirm_day') { expect(r.slot.day).toBe(1); expect(r.question).toContain('tomorrow'); }
  });
  it('qualified with no advisor free: a callback within 2 hours', () => {
    const s = callbackWithinTwoHours(now, rules);
    expect(s.day).toBe(0);
    expect(s.h * 60 + s.m - (15 * 60 + 10)).toBeLessThanOrEqual(120);
  });
});
