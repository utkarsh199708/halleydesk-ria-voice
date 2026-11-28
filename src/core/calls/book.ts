/* Where each policy stands for money, read from the policy itself so every screen counts the same way
   (demo outcomes.js mnState, mnPayable, mnBook): paid, awaiting payment (one open link), callback booked, with
   your team, declined, left the list, do not call, or open (Ria calls again). Agreed is paid plus awaiting,
   in policies and in rupees. A policy that agreed twice counts once: only its current link is counted. */
import type { Lead, Policy } from '../types.js';

export type MoneyState = 'paid' | 'dnc' | 'awaiting' | 'left' | 'declined' | 'callback' | 'team' | 'open';

/** The premium to collect on a policy: the open (or paid) link's amount, else the chosen quote, else the
    renewal premium. */
export function payable(p: Policy): number {
  if (p.link && (p.link.status === 'open' || p.link.status === 'paid')) return p.link.amount;
  return p.agreed ? p.agreed.premium : p.renewal;
}

export function moneyState(p: Policy): MoneyState {
  if (p.status === 'Renewed' || p.link?.status === 'paid') return 'paid';
  if (p.dnc !== false || p.status === 'Do not call') return 'dnc';
  if (p.link?.status === 'open') return 'awaiting';
  switch (p.status) {
    case 'Renewed elsewhere': case 'Vehicle sold': case 'Wrong number': return 'left';
    case 'Not interested': return 'declined';
    case 'Callback booked': case 'Callback requested': case 'With an advisor': return 'callback';
    case 'Transferred to a person': return 'team';
    default: return 'open';
  }
}

export interface Tally { n: number; prem: number }
export interface MoneyBook {
  listed: number;
  paid: Tally;
  /** paid and confirmed by the payment gateway or the insurer's record */
  confirmed: Tally;
  /** recorded by your staff, to be confirmed */
  staff: Tally;
  /** staff-recorded payments without a reference */
  noRef: number;
  awaiting: Tally;
  agreed: Tally;
  callback: number; team: number; open: number; declined: number; left: number; dnc: number;
  /** spoken to this cycle (identity confirmed, or handed to a person) */
  reached: number;
  /** agreed plus callback */
  interested: number;
  /** links replaced by a later agreement, and links withdrawn after a closing answer */
  replaced: number;
  withdrawn: number;
  /** still to collect on Renewals due: awaiting, callback, team and open */
  collect: Tally;
}

export function moneyBook(policies: readonly Policy[], leads: readonly Lead[]): MoneyBook {
  const z = (): Tally => ({ n: 0, prem: 0 });
  const b: MoneyBook = { listed: policies.length, paid: z(), confirmed: z(), staff: z(), noRef: 0, awaiting: z(), agreed: z(),
    callback: 0, team: 0, open: 0, declined: 0, left: 0, dnc: 0, reached: 0, interested: 0, replaced: 0, withdrawn: 0, collect: z() };
  const leadOf = new Map(leads.map(l => [l.policyNo, l]));
  const byId = new Map(leads.map(l => [l.id, l]));
  for (const p of policies) {
    // the policy's own lead first: an earlier lead for the same policy must not decide whether its payment is confirmed
    const s = moneyState(p), amt = payable(p), l = (p.leadId ? byId.get(p.leadId) : undefined) ?? leadOf.get(p.no);
    for (const k of p.links || []) { if (k.status === 'replaced') b.replaced++; if (k.status === 'expired') b.withdrawn++; }
    if (s === 'paid') {
      b.paid.n++; b.paid.prem += amt;
      const pay = l?.payment;
      const confirmed = !!pay && (pay.source !== 'staff' || !!pay.confirmedAt);
      const t = confirmed ? b.confirmed : b.staff; t.n++; t.prem += amt;
      if (!confirmed && !(pay && pay.ref)) b.noRef++;
    } else if (s === 'awaiting') { b.awaiting.n++; b.awaiting.prem += amt; }
    else b[s]++;
    if (p.counted?.reached) b.reached++;
    if (s === 'awaiting' || s === 'callback' || s === 'team' || s === 'open') { b.collect.n++; b.collect.prem += amt; }
  }
  b.agreed = { n: b.paid.n + b.awaiting.n, prem: b.paid.prem + b.awaiting.prem };
  b.interested = b.agreed.n + b.callback;
  return b;
}
