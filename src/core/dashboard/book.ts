/* Every figure the Dashboard shows, from one place, counted by policy (calls are counted
   separately as activity). Agreed = paid + awaiting payment, in policies and in rupees, after
   any sequence of calls and payments; a policy that agreed twice counts once. Money comes
   from the broker's own figures or from measured usage, never from an assumed default. */
import type { Actor } from '../kernel.js';
import type { CallRecord, Lead, Policy, Rules } from '../types.js';
import type { LeadPayment } from '../types.calls.js';
import { addDays, istDate } from '../time.js';
import { heldOut } from '../calls/holdout.js';
import { seesCall, seesLead, seesPolicy, can } from '../people/permissions.js';
import { payable } from '../scoring/estimate.js';
import { costOf, type CostResult, type PriceTable } from './cost.js';

export type PolicyState = 'paid' | 'awaiting' | 'callback' | 'team' | 'open' | 'declined' | 'left' | 'dnc';
export const POLICY_STATES: readonly PolicyState[] = ['paid', 'awaiting', 'callback', 'team', 'open', 'declined', 'left', 'dnc'];

/** Where a policy stands for money, read from the policy itself so every screen counts the same way. */
export function policyState(p: Policy): PolicyState {
  if (p.status === 'Renewed' || p.link?.status === 'paid') return 'paid';
  if (p.dnc || p.status === 'Do not call') return 'dnc';
  if (p.link?.status === 'open') return 'awaiting';
  switch (p.status) {
    case 'Renewed elsewhere': case 'Vehicle sold': case 'Wrong number': return 'left';
    case 'Not interested': return 'declined';
    case 'Callback booked': case 'Callback requested': case 'With an advisor': return 'callback';
    case 'Transferred to a person': return 'team';
    default: return 'open';
  }
}

/** A payment counts as confirmed only when the payment gateway or the insurer's record shows it. */
export function isConfirmed(pay: LeadPayment | null | undefined): boolean {
  return !!pay && (pay.source === 'gateway' || pay.source === 'insurer' || !!pay.confirmedAt);
}

export interface Money { n: number; prem: number }
const z = (): Money => ({ n: 0, prem: 0 });

/** dashboard groups for connected calls (demo BREAKDOWN) */
export const BREAKDOWN: readonly (readonly [string, string])[] = [
  ['renewal_agreed', 'Renewal agreed'], ['alternative_quote_chosen', 'Chose another quote'], ['callback_requested', 'Callback requested'],
  ['human_followup_needed', 'Advisor to follow up'], ['transferred_to_human', 'Transferred to a person'], ['person_unavailable', 'Person unavailable'],
  ['already_renewed_elsewhere', 'Renewed elsewhere'], ['vehicle_sold', 'Vehicle sold'], ['not_interested', 'Not interested'], ['stopped_by_team', 'Stopped by your team'], ['support_resolved', 'Resolved (support calls)'], ['other', 'Other: do not call, wrong number, dropped'],
];

export interface StaffPaymentRow { policyNo: string; name: string; amount: number; ref: string | null; by: string | null; time: string | null }
export interface DayCalls { date: string; calls: number; connected: number }

export interface Book {
  /** true when the figures are one person's own customers */
  mine: boolean;
  due: number;
  agreed: Money; paid: Money; confirmed: Money; staff: Money; awaiting: Money;
  /** paid policies with no payment reference */
  noRef: number;
  staffRows: StaffPaymentRow[];
  callback: number; team: number;
  /** not reached yet or the next call is due, and Ria will call (the comparison group is counted in `held`) */
  open: number;
  /** in the comparison group and otherwise open: Ria never calls them */
  held: number;
  declined: number; left: number; dnc: number;
  reached: number; interested: number;
  /** earlier links replaced by a later one, and links withdrawn; they cannot be paid and are not counted */
  replaced: number; withdrawn: number;
  /** Renewals due tied to Leads */
  list: { awaiting: Money; notAgreed: Money; collect: Money; onLeads: Money; noLead: Money };
  funnel: { label: string; n: number; drop: number }[];
  comparison: null | {
    pct: number;
    ria: { n: number; paid: number; share: string };
    held: { n: number; paid: number; share: string };
    note: string;
  };
  calls: {
    made: number; connected: number; rate: number; connectedSecs: number; connectedMinutes: number;
    days: DayCalls[];
    outcomes: Record<string, number>;
    /** agreements made on calls (may exceed policies agreed: replaced links, agreements on paid policies) */
    agreements: number;
    recent: { id: string; at: string; clock: string; name: string; lang: string; dur: string; outcome: string }[];
  };
  money: {
    brokeragePct: number | null;
    brokerageOnPaid: number | null;
    brokerageOnAwaiting: number | null;
    cost: CostResult;
    costPerPaid: number | null;
  };
}

export interface BookInput {
  now: Date;
  rules: Rules;
  actor: Actor;
  policies: readonly Policy[];
  leads: readonly Lead[];
  calls: readonly CallRecord[];
  /** provider list prices, to price measured usage; without it only the broker's per-minute figure can be used */
  prices?: PriceTable | null;
  /** days in the calls-per-day series (the demo shows the last 7) */
  chartDays?: number;
}

function share(paid: number, n: number): string { return n ? Math.round((paid / n) * 100) + '%' : 'None'; }

/** The cycle's book as one person may see it. */
export function computeBook(input: BookInput): Book {
  const { actor, rules } = input;
  const mine = !can(actor.role, 'seeAll');
  const byNo = new Map(input.policies.map((p) => [p.no, p]));
  const policies = input.policies.filter((p) => seesPolicy(actor, p));
  const leads = input.leads.filter((l) => seesLead(actor, l, byNo.get(l.policyNo)));
  const calls = input.calls.filter((c) => seesCall(actor, c, byNo.get(c.policyNo)));
  const leadByNo = new Map<string, Lead>();
  for (const l of leads) if (!leadByNo.has(l.policyNo)) leadByNo.set(l.policyNo, l);

  const b: Book = {
    mine, due: policies.length, agreed: z(), paid: z(), confirmed: z(), staff: z(), awaiting: z(), noRef: 0, staffRows: [],
    callback: 0, team: 0, open: 0, held: 0, declined: 0, left: 0, dnc: 0, reached: 0, interested: 0, replaced: 0, withdrawn: 0,
    list: { awaiting: z(), notAgreed: z(), collect: z(), onLeads: z(), noLead: z() }, funnel: [], comparison: null,
    calls: { made: 0, connected: 0, rate: 0, connectedSecs: 0, connectedMinutes: 0, days: [], outcomes: {}, agreements: 0, recent: [] },
    money: { brokeragePct: null, brokerageOnPaid: null, brokerageOnAwaiting: null, cost: { basis: 'none', amount: null, words: '', parts: null, callsMeasured: 0, callsUnmeasured: 0 }, costPerPaid: null },
  };

  for (const p of policies) {
    const s = policyState(p), amt = payable(p), l = leadByNo.get(p.no);
    for (const k of p.links ?? []) { if (k.status === 'replaced') b.replaced++; if (k.status === 'expired') b.withdrawn++; }
    if (s === 'paid') {
      b.paid.n++; b.paid.prem += amt;
      const pay = l?.payment ?? null;
      if (isConfirmed(pay)) { b.confirmed.n++; b.confirmed.prem += amt; }
      else {
        b.staff.n++; b.staff.prem += amt;
        if (!pay?.ref) b.noRef++;
        b.staffRows.push({ policyNo: p.no, name: p.name, amount: amt, ref: pay?.ref || null, by: pay?.by ?? null, time: pay?.time ?? null });
      }
    } else if (s === 'awaiting') { b.awaiting.n++; b.awaiting.prem += amt; }
    else if (s === 'open' && heldOut(p, Number(rules.holdoutPct) || 0)) b.held++;
    else b[s]++;
    if (p.counted?.reached) b.reached++;
    if (s === 'awaiting' || s === 'callback' || s === 'team' || s === 'open') {
      const g = s === 'awaiting' ? b.list.awaiting : b.list.notAgreed;
      g.n++; g.prem += amt;
      b.list.collect.n++; b.list.collect.prem += amt;
      const lane = l && (l.temp === 'hot' || l.temp === 'warm') ? b.list.onLeads : b.list.noLead;
      lane.n++; lane.prem += amt;
    }
  }
  b.agreed = { n: b.paid.n + b.awaiting.n, prem: b.paid.prem + b.awaiting.prem };
  b.interested = b.agreed.n + b.callback;
  const stages: [string, number][] = [['Due this cycle', b.due], ['Reached the customer', b.reached], ['Interested in renewing', b.interested], ['Agreed, payment link sent', b.agreed.n], ['Paid', b.paid.n]];
  b.funnel = stages.map(([label, n], i) => ({ label, n, drop: i ? Math.max(0, stages[i - 1][1] - n) : 0 }));

  /* the comparison group against the called group, on one outcome: paid this cycle */
  const pct = Number(rules.holdoutPct) || 0;
  /* with outcome events on, policies already reported keep their group when the share changes, so a comparison
     group can remain after the share went back to 0% */
  if (pct > 0 || policies.some((p) => heldOut(p, pct))) {
    const grp = (held: boolean): { n: number; paid: number; share: string } => {
      const ps = policies.filter((p) => heldOut(p, pct) === held);
      const paid = ps.filter((p) => policyState(p) === 'paid').length;
      return { n: ps.length, paid, share: share(paid, ps.length) };
    };
    const ria = grp(false), held = grp(true);
    const small = Math.min(ria.n, held.n);
    b.comparison = {
      pct, ria, held,
      note: pct + '% of the list is held back, chosen by policy number, so the same policy always lands in the same group. Both groups use one outcome: renewal paid this cycle. ' +
        (small < 300 ? 'With ' + small + ' policies in the smaller group the difference is not yet reliable. A pilot needs a few hundred policies in each group.' : 'Compare the share paid once the cycle has ended.'),
    };
  }

  /* calls: activity, counted separately from policies */
  const today = istDate(input.now);
  const nDays = input.chartDays ?? 7;
  for (let i = nDays - 1; i >= 0; i--) b.calls.days.push({ date: addDays(today, -i), calls: 0, connected: 0 });
  const dayIdx = new Map(b.calls.days.map((d, i) => [d.date, i]));
  for (const k of BREAKDOWN) b.calls.outcomes[k[0]] = 0;
  for (const c of calls) {
    const n = c.attempts || 1;
    b.calls.made += n;
    const di = dayIdx.get(istDate(c.at));
    if (di !== undefined) { b.calls.days[di].calls += n; if (c.connected) b.calls.days[di].connected++; }
    if (!c.connected) continue;
    b.calls.connected++;
    b.calls.connectedSecs += Math.round(c.secs || 0);
    const key = BREAKDOWN.some((x) => x[0] === c.outcome) ? c.outcome : 'other';
    b.calls.outcomes[key]++;
    if (c.outcome === 'renewal_agreed' || c.outcome === 'alternative_quote_chosen') b.calls.agreements++;
  }
  b.calls.rate = b.calls.made ? Math.round((b.calls.connected / b.calls.made) * 100) : 0;
  b.calls.connectedMinutes = Math.round(b.calls.connectedSecs / 60);
  b.calls.recent = calls.slice().sort((x, y) => Date.parse(y.at) - Date.parse(x.at)).slice(0, 7)
    .map((c) => ({ id: c.id, at: c.at, clock: c.clock, name: c.name, lang: c.lang, dur: c.dur, outcome: c.outcome }));

  /* what it is worth, on the broker's own figures and measured usage */
  const m = rules.money ?? {};
  const pctB = figure(m.brokeragePct);
  b.money.brokeragePct = pctB;
  b.money.brokerageOnPaid = pctB == null ? null : Math.round((b.paid.prem * pctB) / 100);
  b.money.brokerageOnAwaiting = pctB == null ? null : Math.round((b.awaiting.prem * pctB) / 100);
  b.money.cost = costOf(calls, { prices: input.prices ?? null, costPerMinute: figure(m.costPerMinute), fee: figure(m.pilotFee) });
  b.money.costPerPaid = b.money.cost.amount == null || !b.paid.n ? null : Math.round(b.money.cost.amount / b.paid.n);
  return b;
}

function figure(v: unknown): number | null {
  const n = Number(v);
  return v != null && v !== '' && Number.isFinite(n) && n >= 0 ? n : null;
}
