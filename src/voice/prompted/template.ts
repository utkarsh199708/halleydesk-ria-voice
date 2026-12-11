/* The values a prompted agent's opening, prompt and closing may use: the builtin variables (catalog.builtinVars)
   from the policy and the rules, then the agent's own inputs for this call. {{key}} is replaced by its value; a
   key with no value becomes empty (the publish checks refuse unknown keys, so this happens only for an input
   that had no value on this call). */
import type { DialogueInput, Policy } from '../../core/types.js';
import { fmtDate, inr } from '../../core/format.js';
import { insurerName } from '../../core/langs/index.js';

export const BUILTIN_VAR_KEYS = ['customer_name', 'first_name', 'policy_no', 'vehicle_no', 'insurer', 'premium', 'expiry_date', 'agent_name', 'company'] as const;

function safe(fn: () => string): string {
  try { return fn() ?? ''; } catch { return ''; }
}

/** the builtin variables of this call; never a phone number */
export function builtinVars(input: DialogueInput): Record<string, string> {
  const p: Partial<Policy> = input.policy ?? {};
  const rules = input.rules;
  const name = String(p.name ?? '').trim();
  return {
    customer_name: name,
    first_name: String(p.first ?? '').trim() || name.split(/\s+/)[0] || '',
    policy_no: String(p.no ?? ''),
    vehicle_no: String(p.reg ?? ''),
    insurer: safe(() => (p.ins && rules ? insurerName(rules, p.ins) : String(p.ins ?? ''))),
    premium: typeof p.renewal === 'number' && Number.isFinite(p.renewal) ? inr(p.renewal) : '',
    expiry_date: safe(() => (p.expiry ? fmtDate(p.expiry) : '')),
    agent_name: (rules?.agentName || 'Ria').trim(),
    company: (rules?.brokerName || '').trim(),
  };
}

/** builtins, then the agent's input values (an input may not replace a builtin with an empty value) */
export function callVars(input: DialogueInput): Record<string, string> {
  const out = builtinVars(input);
  for (const [k, v] of Object.entries(input.agent?.values ?? {})) {
    if (typeof v === 'string' && (v.trim() || !(k in out))) out[k] = v;
  }
  return out;
}

export function fillTemplate(template: string, vars: Record<string, string>): string {
  return String(template ?? '')
    .replace(/\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g, (_m, k: string) => (Object.prototype.hasOwnProperty.call(vars, k) ? vars[k] : ''))
    .replace(/[ \t]+/g, ' ')
    .replace(/ +([,.!?])/g, '$1')
    .trim();
}
