/* Which agent a call runs with, and the values of its inputs for one customer.

   The default agent of a purpose is decided by the LIVE versions only: among the active agents whose live
   version says isDefault, the one published most recently. A draft that ticks "default" changes nothing until it
   is published, so a half-edited draft never takes over the renewal calls. */
import { CommandError, type Store } from '../kernel.js';
import { maskNumbersIn } from '../data/phone.js';
import { fmtDate, inr } from '../format.js';
import type { Policy, Rules } from '../types.js';
import type { AgentConfig, AgentDoc, AgentPurpose, AgentVersionDoc, ResolvedAgent } from './types.js';

export const versionId = (agentId: string, version: number): string => agentId + ':v' + version;

/** the live version of an agent, or null before its first publish */
export async function liveVersionOf(store: Pick<Store, 'get'>, a: AgentDoc): Promise<AgentVersionDoc | null> {
  if (a.liveVersion == null) return null;
  return (await store.get('agentVersion', versionId(a.id, a.liveVersion))) ?? null;
}

/** the agent calls of this purpose use when nobody chose one: see the note at the top */
export async function defaultAgentFor(store: Pick<Store, 'get' | 'list'>, purpose: AgentPurpose): Promise<{ agent: AgentDoc; version: AgentVersionDoc } | null> {
  let best: { agent: AgentDoc; version: AgentVersionDoc } | null = null;
  for (const a of await store.list('agent')) {
    if (a.status !== 'active') continue;
    const v = await liveVersionOf(store, a);
    if (!v || v.config.overview.purpose !== purpose || !v.config.overview.isDefault) continue;
    if (!best || v.publishedAt > best.version.publishedAt) best = { agent: a, version: v };
  }
  return best;
}

/** the configuration a call runs with: the live version, a given version, or the draft (test calls) */
export async function agentConfigFor(store: Pick<Store, 'get'>, agentId: string, version: number | 'draft'): Promise<{ agent: AgentDoc; version: number | 'draft'; config: AgentConfig }> {
  const a = await store.get('agent', agentId);
  if (!a) throw new CommandError('not_found', 'There is no agent ' + agentId + '. Reload the Agents screen.');
  if (version === 'draft') return { agent: a, version, config: a.draft };
  const v = await store.get('agentVersion', versionId(agentId, version));
  if (!v) throw new CommandError('blocked', 'Version ' + version + ' of ' + a.draft.overview.name + ' is not there any more. Publish the agent again or choose another.');
  return { agent: a, version, config: v.config };
}

/** the built-in variables for one customer ({{customer_name}}, {{company}} ...) */
export function builtinValues(policy: Policy, rules: Rules): Record<string, string> {
  return {
    customer_name: policy.name,
    first_name: policy.first || policy.name.split(' ')[0] || '',
    policy_no: policy.no,
    vehicle_no: policy.reg,
    insurer: rules.insurers[policy.ins] ?? policy.ins,
    premium: policy.renewal ? inr(policy.renewal) : '',
    expiry_date: policy.expiry ? fmtDate(policy.expiry) : '',
    agent_name: rules.agentName || 'Ria',
    company: rules.brokerName,
  };
}

/* list columns by the names people use for them, to the policy's own fields */
const COLUMN: Record<string, (p: Policy, r: Rules) => string> = {
  name: p => p.name, customer: p => p.name, customer_name: p => p.name, customername: p => p.name,
  first: p => p.first, first_name: p => p.first, firstname: p => p.first,
  policy: p => p.no, policyno: p => p.no, policy_no: p => p.no, policy_number: p => p.no, no: p => p.no,
  vehicle: p => p.vehicle, vehicle_model: p => p.vehicle, vtype: p => p.vtype, vehicle_type: p => p.vtype,
  reg: p => p.reg, regno: p => p.reg, reg_no: p => p.reg, registration: p => p.reg, vehicle_no: p => p.reg, vehicleno: p => p.reg,
  last4: p => p.last4,
  insurer: (p, r) => r.insurers[p.ins] ?? p.ins, ins: (p, r) => r.insurers[p.ins] ?? p.ins,
  premium: p => String(p.renewal), renewal: p => String(p.renewal), renewal_premium: p => String(p.renewal),
  last: p => (p.last == null ? '' : String(p.last)), last_premium: p => (p.last == null ? '' : String(p.last)),
  expiry: p => p.expiry, expiry_date: p => p.expiry, end_date: p => p.expiry,
  ncb: p => String(p.ncb), idv: p => (p.idv == null ? '' : String(p.idv)),
  lang: p => p.lang, language: p => p.lang, owner: p => p.agent, agent: p => p.agent,
  /* only ever the masked form: the full number is in the phone vault and never reaches a dialogue */
  phone: p => p.phone, mobile: p => p.phone, phone_number: p => p.phone,
};

/**
 * The value of each input for one customer. A list input reads the policy's field named by `field` (or the
 * input's key); a fixed input has its value; an input fetched by the call-start API is left empty here (the server
 * fetches it when the call starts). A phone input is always the masked number, and any full mobile number that
 * would slip in through another field is masked too.
 */
export function inputValues(config: AgentConfig, policy: Policy, rules: Rules): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of config.inputs.fields) {
    let v = '';
    if (f.source === 'fixed') v = f.value ?? '';
    else if (f.source === 'list') {
      const col = String(f.field || f.key).trim().toLowerCase().replace(/[\s-]+/g, '_');
      const read = COLUMN[col] ?? COLUMN[col.replace(/_/g, '')];
      v = f.type === 'phone' ? policy.phone : read ? read(policy, rules) : '';
    }
    out[f.key] = f.type === 'phone' ? (f.source === 'list' ? policy.phone : maskNumbersIn(v)) : maskNumbersIn(v);
  }
  return out;
}

/** the agent on a call: built-in variables, then the agent's inputs (an input of the same name wins) */
export function resolvedAgent(a: AgentDoc, version: number | 'draft', config: AgentConfig, policy: Policy, rules: Rules): ResolvedAgent {
  return { id: a.id, name: config.overview.name, version, config, values: { ...builtinValues(policy, rules), ...inputValues(config, policy, rules) } };
}
