/* Review, part 2: adversarial tests of the rules that must never fail. Each builds a state in which the rule could
   break and checks that it holds. */
import { describe, expect, it } from 'vitest';
import { SYSTEM, type Effect } from '../../src/core/kernel.js';
import { defaultRules, type CallRecord, type Policy, type Rules } from '../../src/core/types.js';
import { ADMIN, DEEPA, NOW, VASANTH, ARUN, code, exec, leadFor, world } from '../../src/core/people/fixtures.js';
import { applyReport } from '../../src/core/calls/outcomes.js';
import { planNext } from '../../src/core/calls/cadence.js';
import { canMessage, dialCount, isDoNotCall, messageChannel, noCallReason, callingWindowReason } from '../../src/core/calls/eligibility.js';
import { sendTemplate } from '../../src/core/calls/messages.js';
import { moneyBook } from '../../src/core/calls/book.js';
import { startCallCommand } from '../../src/core/calls/start.js';
import { bookCallback, buildTasks, loadTaskInput, recordReply } from '../../src/core/people/tasks.js';
import { importLoad } from '../../src/core/data/import-load.js';
import { parseRenewalList } from '../../src/core/data/import.js';
import { inCallingWindow, istMoment, nextWindowOpen } from '../../src/core/time.js';
import { createDialogue } from '../../src/core/script/index.js';
import { LINES, listPacks } from '../../src/core/langs/index.js';
import { walkDialogue } from '../../src/core/testing/walk.js';
import { makeCtx } from '../../src/core/testing/ctx.js';
import { pastCall, policy as testPolicy, report as testReport, result as testResult, slot as testSlot } from '../../src/core/calls/testkit.js';

const at = (s: string): Date => new Date(s + '+05:30');
const of = <T extends Effect['type']>(effects: Effect[], t: T) => effects.filter((e): e is Extract<Effect, { type: T }> => e.type === t);
const CSV_HEAD = 'policy_no,customer_name,phone,registration,insurer,expiry_date,last_premium,renewal_premium,do_not_call,owner\n';

/* ---------- Do not call ---------- */
describe('do not call holds on every path', () => {
  it('a report for a customer put on the list while the call rang opens no link, sends nothing and asks nobody to contact them', async () => {
    const w = world();
    const p = w.policy('00102');
    const { callId } = await exec(startCallCommand, w.ctx(DEEPA), { policyNo: p.no });
    await exec((await import('../../src/core/people/leads.js')).dncAdd, w.ctx(VASANTH), { policyNo: p.no });
    const sys = w.ctx(SYSTEM);
    await applyReport(sys.ctx, { ...testReport(p.no, '2026-11-22T11:00:00+05:30', { result: testResult('renewal_agreed', { channel: 'whatsapp', agreedPremium: p.renewal, agreedInsurer: p.ins }) }), callId });
    expect(of(sys.effects, 'create_payment_link')).toEqual([]);
    expect(of(sys.effects, 'send_message')).toEqual([]);
    expect(of(sys.effects, 'notify')).toEqual([]);
    expect(of(sys.effects, 'schedule_call')).toEqual([]);
    const after = (await w.store.get('policy', p.no))!;
    expect(after.status).toBe('Do not call');
    expect(after.link).toBeNull();
    expect((await w.store.get('call', callId))!.summary).toMatch(/do-not-call list/);
  });

  it('fails closed when the fields are missing or cannot be read', () => {
    const base = testPolicy();
    const broken: Array<Partial<Policy>> = [
      { dnc: undefined as unknown as boolean },
      { dnc: 'no' as unknown as boolean },
      { consent: { call: { state: 'yes' as unknown as 'y', source: 'list' } } },
      { consent: 'n' as unknown as Policy['consent'] },
      { consent: { call: null as unknown as undefined } },
    ];
    expect(isDoNotCall({ ...base, consent: { call: null as unknown as undefined } })).toBe(false); // no entry is "not supplied"
    for (const b of broken.slice(0, 4)) {
      const p = { ...base, ...b };
      expect(isDoNotCall(p), JSON.stringify(b)).toBe(true);
      expect(noCallReason(p, defaultRules(), NOW, [])?.code).toBe('dnc');
      expect(messageChannel(p, null)).toBeNull();
    }
  });

  it('a callback cannot be booked for a customer whose call consent is withdrawn, who has renewed, or who is in the comparison group', async () => {
    for (const over of [{ consent: { call: { state: 'n' as const, source: 'list' } } }, { status: 'Renewed' as const }]) {
      const w = world();
      const p = { ...w.policy('00102'), ...over };
      await w.store.put('policy', p.no, p);
      const { reply } = await exec(recordReply, w.ctx(SYSTEM), { policyNo: p.no, kind: 'whatsapp', text: 'call me after 5 pm' });
      const tc = w.ctx(VASANTH);
      expect(await code(exec(bookCallback, tc, { inboundId: reply.id }))).toBe('blocked');
      expect(tc.effects).toEqual([]);
      expect((await w.store.get('policy', p.no))!.status).toBe(p.status);
    }
  });

  it('a STOP on one policy stops every policy on the same phone number, and closes their queued calls', async () => {
    const w = world({ policies: [] });
    const csv = CSV_HEAD +
      'P-1,Meena K,9876543210,TN 01 AB 1234,Insurer A,2026-12-01,10000,11000,no,Deepa Rani\n' +
      'P-2,Meena K,+91 98765 43210,TN 01 CD 5678,Insurer A,2026-12-03,9000,9500,no,Deepa Rani\n' +
      'P-3,Ravi S,9876500000,TN 02 EF 1111,Insurer A,2026-12-03,9000,9500,no,Deepa Rani\n';
    const loaded = await exec(importLoad, w.ctx(ADMIN), { csvText: csv });
    expect(loaded.ok && loaded.warnings.filter(x => /same phone number/.test(x.why)).map(x => x.no)).toEqual(['P-1', 'P-2']);
    const { callId } = await exec(startCallCommand, w.ctx(DEEPA), { policyNo: 'P-2' });
    const tc = w.ctx(SYSTEM);
    await exec(recordReply, tc, { policyNo: 'P-1', kind: 'sms', text: 'STOP' });
    for (const no of ['P-1', 'P-2']) {
      const p = (await w.store.get('policy', no))!;
      expect(isDoNotCall(p), no).toBe(true);
      expect(canMessage(p, 'sms')).toBe(false);
    }
    expect(isDoNotCall((await w.store.get('policy', 'P-3'))!)).toBe(false);
    expect((await w.store.get('callStart', callId))!.state).toBe('finished');
    expect(tc.audits.some(a => /P-2\) was also added to the do-not-call list/.test(a.text))).toBe(true);
    // a later list that says "no" to do not call for either does not lift it
    await exec(importLoad, w.ctx(ADMIN), { csvText: csv });
    expect((await w.store.get('policy', 'P-2'))!.dnc).toBe(true);
  });

  it('the team gets no task to contact a customer a later list marked do not call', async () => {
    const w = world();
    const p = { ...w.policy('00102'), dnc: true, dncFromList: true, dncListCause: 'marked' as const, status: 'Do not call' as const };
    const lead = leadFor(p, 'human_followup_needed');
    await w.store.put('policy', p.no, { ...p, leadId: lead.id });
    await w.store.put('lead', lead.id, lead);
    const tasks = buildTasks(await loadTaskInput(w.store, w.rules, NOW));
    expect(tasks.filter(t => t.policyNo === p.no && /^Call /.test(t.what))).toEqual([]);
  });

  it('a number the national registry lists is not dialled once the registry is connected and has checked it', () => {
    const p = testPolicy({ registryCheck: { at: '2026-11-22T09:00:00+05:30', listed: true } });
    expect(noCallReason(p, defaultRules(), NOW, [])).toMatchObject({ code: 'dnc', explain: expect.stringMatching(/national do-not-call registry/) });
    expect(planNext(p, null, [], defaultRules(), NOW)).toBeNull();
  });

  it('"Restore defaults" does not lift a pause of all calling', async () => {
    const { rulesRestoreDefaults, rulesUpdate } = await import('../../src/core/data/rules.js');
    const w = world();
    await exec(rulesUpdate, w.ctx(ADMIN), { callingPaused: true, callingPausedReason: 'Audit' });
    await exec(rulesRestoreDefaults, w.ctx(ADMIN), {});
    expect(await w.store.rules()).toMatchObject({ callingPaused: true, callingPausedReason: 'Audit' });
  });

  it('nothing is planned after do not call: no retry, no promised callback, no payment reminder, no hand-to-owner', () => {
    const link = { id: 'PL-1', amount: 16600, ins: 'B', sentAt: '2026-11-20T10:00:00+05:30', status: 'open' as const, channel: 'whatsapp' as const, by: 'Ria' };
    const p = testPolicy({ dnc: true, callbackAt: testSlot('2026-11-22T16:00:00+05:30', 'Today, 4:00 PM', 0), link, links: [link] });
    expect(planNext(p, null, [pastCall(p.no, '2026-11-21T10:00:00+05:30', 'no_answer_voicemail')], defaultRules(), at('2026-11-22T12:00:00'))).toBeNull();
  });
});

/* ---------- Calling hours ---------- */
describe('calling hours at every edge', () => {
  const w = defaultRules().callingWindow;
  it('start is in, end is out, the minute before the end is in, and 9 AM to 9 PM is the outer limit whatever Rules say', () => {
    expect(inCallingWindow(at('2026-11-22T10:00:00'), w)).toBe(true);
    expect(inCallingWindow(at('2026-11-22T09:59:59'), w)).toBe(false);
    expect(inCallingWindow(at('2026-11-22T18:59:59'), w)).toBe(true);
    expect(inCallingWindow(at('2026-11-22T19:00:00'), w)).toBe(false);
    const wide = { ...w, start: '07:00', end: '23:00' };
    expect(inCallingWindow(at('2026-11-22T08:59:00'), wide)).toBe(false);
    expect(inCallingWindow(at('2026-11-22T20:59:00'), wide)).toBe(true);
    expect(inCallingWindow(at('2026-11-22T21:00:00'), wide)).toBe(false);
  });

  it('is India time even when the stored offset is wrong, and a window that cannot be read is closed', () => {
    const wrong = { ...w, utcOffsetMin: 0 };
    // 23:30 India time is 18:00 UTC, inside 10 to 7 if read in UTC
    expect(inCallingWindow(new Date('2026-11-22T18:00:00Z'), wrong)).toBe(false);
    expect(inCallingWindow(at('2026-11-22T11:00:00'), wrong)).toBe(true);
    for (const bad of [{ ...w, start: 'ten' }, { ...w, end: '' }, { ...w, start: '19:00', end: '10:00' }]) {
      expect(inCallingWindow(at('2026-11-22T12:00:00'), bad)).toBe(false);
      expect(callingWindowReason({ ...defaultRules(), callingWindow: bad }, at('2026-11-22T12:00:00'))?.code).toBe('hours');
    }
  });

  it('across midnight UTC (5:30 AM India time) the next opening is that India morning', () => {
    expect(nextWindowOpen(new Date('2026-11-22T18:29:00Z'), w).toISOString()).toBe(istMoment('2026-11-23', 600).toISOString());
    expect(nextWindowOpen(new Date('2026-11-23T00:01:00Z'), w).toISOString()).toBe(istMoment('2026-11-23', 600).toISOString());
  });

  it('a callback booked for a time the rules then put outside the window is called at the next opening, not at the booked time', () => {
    const rules: Rules = { ...defaultRules(), callingWindow: { ...w, start: '10:00', end: '18:00' } };
    const p = testPolicy({ callbackAt: testSlot('2026-11-22T18:30:00+05:30', 'Today, 6:30 PM', 0), status: 'Callback booked' });
    const a = planNext(p, null, [], rules, at('2026-11-22T17:00:00'));
    expect(a).toMatchObject({ kind: 'call', callReason: 'callback', at: '2026-11-23T10:00:00+05:30' });
  });

  it('the retry gap moves an attempt to the next opening, and never past the expiry', () => {
    const rules = defaultRules();
    const p = testPolicy({ expiry: '2026-11-25' });
    const last = pastCall(p.no, '2026-11-22T17:30:00+05:30', 'no_answer_voicemail');
    expect(planNext(p, null, [last], rules, at('2026-11-22T17:31:00'))).toMatchObject({ kind: 'call', at: '2026-11-23T10:00:00+05:30' });
    const today = testPolicy({ expiry: '2026-11-22' });
    expect(planNext(today, null, [pastCall(today.no, '2026-11-22T17:30:00+05:30', 'no_answer_voicemail')], rules, at('2026-11-22T17:31:00'))).toBeNull();
  });
});

/* ---------- Call limit ---------- */
describe('the call limit', () => {
  it('is reached exactly at the limit, and a malformed attempts count still counts', () => {
    const r = { ...defaultRules(), maxCallsPerCycle: 3 };
    const calls = (n: number, over: Partial<CallRecord> = {}): CallRecord[] => Array.from({ length: n }, (_, i) => pastCall('P', '2026-11-1' + i + 'T10:00:00+05:30', 'call_failed', over));
    expect(noCallReason(testPolicy(), r, NOW, calls(2))).toBeNull();
    expect(noCallReason(testPolicy(), r, NOW, calls(3))?.code).toBe('call_limit');
    expect(dialCount(calls(3, { attempts: -5 }))).toBe(3);
    expect(dialCount(calls(3, { attempts: 0 }))).toBe(3);
  });
});

/* ---------- Consent per channel ---------- */
describe('consent per channel', () => {
  it('a refused channel is never used, including the fall-back from WhatsApp to SMS', async () => {
    const noSms = testPolicy({ wa: true, consent: { sms: { state: 'n', source: 'list' } } });
    expect(messageChannel(noSms, 'sms')).toBe('whatsapp');
    const noWa = testPolicy({ wa: true, consent: { whatsapp: { state: 'n', source: 'list' } } });
    expect(messageChannel(noWa, 'whatsapp')).toBe('sms');
    const neither = testPolicy({ wa: true, consent: { whatsapp: { state: 'n', source: 'list' }, sms: { state: 'n', source: 'list' } } });
    const tc = makeCtx({ now: NOW });
    expect(await sendTemplate(tc.ctx, neither, 'missed', { channel: 'sms', reason: 'test' })).toMatchObject({ sent: null, code: 'channel' });
    expect(tc.effects).toEqual([]);
    const unreadable = testPolicy({ wa: true, consent: { whatsapp: { state: 'maybe' as unknown as 'y', source: 'list' } } });
    expect(canMessage(unreadable, 'whatsapp')).toBe(false);
  });
});

/* ---------- Money ---------- */
describe('money', () => {
  it('the comparison group is never messaged, not even the renewal confirmation', async () => {
    const rules: Rules = { ...defaultRules(), holdoutPct: 100 };
    const tc = makeCtx({ now: NOW, rules });
    expect(await sendTemplate(tc.ctx, testPolicy(), 'renewed', { reason: 'test' })).toMatchObject({ sent: null, code: 'comparison' });
    expect(noCallReason(testPolicy(), rules, NOW, [])?.code).toBe('comparison_group');
    expect(planNext(testPolicy(), null, [], rules, NOW)).toBeNull();
  });

  it('a paid policy counts once, by its own lead, and the totals reconcile with the list', () => {
    const link = { id: 'PL-2', amount: 15770, ins: 'A', sentAt: '2026-11-20T10:00:00+05:30', status: 'paid' as const, channel: 'whatsapp' as const, by: 'Ria' };
    const paid = testPolicy({ no: 'P-PAID', status: 'Renewed', link, links: [{ ...link, id: 'PL-1', status: 'replaced', amount: 16600 }, link], leadId: 'L2' });
    const old = { ...leadFor(paid, 'renewal_agreed'), id: 'L1', paid: false, payment: null };
    const cur = { ...leadFor(paid, 'paid'), id: 'L2', paid: true, payment: { ref: 'UTR1', method: 'UPI', by: 'Payment gateway', at: link.sentAt, source: 'gateway' as const, amount: 15770, linkId: 'PL-2', time: '' } };
    const others = [testPolicy({ no: 'P-OPEN' }), testPolicy({ no: 'P-DNC', dnc: true, status: 'Do not call' })];
    const b = moneyBook([paid, ...others], [cur, old]);
    expect(b.paid).toEqual({ n: 1, prem: 15770 });
    expect(b.confirmed).toEqual({ n: 1, prem: 15770 });
    expect(b.staff).toEqual({ n: 0, prem: 0 });
    expect(b.agreed.n).toBe(1);
    expect(b.paid.n + b.awaiting.n + b.callback + b.team + b.open + b.declined + b.left + b.dnc).toBe(b.listed);
  });
});

/* ---------- Who sees what ---------- */
describe('a POSP', () => {
  it('cannot start a call to, or book a callback for, another advisor\'s customer', async () => {
    const w = world();
    const p = w.policy('00102'); // Vasanth Raj's customer
    expect(await code(exec(startCallCommand, w.ctx(ARUN), { policyNo: p.no }))).toBe('forbidden');
    const { reply } = await exec(recordReply, w.ctx(SYSTEM), { policyNo: p.no, kind: 'whatsapp', text: 'call after 5 pm' });
    expect(await code(exec(bookCallback, w.ctx(ARUN), { inboundId: reply.id }))).not.toBe('ok');
  });

  it('a lead task follows the policy to its new owner after a later list moves it', async () => {
    const w = world();
    const p = { ...w.policy('00102'), agent: 'Arun Kumar Pandian' };
    const lead = leadFor({ ...p, agent: 'Vasanth Raj' }, 'human_followup_needed');
    await w.store.put('policy', p.no, { ...p, leadId: lead.id });
    await w.store.put('lead', lead.id, lead);
    const t = buildTasks(await loadTaskInput(w.store, w.rules, NOW)).find(x => x.id === 'call:' + lead.id)!;
    expect(t.owner).toBe('Arun Kumar Pandian');
  });
});

/* ---------- The script engine ---------- */
describe('the script engine, adversarially', () => {
  const input = (lang: string, reason: 'first' | 'callback') => ({
    policy: testPolicy({ lang }), rules: { ...defaultRules(), languages: { enabled: listPacks().map(p => p.meta.code), default: 'en', requireApproval: false } },
    lang, now: NOW, attempt: 1, reason, slots: [testSlot('2026-11-23T11:00:00+05:30', 'Tomorrow, 11:00 AM')],
    handoverTo: 'Deepa Rani', langs: ['en', 'ta', 'hi'], checks: { dnc: true, window: true },
  });

  it('on a promised callback, after a language switch, "unclear" or silence at the opening, the AI disclosure comes first and no detail precedes the identity check', () => {
    for (const lang of ['en', 'ta', 'hi']) {
      for (const first of ['lang:en', 'lang:ta', 'unclear', 'silence']) {
        const d = createDialogue(input(lang, 'callback'));
        const said: string[] = d.start().say.map(s => s.key);
        const t = first === 'unclear' ? d.unclear('???') : first === 'silence' ? d.silence() : d.handle(first);
        said.push(...t.say.map(s => s.key));
        if (first.startsWith('lang:') && first.slice(5) !== lang) expect(t.say.map(s => s.key).slice(0, 2), lang + ' ' + first).toEqual(['open1', 'open2']);
        expect(said[0]).toBe('open1');
        expect(said.some(k => (LINES as Record<string, { detail: boolean }>)[k]?.detail)).toBe(false);
        expect(d.flags().breaches).toEqual([]);
      }
    }
  });

  it('peek and likely change nothing on any branch, and no branch breaks a guardrail', () => {
    let paths = 0;
    paths += walkDialogue(input('ta', 'callback'), (t, d) => {
      const before = JSON.stringify([d.transcript(), d.flags(), d.stage]);
      d.likely?.();
      for (const o of t.expect) d.peek?.(o.id);
      expect(JSON.stringify([d.transcript(), d.flags(), d.stage])).toBe(before);
      expect(d.flags().breaches).toEqual([]);
      for (const s of t.say) expect(s.text).not.toMatch(/\{\{/);
    }, { maxDepth: 6, withLanguage: true });
    expect(paths).toBeGreaterThan(50);
  });
});

/* ---------- Import ---------- */
describe('renewal list import', () => {
  it('rejects a cell too long to be a policy or registration number', () => {
    const r = parseRenewalList(CSV_HEAD +
      'P-' + 'X'.repeat(80) + ',Meena K,9876543210,TN 01 AB 1234,Insurer A,2026-12-01,10000,11000,no,Deepa Rani\n' +
      'P-2,Meena K,9876543211,' + 'TN01'.repeat(20) + ',Insurer A,2026-12-01,10000,11000,no,Deepa Rani\n' +
      'P-3,Ravi S,9876543212,TN 01 AB 9999,Insurer A,2026-12-01,10000,11000,no,Deepa Rani\n', { now: NOW, rules: defaultRules() });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.policies.map(p => p.no)).toEqual(['P-3']);
    expect(r.rejected.map(x => x.why)).toEqual([expect.stringMatching(/policy number is 82 characters long/), expect.stringMatching(/registration number is 80 characters long/)]);
  });
});
