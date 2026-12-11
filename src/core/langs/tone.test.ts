/* The tone each line is said in. */
import { describe, expect, it } from 'vitest';
import { LINE_KEYS } from './pack.js';
import { isTone, joinTones, LINE_TONE, toneOf, TONES, untonedKeys } from './tone.js';

describe('line tones', () => {
  it('gives every line of the catalogue a tone chosen for it (a new line needs one here)', () => {
    expect(untonedKeys()).toEqual([]);
    for (const k of LINE_KEYS) expect(isTone(LINE_TONE[k])).toBe(true);
  });

  it('has a tone for the repair, holding, confirmation and empathy lines', () => {
    expect(toneOf('repSorry')).toBe('apology');
    expect(toneOf('repWait')).toBe('warm');
    expect(toneOf('repWaitBack')).toBe('warm');
    expect(toneOf('repHello')).toBe('bright');
    expect(toneOf('repSlow')).toBe('important');
    expect(toneOf('confirmNotInt')).toBe('question');
    expect(toneOf('confirmSold')).toBe('question');
    expect(toneOf('confirmElsewhere')).toBe('question');
    expect(toneOf('empathy1')).toBe('warm');
    expect(toneOf('empathy2')).toBe('apology');
  });

  it('says figures, the payment warning and a time repeated back slowly; apologies softly; greetings brightly', () => {
    for (const k of ['offer1', 'offer2Premium', 'offer2Ncb', 'quote', 'quoteChosen', 'renew2', 'cardStop', 'payWarn', 'laterConfirm', 'advisorBooked']) expect(toneOf(k)).toBe('important');
    for (const k of ['unclear1', 'rephraseRenew', 'dnc', 'wrongNum', 'endEarly']) expect(toneOf(k)).toBe('apology');
    for (const k of ['open1', 'confirmed', 'renew1', 'switched']) expect(toneOf(k)).toBe('bright');
    for (const k of ['offer2Ask', 'backOffer', 'choicesYesNo', 'open2']) expect(toneOf(k)).toBe('question');
  });

  it('says an unknown key, or none, in the neutral tone', () => {
    expect(toneOf('somethingNew')).toBe('neutral');
    expect(toneOf('')).toBe('neutral');
    expect(toneOf(undefined)).toBe('neutral');
    expect(toneOf('toString')).toBe('neutral');
    expect(toneOf('__proto__')).toBe('neutral');
  });

  it('carries lines said together in the tone that matters most to the listener', () => {
    expect(joinTones([])).toBe('neutral');
    expect(joinTones(['neutral', 'question'])).toBe('question');
    expect(joinTones(['bright', 'important', 'question'])).toBe('important');
    expect(joinTones(['apology', 'question'])).toBe('apology');
    expect(joinTones(['bright', 'apology', 'important'])).toBe('apology');
    expect(joinTones(['warm', 'question'])).toBe('warm');
    expect(joinTones(['loud', undefined, null])).toBe('neutral');
    expect(TONES).toHaveLength(6);
  });
});
