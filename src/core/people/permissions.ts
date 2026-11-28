/* Who may do what, and who sees which customer. The table is the demo's: the administrator
   may do everything, the renewal desk exports, records payments, changes owners and sees
   every customer, a POSP (point of sales person) sees and works only their own customers.
   A few actions are open to every person who sees the customer. */
import type { Actor, ActorKind, Role } from '../kernel.js';

export type Action =
  | 'rules' | 'import' | 'export' | 'pay' | 'reassign' | 'undoDnc' | 'seeAll' | 'allowOutsideHours'
  | 'team' | 'approveScript' | 'setAwayOthers' | 'complaintUpdate'
  | 'note' | 'pause' | 'lost' | 'complaint' | 'task' | 'accept' | 'dnc';

const BY_ROLE: Record<Role, ReadonlySet<Action>> = {
  admin: new Set<Action>([
    'rules', 'import', 'export', 'pay', 'reassign', 'undoDnc', 'seeAll', 'allowOutsideHours',
    'team', 'approveScript', 'setAwayOthers', 'complaintUpdate',
  ]),
  desk: new Set<Action>(['export', 'pay', 'reassign', 'seeAll', 'complaintUpdate']),
  posp: new Set<Action>(),
};
/** Open to every signed-in person, on the customers they can see. */
const EVERYONE = new Set<Action>(['note', 'pause', 'lost', 'complaint', 'task', 'accept', 'dnc']);

export const ROLE_WORD: Record<ActorKind, string> = {
  admin: 'Administrator', desk: 'Renewal desk', posp: 'POSP', ai: 'AI assistant', system: 'Automatic', customer: 'Customer',
};

export function isStaffRole(r: ActorKind): r is Role { return r === 'admin' || r === 'desk' || r === 'posp'; }

/** May a person in this role do this? The system and Ria act on rules already checked
    elsewhere, so they are allowed; a customer is allowed nothing here. */
export function can(role: ActorKind, action: Action): boolean {
  if (role === 'system' || role === 'ai') return true;
  if (!isStaffRole(role)) return false;
  if (EVERYONE.has(action)) return true;
  return BY_ROLE[role].has(action);
}

/** The parts of a policy, lead, call or task that say whose customer it is. */
export interface Owned { agent?: string | null; owner?: string | null; handler?: string | null }

/** A POSP sees only their own customers (owner, or the person who took the handover);
    the desk and the administrator see every customer. */
export function seesPolicy(actor: Actor, policy: Owned | null | undefined): boolean {
  if (can(actor.role, 'seeAll')) return true;
  if (!policy) return false;
  const me = actor.name;
  return policy.agent === me || policy.owner === me || policy.handler === me;
}

/** A lead is judged by its policy while the policy is still on the list, otherwise by the lead itself. */
export function seesLead(actor: Actor, lead: Owned, policy?: Owned | null): boolean {
  if (can(actor.role, 'seeAll')) return true;
  return seesPolicy(actor, policy ?? lead) || lead.handler === actor.name;
}

/** A call may belong to a customer who has left the list: judge it by the call's own owner then. */
export function seesCall(actor: Actor, call: Owned, policy?: Owned | null): boolean {
  if (can(actor.role, 'seeAll')) return true;
  return seesPolicy(actor, policy ?? call) || call.handler === actor.name;
}
