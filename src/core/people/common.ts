/* Small pieces every People command uses: finding the records a command works on, refusing a
   person who may not see the customer, and the wording shared by several screens. */
import { CommandError, type Ctx } from '../kernel.js';
import type { Lead, Policy } from '../types.js';
import type { LeadSnapshot } from '../types.people.js';
import { seesLead, seesPolicy } from './permissions.js';

export const NOT_YOURS = 'This customer is not one of yours. Ask the renewal desk or the administrator to change the owner if you need to work on it.';

export async function mustPolicy(ctx: Ctx, policyNo: string): Promise<Policy> {
  const p = await ctx.store.get('policy', policyNo);
  if (!p) throw new CommandError('not_found', 'No policy ' + policyNo + ' on the list. Check the policy number.');
  if (!seesPolicy(ctx.actor, p)) throw new CommandError('forbidden', NOT_YOURS);
  return p;
}

/** the lead and, while it is still on the list, its policy */
export async function mustLead(ctx: Ctx, leadId: string): Promise<{ lead: Lead; policy: Policy | undefined }> {
  const lead = await ctx.store.get('lead', leadId);
  if (!lead) throw new CommandError('not_found', 'That lead is no longer on the list. Reload the Leads screen.');
  const policy = lead.policyNo ? await ctx.store.get('policy', lead.policyNo) : undefined;
  if (!seesLead(ctx.actor, lead, policy)) throw new CommandError('forbidden', NOT_YOURS);
  return { lead, policy };
}

/** a copy of the lead's current state, kept in its history before a person changes it */
export function snapshot(l: Lead): LeadSnapshot {
  return { outcome: l.outcome, temp: l.temp, badge: l.badge, summary: l.summary, next: l.next, agent: l.agent, at: l.at ?? null };
}

/** long text shortened for one Activity line */
export function clip(text: string, n = 120): string { return text.length > n ? text.slice(0, n - 3) + '…' : text; }

export function firstName(name: string): string { return String(name || '').trim().split(/\s+/)[0] ?? ''; }

/** '20 seconds', '2 minutes' */
export function waitWords(secs: number): string { return secs < 120 ? secs + ' seconds' : Math.round(secs / 60) + ' minutes'; }

/** What do not call means, said the same way on every screen. */
export function dncRule(agent: string | null | undefined, ria = 'Ria'): string {
  return 'No calls or messages from ' + ria + ' or the team, on any channel; ' + (agent || 'the owner') + ' renews only if the customer gets in touch.';
}

/** a handover's wait from Rules; the demo's 20 seconds if Rules hold nothing usable */
export function handoverWait(secs: unknown): number {
  const n = Number(secs);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 20;
}
