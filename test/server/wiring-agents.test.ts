/* The server builds each agent's own voice, speech to text and language model. Nothing here reaches a network. */
import { describe, expect, it } from 'vitest';
import type { AppConfig } from '../../src/server/contracts.js';
import { promptedChat, sarvamPerAgent } from '../../src/server/wiring/voice.js';
import { NotConfiguredError, type SpeechToText, type Voice } from '../../src/voice/contracts.js';
import { OpenAiToolChat, SarvamSpeechToText } from '../../src/voice/providers/index.js';
import { llmConnection, promptedAgent } from '../../src/voice/prompted/testkit.js';
import { testConfig } from './helpers.js';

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
});

describe('a prompted agent\'s language model', () => {
  it('uses the agent\'s connection of kind llm, its key opened with the server\'s key', () => {
    const opened: string[] = [];
    const chat = promptedChat(config(), promptedAgent(), llmConnection('cn-5'), (s) => { opened.push(s); return 'sk-open'; }, quiet);
    expect(chat).toBeInstanceOf(OpenAiToolChat);
    expect(opened).toEqual(['sealed:sk-test']);
    // the agent names its model; the connection's own model is used when it does not
    expect(chat!.name).toBe('Our model:test-model');
    const own = promptedChat(config(), promptedAgent({ voice: { llm: { connectionId: 'cn-5', model: '' } } as never }), llmConnection('cn-5'), () => 'k', quiet);
    expect(own!.name).toBe('Our model:conn-model');
  });

  it('cannot open a sealed key without the server\'s opener', () => {
    expect(() => promptedChat(config(), promptedAgent(), llmConnection('cn-5'), undefined, quiet)).toThrow(NotConfiguredError);
  });

  it('falls back to the server\'s LLM_* model, and has none when that is not set', () => {
    const withLlm = config({ llm: { baseUrl: 'https://llm.example.in/v1', apiKey: 'k', model: 'server-model' } });
    expect(promptedChat(withLlm, promptedAgent(), null, undefined, quiet)!.name).toBe('openai-compatible:server-model');
    expect(promptedChat(config(), promptedAgent(), null, undefined, quiet)).toBeNull();
  });
});
