import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import type { AudioFormat } from '../contracts.js';
import { durationMs, rms } from '../audio/index.js';
import { speechText } from '../text/index.js';
import { ClipMemory } from './decode.js';
import { createOfflineSpeech, type MissingLine, RecordedPackVoice } from './index.js';
import type { HeardTextBus } from '../livekit/contracts.js';

const REAL_PACK = fileURLToPath(new URL('../../../web-src/voice', import.meta.url));
const LIVEKIT: AudioFormat = { encoding: 'pcm16', sampleRate: 16000 };
const PHONE: AudioFormat = { encoding: 'mulaw', sampleRate: 8000 };

/** the shortest English recording in the repository's pack */
function shortestClip(): { text: string; file: string; ms: number } {
  const index = JSON.parse(readFileSync(join(REAL_PACK, 'index.json'), 'utf8')) as { langs: Record<string, { clips: Record<string, [string, number]> }> };
  const [text, [file, ms]] = Object.entries(index.langs.en!.clips).sort((a, b) => a[1][1] - b[1][1])[0]!;
  return { text, file, ms };
}

const voices: RecordedPackVoice[] = [];
function voice(packDir = REAL_PACK, onMissing?: (m: MissingLine) => void): RecordedPackVoice {
  const v = new RecordedPackVoice({ packDir, ...(onMissing ? { onMissing } : {}) });
  voices.push(v);
  return v;
}
afterAll(() => { for (const v of voices) v.close(); });

describe('RecordedPackVoice with the repository pack', () => {
  const clip = shortestClip();

  it('decodes a recording to 16 kHz PCM for LiveKit, as long as the pack says', async () => {
    const v = voice();
    const out = await v.synthesize({ text: clip.text, lang: 'en', format: LIVEKIT });
    expect(out.recorded).toBe(true);
    expect(out.format).toEqual(LIVEKIT);
    expect(out.audio.length % 2).toBe(0);
    const ms = durationMs(out.audio.length, LIVEKIT);
    expect(Math.abs(ms - clip.ms)).toBeLessThanOrEqual(clip.ms * 0.1);
    expect(rms(out.audio, LIVEKIT)).toBeGreaterThan(0.005);
    expect(out.chars).toBe([...clip.text].length);
    expect(out.ms).toBeGreaterThanOrEqual(0);
  });

  it('decodes to 8 kHz mu-law for a phone line too', async () => {
    const v = voice();
    const out = await v.synthesize({ text: clip.text, lang: 'en', format: PHONE });
    expect(out.recorded).toBe(true);
    const ms = durationMs(out.audio.length, PHONE);
    expect(Math.abs(ms - clip.ms)).toBeLessThanOrEqual(clip.ms * 0.1);
    expect(rms(out.audio, PHONE)).toBeGreaterThan(0.005);
  });

  it('keeps decoded audio in memory: the second request for a line is the same audio', async () => {
    const v = voice();
    const a = await v.synthesize({ text: clip.text, lang: 'en', format: LIVEKIT });
    const [b, c] = await Promise.all([
      v.synthesize({ text: clip.text, lang: 'en', format: LIVEKIT }),
      v.synthesize({ text: '  ' + clip.text + ' ', lang: 'en', format: LIVEKIT }),
    ]);
    expect(b.audio).toBe(a.audio);
    expect(c.audio).toBe(a.audio);
    // two requests at once for a clip not yet decoded share one decode
    const fresh = voice();
    const [x, y] = await Promise.all([
      fresh.synthesize({ text: clip.text, lang: 'en', format: PHONE }),
      fresh.synthesize({ text: clip.text, lang: 'en', format: PHONE }),
    ]);
    expect(y.audio).toBe(x.audio);
  });

  it('plays a line handed over as spoken text (numbers spelled out)', async () => {
    const v = voice();
    const index = JSON.parse(readFileSync(join(REAL_PACK, 'index.json'), 'utf8')) as { langs: Record<string, { clips: Record<string, [string, number]> }> };
    const withAmount = Object.keys(index.langs.en!.clips).find((t) => /₹\d/.test(t))!;
    const out = await v.synthesize({ text: speechText(withAmount, 'en'), lang: 'en', format: LIVEKIT });
    expect(out.recorded).toBe(true);
  });

  it('names its voice by language, speaker and pack version', () => {
    const v = voice();
    expect(v.supports('en')).toBe(true);
    expect(v.supports('ta')).toBe(true);
    // a language without recordings is still spoken: as silence, and the browser says the words
    expect(v.supports('hi')).toBe(true);
    expect(v.supports('hg')).toBe(true);
    expect(v.voiceId('en')).toMatch(/^offline-pack:en:ishita:[0-9a-f]{10}$/);
    expect(v.voiceId('hg')).toMatch(/^offline-pack:hg:none:[0-9a-f]{10}$/);
    expect(() => v.voiceId('not a language')).toThrow(RangeError);
  });

  it('plays a short silence for a line the pack does not have, and says so', async () => {
    const seen: MissingLine[] = [];
    const v = voice(REAL_PACK, (m) => seen.push(m));
    const text = 'Your renewal premium is ₹99,999, Mr Nobody.';
    const out = await v.synthesize({ text, lang: 'en', format: LIVEKIT });
    expect(out.recorded).toBe(false);
    expect(out.chars).toBe(0);
    expect(durationMs(out.audio.length, LIVEKIT)).toBe(400);
    expect(rms(out.audio, LIVEKIT)).toBe(0);
    expect(seen).toEqual([{ lang: 'en', text, reason: 'not_in_pack' }]);
    expect(v.missingLines()).toEqual(seen);
    expect(v.misses).toBe(1);
    const phone = await v.synthesize({ text, lang: 'en', format: PHONE });
    expect(phone.audio.length).toBe(3200);
    expect(phone.audio.every((b) => b === 0xff)).toBe(true);
  });

  it('plays silence for a language the pack does not have instead of throwing', async () => {
    const v = voice();
    const out = await v.synthesize({ text: 'नमस्ते', lang: 'hi', format: LIVEKIT });
    expect(out.recorded).toBe(false);
    expect(v.missingLines()[0]?.reason).toBe('language_not_in_pack');
  });
});

describe('RecordedPackVoice with a broken pack', () => {
  it('is not available when the pack is missing, and never throws', async () => {
    const v = voice(join(tmpdir(), 'no-such-pack-' + process.pid));
    expect(v.available).toBe(false);
    expect(v.unavailableReason).toMatch(/no voice pack/);
    expect(v.supports('en')).toBe(false);
    const out = await v.synthesize({ text: 'Hello', lang: 'en', format: LIVEKIT });
    expect(out.recorded).toBe(false);
  });

  it('plays silence when a recording cannot be read or decoded', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ria-pack-'));
    mkdirSync(join(dir, 'en'));
    writeFileSync(join(dir, 'en', '0123456789abcdef.ogg'), Buffer.from('this is not an ogg file'));
    writeFileSync(join(dir, 'index.json'), JSON.stringify({ v: 1, langs: { en: { voice: 'v', clips: { Broken: ['0123456789abcdef.ogg', 900], Gone: ['fedcba9876543210.ogg', 900] } } } }));
    const v = voice(dir);
    const broken = await v.synthesize({ text: 'Broken', lang: 'en', format: LIVEKIT });
    const gone = await v.synthesize({ text: 'Gone', lang: 'en', format: LIVEKIT });
    expect([broken.recorded, gone.recorded]).toEqual([false, false]);
    expect(v.missingLines().map((m) => m.reason)).toEqual(['unreadable_recording', 'unreadable_recording']);
  });

  it('changes its voice id when the pack changes, so old cached audio is not reused', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ria-pack-'));
    mkdirSync(join(dir, 'en'));
    const c = shortestClip();
    copyFileSync(join(REAL_PACK, 'en', c.file), join(dir, 'en', c.file));
    writeFileSync(join(dir, 'index.json'), JSON.stringify({ v: 1, langs: { en: { voice: 'ishita', clips: { [c.text]: [c.file, c.ms] } } } }));
    const before = voice(dir).voiceId('en');
    writeFileSync(join(dir, 'index.json'), JSON.stringify({ v: 1, langs: { en: { voice: 'ishita', clips: { [c.text]: [c.file, c.ms + 1] } } } }));
    expect(voice(dir).voiceId('en')).not.toBe(before);
  });
});

describe('ClipMemory', () => {
  it('drops the least recently used clip when full', () => {
    const m = new ClipMemory(10);
    m.set('a', Buffer.alloc(4));
    m.set('b', Buffer.alloc(4));
    m.get('a');
    m.set('c', Buffer.alloc(4));
    expect(m.get('b')).toBeUndefined();
    expect(m.get('a')).toBeDefined();
    expect(m.usedBytes).toBe(8);
    m.set('huge', Buffer.alloc(11));
    expect(m.get('huge')).toBeUndefined();
  });
});

describe('createOfflineSpeech', () => {
  it('gives speech to text from the browser and the recorded voice', () => {
    const bus: HeardTextBus = { publish: () => undefined, next: async () => null, clear: () => undefined };
    const s = createOfflineSpeech({ packDir: REAL_PACK, heard: bus });
    expect(s.stt.name).toBe('offline-browser');
    expect(s.tts.name).toBe('offline-pack');
    expect(s.tts.supports('en')).toBe(true);
    (s.tts as RecordedPackVoice).close();
  });
});
