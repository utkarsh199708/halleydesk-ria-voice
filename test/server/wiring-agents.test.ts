/* The server builds each agent's own voice, speech to text and language model. Nothing here reaches a network. */
import { describe, expect, it } from 'vitest';
import type { AppConfig } from '../../src/server/contracts.js';
import { promptedChat, sarvamPerAgent } from '../../src/server/wiring/voice.js';
import { NotConfiguredError, type SpeechToText, type Voice } from '../../src/voice/contracts.js';
import { OpenAiToolChat, SarvamSpeechToText } from '../../src/voice/providers/index.js';
import { llmConnection, promptedAgent } from '../../src/voice/prompted/testkit.js';
import { testConfig } from './helpers.js';
import { createGuardedFetch } from '../../src/server/integrations/http-tool.js';

/** stands in for the integrations' guarded fetch; never called in these tests */
const noFetch = (async () => { throw new Error('no network in tests'); }) as unknown as typeof fetch;

const quiet = { debug() {}, info() {}, warn() {}, error() {} };
const serverVoice = { lineAudio: async () => { throw new Error('unused'); }, prewarm() {}, supports: () => true } as Voice;
const serverStt = { name: 'server-stt', transcribe: async () => { throw new Error('unused'); } } as SpeechToText;

function config(voice: Partial<AppConfig['voice']> = {}): AppConfig {
  return testConfig({ dataDir: '/tmp/hd-agent-wiring-test', voice: { mode: 'native', maxConcurrentCalls: 2, ttsModel: 'bulbul:v3', ttsSpeaker: 'ishita', ttsPace: 1, recordCalls: false, sarvamApiKey: 'sk', ...voice } });
}

describe('an agent\'s own voice and speech to text', () => {
  const parts = sarvamPerAgent(config(), quiet, serverVoice, serverStt);

  it('uses the server\'s voice when the agent\'s settings are the same, and builds one per other setting', () => {
    expect(parts.voiceFor(promptedAgent())).toBe(serverVoice);
    const priya = promptedAgent({ voice: { tts: { provider: 'sarvam', model: 'bulbul:v3', speaker: 'priya', pace: 1.2 } } as never });
    const a = parts.voiceFor(priya);
    expect(a).not.toBe(serverVoice);
    expect(parts.voiceFor(priya)).toBe(a);
    const keyOf = (v: Voice) => (v as unknown as { keyFor(l: object): string }).keyFor({ key: 'x', lang: 'en', text: 'Hello.', speak: 'Hello.', personal: false });
    const ishitaSlow = parts.voiceFor(promptedAgent({ voice: { tts: { provider: 'sarvam', model: 'bulbul:v3', speaker: 'ishita', pace: 0.9 } } as never }));
    // the same words with another speaker or pace are other audio in the cache
    expect(keyOf(a)).not.toBe(keyOf(ishitaSlow));
    expect(() => parts.voiceFor(promptedAgent({ voice: { tts: { provider: 'sarvam', model: 'bulbul:v3', speaker: 'ishita_en_customer', pace: 1 } } as never }))).toThrow(RangeError);
    expect(parts.voiceFor(promptedAgent({ voice: { tts: { provider: 'recorded', model: '', speaker: '', pace: 1 } } as never }))).toBe(serverVoice);
  });

  it('builds Sarvam speech to text with the agent\'s model, mode and key terms, once per setting', () => {
    const agent = promptedAgent({ voice: { stt: { provider: 'sarvam', model: 'saarika:v2.5', mode: 'translate', keyTerms: ['Insurer A'] } } as never });
    const s = parts.sttFor(agent);
    expect(s).toBeInstanceOf(SarvamSpeechToText);
    expect(parts.sttFor(agent)).toBe(s);
    const o = (s as unknown as { o: { model: string; output: string; keyterms?: string[] } }).o;
    expect(o).toMatchObject({ model: 'saarika:v2.5', output: 'english', keyterms: ['Insurer A'] });
    expect(parts.sttFor(promptedAgent({ voice: { stt: { provider: 'browser', model: '', mode: 'transcribe' } } as never }))).toBe(serverStt);
  });

  it('asks for the customer\'s own words in the agent\'s mode: codemix (English words in Roman letters) or transcribe', () => {
    const modeOf = (mode: string) => {
      const s = parts.sttFor(promptedAgent({ voice: { stt: { provider: 'sarvam', model: 'saaras:v4', mode, keyTerms: [] } } as never }));
      return { s, o: (s as unknown as { o: { mode?: string; output: string } }).o };
    };
    const codemix = modeOf('codemix'), transcribe = modeOf('transcribe'), translate = modeOf('translate');
    expect(codemix.o).toMatchObject({ mode: 'codemix', output: 'both' });
    expect(transcribe.o).toMatchObject({ mode: 'transcribe', output: 'both' });
    expect(translate.o).toMatchObject({ output: 'english' });
    // two agents that differ only in the mode do not share one speech to text
    expect(codemix.s).not.toBe(transcribe.s);
  });

  it('sends every Sarvam request to SARVAM_BASE_URL when it is set, and makes LiveKit lines at 16 kHz', () => {
    const at = sarvamPerAgent(config({ sarvamBaseUrl: 'http://127.0.0.1:9911' }), quiet, serverVoice, serverStt, { encoding: 'pcm16', sampleRate: 16000 });
    const s = at.sttFor(promptedAgent({ voice: { stt: { provider: 'sarvam', model: 'saaras:v4', mode: 'codemix', keyTerms: [] } } as never }));
    expect((s as unknown as { o: { baseUrl?: string } }).o.baseUrl).toBe('http://127.0.0.1:9911');
    const v = at.voiceFor(promptedAgent({ voice: { tts: { provider: 'sarvam', model: 'bulbul:v3', speaker: 'priya', pace: 1.2 } } as never }));
    const keyOf = (x: Voice) => (x as unknown as { keyFor(l: object): string }).keyFor({ key: 'x', lang: 'en', text: 'Hello.', speak: 'Hello.', personal: false });
    const phone = parts.voiceFor(promptedAgent({ voice: { tts: { provider: 'sarvam', model: 'bulbul:v3', speaker: 'priya', pace: 1.2 } } as never }));
    // the same line at another sample rate is other audio in the cache
    expect(keyOf(v)).not.toBe(keyOf(phone));
  });
});

describe('a prompted agent\'s language model', () => {
  it('uses the agent\'s connection of kind llm, its key opened with the server\'s key', () => {
    const opened: string[] = [];
    const chat = promptedChat(config(), promptedAgent(), llmConnection('cn-5'), (s) => { opened.push(s); return 'sk-open'; }, quiet, noFetch);
    expect(chat).toBeInstanceOf(OpenAiToolChat);
    expect(opened).toEqual(['sealed:sk-test']);
    // the agent names its model; the connection's own model is used when it does not
    expect(chat!.name).toBe('Our model:test-model');
    const own = promptedChat(config(), promptedAgent({ voice: { llm: { connectionId: 'cn-5', model: '' } } as never }), llmConnection('cn-5'), () => 'k', quiet, noFetch);
    expect(own!.name).toBe('Our model:conn-model');
  });

  it('cannot open a sealed key without the server\'s opener', () => {
    expect(() => promptedChat(config(), promptedAgent(), llmConnection('cn-5'), undefined, quiet, noFetch)).toThrow(NotConfiguredError);
    // nor call an administrator's address without the address checks of API connections
    expect(() => promptedChat(config(), promptedAgent(), llmConnection('cn-5'), () => 'k', quiet)).toThrow(NotConfiguredError);
  });

  it('calls a language-model connection only under the address rules: a private address is refused, nothing is sent, the key is not in the error', async () => {
    const sent: string[] = [];
    const spy = (async (u: string) => { sent.push(String(u)); return new Response('{}'); }) as unknown as typeof fetch;
    const guarded = createGuardedFetch({ demo: false, resolveHost: async () => ['169.254.169.254'], fetchImpl: spy });
    const chat = promptedChat(config(), promptedAgent(), llmConnection('cn-5', { url: 'https://metadata.example.in/v1' }), () => 'sk-secret-123', quiet, guarded)!;
    const err = await chat.chat({ messages: [{ role: 'user', content: 'hi' }], tools: [], maxTokens: 50, temperature: 0 }).catch((e: Error) => e);
    expect(String((err as Error).message)).toMatch(/private network/);
    expect(String((err as Error).message)).not.toMatch(/sk-secret-123/);
    expect(sent).toEqual([]);
    // outside demo mode only https; an address with a key in it is refused
    const plain = createGuardedFetch({ demo: false, fetchImpl: spy });
    await expect(plain('http://llm.example.in/v1/chat/completions')).rejects.toThrow(/Only https/);
    await expect(plain('https://u:p@llm.example.in/v1')).rejects.toThrow(/not in the address/);
    await expect(createGuardedFetch({ demo: false, resolveHost: async () => ['::ffff:10.0.0.1'], fetchImpl: spy })('https://x.example.in/')).rejects.toThrow(/private network/);
    const ok = createGuardedFetch({ demo: false, resolveHost: async () => ['93.184.216.34'], fetchImpl: spy });
    await ok('https://llm.example.in/v1/chat/completions', { method: 'POST' });
    expect(sent).toEqual(['https://llm.example.in/v1/chat/completions']);
  });

  it('falls back to the server\'s LLM_* model, and has none when that is not set', () => {
    const withLlm = config({ llm: { baseUrl: 'https://llm.example.in/v1', apiKey: 'k', model: 'server-model' } });
    expect(promptedChat(withLlm, promptedAgent(), null, undefined, quiet)!.name).toBe('openai-compatible:server-model');
    expect(promptedChat(config(), promptedAgent(), null, undefined, quiet)).toBeNull();
  });
});
