/* Offline speech marks the lines it has no recording of, and their silence lasts about as long as the browser
   takes to say them. Uses the repository's recorded pack; no network. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import type { SpokenLine } from '../../core/kernel.js';
import { durationMs } from '../audio/index.js';
import { MemoryAudioCache } from '../cache/memory-cache.js';
import { createVoice } from '../voice.js';
import { browserSpeechMs, offlineLineText, RecordedPackVoice, withVoicedFlag, type VoicedLineAudio } from './index.js';

const REAL_PACK = fileURLToPath(new URL('../../../web-src/voice', import.meta.url));
const recorded = (): string => {
  const index = JSON.parse(readFileSync(join(REAL_PACK, 'index.json'), 'utf8')) as { langs: Record<string, { clips: Record<string, [string, number]> }> };
  return Object.keys(index.langs.en!.clips)[0]!;
};
const line = (text: string, key = 'llm'): SpokenLine => ({ key, lang: 'en', text, speak: text, personal: false });

const opened: RecordedPackVoice[] = [];
afterAll(() => { for (const v of opened) v.close(); });

describe('offline voice with the voiced mark', () => {
  it('says voiced for a recorded line and not voiced for a new one, whose silence lasts as long as the browser speaks it', async () => {
    const tts = new RecordedPackVoice({ packDir: REAL_PACK, silenceFor: browserSpeechMs });
    opened.push(tts);
    const voice = withVoicedFlag(createVoice({ tts, cache: new MemoryAudioCache(), prepare: offlineLineText }), tts);
    const have = await voice.lineAudio(line(recorded(), 'open1'), 'shared') as VoicedLineAudio;
    expect(have.voiced).toBe(true);
    const fresh = 'Your policy is active and ends on the thirtieth of November, so nothing is due today.';
    const missing = await voice.lineAudio(line(fresh), 'shared') as VoicedLineAudio;
    expect(missing.voiced).toBe(false);
    const ms = durationMs(missing.audio.length, missing.format);
    expect(Math.abs(ms - browserSpeechMs(fresh))).toBeLessThan(30);
    // the facade's own parts are still there
    expect(typeof voice.stats).toBe('function');
  });

  it('marks Hindi and Hinglish lines as not voiced (the pack has no recordings of them), so the browser speaks them', async () => {
    const tts = new RecordedPackVoice({ packDir: REAL_PACK, silenceFor: browserSpeechMs });
    opened.push(tts);
    const voice = withVoicedFlag(createVoice({ tts, cache: new MemoryAudioCache(), prepare: offlineLineText }), tts);
    const hg: SpokenLine = { key: 'switched', lang: 'hg', text: 'Haan ji, bilkul — Hindi mein baat karte hain.', speak: 'Haan ji, bilkul — Hindi mein baat karte hain.', personal: false };
    const hi: SpokenLine = { key: 'switched', lang: 'hi', text: 'जी, बिल्कुल — हिन्दी में बात करते हैं।', speak: 'जी, बिल्कुल — हिन्दी में बात करते हैं।', personal: false };
    expect((await voice.lineAudio(hg, 'shared') as VoicedLineAudio).voiced).toBe(false);
    expect((await voice.lineAudio(hi, 'shared') as VoicedLineAudio).voiced).toBe(false);
    // even a Hinglish line worded like a recorded English one is not taken from the English recordings
    expect((await voice.lineAudio({ ...line(recorded(), 'open1'), lang: 'hg' }, 'shared') as VoicedLineAudio).voiced).toBe(false);
  });

  it('looks a Hinglish line up, keys its audio and sizes its silence by the Devanagari spoken form, not the Roman caption', async () => {
    const tts = new RecordedPackVoice({ packDir: REAL_PACK, silenceFor: browserSpeechMs });
    opened.push(tts);
    const asked: string[] = [];
    const spy: typeof tts = Object.assign(Object.create(tts), { synthesize: (req: Parameters<typeof tts.synthesize>[0]) => { asked.push(req.text); return tts.synthesize(req); } });
    const facade = createVoice({ tts: spy, cache: new MemoryAudioCache(), prepare: offlineLineText });
    const voice = withVoicedFlag(facade, tts);
    const said: SpokenLine = { key: 'offer2Ask', lang: 'hg', text: 'Toh kya renew kar dein?', speak: 'तो क्या रिन्यू कर दें?', personal: false };
    const out = await voice.lineAudio(said, 'shared') as VoicedLineAudio;
    expect(out.voiced).toBe(false);
    expect(asked).toEqual(['तो क्या रिन्यू कर दें?']);
    expect(facade.textFor(said)).toBe('तो क्या रिन्यू कर दें?');
    // the same caption with another spoken form is other audio
    expect(facade.keyFor(said)).not.toBe(facade.keyFor({ ...said, speak: said.text }));
    expect(Math.abs(durationMs(out.audio.length, out.format) - browserSpeechMs('तो क्या रिन्यू कर दें?'))).toBeLessThan(30);
  });

  it('keeps the short silence when no length is asked for', async () => {
    const tts = new RecordedPackVoice({ packDir: REAL_PACK });
    opened.push(tts);
    const out = await tts.synthesize({ text: 'A line nobody recorded, said in a long sentence.', lang: 'en', format: { encoding: 'pcm16', sampleRate: 16000 } });
    expect(out.recorded).toBe(false);
    expect(durationMs(out.audio.length, out.format)).toBe(400);
  });

  it('estimates the browser\'s speaking time within bounds', () => {
    expect(browserSpeechMs('Hi.')).toBe(725);
    expect(browserSpeechMs('x'.repeat(1000))).toBe(20_000);
    expect(browserSpeechMs('')).toBe(600);
  });
});
