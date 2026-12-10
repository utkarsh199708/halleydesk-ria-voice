/* RR-294 to RR-305 on the Leads screen: the card shows the score, outcome chip, slots with evidence, review buttons,
   the advisor brief and the follow-up preview, from what the server sends. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { defaultRules } from '../../src/core/types.js';
import { policy, lead as mkLead } from '../../src/core/calls/testkit.js';
import { qualifyCall } from '../../src/core/scoring/lead-qual.js';
import { advisorBrief, advisorOffer } from '../../src/core/people/advisor.js';
import { followUpPreview } from '../../src/core/calls/followup.js';

const source = readFileSync(new URL('../../web-src/js/leads.js', import.meta.url), 'utf8');
const now = new Date('2026-11-22T05:00:00Z');

function screen(canReview: boolean) {
  const ctx = vm.createContext({
    document: { addEventListener() {} }, S: { ui: {} }, CONFIG: { team: {}, agentVoiceName: 'Ria' },
    esc: (s: unknown) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'), inr: (n: number) => '₹' + n.toLocaleString('en-IN'),
    toneClass: (t: string) => 'p-' + t, can: () => canReview, tmWhenLower: () => 'today',
  });
  vm.runInContext(source, ctx, { filename: 'leads.js' });
  return ctx;
}

describe('lead card qualification', () => {
  const rules = defaultRules();
  const p = policy({ lang: 'en' });
  const log = [
    { t: 'line' as const, who: 'cust' as const, text: 'Yes speaking', intent: 'me', at: 4 },
    { t: 'line' as const, who: 'cust' as const, text: 'Hmm, ok renew', intent: 'renew', confidence: 0.5, at: 12 },
    { t: 'line' as const, who: 'cust' as const, text: 'yes maybe', intent: 'renew', confidence: 0.55, at: 20 },
  ];
  const q = qualifyCall({ id: 'C-1', log, result: null, outcome: 'renewal_agreed' }, { policy: p, rules, now });
  const l = { ...mkLead({ outcome: 'renewal_agreed', lang: 'en', qualification: q, summary: 'Agreed.' }),
    review: { waiting: true, why: ['An answer was unclear even after asking again'] },
    brief: advisorBrief(p, { summary: 'Agreed.', qualification: q }, rules),
    offer: advisorOffer(q.evaluation, { rules, now, advisor: 'Deepa Rani' }),
    followUp: followUpPreview({ outcome: 'renewal_agreed', lang: 'en' }, p, rules, now) };

  it('shows score, outcome, slots with confidence and the words said, and the review buttons', () => {
    const ctx = screen(true);
    ctx.L = l;
    const chips = vm.runInContext('ldQualChips(L)', ctx) as string;
    expect(chips).toContain('Score ' + q.score.score);
    expect(chips).toContain('Qualified: payment link sent');
    expect(chips).toContain('To review');
    const html = vm.runInContext('ldQualSection(L)', ctx) as string;
    expect(html).toContain('Wants to renew');
    expect(html).toContain('“yes maybe” <span class="mono">t2</span>');
    expect(html).toContain('55%');
    expect(html).toContain('>Low<');
    expect(html).toContain('data-ldreview');
    expect(html).toContain('Brief for the advisor');
    expect(html).toContain('preview, not sent');
    expect(html).toContain('Offer Deepa Rani as the advisor');
    expect(html).not.toMatch(/undefined|NaN/);
  });
  it('a person who may not review sees who does', () => {
    const ctx = screen(false);
    ctx.L = l;
    expect(vm.runInContext('ldQualSection(L)', ctx)).toContain('The renewal desk reviews it.');
  });
  it('orders cards by lead score, equal scores in the order given', () => {
    const ctx = screen(true);
    ctx.X = [{ id: 'a' }, { id: 'b', qualification: { score: { score: 50 } } }, { id: 'c' }, { id: 'd', qualification: { score: { score: 90 } } }];
    expect(vm.runInContext('ldByScore(X).map(x => x.id).join()', ctx)).toBe('d,b,a,c');
  });
});
