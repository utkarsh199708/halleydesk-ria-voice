/* Payment links: one open link per policy (demo outcomes.js). A second agreement on the same policy gets a new
   link and the earlier one is marked replaced, so it can no longer be paid; a closing answer withdraws an open
   link. The link itself is made by the payment provider when the scheduler carries out the
   create_payment_link effect. */
import type { Ctx } from '../kernel.js';
import type { Channel, PaymentLink, Policy, Rules } from '../types.js';
import { istIso } from '../time.js';
import { inr, istLong } from '../format.js';
import { insurerName } from '../langs/render.js';

export function isOpen(l: PaymentLink | null | undefined): l is PaymentLink { return !!l && l.status === 'open'; }

/** the address in the message; null while no payment provider is connected (the sender fills it in then) */
export function linkUrl(rules: Pick<Rules, 'paymentLinkBase'>, id: string): string | null {
  return rules.paymentLinkBase ? rules.paymentLinkBase + id : null;
}

/** 'PL-000123' from the store's counter */
export async function nextLinkId(ctx: Pick<Ctx, 'store'>): Promise<string> {
  return 'PL-' + String(await ctx.store.nextId('payment_link')).padStart(6, '0');
}

export interface OpenLinkArgs {
  amount: number;
  /** insurer key */
  ins: string;
  channel: Channel;
  /** 'Ria' or the person who sent it */
  by: string;
  callId?: string | null;
}
/** Open a new link on the policy, replacing any open one. Changes the policy in memory; the caller saves it.
    Returns the new link and a sentence for the call summary when an earlier link was replaced. */
export async function openLink(ctx: Ctx, policy: Policy, a: OpenLinkArgs): Promise<{ link: PaymentLink; note: string }> {
  if (!Number.isInteger(a.amount) || a.amount <= 0) throw new Error('A payment link needs a whole rupee amount above zero');
  const at = istIso(ctx.now);
  const link: PaymentLink = {
    id: await nextLinkId(ctx), policyNo: policy.no, amount: a.amount, ins: a.ins, sentAt: at, sentText: istLong(ctx.now),
    status: 'open', channel: a.channel, by: a.by, callId: a.callId ?? null, reminderAt: null, handedAt: null,
  };
  let note = '';
  const old = policy.link;
  if (isOpen(old)) {
    old.status = 'replaced'; old.closedAt = at; old.replacedBy = link.id;
    syncInList(policy, old);
    note = 'Payment link ' + old.id + ' (' + inr(old.amount) + ', sent ' + (old.sentText || '') + ') replaced by this one. It can no longer be paid.';
    ctx.audit('link', 'Payment link ' + old.id + ' (' + inr(old.amount) + ') replaced by ' + link.id + ' (' + inr(link.amount) + ') for ' + policy.name, policy.no);
  }
  policy.links = (policy.links || []).concat([link]);
  policy.link = link;
  ctx.effect({ type: 'create_payment_link', policyNo: policy.no, linkId: link.id, amount: link.amount, insurer: insurerName(ctx.rules, link.ins) });
  return { link, note };
}

/** Withdraw the open link after a closing answer (renewed elsewhere, sold, wrong number, do not call, not
    interested). Returns the sentence for the call summary, or '' when no link was open. */
export function withdrawLink(ctx: Ctx, policy: Policy, outcomeLabel: string): string {
  const old = policy.link;
  if (!isOpen(old)) return '';
  old.status = 'expired'; old.closedAt = istIso(ctx.now);
  syncInList(policy, old);
  policy.agreed = null;
  ctx.audit('link', 'Payment link ' + old.id + ' (' + inr(old.amount) + ') withdrawn after "' + outcomeLabel + '" for ' + policy.name, policy.no);
  return 'Payment link ' + old.id + ' (' + inr(old.amount) + ') withdrawn. It can no longer be paid.';
}

/** keep the copy in policy.links in step with policy.link (both are stored on the policy document) */
export function syncInList(policy: Policy, link: PaymentLink): void {
  policy.links = (policy.links || []).map(k => (k.id === link.id ? { ...link } : k));
}
