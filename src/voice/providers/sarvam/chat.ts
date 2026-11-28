/* Sarvam's chat model on its OpenAI-compatible endpoint. sarvam-105b-conversations is the
   variant for live dialogue and always runs with reasoning off, so a small max_tokens is not
   eaten by a hidden reasoning trace (which happens with sarvam-105b's default think mode). */
import { OpenAiCompatibleChat } from '../openai-compatible.js';
import { baseUrl, type SarvamCommon } from './config.js';

export interface SarvamChatOptions extends SarvamCommon {
  model?: string;
}

export class SarvamChat extends OpenAiCompatibleChat {
  constructor(o: SarvamChatOptions = {}) {
    super({
      ...o,
      baseUrl: baseUrl(o) + '/v1',
      model: o.model ?? 'sarvam-105b-conversations',
      auth: 'api-subscription-key',
      providerName: 'Sarvam',
    });
  }
}
