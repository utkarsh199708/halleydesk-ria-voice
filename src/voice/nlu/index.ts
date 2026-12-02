/* Understanding: what the customer said -> one of the intents the script expects right now.
   Rules first (free, a few microseconds); the language model only when the rules are unsure. */
import type { ChatModel, Nlu, NluInput, NluResult } from '../contracts.js';
import type { VoiceLogger } from '../providers/http.js';
import { buildModelPrompt, parseModelReply } from './model.js';
import { DEFAULT_OVERRIDE_IDS, type OverrideKind } from './overrides.js';
import { classifyByRules } from './rules.js';

export interface NluOptions {
  /** absent: rules only */
  model?: ChatModel;
  /** the best option must score at least this ... */
  accept?: number;
  /** ... and lead the next one by this much for the rules to decide */
  margin?: number;
  /** the confidence reported when the model decides */
  modelConfidence?: number;
  modelMaxTokens?: number;
  /** option ids that stand for each override request, in addition to options whose examples say it */
  overrideIds?: Partial<Record<OverrideKind, string[]>>;
  logger?: VoiceLogger;
  /** the date, to turn "tomorrow at 5" into a moment; the system clock by default */
  clock?: () => Date;
  /** for timing */
  now?: () => number;
}

export const NLU_DEFAULTS = { accept: 0.55, margin: 0.1, modelConfidence: 0.7, modelMaxTokens: 80 } as const;

export function createNlu(o: NluOptions = {}): Nlu {
  const accept = o.accept ?? NLU_DEFAULTS.accept;
  const margin = o.margin ?? NLU_DEFAULTS.margin;
  const modelConfidence = o.modelConfidence ?? NLU_DEFAULTS.modelConfidence;
  const maxTokens = o.modelMaxTokens ?? NLU_DEFAULTS.modelMaxTokens;
  const now = o.now ?? (() => performance.now());
  const clock = o.clock ?? (() => new Date());
  const ids: Record<OverrideKind, string[]> = { ...DEFAULT_OVERRIDE_IDS };
  for (const [k, v] of Object.entries(o.overrideIds ?? {}) as Array<[OverrideKind, string[]]>) ids[k] = [...ids[k], ...v];

  return {
    async classify(input: NluInput): Promise<NluResult> {
      const t0 = now();
      const elapsed = () => Math.round((now() - t0) * 100) / 100;
      const rules = classifyByRules(input, ids, clock());
      if (rules.empty || !input.options.length) return { intent: null, confidence: 0, source: 'rules', ms: elapsed() };
      const [best, second] = rules.ranked;
      if (best && best.score >= accept && best.score - (second?.score ?? 0) >= margin) {
        return { intent: best.id, confidence: Math.round(best.score * 100) / 100, ...(best.data ? { data: best.data } : {}), source: 'rules', ms: elapsed() };
      }
      if (!o.model) return { intent: null, confidence: Math.round((best?.score ?? 0) * 100) / 100, source: 'rules', ms: elapsed() };
      try {
        const prompt = buildModelPrompt(input);
        const reply = await o.model.complete({ system: prompt.system, user: prompt.user, maxTokens });
        const parsed = parseModelReply(reply.text, input.options, clock());
        if (!parsed.intent) {
          o.logger?.debug?.({ options: input.options.length }, 'model reply was not one of the options');
          return { intent: null, confidence: 0, source: 'model', ms: elapsed() };
        }
        return { intent: parsed.intent, confidence: modelConfidence, ...(parsed.data ? { data: parsed.data } : {}), source: 'model', ms: elapsed() };
      } catch (e) {
        o.logger?.warn?.({ err: (e as Error).name, code: (e as { code?: string }).code }, 'language model failed; reply treated as unclear');
        return { intent: null, confidence: 0, source: 'model', ms: elapsed() };
      }
    },
  };
}

export { classifyByRules } from './rules.js';
export type { FollowUp, IntentDataThen } from './rules.js';
export { cueText, findCues, CUES } from './cues.js';
export { buildModelPrompt, parseModelReply, MODEL_SYSTEM_PROMPT } from './model.js';
export { detectOverride, DEFAULT_OVERRIDE_IDS } from './overrides.js';
export type { OverrideKind } from './overrides.js';
export { parseTime, parseOrdinal, parseLanguage, parsePriceChoice, parseAmounts, formatTimeRef, timeFit, resolveTime } from './values.js';
export type { TimeRef } from './values.js';
export { tokenize } from './normalize.js';
