/* The post-call summary service, built from configuration (RR-313). */
import { OpenAiCompatibleChat } from '../../voice/providers/index.js';
import type { ChatModel } from '../../voice/contracts.js';
import type { AppConfig, ServerDeps } from '../contracts.js';

export { PostCallSummaries, latencyOf, qualificationOf, SUMMARY_TIMEOUT_MS, type LeadFacts, type PostCallDeps } from './post-call.js';

/** The larger model for the summary: SUMMARY_LLM_MODEL at the LLM_BASE_URL address, else LLM_MODEL.
    None without an OpenAI-compatible model: the summary is then written from the call data. */
export function summaryModelFor(config: AppConfig, log: ServerDeps['log']): ChatModel | null {
  const llm = config.voice.llm;
  if (!llm) return null;
  const logger = { debug: (o: object, m: string) => log.debug(o, m), info: (o: object, m: string) => log.info(o, m), warn: (o: object, m: string) => log.warn(o, m), error: (o: object, m: string) => log.error(o, m) };
  return new OpenAiCompatibleChat({ baseUrl: llm.baseUrl, apiKey: llm.apiKey, model: config.voice.summaryModel ?? llm.model, auth: 'bearer', logger });
}
