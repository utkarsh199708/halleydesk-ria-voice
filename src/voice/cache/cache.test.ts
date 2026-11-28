import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { SpokenLine } from '../../core/kernel.js';
import { PHONE_AUDIO } from '../contracts.js';
import type { Synthesized, SynthRequest, TextToSpeech } from '../contracts.js';
import { createVoice } from '../voice.js';
import { audioKey, FileAudioCache, MemoryAudioCache, validScope } from './index.js';

const dirs: string[] = [];
async function tempDir(): Promise<string> {
  const d = await mkdtemp(join(tmpdir(), 'ria-cache-'));
  dirs.push(d);
  return d;
}
afterEach(async () => { for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true }); });

class FakeVoice implements TextToSpeech {
  readonly name = 'fake';
  requests: SynthRequest[] = [];
  pace = 1;
  fail = false;
  delayMs = 0;
  supports(lang: string) { return lang === 'en' || lang === 'ta'; }
  voiceId(lang: string) { return 'fake|' + lang + '|pace=' + this.pace; }
  async synthesize(req: SynthRequest): Promise<Synthesized> {
    this.requests.push(req);
    if (this.delayMs) await new Promise(r => setTimeout(r, this.delayMs));
    if (this.fail) throw new Error('provider down');
    return { audio: Buffer.alloc(80 * [...req.text].length, 0x7f), format: req.format, chars: [...req.text].length, ms: 1 };
  }
}

const fixed: SpokenLine = { key: 'open1', lang: 'en', text: 'Hello, this is Ria.', speak: 'Hello, this is Ria.', personal: false };
const personal: SpokenLine = { key: 'quote', lang: 'en', text: 'Your premium is ₹16,600.', speak: 'Your premium is ₹16,600.', personal: true };

describe('cache keys', () => {
  it('change with voice, language, format and text, and nothing else', () => {
    const k = audioKey('v1', 'en', PHONE_AUDIO, 'Hello');
    expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(audioKey('v1', 'en', PHONE_AUDIO, 'Hello')).toBe(k);
    expect(audioKey('v2', 'en', PHONE_AUDIO, 'Hello')).not.toBe(k);
    expect(audioKey('v1', 'ta', PHONE_AUDIO, 'Hello')).not.toBe(k);
    expect(audioKey('v1', 'en', { encoding: 'pcm16', sampleRate: 8000 }, 'Hello')).not.toBe(k);
    expect(audioKey('v1', 'en', PHONE_AUDIO, 'Hello.')).not.toBe(k);
    expect(audioKey('ab', 'c', PHONE_AUDIO, 'x')).not.toBe(audioKey('a', 'bc', PHONE_AUDIO, 'x'));
  });
  it('accept only shared and policy scopes', () => {
    expect(validScope('shared')).toBe(true);
    expect(validScope('policy:HD-MOT-2026-00102')).toBe(true);
    expect(validScope('policy:')).toBe(false);
    expect(validScope('policy:../../etc')).toBe(false);
    expect(validScope('everyone')).toBe(false);
  });
});

describe('FileAudioCache', () => {
  it('stores and returns audio under a file name made from the key hash only', async () => {
    const dir = await tempDir();
    const c = new FileAudioCache(dir);
    const key = 'policy:HD-MOT-2026-00102 Your premium';
    await c.put(key, Buffer.from([1, 2, 3]), { scope: 'policy:HD-MOT-2026-00102', lang: 'en', chars: 20 });
    expect(await c.get(key)).toEqual(Buffer.from([1, 2, 3]));
    expect(await c.get('other')).toBeUndefined();
    const files = await readdir(dir);
    expect(files.sort()).toEqual([expect.stringMatching(/^[0-9a-f]{64}\.audio$/), 'index.json'].sort());
    expect(files.join(' ')).not.toContain('HD-MOT');
    expect(files.some(f => f.endsWith('.tmp'))).toBe(false);
  });

  it('removes one scope and keeps the rest, across a restart', async () => {
    const dir = await tempDir();
    const c = new FileAudioCache(dir);
    await c.put('a', Buffer.from('a'), { scope: 'shared', lang: 'en', chars: 1 });
    await c.put('b', Buffer.from('b'), { scope: 'policy:P1', lang: 'en', chars: 1 });
    await c.put('c', Buffer.from('c'), { scope: 'policy:P1', lang: 'ta', chars: 1 });
    await c.put('d', Buffer.from('d'), { scope: 'policy:P2', lang: 'en', chars: 1 });
    const again = new FileAudioCache(dir);
    expect(await again.removeScope('policy:P1')).toBe(2);
    expect(await again.get('b')).toBeUndefined();
    expect(await again.get('c')).toBeUndefined();
    expect(await again.get('a')).toEqual(Buffer.from('a'));
    expect(await again.get('d')).toEqual(Buffer.from('d'));
    expect(await again.removeScope('policy:P1')).toBe(0);
    expect(await again.stats()).toMatchObject({ clips: 2, shared: 1, personal: 1 });
  });

  it('keeps the index consistent under concurrent writes', async () => {
    const dir = await tempDir();
    const c = new FileAudioCache(dir);
    await Promise.all(Array.from({ length: 20 }, (_, i) => c.put('k' + i, Buffer.from([i]), { scope: i % 2 ? 'shared' : 'policy:P9', lang: 'en', chars: 1 })));
    const idx = JSON.parse(await readFile(join(dir, 'index.json'), 'utf8'));
    expect(Object.keys(idx.entries)).toHaveLength(20);
    expect(await new FileAudioCache(dir).removeScope('policy:P9')).toBe(10);
  });

  it('starts empty when the index is damaged', async () => {
    const dir = await tempDir();
    await writeFile(join(dir, 'index.json'), '{not json');
    const c = new FileAudioCache(dir);
    await c.put('x', Buffer.from('x'), { scope: 'shared', lang: 'en', chars: 1 });
    expect(await c.get('x')).toEqual(Buffer.from('x'));
  });

  it('refuses a scope that is not shared or a policy', async () => {
    const c = new FileAudioCache(await tempDir());
    await expect(c.put('x', Buffer.from('x'), { scope: 'all', lang: 'en', chars: 1 })).rejects.toThrow(/scope/);
    await expect(new MemoryAudioCache().put('x', Buffer.from('x'), { scope: 'all', lang: 'en', chars: 1 })).rejects.toThrow(/scope/);
  });
});

describe('Voice facade', () => {
  it('synthesizes once and serves from the cache afterwards, counting both', async () => {
    const tts = new FakeVoice();
    const cache = new MemoryAudioCache();
    const v = createVoice({ tts, cache });
    const first = await v.lineAudio(fixed, 'shared');
    const second = await v.lineAudio(fixed, 'shared');
    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
    expect(second.audio.equals(first.audio)).toBe(true);
    expect(tts.requests).toHaveLength(1);
    expect(tts.requests[0].format).toEqual(PHONE_AUDIO);
    const n = [...'Hello, this is Ria.'].length;
    expect(v.stats()).toMatchObject({ synthesizedChars: n, cachedChars: n, syntheses: 1, cacheHits: 1 });
  });

  it('sends the prepared speech text, not the markup, and keys on it', async () => {
    const tts = new FakeVoice();
    const v = createVoice({ tts, cache: new MemoryAudioCache() });
    const line: SpokenLine = { key: 'reg', lang: 'en', text: 'ending 2291', speak: 'ending [[d:2291]] for [Priya](/p/)', personal: true };
    await v.lineAudio(line, 'policy:P1');
    expect(tts.requests[0].text).toBe('ending two two nine one for Priya');
    expect(v.textFor(line)).toBe('ending two two nine one for Priya');
    expect(v.keyFor(line)).toBe(audioKey('fake|en|pace=1', 'en', PHONE_AUDIO, 'ending two two nine one for Priya'));
  });

  it('makes one request when the same line is asked for twice at once', async () => {
    const tts = new FakeVoice();
    tts.delayMs = 20;
    const v = createVoice({ tts, cache: new MemoryAudioCache() });
    const [a, b, c] = await Promise.all([v.lineAudio(personal, 'policy:P1'), v.lineAudio(personal, 'policy:P1'), v.lineAudio(personal, 'policy:P1')]);
    expect(tts.requests).toHaveLength(1);
    expect([a.cached, b.cached, c.cached].filter(x => !x)).toHaveLength(1);
    expect(v.stats().syntheses).toBe(1);
  });

  it('never stores a personal line as shared audio', async () => {
    const tts = new FakeVoice();
    const v = createVoice({ tts, cache: new MemoryAudioCache() });
    await expect(v.lineAudio(personal, 'shared')).rejects.toThrow(/customer details/);
    expect(tts.requests).toHaveLength(0);
  });

  it('stores fixed lines once for everyone even when asked under a policy', async () => {
    const tts = new FakeVoice();
    const cache = new MemoryAudioCache();
    const v = createVoice({ tts, cache });
    await v.lineAudio(fixed, 'policy:P1');
    await v.lineAudio(fixed, 'policy:P2');
    expect(tts.requests).toHaveLength(1);
    expect(cache.scopeOf(v.keyFor(fixed))).toBe('shared');
  });

  it('deletes a policy\'s personal audio and synthesizes it again if needed', async () => {
    const tts = new FakeVoice();
    const cache = new MemoryAudioCache();
    const v = createVoice({ tts, cache });
    await v.lineAudio(personal, 'policy:P1');
    await v.lineAudio(fixed, 'shared');
    expect(await cache.removeScope('policy:P1')).toBe(1);
    expect((await v.lineAudio(fixed, 'shared')).cached).toBe(true);
    expect((await v.lineAudio(personal, 'policy:P1')).cached).toBe(false);
    expect(tts.requests).toHaveLength(3);
  });

  it('changes the key when the voice settings change', async () => {
    const tts = new FakeVoice();
    const v = createVoice({ tts, cache: new MemoryAudioCache() });
    await v.lineAudio(fixed, 'shared');
    tts.pace = 1.1;
    expect((await v.lineAudio(fixed, 'shared')).cached).toBe(false);
  });

  it('prewarms in the background, swallowing errors that then surface on the real request', async () => {
    const tts = new FakeVoice();
    tts.fail = true;
    const v = createVoice({ tts, cache: new MemoryAudioCache() });
    v.prewarm([personal], 'policy:P1');
    await new Promise(r => setTimeout(r, 10));
    expect(tts.requests).toHaveLength(1);
    await expect(v.lineAudio(personal, 'policy:P1')).rejects.toThrow(/provider down/);
    tts.fail = false;
    v.prewarm([personal, fixed], 'policy:P1');
    await new Promise(r => setTimeout(r, 10));
    expect((await v.lineAudio(personal, 'policy:P1')).cached).toBe(true);
    expect((await v.lineAudio(fixed, 'shared')).cached).toBe(true);
  });

  it('keeps going with the audio when the cache cannot be written or read', async () => {
    const tts = new FakeVoice();
    const broken = { get: async () => { throw new Error('disk'); }, put: async () => { throw new Error('disk full'); }, removeScope: async () => 0 };
    const warnings: string[] = [];
    const v = createVoice({ tts, cache: broken, logger: { warn: (_o, m) => warnings.push(m) } });
    const a = await v.lineAudio(fixed, 'shared');
    expect(a.audio.length).toBeGreaterThan(0);
    expect(warnings).toEqual(['audio cache read failed', 'audio cache write failed']);
  });

  it('refuses a language the voice does not speak and a bad scope', async () => {
    const v = createVoice({ tts: new FakeVoice(), cache: new MemoryAudioCache() });
    await expect(v.lineAudio({ ...fixed, lang: 'hi' }, 'shared')).rejects.toThrow(/does not speak hi/);
    await expect(v.lineAudio(personal, 'customer')).rejects.toThrow(/scope/);
    expect(v.supports('ta')).toBe(true);
  });

  it('uses the file cache across process restarts', async () => {
    const dir = await tempDir();
    const tts = new FakeVoice();
    await createVoice({ tts, cache: new FileAudioCache(dir) }).lineAudio(fixed, 'shared');
    const second = await createVoice({ tts, cache: new FileAudioCache(dir) }).lineAudio(fixed, 'shared');
    expect(second.cached).toBe(true);
    expect(tts.requests).toHaveLength(1);
  });
});
