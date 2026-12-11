/* RR-305 follow-up message preview: shows the text, sends nothing. */
import { describe, expect, it } from 'vitest';
import { defaultRules } from '../types.js';
import { istMoment, slotAt } from '../time.js';
import { MemoryStore } from '../testing/memory-store.js';
import { makeCtx } from '../testing/ctx.js';
import { lead, policy } from './testkit.js';
import { claimsCheck, followUpPreview } from './followup.js';
import { previewFollowUp } from '../people/qualify-commands.js';

const rules = defaultRules();
const now = istMoment('2026-11-22', 11 * 60);

describe('RR-305 follow-up preview', () => {
  it('reflects the outcome and the callback time', () => {
    const cb = slotAt(now, 0, 18 * 60);
    const r = followUpPreview(lead({ outcome: 'callback_requested', lang: 'en' }), policy({ lang: 'en', callbackAt: cb }), rules, now);
    expect(r.kind).toBe('callback');
    expect(r.text).toContain('6:00 PM');
    const pay = followUpPreview(lead({ outcome: 'renewal_agreed', lang: 'en' }), policy({ lang: 'en' }), rules, now);
    expect(pay.kind).toBe('payment');
    expect(pay.text).toContain('(secure payment link)');
    expect(pay.text).not.toMatch(/\{\{/);
  });
  it('says plainly when there is nothing to send', () => {
    expect(followUpPreview(lead({ outcome: 'not_interested' }), policy(), rules, now)).toMatchObject({ kind: null, why: 'No follow-up message for this outcome.' });
    expect(followUpPreview(lead({ outcome: 'renewal_agreed' }), policy({ dnc: true }), rules, now).kind).toBeNull();
  });
  it('sends nothing and calls no messaging API: no effect is recorded', async () => {
    const p = policy({ leadId: 'L1', lang: 'en' });
    const store = new MemoryStore({ docs: { policy: { [p.no]: p }, lead: { L1: lead({ outcome: 'renewal_agreed', lang: 'en' }) } } });
    const t = makeCtx({ now, store });
    const r = await previewFollowUp.run(t.ctx, { leadId: 'L1' });
    expect(r.preview.sent).toBe(false);
    expect(t.effects).toEqual([]);
    expect(t.audits).toEqual([]);
    expect((await store.get('policy', p.no))!.events).toEqual([]);
  });
  it('the content passes the claims check; a message with a claim does not', () => {
    for (const outcome of ['renewal_agreed', 'callback_requested', 'no_answer_voicemail', 'paid'] as const) {
      const r = followUpPreview(lead({ outcome, lang: 'en' }), policy({ lang: 'en', callbackAt: slotAt(now, 0, 18 * 60) }), rules, now);
      if (r.kind) expect(r.check).toEqual({ ok: true, problems: [] });
    }
    expect(claimsCheck('Renew now and get a 10% discount, guaranteed lowest premium').problems).toEqual(['offers a discount', 'makes a promise', 'claims to be the best or cheapest']);
    expect(claimsCheck('Please share the OTP').ok).toBe(false);
  });
});
