/* The team as the rest of the People area reads it: the active members, who is away, and
   the name of an administrator to send complaints to. */
import type { Store } from '../kernel.js';
import type { Rules } from '../types.js';
import type { StaffMember } from '../types.people.js';

const byName = (a: StaffMember, b: StaffMember): number => a.name.localeCompare(b.name);

/** Active team members, by name. Before anyone has been added as a member (a new deployment),
    the names in Rules stand in, read the way the demo reads them: a title with "POSP" is a
    POSP, anyone else is on the renewal desk. */
export async function loadTeam(store: Pick<Store, 'list'>, rules: Pick<Rules, 'team'>): Promise<StaffMember[]> {
  const all = await store.list('teamMember');
  if (all.length) return all.filter(m => m.active).sort(byName);
  return Object.entries(rules.team ?? {}).map(([name, t]): StaffMember => ({
    id: 'rules:' + name, name, role: /\bPOSP\b/i.test(t.role) ? 'posp' : 'desk', title: t.role,
    away: false, active: true, addedAt: '',
  })).sort(byName);
}

export function memberNamed(team: readonly StaffMember[], name: string | null | undefined): StaffMember | undefined {
  if (!name) return undefined;
  return team.find(m => m.name === name);
}

/** The administrator complaints go to: the first administrator who is in, else the first one. */
export function adminFor(team: readonly StaffMember[]): StaffMember | undefined {
  const admins = team.filter(m => m.role === 'admin');
  return admins.find(m => !m.away) ?? admins[0];
}
