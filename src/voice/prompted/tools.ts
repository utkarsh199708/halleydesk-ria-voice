/* The functions the model of a prompted call may call: one per API connection the agent lists, plus the two
   built in ones that end the call (end_call) or hand it to a person (transfer_to_person). */
import { z } from 'zod';
import type { ConnectionDoc, ExtractField } from '../../core/agents/types.js';
import type { ToolSpec } from './contracts.js';

export const END_CALL = 'end_call';
export const TRANSFER = 'transfer_to_person';
export const END_OUTCOMES = ['resolved', 'callback', 'not_interested', 'do_not_call', 'other'] as const;
export type EndOutcome = (typeof END_OUTCOMES)[number];

export const endCallArgs = z.object({
  outcome: z.enum(END_OUTCOMES).catch('other'),
  summary: z.string().max(500).catch(''),
  /** the agent's after-call fields as the model filled them; checked against the agent's own list (afterCallValues) */
  fields: z.record(z.unknown()).catch({}).optional(),
}).passthrough();
export const transferArgs = z.object({ reason: z.string().max(300).catch('') }).passthrough();

const BUILTIN = new Set([END_CALL, TRANSFER]);

/** a function name the providers accept (letters, digits, _ ; at most 48), from a connection's name */
export function toolName(name: string): string {
  let n = String(name ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48);
  if (!n) n = 'tool';
  if (/^\d/.test(n)) n = 't_' + n;
  return n;
}

export interface ConnectionTool { spec: ToolSpec; connection: ConnectionDoc }

/** one tool per connection, with names made unique and never equal to a built in one */
export function connectionTools(connections: ConnectionDoc[]): ConnectionTool[] {
  const used = new Set<string>(BUILTIN);
  const out: ConnectionTool[] = [];
  for (const c of connections) {
    if (c.kind !== 'http') continue;
    const base = toolName(c.name);
    let name = base;
    for (let i = 2; used.has(name); i++) name = base.slice(0, 44) + '_' + i;
    used.add(name);
    const properties: Record<string, unknown> = {};
    for (const p of c.params ?? []) properties[p.key] = { type: p.type, ...(p.description ? { description: p.description } : {}) };
    out.push({
      connection: c,
      spec: {
        name,
        description: (c.description || c.name).slice(0, 600),
        parameters: { type: 'object', properties, required: (c.params ?? []).filter((p) => p.required).map((p) => p.key), additionalProperties: false },
      },
    });
  }
  return out;
}

/** the JSON Schema of one after-call field, for the model */
function fieldSchema(f: ExtractField): Record<string, unknown> {
  const description = (f.label + (f.description ? ': ' + f.description : '')).slice(0, 300);
  switch (f.type) {
    case 'yesno': return { type: 'boolean', description };
    case 'number': return { type: 'number', description };
    case 'date': return { type: 'string', description: description + ' (a date, YYYY-MM-DD)' };
    case 'choice': return f.choices?.length ? { type: 'string', enum: [...f.choices], description } : { type: 'string', description };
    default: return { type: 'string', description };
  }
}

/** end_call and transfer_to_person; end_call also asks for the agent's after-call fields when it has any */
export function builtinTools(fields: readonly ExtractField[] = []): ToolSpec[] {
  const properties: Record<string, unknown> = {
    outcome: { type: 'string', enum: [...END_OUTCOMES] },
    summary: { type: 'string', description: 'One line for the team about the call' },
  };
  if (fields.length) {
    const props: Record<string, unknown> = {};
    for (const f of fields) props[f.key] = fieldSchema(f);
    properties.fields = { type: 'object', description: 'What you learned on the call, for the team. Leave out what you do not know.', properties: props, additionalProperties: false };
  }
  return [
    {
      name: END_CALL,
      description: 'End the call after you have said goodbye. outcome: resolved (the customer got what they needed), callback (they want someone to call back), not_interested, do_not_call (they asked not to be called or contacted again), or other. summary: one line for the team.' +
        (fields.length ? ' fields: what you learned, for the team.' : ''),
      parameters: { type: 'object', properties, required: ['outcome', 'summary'], additionalProperties: false },
    },
    {
      name: TRANSFER,
      description: 'Hand the call to a person on the team: when the customer asks for a person, is upset, or you cannot help.',
      parameters: {
        type: 'object',
        properties: { reason: { type: 'string', description: 'Why, in a few words' } },
        required: ['reason'],
        additionalProperties: false,
      },
    },
  ];
}

/** the model's arguments for a connection: only its own parameters, of their own types */
export function connectionArgs(c: ConnectionDoc, raw: string): { ok: true; args: Record<string, unknown> } | { ok: false; error: string } {
  let parsed: unknown;
  try { parsed = raw && raw.trim() ? JSON.parse(raw) : {}; } catch { return { ok: false, error: 'The arguments were not valid JSON.' }; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, error: 'The arguments must be a JSON object.' };
  const given = parsed as Record<string, unknown>;
  const args: Record<string, unknown> = {};
  for (const p of c.params ?? []) {
    const v = given[p.key];
    if (v === undefined || v === null || v === '') {
      if (p.required) return { ok: false, error: 'The argument ' + p.key + ' is required.' };
      continue;
    }
    if (p.type === 'number') {
      const n = typeof v === 'number' ? v : Number(v);
      if (!Number.isFinite(n)) return { ok: false, error: 'The argument ' + p.key + ' must be a number.' };
      args[p.key] = n;
    } else if (p.type === 'boolean') {
      if (typeof v === 'boolean') args[p.key] = v;
      else if (v === 'true' || v === 'false') args[p.key] = v === 'true';
      else return { ok: false, error: 'The argument ' + p.key + ' must be true or false.' };
    } else {
      args[p.key] = (typeof v === 'string' ? v : JSON.stringify(v)).slice(0, 500);
    }
  }
  return { ok: true, args };
}

/** the after-call values the model gave that fit the agent's fields (type, choices), by key; anything else is dropped */
export function afterCallValues(fields: readonly ExtractField[], raw: unknown): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const given = raw as Record<string, unknown>;
  for (const f of fields) {
    const v = given[f.key];
    if (v === undefined || v === null || v === '') continue;
    if (f.type === 'yesno') {
      if (typeof v === 'boolean') out[f.key] = v;
      else if (v === 'yes' || v === 'true') out[f.key] = true;
      else if (v === 'no' || v === 'false') out[f.key] = false;
    } else if (f.type === 'number') {
      const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
      if (Number.isFinite(n)) out[f.key] = n;
    } else if (typeof v === 'string') {
      const t = v.replace(/\s+/g, ' ').trim().slice(0, 1000);
      if (f.type === 'choice' && f.choices?.length && !f.choices.includes(t)) continue;
      if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(t)) continue;
      if (t) out[f.key] = t;
    }
  }
  return out;
}

export function parseBuiltinArgs(raw: string): Record<string, unknown> {
  try {
    const v: unknown = raw && raw.trim() ? JSON.parse(raw) : {};
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch { return {}; }
}
