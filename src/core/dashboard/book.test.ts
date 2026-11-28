import { describe, expect, it } from 'vitest';
import type { Actor } from '../kernel.js';
import { defaultRules, type Rules } from '../types.js';
import type { LeadPayment } from '../types.calls.js';
import { computeBook, type BookInput } from './book.js';
import { renewalsHeader } from './renewals.js';
import { call, lead, link, NOW, policy } from '../data/test/fixtures.js';

const ADMIN: Actor = { id: 'a', name: 'Deepa Rani', role: 'admin' };
const POSP: Actor = { id: 'p', name: 'Vasanth Raj', role: 'posp' };
const pay = (source: LeadPayment['source'], ref = 'UTR1'): LeadPayment => ({ ref, method: 'UPI', by: source === 'staff' ? 'Deepa Rani' : 'Payment gateway', at: '', source, amount: 0, linkId: null, time: '21 Nov 2026, 10:00 AM IST' });

function book(over: Partial<BookInput> = {}, rules: Rules = defaultRules()) {
  const p1 = policy('P-0001', { status: 'Renewed', link: link('L1', 16000, 'paid'), links: [link('L0', 16000, 'replaced'), link('L1', 16000, 'paid')], counted: { reached: true, positive: true, link: true } });
  const p2 = policy('P-0002', { status: 'Renewed', link: link('L2', 9000, 'paid'), links: [link('L2', 9000, 'paid')], counted: { reached: true, positive: true, link: true } });
  const p3 = policy('P-0003', { status: 'Link sent', link: link('L3', 21000, 'open'), links: [link('L3', 21000, 'open')], agent: 'Arun Kumar Pandian', counted: { reached: true, positive: true, link: true } });
  const p4 = policy('P-0004', { status: 'Callback booked', counted: { reached: true, positive: true, link: false } });
  const p5 = policy('P-0005', { dnc: true, status: 'Do not call' });
  const p6 = policy('P-0006', { status: 'Not interested', counted: { reached: true, positive: false, link: false } });
  const p7 = policy('P-0007');
  return computeBook({
    now: NOW, rules, actor: ADMIN,
    policies: [p1, p2, p3, p4, p5, p6, p7],
    leads: [lead('P-0001', { paid: true, payment: pay('gateway') }), lead('P-0002', { paid: true, payment: pay('staff', '') }), lead('P-0003', { agent: 'Arun Kumar Pandian' }), lead('P-0004', { temp: 'warm' })],
    calls: [
      // P-0001 agreed twice (the first link was replaced): it still counts once
      call('C-1', 'P-0001', { at: '2026-11-20T10:00:00+05:30', secs: 90 }), call('C-2', 'P-0001', { secs: 60 }),
      call('C-3', 'P-0002', { secs: 120 }), call('C-4', 'P-0003', { agent: 'Arun Kumar Pandian', secs: 180 }),
      call('C-5', 'P-0004', { outcome: 'callback_requested', secs: 30 }),
      call('C-6', 'P-0007', { outcome: 'no_answer_voicemail', connected: false, secs: 0, attempts: 3 }),
    ],
    ...over,
  });
}

describe('dashboard totals', () => {
  it('reconcile: agreed = paid + awaiting payment, in policies and rupees, counted by policy', () => {
    const b = book();
    expect(b.paid).toEqual({ n: 2, prem: 25000 });
    expect(b.awaiting).toEqual({ n: 1, prem: 21000 });
    expect(b.agreed).toEqual({ n: b.paid.n + b.awaiting.n, prem: b.paid.prem + b.awaiting.prem });
    expect(b.calls.agreements).toBe(4);
    expect(b.agreed.n).toBe(3);
    expect(b.replaced).toBe(1);
  });
  it('splits paid into confirmed by the gateway or insurer and recorded by staff', () => {
    const b = book();
    expect(b.confirmed).toEqual({ n: 1, prem: 16000 });
    expect(b.staff).toEqual({ n: 1, prem: 9000 });
    expect(b.confirmed.n + b.staff.n).toBe(b.paid.n);
    expect(b.noRef).toBe(1);
    expect(b.staffRows[0].policyNo).toBe('P-0002');
  });
  it('places every policy once', () => {
    const b = book();
    expect(b.paid.n + b.awaiting.n + b.callback + b.team + b.open + b.declined + b.left + b.dnc).toBe(b.due);
    expect(b.reached).toBe(5);
    expect(b.interested).toBe(4);
    expect(b.funnel.map((f) => f.n)).toEqual([7, 5, 4, 3, 2]);
    expect(b.list.collect.n).toBe(b.list.awaiting.n + b.list.notAgreed.n);
    expect(b.list.collect.n).toBe(b.list.onLeads.n + b.list.noLead.n);
  });
  it('counts calls as activity: every attempt, connected ones and their minutes', () => {
    const b = book();
    expect(b.calls.made).toBe(8);
    expect(b.calls.connected).toBe(5);
    expect(b.calls.connectedSecs).toBe(480);
    expect(b.calls.days.at(-1)).toEqual({ date: '2026-11-21', calls: 7, connected: 4 });
  });
  it('a POSP sees figures for their own customers only', () => {
    const b = book({ actor: POSP });
    expect(b.mine).toBe(true);
    expect(b.due).toBe(6);
    expect(b.awaiting.n).toBe(0);
    expect(b.calls.connected).toBe(4);
  });
});

describe('brokerage and cost', () => {
  it('show nothing until the broker enters figures', () => {
    const b = book();
    expect(b.money.brokerageOnPaid).toBeNull();
    expect(b.money.cost.amount).toBeNull();
    expect(b.money.cost.basis).toBe('none');
  });
  it('use the broker\'s brokerage rate and cost per minute when there is no measured usage', () => {
    const b = book({}, { ...defaultRules(), money: { brokeragePct: 15, costPerMinute: 6, pilotFee: 1000 } });
    expect(b.money.brokerageOnPaid).toBe(3750);
    expect(b.money.brokerageOnAwaiting).toBe(3150);
    expect(b.money.cost.basis).toBe('per_minute');
    expect(b.money.cost.amount).toBe(48 + 1000);
    expect(b.money.cost.words).toBe('8 connected minutes at ₹6 a minute (your figure), plus the ₹1,000 fee.');
    expect(b.money.costPerPaid).toBe(524);
  });
  it('price measured usage with the provider price table, and say so', () => {
    const usage = { telephonySec: 120, sttSec: 60, ttsChars: 2000, ttsCachedChars: 5000, llmCalls: 2 };
    const prices = { telephonyPerMinute: 0.5, sttPerMinute: 0.49, ttsPer1000Chars: 2.5, llmPerCall: 0.02, source: 'list prices, November 2026' };
    const calls = [call('C-1', 'P-0001', { usage }), call('C-2', 'P-0002', { usage })];
    const b = book({ calls, prices }, { ...defaultRules(), money: { costPerMinute: 6 } });
    expect(b.money.cost.basis).toBe('measured');
    // per call: 2 min x 0.5 + 1 min x 0.49 + 2 x 2.5 + 2 x 0.02 = 6.53
    expect(b.money.cost.parts!.tts).toBeCloseTo(10);
    expect(b.money.cost.amount).toBe(13);
    expect(b.money.cost.words).toMatch(/^Measured usage on 2 calls: 4 telephony minutes, 2 speech-to-text minutes, 4,000 characters synthesized \(10,000 more served from the cache\), 4 model calls, at list prices, November 2026\.$/);
  });
  it('fall back to the per-minute figure only for calls without usage', () => {
    const usage = { telephonySec: 60, sttSec: 30, ttsChars: 1000, ttsCachedChars: 0, llmCalls: 0 };
    const prices = { telephonyPerMinute: 1, sttPerMinute: 1, ttsPer1000Chars: 1, llmPerCall: 0, source: 'test prices' };
    const calls = [call('C-1', 'P-0001', { usage }), call('C-2', 'P-0002', { secs: 120 })];
    const b = book({ calls, prices }, { ...defaultRules(), money: { costPerMinute: 6 } });
    expect(b.money.cost.basis).toBe('mixed');
    expect(b.money.cost.amount).toBe(Math.round(1 + 0.5 + 1 + 12));
  });
});

describe('the comparison group', () => {
  it('compares paid share in Ria\'s group and the held-back group', () => {
    const b = book({}, { ...defaultRules(), holdoutPct: 50 });
    expect(b.comparison).not.toBeNull();
    expect(b.comparison!.ria.n + b.comparison!.held.n).toBe(7);
    expect(b.comparison!.note).toMatch(/not yet reliable/);
    expect(book().comparison).toBeNull();
  });
});

describe('Renewals header', () => {
  it('counts the band figures for the filter', () => {
    const ps = [
      policy('P-1', { expiry: '2026-11-25' }), policy('P-2', { expiry: '2026-12-15', status: 'Link sent', link: link('L', 16000, 'open') }),
      policy('P-3', { expiry: '2026-11-23', dnc: true }), policy('P-4', { expiry: '2026-11-27', status: 'Renewed' }),
      policy('P-5', { expiry: '2026-11-24', agent: 'Arun Kumar Pandian', callbackAt: { at: '', date: '', day: 0, h: 16, m: 0, en: 'Today, 4:00 PM' } }),
    ];
    const h = renewalsHeader(ps, { bucket: 30 }, { actor: ADMIN, now: NOW });
    expect(h.shown).toBe(5);
    expect(h.toCollect).toBe(16000 * 3);
    expect(h.openCount).toBe(3);
    expect(h.linksOpen).toBe(1);
    expect(h.callbacks).toBe(1);
    expect(h.soon).toBe(4);
    expect(h.soonNotAgreed).toBe(2);
    expect(h.perBucket).toEqual({ 30: 5, 15: 4, 7: 4 });
    const mine = renewalsHeader(ps, { bucket: 7, search: 'p-1' }, { actor: POSP, now: NOW });
    expect(mine.all).toBe(4);
    expect(mine.shown).toBe(1);
  });
});

describe('Ria calls again', () => {
  it('does not count customers in the comparison group, who are never called; they are counted apart', async () => {
    const { inComparisonGroup } = await import('../calls/holdout.js');
    const nos = Array.from({ length: 40 }, (_, i) => 'Q-' + String(i + 1).padStart(4, '0'));
    const rules = { ...defaultRules(), holdoutPct: 20 };
    const b = computeBook({ now: NOW, rules, actor: ADMIN, policies: nos.map(no => policy(no)), leads: [], calls: [] });
    const held = nos.filter(n => inComparisonGroup(n, 20)).length;
    expect(held).toBeGreaterThan(0);
    expect(b.held).toBe(held);
    expect(b.open).toBe(40 - held);
    expect(b.open + b.held).toBe(b.due);
  });
});
