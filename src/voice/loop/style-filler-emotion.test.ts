import { describe, expect, it } from 'vitest';
import type { Synthesized } from '../contracts.js';
import { VirtualClock } from '../runtime/clock.js';
import { deliveryStyle, moodOf } from './emotion.js';
import { fillerLine, withFiller } from './filler.js';
import { ackKindFor, acknowledgementFirst, ACKS, findWrittenStyle, pickAck, spokenStylePrompt, toSpokenStyle } from './style.js';
import { streamTurn, type StreamingTts } from './streaming.js';

const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

describe('acknowledgement-first replies (RR-275)', () => {
  it('chooses a fitting acknowledgement and does not repeat the last ones', () => {
    expect(ACKS.en.agree).toContain(pickAck('en', ackKindFor('Yes, go ahead'), [])!);
    expect(ACKS.en.concern).toContain(pickAck('en', ackKindFor('That is too expensive'), [])!);
    const seen: string[] = [];
    for (let i = 0; i < 6; i++) seen.push(pickAck('en', 'neutral', seen.slice(-2), i)!);
    expect(new Set(seen).size).toBeGreaterThan(2);
    for (let i = 1; i < seen.length; i++) expect(seen[i]).not.toBe(seen[i - 1]);
    expect(pickAck('hi', 'agree', [])).toMatch(/Ji|Achha|Theek/);
    expect(pickAck('de', 'agree', [])).toBeUndefined();
  });
  it('speaks the acknowledgement before the model has written the rest', async () => {
    const events: string[] = [];
    async function* slowModel(): AsyncGenerator<string> {
      await wait(60);
      events.push('model_first_token');
      yield 'The premium is fifteen thousand rupees. ';
      yield 'Shall I send it?';
    }
    const tts: StreamingTts = {
      name: 'f',
      speak: async (s): Promise<Synthesized> => ({ audio: Buffer.from(s), format: { encoding: 'pcm16', sampleRate: 16000 }, chars: s.length, ms: 1 }),
    };
    const out = await streamTurn(slowModel(), tts, { lang: 'en', leadIn: 'Got it,', onSentence: s => events.push('audio:' + s.sentence) });
    expect(events[0]).toBe('audio:Got it,');
    expect(events.indexOf('audio:Got it,')).toBeLessThan(events.indexOf('model_first_token'));
    expect(out.map(s => s.sentence)).toEqual(['Got it,', 'The premium is fifteen thousand rupees.', 'Shall I send it?']);
  });
  it('drops an acknowledgement the model repeated', async () => {
    async function* m(): AsyncGenerator<string> { yield 'Got it, '; yield 'the premium is here.'; }
    const got: string[] = [];
    for await (const t of acknowledgementFirst('Sure,', m(), 'en')) got.push(t);
    expect(got.join('')).toBe('Sure, the premium is here.');
  });
  it('turns bullets, abbreviations and symbols into spoken words', () => {
    const written = '**Options:**\n- Plan A (approx. ₹9,000) & Plan B\n- e.g. cheaper, w/ add-ons → better\n1. Call us etc.';
    expect(findWrittenStyle(written).length).toBeGreaterThan(2);
    const spoken = toSpokenStyle(written);
    expect(findWrittenStyle(spoken)).toEqual([]);
    expect(spoken).toContain('about ₹9,000');
    expect(spoken).toContain('and Plan B');
    expect(spoken).not.toMatch(/[*&→]/);
  });
  it('applies the clean-up to every sentence before it is spoken', async () => {
    const spoken: string[] = [];
    const tts: StreamingTts = { name: 'f', speak: async (s): Promise<Synthesized> => { spoken.push(s); return { audio: Buffer.from(s), format: { encoding: 'pcm16', sampleRate: 16000 }, chars: 1, ms: 1 }; } };
    async function* m(): AsyncGenerator<string> { yield '- First point & more. '; yield '- Second point.'; }
    await streamTurn(m(), tts, { lang: 'en', prepare: toSpokenStyle });
    expect(spoken).toEqual(['First point and more.', 'Second point.']);
    expect(spokenStylePrompt('en')).toMatch(/Do not use bullet points/);
  });
});

describe('cached fillers (RR-276)', () => {
  function rig() {
    const clock = new VirtualClock();
    const log: string[] = [];
    let interruptFiller: (() => void) | null = null;
    const playFiller = () => new Promise<{ kind: 'done' | 'interrupted' }>(res => {
      log.push('filler_start@' + (clock.now() - 0));
      const t = clock.setTimeout(() => { log.push('filler_end'); res({ kind: 'done' }); }, 800);
      interruptFiller = () => { clock.clearTimeout(t); log.push('filler_interrupted'); res({ kind: 'interrupted' }); };
    });
    return { clock, log, playFiller, interrupt: () => interruptFiller?.() };
  }
  it('plays the filler once for a slow reply and releases the reply after it ends', async () => {
    const r = rig();
    const work = new Promise<string>(res => r.clock.setTimeout(() => res('reply'), 1200));
    let released = false;
    const p = withFiller(work, { clock: r.clock, playFiller: r.playFiller }).then(x => { released = true; return x; });
    await r.clock.advance(699);
    expect(r.log).toEqual([]);
    await r.clock.advance(2);
    expect(r.log).toHaveLength(1);
    await r.clock.advance(600); // reply ready at 1200, filler runs to 1500
    expect(released).toBe(false);
    await r.clock.advance(400);
    const out = await p;
    expect(out).toEqual({ value: 'reply', fillerPlayed: true, fillerInterrupted: false });
    expect(r.log.filter(l => l.startsWith('filler_start'))).toHaveLength(1);
  });
  it('plays no filler for a fast reply', async () => {
    const r = rig();
    const work = new Promise<string>(res => r.clock.setTimeout(() => res('fast'), 300));
    const p = withFiller(work, { clock: r.clock, playFiller: r.playFiller });
    await r.clock.advance(2000);
    expect(await p).toEqual({ value: 'fast', fillerPlayed: false, fillerInterrupted: false });
    expect(r.log).toEqual([]);
  });
  it('lets the caller interrupt the filler', async () => {
    const r = rig();
    const work = new Promise<string>(res => r.clock.setTimeout(() => res('late'), 3000));
    const p = withFiller(work, { clock: r.clock, playFiller: r.playFiller, thresholdMs: 500 });
    await r.clock.advance(600);
    r.interrupt();
    await r.clock.advance(3000);
    expect(await p).toMatchObject({ fillerPlayed: true, fillerInterrupted: true });
  });
  it('uses the threshold from configuration and has a line per language', () => {
    expect(fillerLine('en')?.personal).toBe(false);
    expect(fillerLine('hi-IN')?.speak).toContain('ek second');
    expect(fillerLine('ta')).toBeUndefined();
  });
});

describe('emotion matching (RR-281)', () => {
  it('slows down and apologises for an annoyed caller', () => {
    const m = moodOf('How many times will you call me? This is a waste of time.');
    expect(m).toBe('annoyed');
    expect(deliveryStyle(m, 'en')).toMatchObject({ pace: 0.92, apology: expect.stringContaining('sorry') });
    expect(moodOf('still the same thing, again', ['stop calling me, I am annoyed'])).toBe('annoyed');
  });
  it('is brighter after a yes, and default for a neutral caller', () => {
    const p = deliveryStyle(moodOf('Yes, go ahead'), 'en');
    expect(p.mood).toBe('positive');
    expect(p.pace).toBeGreaterThan(1);
    expect(deliveryStyle(moodOf('My car is a Honda'), 'en')).toEqual({ mood: 'neutral', pace: 1, expressiveness: 0.5 });
    expect(moodOf('no, not now')).toBe('neutral');
  });
  it('can be turned off', () => {
    expect(deliveryStyle('annoyed', 'en', { enabled: false, annoyedPace: 0.9, positivePace: 1.05 }).pace).toBe(1);
  });
});
