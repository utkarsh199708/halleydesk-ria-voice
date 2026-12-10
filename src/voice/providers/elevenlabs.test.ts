import { describe, expect, it } from 'vitest';
import { PHONE_AUDIO, NotConfiguredError } from '../contracts.js';
import { createVoice } from '../voice.js';
import { MemoryAudioCache } from '../cache/memory-cache.js';
import { parseVoiceCatalogue, UnauthorisedVoiceError, withdrawConsent, type CloneVendor, type VoiceCatalogue } from '../clone/consent.js';
import { speechText } from '../text/index.js';
import { ElevenLabsVoice, outputFormatName } from './elevenlabs.js';

const catalogue = (active = 'stock-1'): VoiceCatalogue => parseVoiceCatalogue({
  stock: [{ voiceId: 'stock-1', name: 'Premium stock', vendor: 'elevenlabs' }, { voiceId: 'stock-2', name: 'Other stock', vendor: 'elevenlabs' }],
  clones: [{
    voiceId: 'clone-1', ownerName: 'A. Sales Person', ownerRole: 'team_member', purpose: 'Speak renewal reminder calls',
    usedWhere: ['renewal calls'], rightToWithdrawStated: true, deletedIfWithdrawn: true, audioSource: 'recorded_for_this_purpose',
    signedNoteRef: 'records/consent/1.pdf', signedAt: '2026-12-01T11:00:00+05:30', status: 'active',
  }],
  fallback: 'stock-1', active,
});

interface Call { url: string; body: Record<string, unknown>; headers: Record<string, string> }
function streamingFetch(chunks: Buffer[], calls: Call[] = [], opts: { status?: number; onPull?: (i: number) => void } = {}) {
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)), headers: init.headers as Record<string, string> });
    if (opts.status && opts.status !== 200) return new Response(JSON.stringify({ detail: { message: 'bad things' } }), { status: opts.status });
    let i = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(ctl) {
        opts.onPull?.(i);
        if (init.signal?.aborted) { ctl.close(); return; }
        if (i < chunks.length) ctl.enqueue(chunks[i++]); else ctl.close();
      },
    });
    return new Response(body, { status: 200 });
  }) as unknown as typeof fetch;
  return fetchFn;
}
const pcm = { encoding: 'pcm16' as const, sampleRate: 16000 as const };
const make = (fetchFn: typeof fetch, extra: Partial<ConstructorParameters<typeof ElevenLabsVoice>[0]> = {}) =>
  new ElevenLabsVoice({ apiKey: 'k', catalogue: () => catalogue(), fetch: fetchFn, ...extra });

describe('ElevenLabs streaming voice (RR-274)', () => {
  it('asks for streaming audio in the line format with the tuned settings', async () => {
    const calls: Call[] = [];
    const v = make(streamingFetch([Buffer.alloc(8, 1)], calls), { settings: { stability: 0.3, speed: 0.95 } });
    await v.synthesize({ text: 'Hello?', lang: 'en', format: PHONE_AUDIO, pace: 1.0 });
    expect(calls[0].url).toBe('https://api.elevenlabs.io/v1/text-to-speech/stock-1/stream?output_format=ulaw_8000');
    expect(calls[0].headers['xi-api-key']).toBe('k');
    expect(calls[0].body).toMatchObject({ text: 'Hello?', model_id: 'eleven_flash_v2_5', voice_settings: { stability: 0.3, speed: 0.95 } });
    expect(outputFormatName(pcm)).toBe('pcm_16000');
  });
  it('yields audio in chunks as they arrive, re-aligning 16-bit samples so nothing is dropped or doubled', async () => {
    const whole = Buffer.from(Array.from({ length: 21 }, (_, i) => i));
    const v = make(streamingFetch([whole.subarray(0, 5), whole.subarray(5, 12), whole.subarray(12, 20), whole.subarray(20)]));
    const got: Buffer[] = [];
    for await (const c of v.stream({ text: 'x y', lang: 'en', format: pcm })) { got.push(c); expect(c.length % 2).toBe(0); }
    expect(got.length).toBeGreaterThan(1);
    // the final odd byte is half a sample and is withheld; every whole sample is in order
    expect(Buffer.concat(got)).toEqual(whole.subarray(0, 20));
  });
  it('reports the time to the first audio byte', async () => {
    let t = 1000;
    const seen: number[] = [];
    const v = make(streamingFetch([Buffer.alloc(4, 1), Buffer.alloc(4, 1)], [], { onPull: (i) => { if (i === 0) t += 120; } }), { now: () => t, onFirstAudio: ms => seen.push(ms) });
    await v.synthesize({ text: 'hi', lang: 'en', format: pcm });
    expect(seen).toEqual([120]);
  });
  it('stops yielding and releases the connection when cancelled mid-stream', async () => {
    const ctl = new AbortController();
    let pulls = 0;
    const v = make(streamingFetch(Array.from({ length: 10 }, () => Buffer.alloc(4, 1)), [], { onPull: () => { pulls++; } }));
    const got: Buffer[] = [];
    for await (const c of v.stream({ text: 'long reply', lang: 'en', format: pcm }, ctl.signal)) {
      got.push(c);
      if (got.length === 2) ctl.abort();
    }
    expect(got).toHaveLength(2);
    expect(pulls).toBeLessThan(10);
  });
  it('yields nothing when cancelled before the request', async () => {
    const ctl = new AbortController();
    ctl.abort();
    const calls: Call[] = [];
    const v = make(streamingFetch([Buffer.alloc(4)], calls));
    const got: Buffer[] = [];
    for await (const c of v.stream({ text: 'x', lang: 'en', format: pcm }, ctl.signal)) got.push(c);
    expect(got).toEqual([]);
    expect(calls).toHaveLength(0);
  });
  it('keeps the question mark so the voice can raise its tone', () => {
    expect(speechText('Kya aap baat kar sakte hain?', 'hi')).toMatch(/\?$/);
    expect(speechText('Can you talk now?', 'en')).toMatch(/\?$/);
  });
  it('turns provider errors into messages without the spoken text', async () => {
    const v = make(streamingFetch([], [], { status: 401 }));
    await expect(v.synthesize({ text: 'secret words', lang: 'en', format: pcm })).rejects.toThrow(/key was refused/);
    await expect(v.synthesize({ text: 'secret words', lang: 'en', format: pcm })).rejects.not.toThrow(/secret words/);
  });
  it('needs an API key', async () => {
    const v = new ElevenLabsVoice({ catalogue: () => catalogue(), fetch: streamingFetch([]) });
    await expect(v.synthesize({ text: 'x', lang: 'en', format: pcm })).rejects.toThrow(NotConfiguredError);
  });
  it('plugs in behind createVoice and the cache', async () => {
    const calls: Call[] = [];
    const voice = createVoice({ tts: make(streamingFetch([Buffer.alloc(800, 5)], calls)), cache: new MemoryAudioCache(), format: pcm });
    const line = { key: 'k', lang: 'en', text: 'Hello.', speak: 'Hello.', personal: false } as never;
    expect((await voice.lineAudio(line, 'shared')).cached).toBe(false);
    expect((await voice.lineAudio(line, 'shared')).cached).toBe(true);
    expect(calls).toHaveLength(1);
  });
});

describe('ElevenLabs voice and consent', () => {
  it('refuses to start with a voice that has no consent record', () => {
    expect(() => new ElevenLabsVoice({ apiKey: 'k', catalogue: () => catalogue(), perLanguage: { en: 'celebrity-9' } })).toThrow(UnauthorisedVoiceError);
  });
  it('speaks with a consented clone and changes the cache key when the voice is switched in config', () => {
    const a = new ElevenLabsVoice({ apiKey: 'k', catalogue: () => catalogue('stock-1') });
    const b = new ElevenLabsVoice({ apiKey: 'k', catalogue: () => catalogue('clone-1') });
    expect(a.voiceId('en')).not.toBe(b.voiceId('en'));
    expect(b.vendorVoice('en')).toBe('clone-1');
  });
  it('falls back to the stock voice the moment consent is withdrawn, without a restart', async () => {
    let cat = catalogue('clone-1');
    const calls: Call[] = [];
    const v = new ElevenLabsVoice({ apiKey: 'k', catalogue: () => cat, fetch: streamingFetch([Buffer.alloc(4, 1)], calls) });
    await v.synthesize({ text: 'one', lang: 'en', format: pcm });
    const vendor: CloneVendor = { name: 'f', createInstantClone: async () => ({ voiceId: 'x' }), deleteVoice: async () => undefined };
    cat = (await withdrawConsent(vendor, cat, 'clone-1', '2026-12-10T10:00:00+05:30')).catalogue;
    await v.synthesize({ text: 'two', lang: 'en', format: pcm });
    expect(calls.map(c => c.url.includes('/clone-1/'))).toEqual([true, false]);
  });
  it('refuses a per-language clone that was withdrawn instead of using it', async () => {
    let cat = catalogue();
    const v = new ElevenLabsVoice({ apiKey: 'k', catalogue: () => cat, perLanguage: { hi: 'clone-1' }, fetch: streamingFetch([Buffer.alloc(4)]) });
    cat = { ...cat, clones: cat.clones.map(c => ({ ...c, status: 'withdrawn' as const, withdrawnAt: '2026-12-10T10:00:00+05:30' })) };
    expect(v.vendorVoice('hi')).toBe('stock-1');
  });
});
