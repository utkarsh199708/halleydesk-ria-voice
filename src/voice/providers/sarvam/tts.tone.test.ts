/* Sarvam Bulbul says a line in its tone by pace only: apology and figures slower, greetings a little quicker, a
   neutral line exactly as before (same request, same cache id). */
import { describe, expect, it } from 'vitest';
import { PHONE_AUDIO } from '../../contracts.js';
import { noSleep, scriptedFetch, toneWav, ttsOk } from '../fixtures.js';
import { TONES } from '../../../core/langs/tone.js';
import { paceFor, SARVAM_TONE_PACE, SarvamVoice } from './tts.js';

const KEY = 'sk_test_key';

async function sent(tone: string | undefined, pace?: number): Promise<Record<string, unknown>> {
  const { fetch, calls } = scriptedFetch([{ status: 200, body: ttsOk(toneWav(8000, 100)) }]);
  const v = new SarvamVoice({ apiKey: KEY, fetch, sleep: noSleep, ...(pace ? { voice: { pace } } : {}) });
  // a tone from the wire may be anything: an unknown one is said neutrally
  await v.synthesize({ text: 'Sorry, I didn\'t quite get that.', lang: 'en', format: PHONE_AUDIO, ...(tone ? { tone: tone as never } : {}) });
  return JSON.parse(String(calls[0].init.body)) as Record<string, unknown>;
}

describe('Sarvam pace per tone', () => {
  it('asks for a slower pace for an apology and for figures, a quicker one for a greeting', async () => {
    expect((await sent('apology')).pace).toBe(0.92);
    expect((await sent('important')).pace).toBe(0.9);
    expect((await sent('warm')).pace).toBe(0.95);
    expect((await sent('bright')).pace).toBe(1.05);
    expect((await sent('question')).pace).toBe(1);
  });

  it('sends a neutral or unknown tone, and no tone, exactly as before', async () => {
    const before = await sent(undefined);
    expect(before.pace).toBe(1);
    expect(await sent('neutral')).toEqual(before);
    expect(await sent('shouting')).toEqual(before);
  });

  it('uses only pace: no pitch or temperature is added for a tone, and loudness stays the voice\'s own', async () => {
    const neutral = await sent(undefined);
    for (const t of TONES) {
      const b = await sent(t);
      expect(b).not.toHaveProperty('pitch');
      expect(b.loudness).toBe(neutral.loudness);
      expect(b).not.toHaveProperty('temperature');
    }
  });

  it('applies the tone to the configured pace and keeps it inside Sarvam\'s 0.5 to 2.0', async () => {
    expect((await sent('important', 1.1)).pace).toBe(0.99);
    expect(paceFor(0.5, 'important')).toBe(0.5);
    expect(paceFor(2, 'bright')).toBe(2);
    for (const t of TONES) expect(SARVAM_TONE_PACE[t]).toBeGreaterThanOrEqual(0.9);
    for (const t of TONES) expect(SARVAM_TONE_PACE[t]).toBeLessThanOrEqual(1.05);
  });

  it('gives audio said in another tone another cache id, and a neutral line the id it always had', () => {
    const v = new SarvamVoice({ apiKey: KEY });
    expect(v.voiceId('en', 'neutral')).toBe(v.voiceId('en'));
    expect(v.voiceId('en', 'question')).toBe(v.voiceId('en'));
    expect(v.voiceId('en')).toContain('pace=1|');
    expect(v.voiceId('en', 'apology')).toContain('pace=0.92|');
    expect(v.voiceId('hi', 'important')).not.toBe(v.voiceId('hi'));
  });
});
