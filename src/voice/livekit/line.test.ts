/* The message about each line that goes to the customer's browser: caption text, and for Hinglish the Devanagari
   words to speak with a Hindi voice. */
import { describe, expect, it } from 'vitest';
import { defaultRules } from '../../core/types.js';
import { istMoment } from '../../core/time.js';
import { hindiSamplePolicies } from '../../core/sample/index.js';
import { getPack, renderOffer2, renderLine } from '../../core/langs/index.js';
import { lineMessage } from './line.js';

const now = istMoment('2026-11-22', 14 * 60);
const neha = hindiSamplePolicies(now).find(p => p.name === 'Neha Gupta')!;
const ctx = { policy: neha, rules: defaultRules(), now };

describe('lineMessage', () => {
  it('sends a Hinglish line as Roman caption plus Devanagari speech for a hi-IN voice, digits spaced out', () => {
    const l = renderLine(getPack('hg'), 'offer1', ctx);
    const m = lineMessage({ ...l, voiced: false });
    expect(m.text).toBe(l.text.replace(/\[\[d:(\d+)\]\]/g, '$1'));
    expect(m.text).toMatch(/^Aapka hatchback insurance/);
    expect(m.text).toContain('3358');
    expect(m.speak).toMatch(/^आपका हैचबैक इंश्योरेंस .+ नंबर 3 3 5 8 पे एंड होता है।$/);
    expect(m.speakLang).toBe('hi-IN');
    expect(m).toMatchObject({ lang: 'hg', voiced: false });
    const offer2 = lineMessage(renderOffer2(getPack('hg'), ctx));
    expect(offer2.text).toContain('₹9,870');
    expect(offer2.speak).toContain('9,870 रुपये');
  });

  it('sends English, Hindi and Tamil lines as the caption alone (the caption is what is spoken)', () => {
    for (const lang of ['en', 'hi', 'ta']) {
      const l = renderLine(getPack(lang), 'offer1', ctx);
      const m = lineMessage({ ...l, voiced: false });
      expect(m.speak).toBeUndefined();
      expect(m.speakLang).toBeUndefined();
      expect(m.text).not.toMatch(/\[\[/);
    }
  });

  it('sends no spoken form when the line has none of its own (a Hinglish line from a prompted agent)', () => {
    expect(lineMessage({ text: 'Haan ji, bataiye.', speak: 'Haan ji, bataiye.', lang: 'hg' })).toEqual({ text: 'Haan ji, bataiye.', lang: 'hg' });
    expect(lineMessage({ text: 'Haan ji.', lang: 'hg' })).toEqual({ text: 'Haan ji.', lang: 'hg' });
  });

  it('sends the tone of the line by its script key, and nothing for a neutral or unknown line', () => {
    const offer = renderLine(getPack('hg'), 'offer1', ctx);
    expect(lineMessage({ ...offer, voiced: false }).tone).toBe('important');
    expect(lineMessage({ text: 'Sorry, could you say that again?', lang: 'en', key: 'unclear1' })).toEqual({ text: 'Sorry, could you say that again?', lang: 'en', tone: 'apology' });
    expect(lineMessage({ text: 'Sure.', lang: 'en', key: 'ack1' })).toEqual({ text: 'Sure.', lang: 'en' });
    expect(lineMessage({ text: 'Haan ji.', lang: 'hg', key: 'notALine' })).toEqual({ text: 'Haan ji.', lang: 'hg' });
    // the script key chooses the tone only: the carrier sets the message's own key
    expect(lineMessage({ text: 'Thank you.', lang: 'en', key: 'confirmed' })).not.toHaveProperty('key');
  });
});
