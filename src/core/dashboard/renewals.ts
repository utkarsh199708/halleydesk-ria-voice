/* The figures band at the top of the Renewals due screen, for the list as filtered there. */
import type { Actor } from '../kernel.js';
import type { Policy, PolicyStatus, Tone } from '../types.js';
import { daysUntil } from '../time.js';
import { can, seesPolicy } from '../people/permissions.js';
import { payable } from '../scoring/estimate.js';

const STATUS_TONE: Partial<Record<PolicyStatus, Tone>> = {
  'Link sent': 'hot', 'Link sent (alt quote)': 'hot', 'Renewed': 'won', 'Callback booked': 'warm', 'Callback requested': 'warm', 'Retry scheduled': 'warm',
  'With an advisor': 'warm', 'Transferred to a person': 'warm', 'Reminder sent': 'none', 'No answer': 'none', 'Call dropped': 'warm', 'Call stopped': 'warm', 'Not contacted': 'none',
  'Do not call': 'stop', 'Not interested': 'cold', 'Renewed elsewhere': 'lost', 'Vehicle sold': 'lost', 'Wrong number': 'lost',
};
export function statusTone(s: PolicyStatus): Tone { return STATUS_TONE[s] ?? 'none'; }

/** Still to be collected: not paid, not stopped, not lost or declined. A payment link out still counts. */
export function isOpenToCollect(p: Policy): boolean {
  const t = statusTone(p.status);
  return !p.dnc && t !== 'won' && t !== 'lost' && t !== 'stop' && t !== 'cold';
}

export const BUCKETS = [30, 15, 7] as const;

export interface RenewalsFilter {
  /** expiring within this many days */
  bucket: number;
  search?: string;
  /** an owner's name, or 'all' (only for people who see every customer) */
  owner?: string;
}

export interface RenewalsHeader {
  /** policies listed under the filter */
  shown: number;
  /** due within the bucket, before any search */
  dueInBucket: number;
  callbacks: number;
  toCollect: number;
  openCount: number;
  soon: number;
  soonNotAgreed: number;
  linksOpen: number;
  /** policies per bucket, for the filter buttons */
  perBucket: Record<number, number>;
  /** every policy this person sees under the owner filter */
  all: number;
}

export function renewalsHeader(policies: readonly Policy[], f: RenewalsFilter, o: { actor: Actor; now: Date }): RenewalsHeader {
  const seeAll = can(o.actor.role, 'seeAll');
  const own = seeAll ? f.owner ?? 'all' : 'all';
  const all = policies.filter((p) => seesPolicy(o.actor, p) && (own === 'all' || p.agent === own));
  const days = (p: Policy): number => daysUntil(o.now, p.expiry);
  const q = (f.search ?? '').trim().toLowerCase();
  const match = (p: Policy): boolean => !q || (p.name + ' ' + p.reg + ' ' + p.vehicle + ' ' + p.no).toLowerCase().includes(q);
  const rows = all.filter((p) => days(p) <= f.bucket && match(p));
  const open = rows.filter(isOpenToCollect);
  const soon = rows.filter((p) => days(p) <= 7);
  const linkOpen = (p: Policy): boolean => p.link?.status === 'open';
  const perBucket: Record<number, number> = {};
  for (const b of BUCKETS) perBucket[b] = all.filter((p) => days(p) <= b).length;
  return {
    shown: rows.length,
    dueInBucket: all.filter((p) => days(p) <= f.bucket).length,
    callbacks: rows.filter((p) => p.callbackAt && !p.dnc).length,
    toCollect: open.reduce((s, p) => s + payable(p), 0),
    openCount: open.length,
    soon: soon.length,
    soonNotAgreed: soon.filter((p) => isOpenToCollect(p) && !linkOpen(p)).length,
    linksOpen: rows.filter(linkOpen).length,
    perBucket,
    all: all.length,
  };
}
