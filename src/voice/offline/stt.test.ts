import { describe, expect, it } from 'vitest';
import type { AudioFormat } from '../contracts.js';
import type { HeardMessage, HeardTextBus } from '../livekit/contracts.js';
import { silence } from '../audio/index.js';
import { loopbackRig } from '../sim/harness.js';
import { MemoryHeardBus } from '../livekit/heard-bus.js';
import { VirtualClock } from '../runtime/clock.js';
import { BrowserHeardStt } from './stt.js';

const LIVEKIT: AudioFormat = { encoding: 'pcm16', sampleRate: 16000 };
const utterance = silence(1500, LIVEKIT);

/** a small HeardTextBus for these tests: per call, messages wait in order and next() takes the oldest */
class TinyBus implements HeardTextBus {
  private queues = new Map<string, HeardMessage[]>();
  private waiters = new Map<string, ((m: HeardMessage | null) => void)[]>();

  publish(callId: string, msg: HeardMessage): void {
    const w = this.waiters.get(callId)?.shift();
    if (w) { w(msg); return; }
    const q = this.queues.get(callId) ?? [];
    q.push(msg);
    this.queues.set(callId, q);
  }

  next(callId: string, timeoutMs: number): Promise<HeardMessage | null> {
    const waiting = this.queues.get(callId)?.shift();
    if (waiting) return Promise.resolve(waiting);
    if (timeoutMs <= 0) return Promise.resolve(null);
    return new Promise((resolve) => {
      const list = this.waiters.get(callId) ?? [];
      this.waiters.set(callId, list);
      const take = (m: HeardMessage | null): void => { clearTimeout(timer); resolve(m); };
      const timer = setTimeout(() => {
        const i = list.indexOf(take);
        if (i >= 0) list.splice(i, 1);
        resolve(null);
      }, timeoutMs);
      list.push(take);
    });
  }

  clear(callId: string): void { this.queues.delete(callId); }
}

describe('BrowserHeardStt', () => {
  it('waits for the words the browser sends after the utterance', async () => {
    const bus = new TinyBus();
    const stt = new BrowserHeardStt(bus, { waitMs: 1000 });
    setTimeout(() => bus.publish('C1', { text: 'yes, speaking', source: 'speech', lang: 'en' }), 30);
    const h = await stt.transcribe(utterance, LIVEKIT, { langHint: 'en', callId: 'C1' });
    expect(h.text).toBe('yes, speaking');
    expect(h.english).toBe('yes, speaking');
    expect(h.lang).toBe('en');
    expect(h.confidence).toBeUndefined();
    expect(h.audioSec).toBeCloseTo(1.5, 5);
    expect(h.ms).toBeGreaterThanOrEqual(20);
  });

  it('returns empty words when nothing arrives in time', async () => {
    const bus = new TinyBus();
    const stt = new BrowserHeardStt(bus, { waitMs: 60 });
    const t0 = Date.now();
    const h = await stt.transcribe(utterance, LIVEKIT, { langHint: 'ta', callId: 'C1' });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(50);
    expect(h).toMatchObject({ text: '', english: '', lang: 'ta', audioSec: 1.5 });
  });

  it('words that took the turn (ready): read at once, and nothing is waited for when they are gone', async () => {
    const bus = new TinyBus();
    const stt = new BrowserHeardStt(bus, { waitMs: 5_000 });
    bus.publish('C1', { text: 'haan ji', source: 'speech' });
    bus.publish('C1', { text: 'boliye', source: 'speech' });
    const t0 = Date.now();
    const h = await stt.transcribe(Buffer.alloc(0), LIVEKIT, { langHint: 'hg', callId: 'C1', ready: true });
    expect(h.text).toBe('haan ji boliye');
    expect(h.audioSec).toBe(0);
    const none = await stt.transcribe(Buffer.alloc(0), LIVEKIT, { langHint: 'hg', callId: 'C1', ready: true });
    expect(none.text).toBe('');
    expect(Date.now() - t0).toBeLessThan(1_000);
  });

  it('joins words that are already waiting into one reply', async () => {
    const bus = new TinyBus();
    bus.publish('C1', { text: ' renew ', source: 'speech' });
    bus.publish('C1', { text: 'it  please', source: 'speech' });
    bus.publish('C2', { text: 'another call', source: 'typed' });
    const stt = new BrowserHeardStt(bus, { waitMs: 50 });
    const h = await stt.transcribe(utterance, LIVEKIT, { langHint: 'en', callId: 'C1' });
    expect(h.text).toBe('renew it please');
    // another call's words stay with that call
    const h2 = await stt.transcribe(utterance, LIVEKIT, { langHint: 'en', callId: 'C2' });
    expect(h2.text).toBe('another call');
  });

  it('hears nothing without a call id', async () => {
    const bus = new TinyBus();
    bus.publish('C1', { text: 'yes', source: 'typed' });
    const stt = new BrowserHeardStt(bus, { waitMs: 1000 });
    const h = await stt.transcribe(utterance, LIVEKIT, { langHint: 'en' });
    expect(h.text).toBe('');
    // the waiting words were not taken
    expect((await bus.next('C1', 0))?.text).toBe('yes');
  });

  it('reports the language of the words, and the call language when the words do not say', async () => {
    const bus = new TinyBus();
    const stt = new BrowserHeardStt(bus, { waitMs: 50 });
    bus.publish('C1', { text: 'ஆமாம்', source: 'speech', lang: 'ta-IN' });
    const h = await stt.transcribe(utterance, LIVEKIT, { langHint: 'en', callId: 'C1' });
    expect(h).toMatchObject({ text: 'ஆமாம்', english: 'ஆமாம்', lang: 'ta' });
    bus.publish('C1', { text: 'yes', source: 'typed' });
    expect((await stt.transcribe(utterance, LIVEKIT, { langHint: 'en', callId: 'C1' })).lang).toBe('en');
  });

  it('tells Hinglish, Hindi and English apart by the words, whatever locale the browser listened in', async () => {
    const bus = new TinyBus();
    const stt = new BrowserHeardStt(bus, { waitMs: 50 });
    const langs = ['en', 'hi', 'hg', 'ta'];
    const heard = async (text: string, o: { lang?: string; source?: 'speech' | 'typed'; hint?: string; langs?: string[] } = {}) => {
      bus.publish('C1', { text, source: o.source ?? 'speech', ...(o.lang ? { lang: o.lang } : {}) });
      return (await stt.transcribe(utterance, LIVEKIT, { langHint: o.hint ?? 'en', callId: 'C1', langs: o.langs ?? langs })).lang;
    };
    // Chrome en-IN writes Hinglish in Roman letters and says en
    expect(await heard('haan main bol raha hoon', { lang: 'en' })).toBe('hg');
    expect(await heard('renew kar do', { source: 'typed' })).toBe('hg');
    expect(await heard('WhatsApp pe bhej do', { lang: 'en' })).toBe('hg');
    // hi-IN gives Devanagari
    expect(await heard('मुझे बाद में कॉल करो', { lang: 'hi' })).toBe('hi');
    expect(await heard('yes speaking', { lang: 'hi', hint: 'hg' })).toBe('en');
    // too little to say: the call's language
    expect(await heard('ok', { lang: 'en', hint: 'hg' })).toBe('hg');
    expect(await heard('WhatsApp', { source: 'typed', hint: 'hi' })).toBe('hi');
    // only the call's languages: Roman Hindi on a call with Hindi but no Hinglish is Hindi
    expect(await heard('renew kar do', { langs: ['en', 'hi'] })).toBe('hi');
    expect(await heard('ஆமாம்', { lang: 'ta', langs: ['en', 'hi'] })).toBe('en');
  });

  it('drops spoken words from before the utterance and old typed words, so they are not joined into the answer', async () => {
    const clock = new VirtualClock();
    const bus = new MemoryHeardBus({ clock });
    const stt = new BrowserHeardStt(bus, { waitMs: 0, clock });
    // the utterance is 1.5 s long and ends now, so it began 1.5 s ago
    bus.publish('C1', { text: 'Ria\'s own voice', source: 'speech' }); // 35 s ago
    bus.publish('C1', { text: 'typed long ago', source: 'typed' });
    await clock.advance(30_500);
    bus.publish('C1', { text: 'also too early', source: 'speech' }); // 4.5 s ago: 3 s before the utterance
    bus.publish('C1', { text: 'typed', source: 'typed' }); // 4.5 s ago: within the grace for typed words
    await clock.advance(2_500);
    bus.publish('C1', { text: 'just', source: 'speech' }); // 2 s ago: 0.5 s before the utterance
    await clock.advance(2_000);
    bus.publish('C1', { text: 'now', source: 'speech' });
    const h = await stt.transcribe(utterance, LIVEKIT, { langHint: 'en', callId: 'C1' });
    expect(h.text).toBe('typed just now');
    expect(bus.size('C1')).toBe(0);
  });

  it('keeps words typed while Ria said a long line the browser spoke for her, which could not be interrupted', async () => {
    const clock = new VirtualClock();
    const bus = new MemoryHeardBus({ clock });
    const stt = new BrowserHeardStt(bus, { waitMs: 0, clock });
    bus.publish('C1', { text: 'yes, it is me', source: 'typed' });
    // the opening (no recording: about 12 s of silence on the call while the browser speaks it) ends, then the answer is heard
    await clock.advance(13_500);
    const h = await stt.transcribe(utterance, LIVEKIT, { langHint: 'en', callId: 'C1' });
    expect(h.text).toBe('yes, it is me');
  });

  it('keeps waiting for fresh words after dropping stale ones', async () => {
    const clock = new VirtualClock();
    const bus = new MemoryHeardBus({ clock });
    const stt = new BrowserHeardStt(bus, { waitMs: 1_000, clock });
    bus.publish('C1', { text: 'stale', source: 'speech' });
    await clock.advance(10_000);
    let text: string | null = null;
    void stt.transcribe(utterance, LIVEKIT, { langHint: 'en', callId: 'C1' }).then((h) => { text = h.text; });
    await clock.advance(300);
    bus.publish('C1', { text: 'renew', source: 'speech' });
    await clock.advance(0);
    expect(text).toBe('renew');
  });

  it('an utterance heard during a line that could not be interrupted keeps the words said with it', async () => {
    const clock = new VirtualClock();
    const bus = new MemoryHeardBus({ clock });
    const stt = new BrowserHeardStt(bus, { waitMs: 500, clock });
    const spokenAt = clock.now();
    await clock.advance(1_000);
    bus.publish('C1', { text: 'haan ji', source: 'speech' });
    // Ria's line goes on for 6 s more before the session asks for the words
    await clock.advance(6_000);
    const h = await stt.transcribe(utterance, LIVEKIT, { langHint: 'hg', callId: 'C1', spokenAt });
    expect(h.text).toBe('haan ji');
    // without the time it was said, the same words are taken as too old
    bus.publish('C1', { text: 'haan ji', source: 'speech' });
    await clock.advance(7_000);
    const p = stt.transcribe(utterance, LIVEKIT, { langHint: 'hg', callId: 'C1' });
    await clock.advance(500);
    expect((await p).text).toBe('');
  });

  it('treats a failing bus as hearing nothing', async () => {
    const bus: HeardTextBus = { publish: () => undefined, next: () => Promise.reject(new Error('gone')), clear: () => undefined };
    const h = await new BrowserHeardStt(bus).transcribe(utterance, LIVEKIT, { langHint: 'en', callId: 'C1' });
    expect(h.text).toBe('');
  });
});

describe('a call whose customer words come from the browser', () => {
  const script = { steps: [{ say: 800 }, { say: 900 }, { say: 700 }] };

  it('understands what the browser sent, and does not take an utterance with no words for an answer', async () => {
    const bus = new TinyBus();
    bus.publish('CALL-1', { text: 'yes', source: 'speech', lang: 'en' });
    const rig = loopbackRig({ script, runtime: { stt: new BrowserHeardStt(bus, { waitMs: 0 }) } });
    const r = await rig.call();
    expect(r.status).toBe('completed');
    expect(rig.dialogues[0] && (rig.dialogues[0] as unknown as { calls: string[] }).calls).toEqual(['start', 'handle:me', 'silence', 'silence']);
    // the customer said something but no words came for it: that is not a misunderstanding
    expect(r.result?.outcome).toBe('person_unavailable');
  });
});
