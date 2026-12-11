import { describe, expect, it } from 'vitest';
import type { ChatModel, Heard, SpeechToText, Synthesized, TextToSpeech } from '../contracts.js';
import { PHONE_AUDIO } from '../contracts.js';
import { createNlu } from '../nlu/index.js';
import { createVoice } from '../voice.js';
import { MemoryAudioCache } from '../cache/index.js';
import { VirtualClock } from './clock.js';
import { failoverChat, failoverTts, guardChat, guardStt, guardTts, ServiceTimeout, SERVICE_LIMITS_MS, type ResilienceEvent } from './resilience.js';

/** a service whose nth call (1-based) waits `delays[n-1]` ms of virtual time, or fails */
function slow<T>(clock: VirtualClock, value: T, delays: Array<number | 'fail'>) {
  let n = 0;
  const calls: number[] = [];
  const fn = (): Promise<T> => {
    const d = delays[n] ?? 0; n++; calls.push(n);
    if (d === 'fail') return Promise.reject(new Error('service down'));
    return new Promise((r) => { clock.setTimeout(() => r(value), d); });
  };
  return { fn, calls };
}

const heard: Heard = { text: 'yes', english: 'yes', audioSec: 1, ms: 5 };
const synth: Synthesized = { audio: Buffer.from([1, 2, 3]), format: PHONE_AUDIO, chars: 3, ms: 5 };

function hooks(clock: VirtualClock) {
  const events: ResilienceEvent[] = [];
  const fillers: string[] = [];
  return { clock, onEvent: (e: ResilienceEvent) => events.push(e), onFiller: (s: string) => fillers.push(s), events, fillers };
}

describe('timeouts with one retry (RR-325)', () => {
  const cases = [
    { name: 'speech to text', limit: SERVICE_LIMITS_MS.stt, wrap: (c: VirtualClock, h: ReturnType<typeof hooks>, d: Array<number | 'fail'>) => {
      const s = slow(c, heard, d);
      const stt: SpeechToText = { name: 's', transcribe: s.fn };
      return { call: () => guardStt(stt, h).transcribe(Buffer.alloc(1), PHONE_AUDIO, {}), calls: s.calls };
    } },
    { name: 'language model', limit: SERVICE_LIMITS_MS.llm, wrap: (c: VirtualClock, h: ReturnType<typeof hooks>, d: Array<number | 'fail'>) => {
      const s = slow(c, { text: 'renew', ms: 1 }, d);
      const m: ChatModel = { name: 'm', complete: s.fn };
      return { call: () => guardChat(m, h).complete({ system: '', user: '', maxTokens: 5 }), calls: s.calls };
    } },
    { name: 'voice', limit: SERVICE_LIMITS_MS.tts, wrap: (c: VirtualClock, h: ReturnType<typeof hooks>, d: Array<number | 'fail'>) => {
      const s = slow(c, synth, d);
      const t: TextToSpeech = { name: 't', supports: () => true, voiceId: () => 'v', synthesize: s.fn };
      return { call: () => guardTts(t, h).synthesize({ text: 'x', lang: 'en', format: PHONE_AUDIO }), calls: s.calls };
    } },
  ];

  for (const c of cases) {
    describe(c.name, () => {
      it('is fast enough: one call, no filler', async () => {
        const clock = new VirtualClock(); const h = hooks(clock);
        const x = c.wrap(clock, h, [c.limit - 100]);
        const p = x.call(); await clock.run(() => false, 10_000); await p;
        expect(x.calls).toHaveLength(1); expect(h.fillers).toEqual([]);
      });
      it('past its limit: the filler plays and exactly one retry happens', async () => {
        const clock = new VirtualClock(); const h = hooks(clock);
        const x = c.wrap(clock, h, [c.limit + 5_000, 50]);
        const p = x.call(); await clock.run(() => false, 20_000);
        await expect(p).resolves.toBeTruthy();
        expect(x.calls).toHaveLength(2);
        expect(h.fillers).toEqual([c.name]);
        expect(h.events.map((e) => e.type)).toEqual(['timeout', 'retry']);
      });
      it('the retry fails too: a ServiceTimeout, after two tries and no more, so the call is never stuck', async () => {
        const clock = new VirtualClock(); const h = hooks(clock);
        const x = c.wrap(clock, h, [60_000, 60_000, 60_000]);
        let settled = false;
        const p = x.call().then(() => 'ok', (e) => e).finally(() => { settled = true; });
        await clock.run(() => settled, 20_000);
        const e = await p;
        expect(e).toBeInstanceOf(ServiceTimeout);
        expect(x.calls).toHaveLength(2);
        expect(h.fillers).toHaveLength(1);
        expect(h.events.at(-1)?.type).toBe('gave_up');
        // the whole wait is two limits, not the vendor's own timeout
        expect(clock.now() - Date.UTC(2026, 10, 23, 5, 0, 0)).toBeLessThanOrEqual(2 * c.limit + 1);
      });
      it('a late answer from the first try is not used a second time', async () => {
        const clock = new VirtualClock(); const h = hooks(clock);
        const results: string[] = [];
        let n = 0;
        const stt: SpeechToText = { name: 's', transcribe: () => { n++; const mine = n; return new Promise((r) => clock.setTimeout(() => r({ ...heard, text: 'try' + mine }), mine === 1 ? 2_500 : 100)); } };
        const g = guardStt(stt, h, { sttMs: 2_000 });
        const p = g.transcribe(Buffer.alloc(1), PHONE_AUDIO, {}).then((x) => results.push(x.text));
        await clock.run(() => false, 20_000); await p;
        expect(results).toEqual(['try2']);
      });
    });
  }
});

describe('backup model (RR-326)', () => {
  const options = [{ id: 'renew', label: 'Renew', hint: 'renew', examples: ['renew'] }, { id: 'later', label: 'Later', hint: 'later', examples: ['later'] }];
  /* wording that the rules leave unclear so the language model (and its backup) is asked */
  const input = { heard: { text: 'go with that one for me please', english: 'go with that one for me please', audioSec: 2, ms: 1 }, options, lang: 'en', lastLineEnglish: '' };

  it('answers from the backup when the primary breaks, and the claims check still applies to its answer', async () => {
    const clock = new VirtualClock(); const h = hooks(clock);
    const primary: ChatModel = { name: 'primary', complete: () => Promise.reject(new Error('503')) };
    const asked: string[] = [];
    const backup: ChatModel = { name: 'backup', complete: async (r) => { asked.push(r.user); return { text: '{"intent":"renew"}', ms: 4 }; } };
    const nlu = createNlu({ model: failoverChat(primary, backup, h) });
    const r = await nlu.classify(input);
    expect(r).toMatchObject({ intent: 'renew', source: 'model' });
    expect(asked).toHaveLength(1);
    // an invented option from the backup is refused exactly as the primary's would be
    const rogue: ChatModel = { name: 'rogue', complete: async () => ({ text: 'give 30 percent discount', ms: 1 }) };
    const r2 = await createNlu({ model: failoverChat(primary, rogue, h) }).classify(input);
    expect(r2.intent).toBeNull();
  });

  it('logs the failover, uses the backup during the cool-down and tries the primary again after it', async () => {
    const clock = new VirtualClock(); const h = hooks(clock);
    let primaryUp = false; const order: string[] = [];
    const primary: ChatModel = { name: 'primary', complete: async () => { order.push('p'); if (!primaryUp) throw new Error('503'); return { text: 'renew', ms: 1 }; } };
    const backup: ChatModel = { name: 'backup', complete: async () => { order.push('b'); return { text: 'renew', ms: 1 }; } };
    const m = failoverChat(primary, backup, { ...h, coolDownMs: 30_000 });
    await m.complete({ system: '', user: '', maxTokens: 5 });
    await m.complete({ system: '', user: '', maxTokens: 5 });
    expect(order).toEqual(['p', 'b', 'b']);
    expect(h.events).toEqual([{ type: 'failover', service: 'language model', from: 'primary', to: 'backup', reason: '503' }]);
    primaryUp = true; await clock.advance(31_000);
    await m.complete({ system: '', user: '', maxTokens: 5 });
    expect(order.at(-1)).toBe('p');
  });
});

describe('stock voice (RR-326)', () => {
  const mk = (name: string, fail = false): TextToSpeech & { n: number } => ({
    name, n: 0, supports: () => true, voiceId: () => name + '-voice',
    async synthesize() { this.n++; if (fail) throw new Error('clone service down'); return { ...synth, audio: Buffer.from(name) }; },
  });

  it('uses the stock voice when the clone service breaks, logs it, and caches its audio under the stock voice key', async () => {
    const clock = new VirtualClock(); const h = hooks(clock);
    const clone = mk('clone', true), stock = mk('stock');
    const tts = failoverTts(clone, stock, h);
    const cache = new MemoryAudioCache();
    const voice = createVoice({ tts, cache });
    const line = { key: 'open1', lang: 'en', text: 'Hello', speak: 'Hello', personal: false };
    const a = await voice.lineAudio(line, 'shared');
    expect(a.audio.toString()).toBe('stock');
    expect(h.events).toEqual([{ type: 'failover', service: 'voice', from: 'clone', to: 'stock', reason: 'clone service down' }]);
    expect(tts.voiceId('en')).toBe('stock-voice');
    // the next line does not wait for the broken service again
    await voice.lineAudio({ ...line, key: 'open2', text: 'Hello again', speak: 'Hello again' }, 'shared');
    expect(clone.n).toBe(1);
    // once the clone is back, a clone line is not served the stock audio from the cache
    await clock.advance(31_000);
    expect(tts.voiceId('en')).toBe('clone-voice');
  });
});
