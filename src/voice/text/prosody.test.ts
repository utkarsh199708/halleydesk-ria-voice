import { describe, expect, it } from 'vitest';
import type { SpokenLine } from '../../core/kernel.js';
import { PHONE_AUDIO } from '../contracts.js';
import { durationMs } from '../audio/frames.js';
import { MemoryAudioCache } from '../cache/memory-cache.js';
import { FakeTts } from '../providers/fake-tts.js';
import { createVoice } from '../voice.js';
import { parseProsody, planSpeech, prosodyFingerprint } from './prosody.js';

const cfg = parseProsody({});
const line = (speak: string): SpokenLine => ({ key: 'k', lang: 'en', text: speak, speak, personal: false });

describe('pauses and pace (RR-277)', () => {
  it('pauses before a question that follows a sentence, and after the name, and nowhere else', () => {
    const segs = planSpeech('Hello Priya, I am calling about your renewal. Can you talk now?', cfg, ['Priya']);
    expect(segs.map(s => [s.text, s.pauseBeforeMs])).toEqual([
      ['Hello Priya,', 0],
      ['I am calling about your renewal.', cfg.namePauseMs],
      ['Can you talk now?', cfg.questionPauseMs],
    ]);
  });
  it('does not pause before a question that opens the line, nor for a name that is not there', () => {
    expect(planSpeech('Can you talk now?', cfg, ['Priya']).map(s => s.pauseBeforeMs)).toEqual([0]);
    expect(planSpeech('Thanks for your time.', cfg, ['Priya'])).toHaveLength(1);
  });
  it('speaks prices, times and percentages slower than the text around them', () => {
    const segs = planSpeech('Your premium is ₹16,600 and it is due at 5:30 PM, with 20% off.', cfg);
    const slow = segs.filter(s => s.kind === 'number').map(s => s.text);
    expect(slow).toEqual(['₹16,600', '5:30 PM', '20%']);
    for (const s of segs) expect(s.pace).toBeCloseTo(s.kind === 'number' ? cfg.pace * cfg.numberPaceFactor : cfg.pace);
    expect(segs.map(s => s.text).join(' ')).toContain('is due at');
    expect(segs.every(s => s.pauseBeforeMs === 0)).toBe(true);
  });
  it('keeps the full stop with the price before it', () => {
    const segs = planSpeech('The premium is ₹16,600.', cfg);
    expect(segs.map(s => s.text)).toEqual(['The premium is', '₹16,600.']);
  });
  it('rejects a pace outside 0.95 to 1.05', () => {
    expect(() => parseProsody({ pace: 1.3 })).toThrow(/pace/);
    expect(() => parseProsody({ pace: 0.9 })).toThrow(/pace/);
  });

  it('applies the configured speed and slows the price when the voice renders the line', async () => {
    const tts = new FakeTts('v');
    const v = createVoice({ tts, cache: new MemoryAudioCache(), prosody: { pace: 0.95 }, names: () => ['Priya'] });
    const la = await v.lineAudio(line('Hello Priya, the premium is ₹16,600. Shall I send it?'), 'shared');
    const paces = tts.requests.map(r => r.pace);
    expect(paces[0]).toBeCloseTo(0.95);
    expect(paces.some(p => p !== undefined && p < 0.95)).toBe(true);
    // silence was inserted for the name pause and the question pause
    const spoken = tts.requests.reduce((n, r) => n + [...r.text].length * 50 / (r.pace ?? 1), 0);
    expect(durationMs(la.audio.length, PHONE_AUDIO)).toBeGreaterThan(spoken + cfg.namePauseMs + cfg.questionPauseMs - 40);
    expect(tts.requests.map(r => r.text).join(' ')).toContain('sixteen thousand six hundred rupees');
  });
  it('changes the cache key with the pace, so a config change never plays a stale clip', () => {
    const mk = (pace: number) => createVoice({ tts: new FakeTts('v'), cache: new MemoryAudioCache(), prosody: { pace } });
    expect(mk(0.95).keyFor(line('Hello there.'))).not.toBe(mk(1.05).keyFor(line('Hello there.')));
    expect(prosodyFingerprint({ ...cfg, enabled: false })).toBe('off');
  });
  it('is off unless configured: one request, no pace', async () => {
    const tts = new FakeTts('v');
    await createVoice({ tts, cache: new MemoryAudioCache() }).lineAudio(line('Hello. Is this Priya?'), 'shared');
    expect(tts.requests).toHaveLength(1);
    expect(tts.requests[0].pace).toBeUndefined();
  });
});
