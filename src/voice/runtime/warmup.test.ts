import { describe, expect, it } from 'vitest';
import type { ChatModel, SpeechToText, TextToSpeech } from '../contracts.js';
import { PHONE_AUDIO } from '../contracts.js';
import { MemoryAudioCache } from '../cache/index.js';
import { loopbackRig } from '../sim/harness.js';
import { FakeVoice } from '../sim/fakes.js';
import { createVoice } from '../voice.js';
import { VirtualClock } from './clock.js';
import { runWarmup, warmupTargets } from './warmup.js';

const stt: SpeechToText = { name: 'stt-a', transcribe: async () => ({ text: '', english: '', audioSec: 0.5, ms: 3 }) };
const tts: TextToSpeech = { name: 'tts-a', supports: () => true, voiceId: () => 'v', synthesize: async () => ({ audio: Buffer.from([1]), format: PHONE_AUDIO, chars: 6, ms: 3 }) };
const model: ChatModel = { name: 'llm-a', complete: async () => ({ text: 'OK', ms: 2 }) };

describe('warm-up (RR-324)', () => {
  it('passes when every service answers, and says it is not part of any session', async () => {
    const r = await runWarmup(warmupTargets({ stt, tts, model }), { clock: new VirtualClock() });
    expect(r.ok).toBe(true);
    expect(r.services.map((s) => s.name)).toEqual(['speech to text (stt-a)', 'voice (tts-a)', 'language model (llm-a)']);
    expect(r.excludedFromSession).toBe(true);
  });

  it('names each failing service, including one that never answers or is not configured', async () => {
    const clock = new VirtualClock();
    const hung: ChatModel = { name: 'llm-hung', complete: () => new Promise(() => undefined) };
    const broken: TextToSpeech = { ...tts, name: 'tts-b', synthesize: async () => { throw new Error('401 for +919876543210'); } };
    const p = runWarmup(warmupTargets({ stt: null, tts: broken, model: hung }), { clock, timeoutMs: 5_000 });
    await clock.run(() => clock.pending() === 0 || false, 60_000).catch(() => undefined);
    const r = await p;
    expect(r.ok).toBe(false);
    expect(r.failing).toEqual(['speech to text', 'voice (tts-b)', 'language model (llm-hung)']);
    const voiceErr = r.services.find((s) => s.name === 'voice (tts-b)')!.error!;
    expect(voiceErr).not.toContain('9876543210');
    expect(r.summary).toContain('speech to text, voice (tts-b), language model (llm-hung)');
  });

  it('primes the audio cache, so the first real call pays for no synthesis of its opening lines', async () => {
    const cache = new MemoryAudioCache();
    const voice = createVoice({ tts, cache });
    const lines = [{ key: 'open1', lang: 'en', text: 'Good morning, this is Ria.', speak: 'Good morning, this is Ria.', personal: false }];
    const r = await runWarmup(warmupTargets({ voice, lines }), { clock: new VirtualClock() });
    expect(r.services.find((s) => s.name.startsWith('opening'))?.ok).toBe(true);
    expect(voice.stats().syntheses).toBe(1);
    const first = await voice.lineAudio(lines[0]!, 'shared');
    expect(first.cached).toBe(true);
    expect(voice.stats().syntheses).toBe(1);
  });

  it('makes no call: a warm-up leaves no report and no usage on a runtime', async () => {
    const rig = loopbackRig({ script: { steps: [{ say: 800 }] } });
    await runWarmup(warmupTargets({ stt, tts, model, voice: new FakeVoice(), lines: [] }), { clock: new VirtualClock() });
    expect(rig.reports).toHaveLength(0);
    expect(rig.runtime.active()).toBe(0);
  });
});
