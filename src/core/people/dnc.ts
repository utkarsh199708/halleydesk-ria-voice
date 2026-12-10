/* Putting a customer on the do-not-call list and taking them off it. Do not call means no
   contact on any channel, by Ria or by the team, from the moment it is recorded. */
import type { Ctx } from '../kernel.js';
import { fmtClock, fmtShort } from '../format.js';
import { istIso } from '../time.js';
import type { Lead, Policy } from '../types.js';
import type { ConsentChange } from '../types.people.js';
import { dncRule, snapshot } from './common.js';
import { cancelQueuedCalls } from '../calls/queued.js';
import { moneyState } from '../calls/book.js';
import '../types.outcomes.js';

export async function logConsent(ctx: Ctx, p: Policy, text: string, source: string, callId: string | null = null): Promise<ConsentChange> {
  const c: ConsentChange = { id: 'K' + (await ctx.store.nextId('consentChange')), at: istIso(ctx.now), policyNo: p.no, name: p.name, text, source, callId };
  await ctx.store.put('consentChange', c.id, c);
  return c;
}

export interface DncRequest {
  /** where the request came from, in the consent register's words: 'Customer asked the team', 'Customer replied STOP by SMS' */
  source: string;
  /** how the policy's do-not-call reason starts: 'Customer asked not to be contacted, recorded by Deepa Rani' */
  reason: string;
  callId?: string | null;
}

/** Record a do-not-call request: every channel stops, scheduled calls and messages are cancelled,
    and the lead closes. Returns false when the customer was already on the list. */
export async function putOnDnc(ctx: Ctx, p: Policy, req: DncRequest): Promise<boolean> {
  // Already on the list by the customer's or a person's word: nothing to add. On the list only because a renewal list
  // said so: the customer's own request is recorded now, so that no later list can lift it.
  if (p.dnc && !p.dncFromList) return false;
  const renewed = moneyState(p) === 'paid';
  p.dncFromList = false; p.dncListCause = null;
  const at = istIso(ctx.now);
  const ria = ctx.rules.agentName;
  p.consentBeforeDnc = p.consent ?? null;
  p.consent = {
    call: { state: 'n', source: req.source, at }, whatsapp: { state: 'n', source: req.source, at }, sms: { state: 'n', source: req.source, at },
    callId: req.callId ?? null,
  };
  p.dnc = true;
  p.dncReason = req.reason + ' on ' + fmtShort(ctx.now) + '. ' + dncRule(p.agent, ria);
  p.status = 'Do not call';
  p.closed = 'Do-not-call requested';
  p.callbackAt = null;
  await ctx.store.put('policy', p.no, p);
  await logConsent(ctx, p, 'Do-not-call request. Calls, WhatsApp and SMS stopped.', req.source, req.callId ?? null);
  const lead = await leadOf(ctx, p);
  if (lead && !lead.paid) {
    (lead.history ??= []).push(snapshot(lead));
    lead.outcome = 'do_not_call_requested'; lead.temp = 'closed'; lead.badge = 'Do not call';
    lead.next = dncRule(lead.agent, ria);
    await ctx.store.put('lead', lead.id, lead);
  }
  ctx.effect({ type: 'cancel_scheduled', policyNo: p.no, reason: 'do not call' });
  await cancelQueuedCalls(ctx, p.no, 'the customer was put on the do-not-call list', p.name);
  // outcome fact: the journey ends here, unless the renewal was already done
  if (!renewed) ctx.outcome?.({ event: 'renewal.closed', policyNo: p.no, endDate: p.expiry, at, reason: 'opted_out' });
  await dncSamePhone(ctx, p, req);
  return true;
}

/** The policies that carry the same phone number as this one, as the renewal lists said (both directions). */
export async function samePhonePolicies(ctx: Pick<Ctx, 'store'>, p: Policy): Promise<Policy[]> {
  const out = new Map<string, Policy>();
  for (const no of p.phoneShared ?? []) { const o = await ctx.store.get('policy', no); if (o && o.no !== p.no) out.set(o.no, o); }
  for (const o of await ctx.store.list('policy')) if (o.no !== p.no && (o.phoneShared ?? []).includes(p.no)) out.set(o.no, o);
  return [...out.values()];
}

/** A do-not-call request is the person's, not the policy's: every policy on the same number stops too. */
export async function dncSamePhone(ctx: Ctx, p: Policy, req: DncRequest): Promise<void> {
  for (const o of await samePhonePolicies(ctx, p)) {
    const added = await putOnDnc(ctx, o, { ...req, source: req.source + ' (same phone number as policy ' + p.no + ')' });
    if (added) ctx.audit('dnc', o.name + ' (policy ' + o.no + ') was also added to the do-not-call list: the request on policy ' + p.no + ' came from the same phone number.', o.no);
  }
}

/** An administrator takes a customer off the list: consent is as it was before the request. */
export async function takeOffDnc(ctx: Ctx, p: Policy, reason: string): Promise<void> {
  const ria = ctx.rules.agentName;
  p.dnc = false; p.dncReason = ''; p.status = 'Not contacted'; p.closed = null; p.callbackAt = null;
  p.consent = p.consentBeforeDnc ?? null;
  p.consentBeforeDnc = null;
  await ctx.store.put('policy', p.no, p);
  await logConsent(ctx, p, 'Taken off the do-not-call list by ' + ctx.actor.name + ': ' + reason + '. Consent is as in the renewal list again.', ctx.actor.name + ', administrator');
  const lead = await leadOf(ctx, p);
  if (lead && lead.outcome === 'do_not_call_requested') {
    (lead.history ??= []).push(snapshot(lead));
    lead.temp = 'warm';
    lead.badge = 'Taken off the do-not-call list today at ' + fmtClock(ctx.now) + ' IST';
    lead.next = ria + ' may call again at the next reminder. ' + lead.agent + ' to confirm the customer agreed.';
    await ctx.store.put('lead', lead.id, lead);
  }
}

export async function leadOf(ctx: Pick<Ctx, 'store'>, p: Policy): Promise<Lead | undefined> {
  if (p.leadId) { const l = await ctx.store.get('lead', p.leadId); if (l) return l; }
  return (await ctx.store.list('lead', { where: { policyNo: p.no } }))[0];
}
