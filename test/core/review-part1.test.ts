/* Review, part 1: the rules added in the core review (pause of all calling, languages that need approval, no raw
   placeholder in a stored message, queued calls closed when cancelled, erasing a customer, the closing line and
   the payment reminder). Each test says what must and must not happen. */
import { describe, expect, it } from 'vitest';
import { SYSTEM, type Actor, type CallReport, type Effect } from '../../src/core/kernel.js';
import { defaultRules, OUTCOME_CODES, type CallOutcomeCode, type Policy, type Rules } from '../../src/core/types.js';
import { ADMIN, DEEPA, NOW, VASANTH, callFor, code, exec, leadFor, world } from '../../src/core/people/fixtures.js';
import { rulesUpdate } from '../../src/core/data/rules.js';
import { startCallCommand, runPlanned, buildDialogueInput } from '../../src/core/calls/start.js';
import { applyReport } from '../../src/core/calls/outcomes.js';
import { planNext } from '../../src/core/calls/cadence.js';
import { canMessage, noCallReason } from '../../src/core/calls/eligibility.js';
import { messagesAfter, sendTemplate } from '../../src/core/calls/messages.js';
import { recordPayment } from '../../src/core/calls/payments.js';
import { approveScript, scriptVersion, speakableLangs } from '../../src/core/compliance/script.js';
import { eraseRecord, forgetRecord } from '../../src/core/compliance/record.js';
import { dncAdd, pause } from '../../src/core/people/leads.js';
import { importLoad } from '../../src/core/data/import-load.js';
import { checkPack, closingLine, getPack, LINES, listPacks, MESSAGE_KEYS, fill, type MessageKey } from '../../src/core/langs/index.js';
import { renderMessage } from '../../src/core/langs/render.js';
import { makeCtx } from '../../src/core/testing/ctx.js';
import { MemoryStore } from '../../src/core/testing/memory-store.js';
import { policy as testPolicy, result as testResult, report as testReport, slot as testSlot } from '../../src/core/calls/testkit.js';

const at = (s: string): Date => new Date(s + '+05:30');
const sends = (effects: Effect[]) => effects.filter((e): e is Extract<Effect, { type: 'send_message' }> => e.type === 'send_message');

/* ---------- 1. Stop all calling at once ---------- */
describe('callingPaused: stop all calling at once', () => {
  it('is set and cleared by an administrator only, with who, when and why, and a plain Activity entry each time', async () => {
    const w = world();
    expect(await code(exec(rulesUpdate, w.ctx(DEEPA), { callingPaused: true }))).toBe('forbidden');
    const tc = w.ctx(ADMIN);
    const r = await exec(rulesUpdate, tc, { callingPaused: true, callingPausedReason: 'Regulator query on call scripts' });
    expect(r.rules).toMatchObject({ callingPaused: true, callingPausedReason: 'Regulator query on call scripts', callingPausedBy: ADMIN.name, callingPausedAt: '2026-11-22T11:00:00+05:30' });
    expect(tc.audits.map(a => a.text)).toEqual([expect.stringMatching(/^All calling paused by .+: Regulator query on call scripts\. Ria dials nobody and no message goes to any customer until calling is resumed\. Calls already in progress finish\.$/)]);
    const tc2 = w.ctx(ADMIN);
    const r2 = await exec(rulesUpdate, tc2, { callingPaused: false });
    expect(r2.rules).toMatchObject({ callingPaused: false, callingPausedReason: '', callingPausedBy: '', callingPausedAt: null });
    expect(tc2.audits.map(a => a.text)).toEqual(['All calling resumed. Calls and messages go out again as planned, inside calling hours.']);
  });

  it('refuses every call and message with one plain reason, whatever else says so', async () => {
    const w = world({ rules: { callingPaused: true, callingPausedReason: 'Audit', callingPausedBy: 'Lalitha Sekar' } });
    const p = w.policy('00102');
    const why = noCallReason(p, w.rules, NOW, []);
    expect(why).toMatchObject({ code: 'calling_paused', word: 'Calling paused' });
    expect(why!.explain).toBe('All calling is paused by Lalitha Sekar: Audit. Ria dials nobody and no message goes out until an administrator resumes calling on the Rules screen.');
    // a reason true of this customer is more specific than the pause of all calling, so it is the one shown
    expect(noCallReason({ ...p, dnc: true }, w.rules, NOW, [])?.code).toBe('dnc');
    expect(noCallReason({ ...p, status: 'Renewed' }, w.rules, NOW, [])?.code).toBe('renewed');
    const tc = w.ctx(DEEPA);
    await expect(exec(startCallCommand, tc, { policyNo: p.no })).rejects.toThrow(why!.explain);
    expect(tc.effects).toEqual([]);
    expect(await w.store.list('callStart')).toEqual([]);
    // the planner plans nothing, so the scheduler runs nothing
    expect(planNext(p, null, [], w.rules, NOW)).toBeNull();
    const sys = w.ctx(SYSTEM);
    expect(await runPlanned(sys.ctx, p.no)).toEqual({ done: 'nothing', next: null });
    // no message on any channel, including the check the sender makes at send time
    expect(canMessage(p, 'whatsapp', w.rules)).toBe(false);
    expect(canMessage(p, 'sms', w.rules)).toBe(false);
    const out = await sendTemplate(sys.ctx, p, 'missed', { reason: 'test' });
    expect(out).toMatchObject({ sent: null, code: 'paused' });
    expect(sys.effects).toEqual([]);
  });

  it('does not cut a call already in progress: its report is recorded, but no link message or follow-up goes out', async () => {
    const w = world();
    const p = w.policy('00102');
    const tc = w.ctx(DEEPA);
    const { callId } = await exec(startCallCommand, tc, { policyNo: p.no });
    await exec(rulesUpdate, w.ctx(ADMIN), { callingPaused: true });
    expect((await w.store.get('callStart', callId))!.state).toBe('dialling');
    const sys = w.ctx(SYSTEM);
    sys.ctx.rules = await w.store.rules();
    const rep: CallReport = { ...testReport(p.no, '2026-11-22T11:00:00+05:30', { result: testResult('renewal_agreed', { channel: 'whatsapp', agreedPremium: p.renewal, agreedInsurer: p.ins }) }), callId };
    await applyReport(sys.ctx, rep);
    expect(await w.store.get('call', callId)).toBeDefined();
    expect(sends(sys.effects)).toEqual([]);
    expect(sys.effects.filter(e => e.type === 'schedule_call')).toEqual([]);
  });
});

/* ---------- 2. Languages need approval ---------- */
async function approve(w: ReturnType<typeof world>, lang: string): Promise<void> {
  const tc = w.ctx(ADMIN);
  const version = scriptVersion(getPack(lang), tc.ctx.rules, await w.store.list('policy'));
  await exec(approveScript, tc, { lang, version });
}

describe('languages.requireApproval', () => {
  const strict: Partial<Rules> = { languages: { enabled: ['en', 'ta'], default: 'en', requireApproval: true } };

  it('with approval required, nothing is dialled and the reason says to approve a script', async () => {
    const w = world({ rules: strict });
    const p = w.policy('00102');
    expect(await speakableLangs(w.ctx(SYSTEM).ctx)).toEqual([]);
    const tc = w.ctx(DEEPA);
    await expect(exec(startCallCommand, tc, { policyNo: p.no })).rejects.toThrow('No call language has an approved script, so Ria cannot call or send messages. An administrator approves the script of English or Tamil on the Script screen first.');
    expect(tc.effects).toEqual([]);
    expect(await w.store.list('callStart')).toEqual([]);
  });

  it('a missing setting counts as required', async () => {
    const rules = { ...defaultRules(), languages: { enabled: ['en', 'ta'], default: 'en' } } as Rules;
    const w = world({ rules });
    expect(await speakableLangs(w.ctx(SYSTEM).ctx)).toEqual([]);
  });

  it('a Tamil customer is called in English when only English is approved, and may not switch to Tamil', async () => {
    const w = world({ rules: strict });
    await approve(w, 'en');
    const p = w.policy('00102');
    expect(p.lang).toBe('ta');
    const input = await buildDialogueInput(w.ctx(DEEPA).ctx, p);
    expect(input.lang).toBe('en');
    expect(input.langs).toEqual(['en']);
    // asking for Tamil by hand is refused with the reason
    await expect(exec(startCallCommand, w.ctx(DEEPA), { policyNo: p.no, lang: 'ta' })).rejects.toThrow(/Tamil script is not switched on or not approved/);
    const r = await exec(startCallCommand, w.ctx(DEEPA), { policyNo: p.no });
    expect(r.lang).toBe('en');
  });

  it('an approval stops counting when the wording changes (a broker rename) and calls stop again', async () => {
    const w = world({ rules: strict });
    await approve(w, 'en');
    await exec(rulesUpdate, w.ctx(ADMIN), { brokerName: 'Another Broker' });
    expect(await speakableLangs({ store: w.store, rules: await w.store.rules() })).toEqual([]);
  });

  it('messages follow the same rule: the customer\'s language if approved, else the default, else none', async () => {
    const w = world({ rules: strict });
    const p = w.policy('00102');
    const sys = w.ctx(SYSTEM);
    expect(await sendTemplate(sys.ctx, p, 'missed', { reason: 'test' })).toMatchObject({ sent: null, code: 'language' });
    expect(sends(sys.effects)).toEqual([]);
    await approve(w, 'en');
    const out = await sendTemplate(w.ctx(SYSTEM).ctx, p, 'missed', { reason: 'test' });
    expect(out.sent?.lang).toBe('en');
    await approve(w, 'ta');
    expect((await sendTemplate(w.ctx(SYSTEM).ctx, p, 'missed', { reason: 'test' })).sent?.lang).toBe('ta');
  });
});

/* ---------- 3. No raw placeholder in a stored message ---------- */
describe('message wording never shows a raw placeholder', () => {
  const outcomes = OUTCOME_CODES.filter((o): o is CallOutcomeCode => o !== 'paid');

  it('every template in every pack, after every outcome and for the reminder, is stored without {{', async () => {
    for (const pack of listPacks()) {
      const rules: Rules = { ...defaultRules(), languages: { enabled: listPacks().map(p => p.meta.code), default: 'en', requireApproval: false } };
      for (const outcome of outcomes) {
        const res = testResult(outcome, { lang: pack.meta.code, slot: testSlot('2026-11-23T11:00:00+05:30', 'Tomorrow, 11:00 AM'), channel: 'sms', detailsRequested: true });
        const kinds = new Set<MessageKey>([...messagesAfter(outcome, res, true).map(m => m.kind), 'renewed', 'reminder']);
        for (const kind of kinds) {
          const store = new MemoryStore({ rules });
          const tc = makeCtx({ now: at('2026-11-22T11:00:00'), rules, store });
          const p = testPolicy({ lang: pack.meta.code, wa: true });
          const link = { id: 'PL-000001', amount: p.renewal, ins: p.ins, sentAt: '2026-11-22T11:00:00+05:30', status: 'open' as const, channel: 'sms' as const, by: 'Ria' };
          const out = await sendTemplate(tc.ctx, p, kind, { lang: pack.meta.code, reason: 'test', link, slot: res.slot, quote: p.quotes[0] });
          expect(out.sent, pack.meta.code + ' ' + outcome + ' ' + kind + ': ' + (out.why ?? '')).not.toBeNull();
          expect(out.sent!.text, pack.meta.code + ' ' + kind).not.toMatch(/\{\{/);
          if (pack.messages[kind].includes('{{payment_link}}')) {
            expect(out.sent!.text).toContain('(secure payment link)');
            expect(out.sent!.linkId).toBe('PL-000001');
            // the sender's wording: the address it gets from the provider for the link id fills the rest
            const e = sends(tc.effects)[0];
            expect(e.vars.link_id).toBe('PL-000001');
            expect(renderMessage(pack, kind, { ...e.vars, payment_link: 'https://pay.example.in/r/PL-000001' })).not.toMatch(/\{\{/);
          }
        }
      }
    }
  });

  it('a callback confirmation without a time is not sent rather than sent with a gap', async () => {
    expect(messagesAfter('callback_requested', testResult('callback_requested', { slot: null }), false).map(m => m.kind)).toEqual([]);
    const tc = makeCtx({ now: at('2026-11-22T11:00:00') });
    const out = await sendTemplate(tc.ctx, testPolicy({ lang: 'en' }), 'callback', { reason: 'test' });
    expect(out).toMatchObject({ sent: null, code: 'value', why: 'the message has no value for callback_time' });
    expect(tc.effects).toEqual([]);
  });
});

/* ---------- 4. A cancelled queued call is closed at once ---------- */
describe('a queued call that is cancelled is closed in the core with the reason', () => {
  async function queued(): Promise<{ w: ReturnType<typeof world>; p: Policy; callId: string }> {
    const w = world();
    const p = w.policy('00102');
    const { callId } = await exec(startCallCommand, w.ctx(DEEPA), { policyNo: p.no });
    return { w, p, callId };
  }

  it('do not call', async () => {
    const { w, p, callId } = await queued();
    const tc = w.ctx(VASANTH);
    await exec(dncAdd, tc, { policyNo: p.no });
    expect(await w.store.get('callStart', callId)).toMatchObject({ state: 'finished', cancelled: { by: VASANTH.name, reason: 'the customer was put on the do-not-call list' } });
    expect(tc.audits.some(a => /was not made: it was cancelled before it was dialled, because the customer was put on the do-not-call list/.test(a.text))).toBe(true);
  });

  it('paused for this customer', async () => {
    const { w, p, callId } = await queued();
    const lead = leadFor(p, 'callback_requested');
    await w.store.put('lead', lead.id, lead);
    await exec(pause, w.ctx(VASANTH), { leadId: lead.id });
    expect((await w.store.get('callStart', callId))!.cancelled?.reason).toBe('Ria was paused for this customer by ' + VASANTH.name);
  });

  it('payment received', async () => {
    const { w, p, callId } = await queued();
    const link = { id: 'PL-000009', policyNo: p.no, amount: p.renewal, ins: p.ins, sentAt: '2026-11-21T11:00:00+05:30', status: 'open' as const, channel: 'whatsapp' as const, by: 'Ria' };
    const lead = leadFor(p, 'renewal_agreed', { link });
    await w.store.put('lead', lead.id, lead);
    await w.store.put('policy', p.no, { ...(await w.store.get('policy', p.no))!, link, links: [link], leadId: lead.id });
    await exec(recordPayment, w.ctx(DEEPA), { leadId: lead.id, ref: 'UTR12345', method: 'UPI' });
    expect((await w.store.get('callStart', callId))!.cancelled?.reason).toBe('the renewal was paid');
  });
});

/* ---------- 5. Forgetting a customer ---------- */
describe('records.erase: forgetting a customer', () => {
  it('erases what the core owns, keeps the policy number and do-not-call mark, and lists what the server deletes', async () => {
    const w0 = world();
    const p = w0.policy('00102');
    const lead = leadFor(p, 'callback_requested');
    const w = world({ leads: [lead], calls: [callFor(p, { recordingRef: 'rec-9' })], policies: w0.policies });
    const plan = (await exec(forgetRecord, w.ctx(ADMIN), { policyNo: p.no })).plan;
    expect(plan.keep.map(k => k.what)).toEqual(expect.arrayContaining(['Policy number and the do-not-call mark', 'Activity entries']));
    expect(await code(exec(eraseRecord, w.ctx(DEEPA), { policyNo: p.no, confirm: true }))).toBe('forbidden');
    expect(await code(exec(eraseRecord, w.ctx(ADMIN), { policyNo: p.no }))).toBe('bad_request');
    const tc = w.ctx(ADMIN);
    const out = await exec(eraseRecord, tc, { policyNo: p.no, confirm: true });
    expect(out.outside.map(x => [x.kind, x.id])).toEqual([['recording', 'rec-9'], ['phone', p.no], ['audio_cache', p.no]]);
    const after = (await w.store.get('policy', p.no))!;
    expect(after).toMatchObject({ no: p.no, name: 'Forgotten customer', phone: '', reg: '', vehicle: '', dnc: true, dncFromList: false, status: 'Do not call', expiry: p.expiry });
    expect(after.nameTa).toBeUndefined();
    expect(JSON.stringify(after)).not.toContain('Priya');
    const l = (await w.store.get('lead', lead.id))!;
    expect(JSON.stringify(l)).not.toContain('Priya');
    const c = (await w.store.list('call', { where: { policyNo: p.no } }))[0];
    expect(c.name).toBe('Forgotten customer');
    expect(c.recordingRef).toBeUndefined();
    expect(JSON.stringify(c.log)).not.toContain('Priya');
    expect(tc.audits).toHaveLength(1);
    expect(tc.audits[0].text).not.toContain('Priya');
    expect(tc.audits[0].text).toMatch(/Activity entries written before this keep the name as written/);
    // never contacted again
    expect(noCallReason(after, w.rules, NOW, [])?.code).toBe('dnc');
    expect(canMessage(after, 'sms')).toBe(false);
  });

  it('a later renewal list does not bring the customer back, and the number is not handed to the server again', async () => {
    const w = world({ policies: [] });
    const csv = 'policy_no,customer_name,phone,registration,insurer,expiry_date,last_premium,renewal_premium,do_not_call,owner\n' +
      'P-1,Meena K,9876543210,TN 01 AB 1234,Insurer A,2026-12-01,10000,11000,no,Deepa Rani\n';
    await exec(importLoad, w.ctx(ADMIN), { csvText: csv });
    await exec(eraseRecord, w.ctx(ADMIN), { policyNo: 'P-1', confirm: true });
    const again = await exec(importLoad, w.ctx(ADMIN), { csvText: csv });
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.secrets).toEqual([]);
    expect(again.warnings.some(x => /asked to be forgotten/.test(x.why))).toBe(true);
    const p = (await w.store.get('policy', 'P-1'))!;
    expect(p.name).toBe('Forgotten customer');
    expect(p.dnc).toBe(true);
  });
});

/* ---------- 6 and 7. The closing line and the payment reminder in every pack ---------- */
describe('the closing line for a call that must end early, and the payment reminder', () => {
  it('every pack has both, checkPack is clean, and drafts are marked unreviewed', () => {
    expect(LINES.endEarly).toMatchObject({ personal: false, detail: false });
    expect(MESSAGE_KEYS).toContain('reminder');
    for (const pack of listPacks()) {
      expect(checkPack(pack), pack.meta.code).toMatchObject({ ok: true });
      expect(pack.meta.unreviewed, pack.meta.code).toEqual(expect.arrayContaining(['endEarly', 'message.reminder']));
      const line = closingLine(pack.meta.code)!;
      expect(line).toMatchObject({ key: 'endEarly', lang: pack.meta.code, personal: false });
      expect(line.text).not.toMatch(/\{\{/);
    }
    expect(closingLine('en')!.text).toBe('I\'m sorry, I have to end this call now. We will call you again. Thank you.');
    expect(closingLine('xx')).toBeUndefined();
    expect(fill(getPack('en').messages.reminder, {}, false).text).toMatch(/still open/);
  });

  it('the planner and the scheduler send the reminder template, not the payment one, once', async () => {
    const w = world();
    const p = w.policy('00110');
    const link = { id: 'PL-000003', policyNo: p.no, amount: p.renewal, ins: p.ins, sentAt: '2026-11-21T10:00:00+05:30', status: 'open' as const, channel: 'whatsapp' as const, by: 'Ria', reminderAt: null, handedAt: null };
    await w.store.put('policy', p.no, { ...p, link, links: [link], status: 'Link sent' });
    const sys = w.ctx(SYSTEM);
    const r = await runPlanned(sys.ctx, p.no);
    expect(r).toMatchObject({ done: 'message', action: { template: 'reminder' } });
    expect(sends(sys.effects).map(e => e.template)).toEqual(['reminder']);
    expect((await w.store.get('policy', p.no))!.link!.reminderAt).toBe('2026-11-22T11:00:00+05:30');
    const again = w.ctx(SYSTEM);
    await runPlanned(again.ctx, p.no);
    expect(sends(again.effects)).toEqual([]);
  });
});

export type { Actor };
