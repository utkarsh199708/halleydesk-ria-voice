import { describe, expect, it } from 'vitest';
import type { AudioFormat } from '../contracts.js';
import type { HeardMessage, HeardTextBus } from '../livekit/contracts.js';
import { silence } from '../audio/index.js';
import { loopbackRig } from '../sim/harness.js';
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

  it('reports the base language the browser recognised, and the call language when it gave none', async () => {
    const bus = new TinyBus();
    const stt = new BrowserHeardStt(bus, { waitMs: 50 });
    bus.publish('C1', { text: 'ஆமாம்', source: 'speech', lang: 'ta-IN' });
    const h = await stt.transcribe(utterance, LIVEKIT, { langHint: 'en', callId: 'C1' });
    expect(h).toMatchObject({ text: 'ஆமாம்', english: 'ஆமாம்', lang: 'ta' });
    bus.publish('C1', { text: 'yes', source: 'typed' });
    expect((await stt.transcribe(utterance, LIVEKIT, { langHint: 'en', callId: 'C1' })).lang).toBe('en');
  });

  it('treats a failing bus as hearing nothing', async () => {
    const bus: HeardTextBus = { publish: () => undefined, next: () => Promise.reject(new Error('gone')), clear: () => undefined };
    const h = await new BrowserHeardStt(bus).transcribe(utterance, LIVEKIT, { langHint: 'en', callId: 'C1' });
    expect(h.text).toBe('');
  });
});

describe('a call whose customer words come from the browser', () => {
  const script = { steps: [{ say: 800 }, { say: 900 }, { say: 700 }] };

  it('understands what the browser sent, and asks again when nothing came', async () => {
    const bus = new TinyBus();
    bus.publish('CALL-1', { text: 'yes', source: 'speech', lang: 'en' });
    const rig = loopbackRig({ script, runtime: { stt: new BrowserHeardStt(bus, { waitMs: 0 }) } });
    const r = await rig.call();
    expect(r.status).toBe('completed');
    expect(rig.dialogues[0] && (rig.dialogues[0] as unknown as { calls: string[] }).calls).toEqual(['start', 'handle:me', 'unclear', 'unclear']);
    expect(r.result?.outcome).toBe('human_followup_needed');
  });
});
