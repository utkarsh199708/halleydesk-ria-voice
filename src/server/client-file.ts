/* One file per client (RR-216): everything that changes between brokers.

   Before this file, per-client state was scattered: environment variables
   (src/server/config.ts), the rules in the database (src/core/data/rules.ts),
   agent packs in code, and the scoring model baked into src/core/scoring. A
   client file gathers the broker's own copy in one place:

     client          who this file is for (also the switch: pass a different
                     file to serve a different broker)
     rules           the Rules-screen settings, exactly the shape rules.update
                     accepts (validated by the same schema)
     facts           the fact sheet: company, plans, offer terms, never-promise
     stages          the conversation stages with their goals
     leads           the demo/sample leads for this client
     pronunciations  brand, plan and city names as they must be said
     scoreWeights    per-factor multipliers on the renewal estimate
     voice           the client's voice choice (documents intent; secrets and
                     credentials still come from the environment only)

   Switching clients is switching files: CLIENT_FILE names the file to load. */
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { rulesPatchSchema, type RulesPatch } from '../core/data/rules.js';
import { SCORE_MODEL } from '../core/scoring/model.js';
import type { ScoreModel } from '../core/scoring/model-types.js';

export class ClientFileError extends Error {
  constructor(public problems: string[]) {
    super('The client file is not usable:\n' + problems.map((p) => '  - ' + p).join('\n'));
    this.name = 'ClientFileError';
  }
}

const leadSchema = z.object({
  name: z.string().min(1, 'every lead needs a name'),
  phone: z.string().min(1, 'every lead needs a phone number'),
}).passthrough();

const stageSchema = z.object({
  key: z.string().min(1, 'every stage needs a key'),
  label: z.string().min(1, 'every stage needs a label'),
  goal: z.string().min(1, 'every stage needs a goal'),
});

export const clientFileSchema = z.object({
  client: z.string().min(1, 'client names the broker this file is for, for example "Acme Insurance Brokers"'),
  rules: rulesPatchSchema.optional(),
  facts: z.record(z.string().min(1), z.string()).optional(),
  stages: z.array(stageSchema).optional(),
  leads: z.array(leadSchema).optional(),
  pronunciations: z.record(z.string().min(1), z.string().min(1)).optional(),
  /** per-factor multiplier on the renewal estimate, e.g. { days_to_expiry: 1.5 } */
  scoreWeights: z.record(z.string().min(1), z.number().positive('score weights must be positive multipliers')).optional(),
  voice: z.object({
    ttsModel: z.string().min(1).optional(),
    ttsSpeaker: z.string().min(1).optional(),
    ttsPace: z.number().min(0.5).max(2).optional(),
  }).strict().optional(),
}).strict();

export type ClientFile = z.infer<typeof clientFileSchema>;

/** Parse and check a client file's text; throws ClientFileError listing every problem. */
export function parseClientFile(text: string): ClientFile {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ClientFileError(['the file is not valid JSON']);
  }
  const parsed = clientFileSchema.safeParse(json);
  if (!parsed.success) throw new ClientFileError(parsed.error.issues.map((i) => [...i.path, i.message].filter((p) => p !== '').join(': ')));
  return parsed.data;
}

/** Load the client file at `path`; throws ClientFileError when it cannot be read or checked. */
export async function loadClientFile(path: string): Promise<ClientFile> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch {
    throw new ClientFileError([`the file cannot be read: ${path}`]);
  }
  return parseClientFile(text);
}

/** The CLIENT_FILE environment variable: which client's file to load. Undefined
    means the deployment serves its database rules with no client file. */
export function clientFilePath(env: Record<string, string | undefined>): string | undefined {
  const v = env.CLIENT_FILE;
  return v === undefined || v.trim() === '' ? undefined : v.trim();
}

/** The rules part of a client file, ready for rules.update (admin allow-listed). */
export function clientRulesPatch(file: ClientFile): RulesPatch | undefined {
  return file.rules;
}

/** The estimate with this client's weights: every named factor's contribution is
    scaled (bins weights and linear coefficients; the missing-value weight stays,
    so "not supplied" never becomes confident). Unknown factor names throw. */
export function withClientWeights(model: ScoreModel, weights: Record<string, number>): ScoreModel {
  const scaled = model.factors.map((f) => {
    const w = weights[f.key];
    if (w === undefined) return f;
    if (f.score.type === 'bins') return { ...f, score: { ...f.score, weights: f.score.weights.map((x) => x * w) } };
    return { ...f, score: { ...f.score, coef: f.score.coef * w } };
  });
  const unknown = Object.keys(weights).filter((k) => !model.factors.some((f) => f.key === k));
  if (unknown.length) throw new ClientFileError([`score weights name no scoring factor: ${unknown.join(', ')}`]);
  return { ...model, factors: scaled };
}

/** The estimate model for a client file (the built-in model when it sets no weights). */
export function clientScoreModel(file: ClientFile, base: ScoreModel = SCORE_MODEL): ScoreModel {
  return file.scoreWeights ? withClientWeights(base, file.scoreWeights) : base;
}
