/* Understanding: what the customer said -> one of the intents the script expects right now.
   Rules first (free, a few microseconds); the language model only when the rules are unsure. */
import type { ChatModel, IntentData, Nlu, NluInput, NluResult } from '../contracts.js';
import type { VoiceLogger } from '../providers/http.js';
import { buildModelPrompt, parseModelReply } from './model.js';
import { DEFAULT_OVERRIDE_IDS, type OverrideKind } from './overrides.js';
import { classifyByRules, TERMINAL } from './rules.js';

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

/** IntentData with how sure the understanding is. Kernel's IntentData gains `confidence` in H5's change; typed here
    until then (the same object either way). */
export type IntentDataConfidence = IntentData & { confidence?: number };

/** an ending (not interested, sold, renewed elsewhere, do not call, wrong number) carries its confidence in its data,
    so the script can confirm one that was not clearly said before it closes the call */
function withConfidence(id: string, data: IntentData | undefined, confidence: number): IntentDataConfidence | undefined {
  return TERMINAL.test(id) ? { ...(data ?? {}), confidence } : data;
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
        const confidence = Math.round(best.score * 100) / 100;
        const data = withConfidence(best.id, best.data, confidence);
        return { intent: best.id, confidence, ...(data ? { data } : {}), source: 'rules', ms: elapsed() };
      }
      // a complaint or request about the conversation itself with nothing on offer for it: not a question for the model
      // (it would read "why were you not listening" as "not interested")
      if (!o.model || (rules.repair && !rules.repair.weak)) return { intent: null, confidence: Math.round((best?.score ?? 0) * 100) / 100, source: 'rules', ms: elapsed() };
      try {
        const prompt = buildModelPrompt(input);
        const reply = await o.model.complete({ system: prompt.system, user: prompt.user, maxTokens });
        const parsed = parseModelReply(reply.text, input.options, clock());
        if (!parsed.intent) {
          o.logger?.debug?.({ options: input.options.length }, 'model reply was not one of the options');
          return { intent: null, confidence: 0, source: 'model', ms: elapsed() };
        }
        // an ending the model chose in an answer that held a repair is not taken; any other ending is confirmed by the
        // script when its confidence is below its own bar (data.confidence)
        if (rules.repair && TERMINAL.test(parsed.intent)) return { intent: null, confidence: 0, source: 'model', ms: elapsed() };
        const data = withConfidence(parsed.intent, parsed.data, modelConfidence);
        return { intent: parsed.intent, confidence: modelConfidence, ...(data ? { data } : {}), source: 'model', ms: elapsed() };
      } catch (e) {
        o.logger?.warn?.({ err: (e as Error).name, code: (e as { code?: string }).code }, 'language model failed; reply treated as unclear');
        return { intent: null, confidence: 0, source: 'model', ms: elapsed() };
      }
    },
  };
}

export { classifyByRules, TERMINAL } from './rules.js';
export { detectRepair, repairText, REPAIR_IDS, REPAIR_FALLBACK, IS_REPAIR } from './repair.js';
export type { RepairId, Repair } from './repair.js';
export type { FollowUp, IntentDataThen } from './rules.js';
export { cueText, findCues, CUES } from './cues.js';
export { buildModelPrompt, parseModelReply, MODEL_SYSTEM_PROMPT } from './model.js';
export { detectOverride, DEFAULT_OVERRIDE_IDS } from './overrides.js';
export type { OverrideKind } from './overrides.js';
export { parseTime, parseOrdinal, parseLanguage, parsePriceChoice, parseAmounts, parseSpokenPhoneDigits, formatTimeRef, timeFit, resolveTime } from './values.js';
export type { TimeRef } from './values.js';
export { tokenize } from './normalize.js';
