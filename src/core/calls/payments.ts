/* Payments against a policy's open payment link (demo outcomes.js recordPayment). A payment a person records
   counts as "recorded by your staff, to be confirmed" until the payment gateway or the insurer's record
   confirms it; the renewal confirmation goes to the customer only then. A policy counts as paid once, however
   often it was agreed. */
import { z } from 'zod';
import { CommandError, defineCommand, type Ctx } from '../kernel.js';
import type { Lead, PaymentLink, Policy } from '../types.js';
import type { LeadPayment } from '../types.calls.js';
import { istIso, stamp } from '../time.js';
import { inr, istLong } from '../format.js';
import { seesPolicy } from '../people/permissions.js';
import { isOpen, syncInList } from './links.js';
import { sendTemplate } from './messages.js';
import { cancelQueuedCalls } from './queued.js';
import { payable } from './book.js';
import { personWorked } from './facts.js';

export { payable };

/** the ways a payment reaches the broker, as the payment form lists them */
export const PAYMENT_METHODS = ['Payment link', 'UPI', 'Net banking', 'Card at the branch', 'Cheque', 'Cash at the branch'] as const;

/** a reference has at least four letters or digits (a UTR or receipt number) */
export function validReference(ref: string): boolean { return ref.replace(/[^A-Za-z0-9]/g, '').length >= 4; }

function snapshot(l: Lead): NonNullable<Lead['history']>[number] {
  return { outcome: l.outcome, temp: l.temp, badge: l.badge, summary: l.summary, next: l.next, agent: l.agent, at: l.at ?? null, by: l.payment ? l.payment.by : 'Ria' };
}

/** the call log's lead column follows the lead as it stands now, so a paid renewal no longer reads "Hot" */
async function syncCalls(ctx: Ctx, p: Policy, l: Lead): Promise<void> {
  for (const c of await ctx.store.list('call', { where: { policyNo: p.no } })) {
    c.temp = l.temp; c.paid = !!l.paid; if (c.pay && l.link && c.pay.id === l.link.id) { c.pay.status = l.link.status; c.payStatus = l.link.status; }
    await ctx.store.put('call', c.id, c);
  }
}

function markPaid(ctx: Ctx, p: Policy, l: Lead, link: PaymentLink, pay: LeadPayment): void {
  (l.history ??= []).push(snapshot(l));
  link.status = 'paid'; link.paidAt = pay.at;
  p.link = link; syncInList(p, link);
  l.payment = pay; l.link = { ...link };
  l.paid = true; l.temp = 'closed'; l.outcome = 'paid'; l.premium = pay.amount;
  p.status = 'Renewed'; p.closed = 'Renewed'; p.callbackAt = null;
  p.events = (p.events || []).concat([{ type: 'payment', at: pay.at }]);
  ctx.effect({ type: 'cancel_scheduled', policyNo: p.no, reason: 'Renewal paid' });
}

async function leadFor(ctx: Ctx, leadId: string): Promise<{ lead: Lead; policy: Policy }> {
  const lead = await ctx.store.get('lead', leadId);
  if (!lead) throw new CommandError('not_found', 'That lead is no longer there. Reload the screen.');
  const policy = await ctx.store.get('policy', lead.policyNo);
  if (!policy) throw new CommandError('not_found', 'The policy of ' + lead.name + ' is no longer on the list, so no payment can be recorded here.');
  return { lead, policy };
}

export const recordPayment = defineCommand({
  name: 'payments.record',
  summary: 'Record a payment a customer made against the open payment link, to be confirmed',
  allow: ['admin', 'desk'],
  schema: z.object({
    leadId: z.string().min(1).max(40),
    ref: z.string().max(64),
    method: z.enum(PAYMENT_METHODS),
  }),
  async run(ctx, a): Promise<{ leadId: string; linkId: string; amount: number }> {
    const { lead: l, policy: p } = await leadFor(ctx, a.leadId);
    if (!seesPolicy(ctx.actor, p)) throw new CommandError('forbidden', 'This customer is not one of yours. Ask the renewal desk to record the payment.');
    if (l.paid) throw new CommandError('conflict', 'A payment is already recorded for ' + l.name + '.');
    const ref = a.ref.trim().replace(/\s+/g, ' ');
    if (!validReference(ref)) throw new CommandError('bad_request', 'Enter the payment reference: the UTR or receipt number, at least 4 letters or digits.');
    const link = p.link;
    if (!isOpen(link)) throw new CommandError('blocked', 'No open payment link for ' + l.name + '. A payment can only be recorded against an open link.');
    const ts = stamp(ctx.now), by = ctx.actor.name;
    const pay: LeadPayment = { ref, method: a.method, by, at: ts.at, source: 'staff', amount: link.amount, linkId: link.id, time: ts.text, confirmedAt: null, confirmedBy: null };
    markPaid(ctx, p, l, link, pay);
    await cancelQueuedCalls(ctx, p.no, 'the renewal was paid', p.name);
    l.badge = 'Paid ' + ts.when + ', to be confirmed';
    l.next = 'Recorded by ' + by + ', reference ' + ref + '. To be confirmed against the gateway or the insurer\'s record; the renewal confirmation goes to the customer then.';
    await ctx.store.put('policy', p.no, p);
    await ctx.store.put('lead', l.id, l);
    await syncCalls(ctx, p, l);
    ctx.audit('payment', 'Payment recorded for ' + l.name + ', ' + inr(link.amount) + ', reference ' + ref + ', ' + a.method + ', link ' + link.id, p.no);
    return { leadId: l.id, linkId: link.id, amount: link.amount };
  },
});

export type ConfirmResult =
  | { status: 'confirmed'; policyNo: string; linkId: string; amount: number }
  | { status: 'already'; policyNo: string; linkId: string }
  | { status: 'needs_check'; policyNo: string; linkId: string };

export const confirmPayment = defineCommand({
  name: 'payments.confirm',
  summary: 'The payment gateway or the insurer\'s record confirms a payment against a payment link',
  allow: [],
  schema: z.object({
    linkId: z.string().min(1).max(40),
    source: z.enum(['gateway', 'insurer']),
    ref: z.string().min(1).max(64),
    amount: z.number().int().positive(),
    method: z.string().max(32).optional(),
    paidAt: z.string().max(40).refine(s => Number.isFinite(Date.parse(s)), 'not a time').optional(),
  }),
  async run(ctx, a): Promise<ConfirmResult> {
    const policies = await ctx.store.list('policy');
    const p = policies.find(x => (x.links || []).some(k => k.id === a.linkId) || x.link?.id === a.linkId);
    if (!p) throw new CommandError('not_found', 'No policy has payment link ' + a.linkId + '.');
    const who = a.source === 'gateway' ? 'Payment gateway' : 'Insurer record';
    const words = a.source === 'gateway' ? 'the payment gateway' : 'the insurer\'s record';
    let l = p.leadId ? await ctx.store.get('lead', p.leadId) : undefined;
    if (!l) l = (await ctx.store.list('lead', { where: { policyNo: p.no } }))[0];
    const at = a.paidAt ? istIso(a.paidAt) : istIso(ctx.now);
    const current = p.link;
    /* a payment on a link that is not the policy's current one, or for another amount, is for a person to check */
    if (!current || current.id !== a.linkId || current.amount !== a.amount || !l) {
      ctx.effect({ type: 'notify', to: p.agent, kind: 'task', policyNo: p.no,
        text: 'Check a payment of ' + inr(a.amount) + ' for ' + p.name + ' on link ' + a.linkId + ' (reference ' + a.ref + '): ' +
          (!current || current.id !== a.linkId ? 'that link is no longer the open one.' : !l ? 'there is no lead for this policy.' : 'the link was for ' + inr(current.amount) + '.') });
      ctx.audit('payment', 'Payment of ' + inr(a.amount) + ' for ' + p.name + ' on link ' + a.linkId + ' reported by ' + words + ' does not match the open link. Sent to ' + p.agent + ' to check.', p.no);
      return { status: 'needs_check', policyNo: p.no, linkId: a.linkId };
    }
    if (l.paid && l.payment && (l.payment.source !== 'staff' || l.payment.confirmedAt)) return { status: 'already', policyNo: p.no, linkId: a.linkId };
    if (l.paid && l.payment) {
      (l.history ??= []).push(snapshot(l));
      l.payment.confirmedAt = at; l.payment.confirmedBy = who;
      l.badge = 'Paid, confirmed ' + stamp(ctx.now).when;
      l.next = 'Recorded by ' + l.payment.by + ' and confirmed by ' + words + ' (reference ' + a.ref + '). Renewal confirmation sent to the customer.';
    } else {
      if (current.status !== 'open') {
        ctx.effect({ type: 'notify', to: p.agent, kind: 'task', policyNo: p.no, text: 'Check a payment of ' + inr(a.amount) + ' for ' + p.name + ' on link ' + a.linkId + ': the link is ' + current.status + '.' });
        ctx.audit('payment', 'Payment for ' + p.name + ' on link ' + a.linkId + ' reported by ' + words + ', but the link is ' + current.status + '. Sent to ' + p.agent + ' to check.', p.no);
        return { status: 'needs_check', policyNo: p.no, linkId: a.linkId };
      }
      const pay: LeadPayment = { ref: a.ref, method: a.method ?? 'Payment link', by: who, at, source: a.source, amount: a.amount, linkId: current.id, time: istLong(at), confirmedAt: at, confirmedBy: who };
      markPaid(ctx, p, l, current, pay);
      await cancelQueuedCalls(ctx, p.no, 'the renewal was paid', p.name);
      l.badge = 'Paid ' + stamp(ctx.now).when;
      l.next = 'Confirmed by ' + words + ' (reference ' + a.ref + '). Renewal confirmation sent to the customer.';
    }
    const msg = await sendTemplate(ctx, p, 'renewed', { channel: current.channel, lang: l.lang, reason: 'Renewal confirmation after the payment was confirmed' });
    if (!msg.sent) l.next = l.next.replace(' Renewal confirmation sent to the customer.', ' No renewal confirmation sent: ' + msg.why + '.');
    await ctx.store.put('policy', p.no, p);
    await ctx.store.put('lead', l.id, l);
    await syncCalls(ctx, p, l);
    ctx.audit('payment', 'Payment for ' + p.name + ' confirmed by ' + words + ', ' + inr(a.amount) + ', reference ' + a.ref + ', link ' + a.linkId, p.no);
    /* outcome fact (types.outcomes.ts): the renewal is completed now that the gateway or the insurer confirmed the
       payment. It is this product's renewal only when the link was agreed on one of its calls; a payment on any
       other link means the policy was renewed another way. */
    if (ctx.outcome) {
      const renewal = { policyNo: p.no, endDate: p.expiry, at: istIso(ctx.now) };
      if (current.callId) {
        const calls = await ctx.store.list('call', { where: { policyNo: p.no } });
        // a paid-on date from a file is noon of that day, which can be later than the moment the file is loaded
        const completedAt = Date.parse(at) > ctx.now.getTime() ? istIso(ctx.now) : at;
        ctx.outcome({ event: 'renewal.completed', ...renewal, completedAt, confirmedBy: a.source, amount: a.amount, personInvolved: personWorked(l, calls) });
      } else {
        ctx.outcome({ event: 'renewal.closed', ...renewal, reason: 'renewed_elsewhere' });
      }
    }
    return { status: 'confirmed', policyNo: p.no, linkId: a.linkId, amount: a.amount };
  },
});

/** whether a policy's payment is confirmed (gateway or insurer), recorded by staff only, or not paid */
export function paymentState(l: Pick<Lead, 'paid' | 'payment'> | null | undefined): 'confirmed' | 'staff' | 'none' {
  if (!l || !l.paid) return 'none';
  const pay = l.payment;
  return pay && (pay.source !== 'staff' || pay.confirmedAt) ? 'confirmed' : 'staff';
}
