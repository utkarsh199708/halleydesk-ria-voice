/* The functions the model of a prompted call may call: one per API connection the agent lists, plus the two
   built in ones that end the call (end_call) or hand it to a person (transfer_to_person). */
import { z } from 'zod';
import type { ConnectionDoc } from '../../core/agents/types.js';
import type { ToolSpec } from './contracts.js';

export const END_CALL = 'end_call';
export const TRANSFER = 'transfer_to_person';
export const END_OUTCOMES = ['resolved', 'callback', 'not_interested', 'other'] as const;
export type EndOutcome = (typeof END_OUTCOMES)[number];

export const endCallArgs = z.object({
  outcome: z.enum(END_OUTCOMES).catch('other'),
  summary: z.string().max(500).catch(''),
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

export function builtinTools(): ToolSpec[] {
  return [
    {
      name: END_CALL,
      description: 'End the call after you have said goodbye. outcome: resolved (the customer got what they needed), callback (they want someone to call back), not_interested, or other. summary: one line for the team.',
      parameters: {
        type: 'object',
        properties: {
          outcome: { type: 'string', enum: [...END_OUTCOMES] },
          summary: { type: 'string', description: 'One line for the team about the call' },
        },
        required: ['outcome', 'summary'],
        additionalProperties: false,
      },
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

export function parseBuiltinArgs(raw: string): Record<string, unknown> {
  try {
    const v: unknown = raw && raw.trim() ? JSON.parse(raw) : {};
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch { return {}; }
}
