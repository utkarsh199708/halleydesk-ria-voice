/* A chat model behind any OpenAI-compatible /chat/completions endpoint. Used only to classify
   what the customer said; nothing it returns is ever spoken. */
import { z } from 'zod';
import { NotConfiguredError } from '../contracts.js';
import type { ChatModel } from '../contracts.js';
import { warmHttp } from './warm.js';
import { ProviderError, requestWithRetry, type HttpPolicy } from './http.js';

export interface OpenAiCompatibleOptions extends HttpPolicy {
  /** e.g. https://api.sarvam.ai/v1 or https://api.openai.com/v1 (without /chat/completions) */
  baseUrl: string;
  apiKey?: string;
  model: string;
  /** how the key is sent */
  auth?: 'bearer' | 'api-subscription-key';
  /** provider-specific fields merged into the body, e.g. { reasoning_effort: 'none' } */
  extraBody?: Record<string, unknown>;
  temperature?: number;
  /** sent as prompt_cache_key so requests with the same fixed prompt share a cache entry
      (OpenAI-style endpoints; ignored by those that do not know it) */
  promptCacheKey?: string;
  /** shown in errors and logs */
  providerName?: string;
}

const ChatResponse = z.object({
  choices: z.array(z.object({
    message: z.object({ content: z.string().nullable().optional() }).passthrough(),
    finish_reason: z.string().nullable().optional(),
  }).passthrough()).min(1),
  usage: z.object({
    prompt_tokens: z.number().optional(),
    prompt_tokens_details: z.object({ cached_tokens: z.number().optional() }).passthrough().nullish(),
  }).passthrough().nullish(),
}).passthrough();

/** what the endpoint reported about prompt reuse, summed over the calls of this client (RR-287) */
export interface PromptCacheStats { calls: number; promptTokens: number; cachedTokens: number; lastCachedTokens: number }

export class OpenAiCompatibleChat implements ChatModel {
  readonly name: string;
  constructor(private readonly o: OpenAiCompatibleOptions) {
    if (!o.baseUrl || !/^https?:\/\//.test(o.baseUrl)) throw new RangeError('chat model base URL must start with http:// or https://');
    if (!o.model) throw new RangeError('chat model name is required');
    this.name = (o.providerName ?? 'openai-compatible') + ':' + o.model;
  }

  private cache: PromptCacheStats = { calls: 0, promptTokens: 0, cachedTokens: 0, lastCachedTokens: 0 };

  /** prompt tokens served from the provider's cache; 0 when the endpoint does not report it */
  promptCacheStats(): PromptCacheStats { return { ...this.cache }; }

  /** open the connection before the first request (RR-287) */
  warm(): Promise<void> { return warmHttp(this.o.baseUrl.replace(/\/+$/, ''), this.o.fetch); }

  get configured(): boolean { return !!(this.o.apiKey ?? '').trim(); }

  async complete(req: { system: string; user: string; maxTokens: number }): Promise<{ text: string; ms: number }> {
    const key = (this.o.apiKey ?? '').trim();
    const provider = this.o.providerName ?? 'Chat model';
    if (!key) throw new NotConfiguredError('API key for the language model ' + this.o.model);
    if (!(req.maxTokens >= 1 && req.maxTokens <= 4096)) throw new RangeError('maxTokens must be 1 to 4096');
    const body = JSON.stringify({
      ...this.o.extraBody,
      ...(this.o.promptCacheKey ? { prompt_cache_key: this.o.promptCacheKey } : {}),
      model: this.o.model,
      messages: [{ role: 'system', content: req.system }, { role: 'user', content: req.user }],
      max_tokens: req.maxTokens,
      temperature: this.o.temperature ?? 0,
      stream: false,
    });
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if ((this.o.auth ?? 'bearer') === 'bearer') headers.authorization = 'Bearer ' + key;
    else headers['api-subscription-key'] = key;
    const url = this.o.baseUrl.replace(/\/+$/, '') + '/chat/completions';
    const res = await requestWithRetry(provider, 'language model', url, () => ({ method: 'POST', headers, body }), this.o, [req.user]);
    let json: unknown;
    try { json = JSON.parse(res.body); } catch { throw new ProviderError(provider, 'language model', 'the reply was not JSON', res.status, 'bad_response'); }
    const parsed = ChatResponse.safeParse(json);
    if (!parsed.success) throw new ProviderError(provider, 'language model', 'the reply had no choices', res.status, 'bad_response');
    const content = parsed.data.choices[0].message.content;
    if (typeof content !== 'string' || !content.trim()) {
      throw new ProviderError(provider, 'language model', 'the reply was empty (finish reason ' + (parsed.data.choices[0].finish_reason ?? 'unknown') + ')', res.status, 'empty');
    }
    const used = parsed.data.usage;
    const cached = used?.prompt_tokens_details?.cached_tokens ?? 0;
    this.cache = { calls: this.cache.calls + 1, promptTokens: this.cache.promptTokens + (used?.prompt_tokens ?? 0), cachedTokens: this.cache.cachedTokens + cached, lastCachedTokens: cached };
    return { text: content, ms: Math.round(res.ms) };
  }
}
