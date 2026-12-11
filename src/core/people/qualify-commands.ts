/* What a person (or the system, after the post-call model) does with a lead's qualification: decide it on review
   (RR-299), apply a re-extraction (RR-298), record the answer to the advisor offer (RR-301), and preview the
   follow-up message (RR-305, nothing sent). */
import { z } from 'zod';
import { CommandError, defineCommand, type Ctx } from '../kernel.js';
import type { Lead, Policy } from '../types.js';
import { istIso } from '../time.js';
import { maskTextFields } from '../data/phone.js';
import { renewalScore } from '../scoring/estimate.js';
import { answer, qualifyConfig } from '../scoring/qualify.js';
import { qualState, qualifyCall, requalify, type QualifyInputs } from '../scoring/lead-qual.js';
import { mergeReextraction } from '../scoring/reextract.js';
import { followUpPreview } from '../calls/followup.js';
import { clip, mustLead } from './common.js';
import { loadTeam } from './roster.js';
import { advisorOffer, freeAdvisor, offerAnswer } from './advisor.js';

/** what the score needs besides the slots: the estimate (profile fit) and whether a message was answered */
export async function qualifyInputs(ctx: Pick<Ctx, 'store' | 'rules' | 'now'>, p: Policy): Promise<QualifyInputs> {
  const calls = await ctx.store.list('call', { where: { policyNo: p.no } });
  const sc = renewalScore(p, { now: ctx.now, rules: ctx.rules, calls });
  const replies = await ctx.store.list('inboundReply', { where: { policyNo: p.no } });
  return { policy: p, rules: ctx.rules, now: ctx.now, estimate: sc.scored ? sc.prob : null, opened: replies.some((r) => r.kind !== 'missed') };
}

async function withQualification(ctx: Ctx, leadId: string): Promise<{ lead: Lead; policy: Policy; inputs: QualifyInputs }> {
  const { lead, policy } = await mustLead(ctx, leadId);
  if (!policy) throw new CommandError('conflict', lead.name + ' is no longer on the renewal list.');
  const inputs = await qualifyInputs(ctx, policy);
  if (!lead.qualification) {
    const calls = (await ctx.store.list('call', { where: { policyNo: policy.no } })).sort((a, b) => (a.at < b.at ? 1 : -1));
    if (!calls[0]) throw new CommandError('conflict', 'There is no call to ' + lead.name + ' to qualify from yet.');
    lead.qualification = qualifyCall(calls[0], inputs);
  }
  return { lead, policy, inputs };
}

export const reviewQualification = defineCommand({
  name: 'leads.review',
  summary: 'Decide a qualification the call left unsure or disputed: qualified or not, with a note',
  allow: ['admin', 'desk'],
  schema: z.object({
    leadId: z.string().min(1),
    decision: z.enum(['qualified', 'not_qualified']),
    note: z.string().trim().max(300).optional(),
  }),
  async run(ctx, a) {
    a = maskTextFields(a, ['note']);
    const { lead } = await withQualification(ctx, a.leadId);
    const q = lead.qualification!;
    if (q.review) throw new CommandError('conflict', q.review.by + ' already decided this qualification.');
    q.review = { decision: a.decision, note: a.note ?? '', by: ctx.actor.name, at: istIso(ctx.now) };
    await ctx.store.put('lead', lead.id, lead);
    ctx.audit('review', 'Reviewed the qualification of ' + lead.name + ': ' + (a.decision === 'qualified' ? 'qualified' : 'not qualified') + (a.note ? '. Note: ' + clip(a.note) : '') + '.', lead.policyNo);
    return { lead };
  },
});

const extracted = z.record(z.string().max(40), z.object({
  value: z.union([z.boolean(), z.number(), z.string().max(200)]).nullable(),
  confidence: z.number().min(0).max(1),
  turn: z.string().max(12).nullable(),
}));

export const applyReextraction = defineCommand({
  name: 'leads.reextract',
  summary: 'Apply the post-call model\'s reading of the transcript: fill missed slots, flag disagreements, re-score',
  allow: [],
  schema: z.object({
    leadId: z.string().min(1),
    callId: z.string().min(1),
    model: z.string().max(80),
    /** null when the model failed: the live values are kept */
    values: extracted.nullable(),
  }),
  async run(ctx, a) {
    const { lead, inputs } = await withQualification(ctx, a.leadId);
    const q = lead.qualification!;
    if (q.callId !== a.callId) return { lead, changed: false, why: 'A later call has changed the lead since.' };
    const at = istIso(ctx.now);
    if (!a.values) {
      lead.qualification = { ...q, reextract: { at, by: a.model, ok: false, note: 'The post-call check did not answer; the values from the call are kept.' } };
      await ctx.store.put('lead', lead.id, lead);
      ctx.audit('qualify', 'The post-call check of ' + lead.name + '\'s call did not answer. The values from the call are kept.', lead.policyNo);
      return { lead, changed: false };
    }
    const call = await ctx.store.get('call', a.callId);
    const m = mergeReextraction(qualState(q), qualifyConfig(ctx.rules), call?.log ?? [], a.values);
    const note = [m.filled.length ? 'filled ' + m.filled.length : '', m.disagreements.length ? m.disagreements.length + ' disagreement' + (m.disagreements.length === 1 ? '' : 's') : '']
      .filter(Boolean).join(', ') || 'agreed with the call';
    lead.qualification = requalify(q, m.state, lead.outcome, inputs, {
      disagreements: [...q.disagreements, ...m.disagreements], reextract: { at, by: a.model, ok: true, note },
    });
    await ctx.store.put('lead', lead.id, lead);
    ctx.audit('qualify', 'Post-call check of ' + lead.name + '\'s call: ' + note + '. Lead score ' + lead.qualification.score.score + '.', lead.policyNo);
    return { lead, changed: true, filled: m.filled, disagreements: m.disagreements };
  },
});

export const answerAdvisorOffer = defineCommand({
  name: 'leads.advisorAnswer',
  summary: 'Record the customer\'s answer to the advisor offer: yes shows the Connecting card, no offers a callback',
  allow: 'any',
  schema: z.object({ leadId: z.string().min(1), accepted: z.boolean() }),
  async run(ctx, a) {
    const { lead, policy, inputs } = await withQualification(ctx, a.leadId);
    const q = lead.qualification!;
    const team = await loadTeam(ctx.store, ctx.rules);
    const offer = advisorOffer(q.evaluation, { rules: ctx.rules, now: ctx.now, advisor: freeAdvisor(team, ctx.rules, policy.agent) });
    if (offer.action === 'none') throw new CommandError('conflict', lead.name + ' is not offered an advisor: ' + offer.why.toLowerCase() + '.');
    const ans = offerAnswer(a.accepted, offer, { rules: ctx.rules, now: ctx.now, customer: policy.name });
    const r = answer(qualState(q), qualifyConfig(ctx.rules), ans.slot.key, ans.slot.value, 1, { turn: null, quote: '' }, 'reviewer');
    lead.qualification = requalify(q, r.state, lead.outcome, inputs);
    await ctx.store.put('lead', lead.id, lead);
    ctx.audit('qualify', policy.name + (a.accepted ? ' agreed to speak to ' + (offer.action === 'offer_advisor' ? offer.advisor : 'an advisor') + ' (simulated; no phone dialled).' : ' declined the advisor; a callback was offered.'), policy.no);
    return { lead, card: ans.card, next: ans.next };
  },
});

export const previewFollowUp = defineCommand({
  name: 'leads.previewFollowUp',
  summary: 'Show the follow-up message this lead would get. Nothing is sent',
  allow: 'any',
  schema: z.object({ leadId: z.string().min(1) }),
  async run(ctx, a) {
    const { lead, policy } = await mustLead(ctx, a.leadId);
    if (!policy) throw new CommandError('conflict', lead.name + ' is no longer on the renewal list.');
    return { preview: followUpPreview(lead, policy, ctx.rules, ctx.now) };
  },
});

export const qualifyCommands = [reviewQualification, applyReextraction, answerAdvisorOffer, previewFollowUp];
