/* A chat model that can call tools, behind any OpenAI-compatible /chat/completions endpoint (OpenAI, Sarvam,
   and the many servers that copy the format). Used by prompted agents: unlike OpenAiCompatibleChat, what it
   returns is spoken, after the guardrails in src/voice/prompted have checked every sentence. */
import { z } from 'zod';
import { NotConfiguredError } from '../contracts.js';
import type { ChatMessage, ToolChat, ToolChatReply, ToolChatRequest } from '../prompted/contracts.js';
import { ProviderError, requestWithRetry, type HttpPolicy } from './http.js';

export interface OpenAiToolChatOptions extends HttpPolicy {
  /** e.g. https://api.openai.com/v1 or https://api.sarvam.ai/v1 (without /chat/completions) */
  baseUrl: string;
  /** the key; absent only when auth is 'none' */
  apiKey?: string;
  model: string;
  /** how the key is sent: Authorization: Bearer, a header of its own (headerName), or basic ('user:password') */
  auth?: 'bearer' | 'header' | 'basic' | 'none';
  /** for auth 'header', e.g. 'api-subscription-key' */
  headerName?: string;
  /** headers that are not secret */
  headers?: Record<string, string>;
  /** provider-specific fields merged into the body */
  extraBody?: Record<string, unknown>;
  /** shown in errors and logs */
  providerName?: string;
}

const ToolCallWire = z.object({
  id: z.string().optional(),
  type: z.string().optional(),
  function: z.object({ name: z.string(), arguments: z.union([z.string(), z.record(z.unknown())]).optional() }),
}).passthrough();

const Reply = z.object({
  choices: z.array(z.object({
    message: z.object({
      content: z.string().nullable().optional(),
      tool_calls: z.array(ToolCallWire).nullable().optional(),
    }).passthrough(),
    finish_reason: z.string().nullable().optional(),
  }).passthrough()).min(1),
}).passthrough();

/** our messages in the OpenAI wire format */
export function toWire(m: ChatMessage): Record<string, unknown> {
  switch (m.role) {
    case 'system': case 'user': return { role: m.role, content: m.content };
    case 'assistant': return m.toolCalls?.length
      ? { role: 'assistant', content: m.content ?? null, tool_calls: m.toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.arguments } })) }
      : { role: 'assistant', content: m.content ?? '' };
    case 'tool': return { role: 'tool', tool_call_id: m.toolCallId, content: m.content };
  }
}

export class OpenAiToolChat implements ToolChat {
  readonly name: string;

  constructor(private readonly o: OpenAiToolChatOptions) {
    if (!o.baseUrl || !/^https?:\/\//.test(o.baseUrl)) throw new RangeError('chat model base URL must start with http:// or https://');
    if (!o.model) throw new RangeError('chat model name is required');
    if (o.auth === 'header' && !/^[A-Za-z0-9-]{1,60}$/.test(o.headerName ?? '')) throw new RangeError('the header for the key must be named');
    this.name = (o.providerName ?? 'openai-compatible') + ':' + o.model;
  }

  async chat(req: ToolChatRequest): Promise<ToolChatReply> {
    const auth = this.o.auth ?? 'bearer';
    const key = (this.o.apiKey ?? '').trim();
    const provider = this.o.providerName ?? 'Chat model';
    if (auth !== 'none' && !key) throw new NotConfiguredError('API key for the language model ' + this.o.model);
    if (!(req.maxTokens >= 1 && req.maxTokens <= 4096)) throw new RangeError('maxTokens must be 1 to 4096');
    const body: Record<string, unknown> = {
      ...this.o.extraBody,
      model: this.o.model,
      messages: req.messages.map(toWire),
      max_tokens: req.maxTokens,
      temperature: req.temperature,
      stream: false,
    };
    if (req.tools.length) {
      body.tools = req.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
      body.tool_choice = 'auto';
    }
    const json = JSON.stringify(body);
    const headers: Record<string, string> = { ...this.o.headers, 'content-type': 'application/json' };
    if (auth === 'bearer') headers.authorization = 'Bearer ' + key;
    else if (auth === 'basic') headers.authorization = 'Basic ' + Buffer.from(key).toString('base64');
    else if (auth === 'header') headers[this.o.headerName!] = key;
    const url = this.o.baseUrl.replace(/\/+$/, '') + '/chat/completions';
    // what the customer said is in the request: it is kept out of any error text
    const said = req.messages.filter((m) => m.role === 'user').map((m) => m.content);
    // a provider may quote the key back in its error: it is kept out of the error text as well
    if (key) said.push(key);
    const res = await requestWithRetry(provider, 'language model', url, () => ({ method: 'POST', headers, body: json }), { retries: 1, ...this.o }, said);
    let parsedJson: unknown;
    try { parsedJson = JSON.parse(res.body); } catch { throw new ProviderError(provider, 'language model', 'the reply was not JSON', res.status, 'bad_response'); }
    const parsed = Reply.safeParse(parsedJson);
    if (!parsed.success) throw new ProviderError(provider, 'language model', 'the reply had no choices', res.status, 'bad_response');
    const msg = parsed.data.choices[0].message;
    const toolCalls = (msg.tool_calls ?? []).map((c, i) => ({
      id: c.id || 'call_' + i,
      name: c.function.name,
      arguments: typeof c.function.arguments === 'string' ? c.function.arguments : JSON.stringify(c.function.arguments ?? {}),
    }));
    const text = typeof msg.content === 'string' ? msg.content : '';
    if (!text.trim() && !toolCalls.length) {
      throw new ProviderError(provider, 'language model', 'the reply was empty (finish reason ' + (parsed.data.choices[0].finish_reason ?? 'unknown') + ')', res.status, 'empty');
    }
    return { text, toolCalls, ms: Math.round(res.ms) };
  }
}
