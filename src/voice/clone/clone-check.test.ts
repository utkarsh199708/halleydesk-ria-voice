import { describe, expect, it } from 'vitest';
import { PHONE_AUDIO } from '../contracts.js';
import { writeWav } from '../audio/wav.js';
import { samplesToPcm16 } from '../audio/pcm.js';
import {
  blindPairs, checkTestLines, CLONE_TEST_LINES, evaluateRatings, firstAudioVerdict, percentile, scoreBlind, type Rating,
} from './clone-check.js';
import { checkCoverage, checkRecording, RECORDING_SCRIPT, type RecordedLine } from './recording-check.js';
import { speechText } from '../text/index.js';

function wav(sec: number, o: { amp?: number; noise?: number; rate?: number; clip?: boolean } = {}): Buffer {
  const rate = o.rate ?? 22050;
  const n = Math.round(sec * rate);
  const s = new Int16Array(n);
  let seed = 7;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) - 0.5;
  for (let i = 0; i < n; i++) {
    // speech-like bursts: 0.4 s voiced, 0.3 s pause
    const voiced = (i / rate) % 0.7 < 0.4;
    const tone = voiced ? (o.amp ?? 6000) * Math.sin((2 * Math.PI * 180 * i) / rate) * (0.6 + 0.4 * Math.sin((2 * Math.PI * 3 * i) / rate)) : 0;
    s[i] = Math.round(tone + (o.noise ?? 0) * rnd() * 2);
    if (o.clip && voiced) s[i] = Math.max(-32768, Math.min(32767, s[i] * 8));
  }
  return writeWav(samplesToPcm16(s), { encoding: 'pcm16', sampleRate: rate as 8000 });
}

describe('recording check (RR-271)', () => {
  it('accepts a clean recording of the right length', () => {
    const r = checkRecording(wav(30));
    expect(r.problems).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.notChecked).toContain('music or other voices in the background');
  });
  it('flags clipping, noise, quietness and length', () => {
    expect(checkRecording(wav(30, { clip: true, amp: 12000 })).problems.join(' ')).toMatch(/clipping/);
    expect(checkRecording(wav(30, { noise: 1200 })).problems.join(' ')).toMatch(/background noise/);
    expect(checkRecording(wav(30, { amp: 100 })).problems.join(' ')).toMatch(/too quiet/);
    expect(checkRecording(wav(5)).problems.join(' ')).toMatch(/too short/);
    expect(checkRecording(wav(130)).problems.join(' ')).toMatch(/too long/);
    expect(checkRecording(wav(30, { rate: 8000 })).problems.join(' ')).toMatch(/sample rate/);
  });
  it('requires every language with a question and a statement', () => {
    expect(checkCoverage(RECORDING_SCRIPT, ['en', 'hi', 'hinglish'])).toEqual([]);
    const onlyEn: RecordedLine[] = RECORDING_SCRIPT.filter(l => l.lang === 'en');
    const p = checkCoverage(onlyEn, ['en', 'hi']);
    expect(p.join(' ')).toMatch(/hi: 0 lines/);
    expect(checkCoverage(RECORDING_SCRIPT.filter(l => l.kind === 'statement'), ['en']).join(' ')).toMatch(/no question/);
  });
});

describe('20 test lines (RR-272)', () => {
  it('has 20 lines covering greeting, prices, a question, an apology and Hinglish', () => {
    expect(checkTestLines()).toEqual([]);
    expect(CLONE_TEST_LINES).toHaveLength(20);
    expect(checkTestLines(CLONE_TEST_LINES.slice(0, 19))).toContain('the test set has 19 lines; it must have 20');
  });
  it('speaks the price lines as words', () => {
    expect(speechText('Aapka premium ₹12,500 hai.', 'hi')).toBe('Aapka premium barah hazaar paanch sau rupaye hai.');
  });
  const good = (): Rating[] => CLONE_TEST_LINES.map(l => ({ lineId: l.id, rater: 'r1', naturalness: 4, accent: 4, flat: false }));
  it('accepts when every line is rated and none fails', () => {
    expect(evaluateRatings(good())).toMatchObject({ passed: true, action: 'accept' });
  });
  it('sends a flat or wrongly accented line back for a re-record and re-test', () => {
    const r = good();
    r[3] = { ...r[3], flat: true };
    r[8] = { ...r[8], accent: 2 };
    const v = evaluateRatings(r);
    expect(v.passed).toBe(false);
    expect(v.action).toBe('re_record_and_retest');
    expect(v.failing.map(f => f.lineId)).toEqual(['p1', 'q2']);
  });
  it('asks for the lines not yet rated', () => {
    const v = evaluateRatings(good().slice(0, 15));
    expect(v.action).toBe('rate_remaining_lines');
    expect(v.unrated).toHaveLength(5);
  });
});

describe('professional clone checks (RR-273)', () => {
  it('assigns A and B at random and scores the blind choices', () => {
    let seed = 3;
    const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const pairs = blindPairs(CLONE_TEST_LINES, rand);
    expect(new Set(pairs.map(p => p.professionalIs)).size).toBe(2);
    const all = pairs.map(p => ({ lineId: p.lineId, rater: 'r', closerToPerson: p.professionalIs }));
    expect(scoreBlind(pairs, all)).toMatchObject({ share: 1, closer: true });
    expect(scoreBlind(pairs, all.slice(0, 5)).closer).toBe(false);
  });
  it('judges first-audio latency on p50 against 150 ms', () => {
    expect(percentile([100, 200, 300, 400], 0.5)).toBe(200);
    expect(firstAudioVerdict([120, 130, 140, 400]).withinBudget).toBe(true);
    expect(firstAudioVerdict([160, 170, 180]).withinBudget).toBe(false);
    expect(firstAudioVerdict([]).withinBudget).toBe(false);
    expect(PHONE_AUDIO.sampleRate).toBe(8000);
  });
});
