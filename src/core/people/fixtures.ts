/* Test fixtures for the People and Compliance areas: a team, the sample policies, leads and
   calls, and a runner that checks a command's allow list and schema the way the server does.
   Used only by tests. */
import { CommandError, type Actor, type CommandDef } from '../kernel.js';
import { samplePolicies } from '../sample/index.js';
import { makeCtx, type TestCtx } from '../testing/ctx.js';
import { MemoryStore } from '../testing/memory-store.js';
import { istIso } from '../time.js';
import { defaultRules, type CallFlags, type CallRecord, type Lead, type OutcomeCode, type Policy, type Rules } from '../types.js';
import type { StaffMember } from '../types.people.js';
import { isStaffRole } from './permissions.js';

/** Sunday 22 November 2026, 11:00 AM India time */
export const NOW = new Date('2026-11-22T11:00:00+05:30');

export const ADMIN: Actor = { id: 'u1', name: 'Lalitha Sekar', role: 'admin' };
export const DEEPA: Actor = { id: 'u2', name: 'Deepa Rani', role: 'desk' };
export const KOWSALYA: Actor = { id: 'u3', name: 'Kowsalya Ravi', role: 'desk' };
export const VASANTH: Actor = { id: 'u4', name: 'Vasanth Raj', role: 'posp' };
export const ARUN: Actor = { id: 'u5', name: 'Arun Kumar Pandian', role: 'posp' };
export const SYSTEM_ACTOR: Actor = { id: 'system', name: 'Automatic', role: 'system' };

const TITLES: Record<string, string> = {
  u1: 'Administrator', u2: 'SSG renewal desk', u3: 'SSG renewal desk', u4: 'POSP, Tambaram', u5: 'POSP, Anna Nagar',
};

export function teamDocs(away: string[] = []): Record<string, StaffMember> {
  const out: Record<string, StaffMember> = {};
  for (const a of [ADMIN, DEEPA, KOWSALYA, VASANTH, ARUN]) {
    if (!isStaffRole(a.role)) continue;
    out[a.id] = { id: a.id, name: a.name, role: a.role, title: TITLES[a.id], away: away.includes(a.name), active: true, addedAt: '2026-11-01T10:00:00+05:30', removedAt: null };
  }
  return out;
}

export function leadFor(p: Policy, outcome: OutcomeCode, over: Partial<Lead> = {}): Lead {
  return {
    id: 'L-' + p.no.slice(-3), policyNo: p.no, name: p.name, vehicle: p.vehicle, reg: p.reg, agent: p.agent, lang: p.lang, outcome,
    temp: outcome === 'renewal_agreed' ? 'hot' : outcome === 'not_interested' ? 'cold' : ['wrong_person', 'do_not_call_requested', 'vehicle_sold'].includes(outcome) ? 'closed' : 'warm',
    premium: p.renewal, ins: p.ins, paid: false, at: istIso(NOW.getTime() - 3600_000), badge: 'Called today', summary: 'Summary.', next: 'Next step.', link: null,
    handler: null, notes: [], history: [], lost: null, ...over,
  };
}

export const OK_FLAGS: CallFlags = { dnc: true, window: true, ai: true, rec: true, id: true, nopay: true };

export function callFor(p: Policy, over: Partial<CallRecord> = {}): CallRecord {
  const id = over.id ?? 'C-' + p.no.slice(-3);
  return {
    id, callId: id, at: istIso(NOW.getTime() - 3600_000), clock: '10:00 AM', name: p.name, lang: 'en', dur: '1:30', secs: 90,
    outcome: 'renewal_agreed', temp: 'hot', policyNo: p.no, vehicle: p.vehicle, reg: p.reg, summary: 'Agreed to renew.', next: 'Pay.', agent: p.agent,
    attempts: 1, pay: null, linkId: null, payStatus: '', connected: true, flags: { ...OK_FLAGS }, messages: [],
    log: [
      { t: 'line', who: 'agent', key: 'open1', text: 'Good morning, this is Ria. I\'m an AI assistant calling on behalf of SSG Insurance Brokers.' },
      { t: 'line', who: 'agent', key: 'open2', text: 'This call may be recorded. Am I speaking with ' + p.name + '?' },
      { t: 'line', who: 'cust', text: 'Yes, speaking.', heard: 'Yes, speaking' },
      { t: 'line', who: 'agent', key: 'offer1', text: 'Your sedan insurance ends in 3 days. That\'s the registration ending ' + p.last4 + '.' },
    ],
    ...over,
  };
}

export interface World { store: MemoryStore; policies: Policy[]; rules: Rules; ctx(actor: Actor, now?: Date): TestCtx; policy(no: string): Policy }

export function world(opts: { away?: string[]; leads?: Lead[]; calls?: CallRecord[]; policies?: Policy[]; rules?: Partial<Rules> } = {}): World {
  const rules: Rules = { ...defaultRules(), ...opts.rules };
  const policies = opts.policies ?? samplePolicies(NOW);
  const docs = {
    teamMember: teamDocs(opts.away),
    policy: Object.fromEntries(policies.map(p => [p.no, p])),
    lead: Object.fromEntries((opts.leads ?? []).map(l => [l.id, l])),
    call: Object.fromEntries((opts.calls ?? []).map(c => [c.id, c])),
  };
  for (const l of opts.leads ?? []) { const p = docs.policy[l.policyNo]; if (p) p.leadId = l.id; }
  const store = new MemoryStore({ rules, docs });
  return {
    store, policies, rules,
    ctx: (actor, now = NOW) => makeCtx({ now, actor, rules: structuredClone(rules), store }),
    policy: (no) => { const p = policies.find(x => x.no.endsWith(no)); if (!p) throw new Error('no sample policy ' + no); return p; },
  };
}

/** Run a command as the server does: the allow list, then the schema, then the command. */
export async function exec<A, R>(def: CommandDef<A, R>, tc: TestCtx, args: unknown): Promise<R> {
  const role = tc.ctx.actor.role;
  if (isStaffRole(role) && def.allow !== 'any' && !def.allow.includes(role)) throw new CommandError('forbidden', 'Not allowed for this role.');
  if (!isStaffRole(role) && role !== 'system' && role !== 'ai') throw new CommandError('forbidden', 'Not allowed.');
  const parsed = def.schema.safeParse(args);
  if (!parsed.success) throw new CommandError('bad_request', parsed.error.issues[0]?.message ?? 'Bad input');
  return def.run(tc.ctx, parsed.data);
}

/** the error code a promise rejects with, or 'ok' */
export async function code(p: Promise<unknown>): Promise<string> {
  try { await p; return 'ok'; } catch (e) { return e instanceof CommandError ? e.code : 'thrown: ' + String(e); }
}
