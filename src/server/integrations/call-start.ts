/* Inputs fetched at call start (an agent's inputs.callStartApi).

   Before dialling, the agent's call-start connection is called with what the list already
   holds for this customer (its declared parameters, filled from the input values and the
   builtin variables such as policy_no), and the inputs whose source is 'api' are read from the
   JSON answer by their `field` path ('data.policy.status', 'items.0.name'). A phone number is
   never sent in full: a value that holds one is masked before it leaves.

   When the connection fails, is slow or leaves a required input empty, onFail decides:
   'skip' does not make the call (the reason is returned for the call record), 'fallback' makes
   it with the list's values only.

   Wiring (the lead): in src/server/scheduler/effects.ts, in startCall, after startView()
   returned v.input and before ctx.voice.start(...):
     const filled = await applyCallStartInputs(v.input!, integrations);
     if ('skip' in filled) { await closeStart(ctx, e.callId, filled.skip, true); return; }
     v.input = filled.input;
   where `integrations` is the object from createIntegrations (index.ts). */
import type { AgentConfig, ConnectionDoc } from '../../core/agents/types.js';
import { insurerName } from '../../core/langs/index.js';
import type { DialogueInput } from '../../core/types.js';
import { maskPhoneNumbers } from '../vault.js';
import { seconds, type HttpExecutor } from './http-tool.js';

export interface CallStartResult {
  /** a value for every input that has one, by input key (never a full phone number) */
  values: Record<string, string>;
  /** set when onFail is 'skip' and the fetch failed: why the call is not made, one sentence */
  skipped?: string;
  /** set when onFail is 'fallback' and the fetch failed: why the list's values were used */
  failed?: string;
}

/** a value from a JSON answer by a dot path: 'data.policy.status', 'items.0.name' */
export function readPath(body: unknown, path: string): unknown {
  let at: unknown = body;
  for (const part of path.split('.').map((p) => p.trim()).filter(Boolean)) {
    if (at === null || at === undefined || typeof at !== 'object') return undefined;
    if (Array.isArray(at)) {
      if (!/^\d+$/.test(part)) return undefined;
      at = at[Number(part)];
    } else {
      if (!Object.prototype.hasOwnProperty.call(at, part)) return undefined;
      at = (at as Record<string, unknown>)[part];
    }
  }
  return at;
}

function asText(v: unknown): string | undefined {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  return undefined;
}

/** the values the list and the fixed inputs give, by input key */
function baseValues(config: AgentConfig, known: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of config.inputs.fields) {
    if (f.source === 'fixed' && f.value !== undefined) out[f.key] = f.value;
    else if (f.source === 'list') {
      const v = known[f.key] ?? (f.field ? known[f.field] : undefined);
      if (v !== undefined && v !== '') out[f.key] = v;
    }
  }
  return out;
}

/**
 * @param agentConfig the agent version the call runs with
 * @param policyValues what is known for this customer: input values by key and the builtin variables
 *                     (customer_name, policy_no ...). Never the full phone number.
 */
export async function fetchCallStartInputs(
  agentConfig: AgentConfig,
  policyValues: Record<string, string>,
  executor: HttpExecutor,
  loadConnection: (id: string) => Promise<ConnectionDoc | undefined>,
  opts: { callId?: string } = {},
): Promise<CallStartResult> {
  const api = agentConfig.inputs.callStartApi;
  const values = baseValues(agentConfig, policyValues);
  if (!api.connectionId) return { values };
  const fail = (why: string): CallStartResult =>
    api.onFail === 'skip' ? { values, skipped: 'the call-start information could not be fetched: ' + why } : { values, failed: why };

  let conn: ConnectionDoc | undefined;
  try { conn = await loadConnection(api.connectionId); } catch { conn = undefined; }
  if (!conn || conn.kind !== 'http') return fail(`the connection ${api.connectionId} no longer exists.`);

  // what the list holds, masked, by the connection's parameter names
  const known: Record<string, string> = { ...policyValues, ...values };
  const args: Record<string, unknown> = {};
  for (const p of conn.params) if (known[p.key] !== undefined) args[p.key] = maskPhoneNumbers(known[p.key]!);

  const timeoutMs = Math.min(conn.timeoutMs, api.timeoutMs);
  const r = await executor.run({ ...conn, timeoutMs }, args, opts.callId ? { callId: opts.callId } : {});
  if (!r.ok) {
    const words = r.status === null && /did not answer within/.test(r.detail) ? `no answer within ${seconds(timeoutMs)}.` : lowerFirst(r.detail);
    return fail(words);
  }
  if (r.body === null || typeof r.body !== 'object') return fail('the answer was not JSON.');

  for (const f of agentConfig.inputs.fields) {
    if (f.source !== 'api') continue;
    const v = asText(readPath(r.body, f.field || f.key));
    if (v !== undefined && v !== '') values[f.key] = maskPhoneNumbers(v).slice(0, 500);
    else if (f.required) return fail(`the answer has no value for "${f.label}" (${f.field || f.key}).`);
  }
  return { values };
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** the builtin variables a call-start request may send, from the dialogue input */
export function builtinValues(input: DialogueInput): Record<string, string> {
  const p = input.policy;
  const out: Record<string, string> = {};
  const put = (k: string, v: unknown) => { const t = asText(v); if (t !== undefined && t !== '') out[k] = maskPhoneNumbers(t); };
  put('policy_no', p.no);
  put('customer_name', p.name);
  put('first_name', p.first);
  put('vehicle_no', p.reg);
  put('insurer', insurerName(input.rules, p.ins));
  put('premium', p.renewal);
  put('expiry_date', p.expiry);
  return out;
}

export interface CallStartDeps {
  executor: HttpExecutor;
  loadConnection(id: string): Promise<ConnectionDoc | undefined>;
}

/** the dialogue input with the fetched values in agent.values, or why the call is not made */
export async function applyCallStartInputs(input: DialogueInput, deps: CallStartDeps): Promise<{ input: DialogueInput } | { skip: string }> {
  const agent = input.agent;
  if (!agent || !agent.config.inputs.callStartApi.connectionId) return { input };
  const known = { ...builtinValues(input), ...agent.values };
  const r = await fetchCallStartInputs(agent.config, known, deps.executor, deps.loadConnection, { callId: input.callId });
  if (r.skipped) return { skip: r.skipped };
  return { input: { ...input, agent: { ...agent, values: { ...agent.values, ...r.values } } } };
}
