import { describe, expect, it } from 'vitest';
import { NotConfiguredError } from '../contracts.js';
import { builtinTools } from '../prompted/tools.js';
import { noSleep, scriptedFetch } from './fixtures.js';
import { OpenAiToolChat, ProviderError } from './index.js';

const reply = (message: Record<string, unknown>, finish = 'stop') => ({ id: 'c1', choices: [{ index: 0, finish_reason: finish, message: { role: 'assistant', ...message } }] });

describe('OpenAiToolChat', () => {
  it('sends the history, the tools and tool_choice auto, and reads tool calls back', async () => {
    const { fetch, calls } = scriptedFetch([{ status: 200, body: reply({ content: null, tool_calls: [{ id: 'call_a', type: 'function', function: { name: 'policy_lookup', arguments: '{"policy_no":"P1"}' } }] }, 'tool_calls') }]);
    const chat = new OpenAiToolChat({ baseUrl: 'https://llm.example.in/v1/', apiKey: 'k1', model: 'm1', fetch, sleep: noSleep });
    const out = await chat.chat({
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'assistant', content: 'Hello, I am an AI assistant.' },
        { role: 'user', content: 'Is it active?' },
        { role: 'assistant', content: null, toolCalls: [{ id: 'call_0', name: 'x', arguments: '{}' }] },
        { role: 'tool', toolCallId: 'call_0', content: '{"ok":true}' },
      ],
      tools: builtinTools(), maxTokens: 200, temperature: 0.3,
    });
    expect(out.toolCalls).toEqual([{ id: 'call_a', name: 'policy_lookup', arguments: '{"policy_no":"P1"}' }]);
    expect(out.text).toBe('');
    expect(calls[0]!.url).toBe('https://llm.example.in/v1/chat/completions');
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe('Bearer k1');
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body).toMatchObject({ model: 'm1', max_tokens: 200, temperature: 0.3, tool_choice: 'auto', stream: false });
    expect(body.tools[0]).toMatchObject({ type: 'function', function: { name: 'end_call', parameters: { type: 'object' } } });
    expect(body.messages).toEqual([
      { role: 'system', content: 'sys' },
      { role: 'assistant', content: 'Hello, I am an AI assistant.' },
      { role: 'user', content: 'Is it active?' },
      { role: 'assistant', content: null, tool_calls: [{ id: 'call_0', type: 'function', function: { name: 'x', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 'call_0', content: '{"ok":true}' },
    ]);
  });

  it('sends no tools when none are offered, and returns the words', async () => {
    const { fetch, calls } = scriptedFetch([{ status: 200, body: reply({ content: 'It is active.' }) }]);
    const chat = new OpenAiToolChat({ baseUrl: 'https://api.sarvam.ai/v1', apiKey: 'sk', model: 'sarvam-m', auth: 'header', headerName: 'api-subscription-key', fetch });
    const out = await chat.chat({ messages: [{ role: 'user', content: 'hi' }], tools: [], maxTokens: 50, temperature: 0 });
    expect(out).toMatchObject({ text: 'It is active.', toolCalls: [] });
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body.tools).toBeUndefined();
    expect(body.tool_choice).toBeUndefined();
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers['api-subscription-key']).toBe('sk');
    expect(headers.authorization).toBeUndefined();
  });

  it('refuses without a key, treats an empty reply as an error and keeps the customer\'s words out of errors', async () => {
    const noKey = new OpenAiToolChat({ baseUrl: 'https://x.in/v1', model: 'm', fetch: scriptedFetch([]).fetch });
    await expect(noKey.chat({ messages: [], tools: [], maxTokens: 5, temperature: 0 })).rejects.toBeInstanceOf(NotConfiguredError);
    const empty = scriptedFetch([{ status: 200, body: reply({ content: '' }, 'length') }]);
    await expect(new OpenAiToolChat({ baseUrl: 'https://x.in/v1', apiKey: 'k', model: 'm', fetch: empty.fetch }).chat({ messages: [], tools: [], maxTokens: 5, temperature: 0 }))
      .rejects.toThrow(/empty \(finish reason length\)/);
    const bad = scriptedFetch([{ status: 400, body: { error: { message: 'bad input: my card is 4111 1111 1111 1111', code: 'invalid_request_error' } } }]);
    const err = await new OpenAiToolChat({ baseUrl: 'https://x.in/v1', apiKey: 'k', model: 'm', fetch: bad.fetch, sleep: noSleep })
      .chat({ messages: [{ role: 'user', content: 'my card is 4111 1111 1111 1111' }], tools: [], maxTokens: 5, temperature: 0 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect(String((err as Error).message)).not.toContain('4111');
    expect(bad.calls).toHaveLength(1);
  });

  it('sends basic auth and the connection\'s own headers', async () => {
    const { fetch, calls } = scriptedFetch([{ status: 200, body: reply({ content: 'ok' }) }]);
    await new OpenAiToolChat({ baseUrl: 'https://x.in/v1', apiKey: 'u:p', model: 'm', auth: 'basic', headers: { 'x-team': 'renewals' }, fetch })
      .chat({ messages: [], tools: [], maxTokens: 5, temperature: 0 });
    const h = calls[0]!.init.headers as Record<string, string>;
    expect(h.authorization).toBe('Basic ' + Buffer.from('u:p').toString('base64'));
    expect(h['x-team']).toBe('renewals');
  });
});
