/* Who takes a handover. The customer's own advisor if they are in; otherwise, in the order
   the Rules screen states, the backup, then the renewal desk, then any other renewal desk
   member who is in. A customer who asked for a person always gets a name back. */
import type { Ctx } from '../kernel.js';
import type { Policy, Rules } from '../types.js';
import type { StaffMember } from '../types.people.js';
import { loadTeam, memberNamed } from './roster.js';

type RoutingRules = Pick<Rules, 'transferBackup' | 'transferDesk'>;

/** Who covers for this person (the owner, or whoever a handover went to). */
export function backupFor(team: readonly StaffMember[], rules: RoutingRules, person: string | null | undefined): string {
  const inAndNotThem = (n: string | null | undefined): n is string => {
    if (!n || n === person) return false;
    const m = memberNamed(team, n);
    return !!m && !m.away;
  };
  if (inAndNotThem(rules.transferBackup)) return rules.transferBackup;
  if (inAndNotThem(rules.transferDesk)) return rules.transferDesk;
  const desk = team.find(m => m.role === 'desk' && inAndNotThem(m.name));
  if (desk) return desk.name;
  // Nobody on the desk is in: an administrator who is in still answers the customer.
  const admin = team.find(m => m.role === 'admin' && inAndNotThem(m.name));
  if (admin) return admin.name;
  return rules.transferBackup || rules.transferDesk || person || team[0]?.name || 'the renewal desk';
}

/** The target for a policy whose owner is `owner`, given the team as it stands. */
export function pickTarget(team: readonly StaffMember[], rules: RoutingRules, owner: string | null | undefined): string {
  const m = memberNamed(team, owner);
  if (!m || m.away) return backupFor(team, rules, owner);
  return m.name;
}

/** Who takes a handover for this policy right now: the owner if they are in, otherwise the
    backup, otherwise the renewal desk (the order the Rules screen states). Returns the
    person's name. */
export async function transferTarget(ctx: Pick<Ctx, 'store' | 'rules' | 'now'>, policy: Policy): Promise<string> {
  const team = await loadTeam(ctx.store, ctx.rules);
  return pickTarget(team, ctx.rules, policy.agent);
}
