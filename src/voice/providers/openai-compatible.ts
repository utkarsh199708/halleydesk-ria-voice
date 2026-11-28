/* A chat model behind any OpenAI-compatible /chat/completions endpoint. Used only to classify
   what the customer said; nothing it returns is ever spoken. */
import { z } from 'zod';
import { NotConfiguredError } from '../contracts.js';
import type { ChatModel } from '../contracts.js';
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
  /** shown in errors and logs */
  providerName?: string;
}

const ChatResponse = z.object({
  choices: z.array(z.object({
    message: z.object({ content: z.string().nullable().optional() }).passthrough(),
    finish_reason: z.string().nullable().optional(),
  }).passthrough()).min(1),
}).passthrough();

export class OpenAiCompatibleChat implements ChatModel {
  readonly name: string;
  constructor(private readonly o: OpenAiCompatibleOptions) {
    if (!o.baseUrl || !/^https?:\/\//.test(o.baseUrl)) throw new RangeError('chat model base URL must start with http:// or https://');
    if (!o.model) throw new RangeError('chat model name is required');
    this.name = (o.providerName ?? 'openai-compatible') + ':' + o.model;
  }

  get configured(): boolean { return !!(this.o.apiKey ?? '').trim(); }

  async complete(req: { system: string; user: string; maxTokens: number }): Promise<{ text: string; ms: number }> {
    const key = (this.o.apiKey ?? '').trim();
    const provider = this.o.providerName ?? 'Chat model';
    if (!key) throw new NotConfiguredError('API key for the language model ' + this.o.model);
    if (!(req.maxTokens >= 1 && req.maxTokens <= 4096)) throw new RangeError('maxTokens must be 1 to 4096');
    const body = JSON.stringify({
      ...this.o.extraBody,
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
    return { text: content, ms: Math.round(res.ms) };
  }
}
