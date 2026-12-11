/* Checks on a voice owner's recording before it is sent to a vendor to be cloned (RR-271).

   Measured here: length (10 s to 2 min), sample rate, clipping, background noise and level.
   Not measurable here, and reported as such so nobody believes they were checked: music in the
   background, room echo, and whether the owner's accent reads naturally in each language.
   Those need a person to listen. */
import { levelToDb, pcm16ToSamples } from '../audio/pcm.js';
import { mulawToPcm16 } from '../audio/mulaw.js';
import { readWav } from '../audio/wav.js';

export const RECORDING_LIMITS = {
  minSec: 10,
  maxSec: 120,
  minSampleRate: 16000,
  /** the quietest tenth of the recording must be this quiet (dBFS RMS) */
  maxNoiseFloorDb: -50,
  /** the loud part must reach at least this level (dBFS RMS) */
  minSpeechDb: -30,
  /** share of samples at or near full scale allowed */
  maxClippedShare: 0.001,
} as const;

export interface RecordingMetrics {
  durationSec: number;
  sampleRate: number;
  peakDb: number;
  noiseFloorDb: number;
  speechDb: number;
  clippedShare: number;
}
export interface RecordingReport {
  ok: boolean;
  problems: string[];
  metrics: RecordingMetrics;
  /** what this check cannot decide; a person must listen for these */
  notChecked: string[];
}

export const NOT_CHECKED = ['music or other voices in the background', 'room echo', 'accent in each language', 'natural sales tone'];

export function checkRecording(wavFile: Buffer): RecordingReport {
  const wav = readWav(wavFile);
  const pcm = wav.encoding === 'mulaw' ? mulawToPcm16(wav.data) : wav.data;
  const s = pcm16ToSamples(pcm);
  const rate = wav.sampleRate;
  const frame = Math.max(1, Math.round(rate * 0.02));
  const levels: number[] = [];
  let clipped = 0, peak = 0;
  for (let i = 0; i < s.length; i++) {
    const a = Math.abs(s[i]);
    if (a > peak) peak = a;
    if (a >= 32440) clipped++; // within 1% of full scale
  }
  for (let i = 0; i + frame <= s.length; i += frame) {
    let sum = 0;
    for (let j = i; j < i + frame; j++) sum += s[j] * s[j];
    levels.push(levelToDb(Math.sqrt(sum / frame) / 32768));
  }
  levels.sort((a, b) => a - b);
  const at = (q: number) => (levels.length ? levels[Math.min(levels.length - 1, Math.floor(q * levels.length))] : -100);
  const m: RecordingMetrics = {
    durationSec: s.length / rate,
    sampleRate: rate,
    peakDb: levelToDb(peak / 32768),
    noiseFloorDb: at(0.1),
    speechDb: at(0.9),
    clippedShare: s.length ? clipped / s.length : 0,
  };
  const L = RECORDING_LIMITS;
  const problems: string[] = [];
  if (m.durationSec < L.minSec) problems.push('too short: ' + m.durationSec.toFixed(1) + ' s; record at least ' + L.minSec + ' s of speech');
  if (m.durationSec > L.maxSec) problems.push('too long: ' + m.durationSec.toFixed(0) + ' s; an instant clone takes up to ' + L.maxSec + ' s');
  if (rate < L.minSampleRate) problems.push('sample rate ' + rate + ' Hz is below ' + L.minSampleRate + ' Hz; record at 44.1 kHz if the phone or mic allows');
  if (m.clippedShare > L.maxClippedShare) problems.push('clipping: ' + (m.clippedShare * 100).toFixed(2) + '% of samples are at full scale; move the mic back or lower its gain');
  if (m.noiseFloorDb > L.maxNoiseFloorDb) problems.push('background noise: the quiet parts are at ' + m.noiseFloorDb.toFixed(0) + ' dB; use a quieter room (limit ' + L.maxNoiseFloorDb + ' dB)');
  if (m.speechDb < L.minSpeechDb) problems.push('too quiet: speech is at ' + m.speechDb.toFixed(0) + ' dB; move closer (15 to 20 cm) or raise the gain');
  return { ok: problems.length === 0, problems, metrics: m, notChecked: NOT_CHECKED };
}

/* ---------- what the recording covers ---------- */

export type CloneLang = 'en' | 'hi' | 'hinglish';
export interface RecordedLine { lang: CloneLang; kind: 'question' | 'statement'; text: string }

/** every language the agent will speak must have this much in the recording */
export const COVERAGE = { minLines: 3, needsQuestion: true } as const;

export function checkCoverage(lines: readonly RecordedLine[], required: readonly CloneLang[]): string[] {
  const problems: string[] = [];
  for (const lang of required) {
    const mine = lines.filter(l => l.lang === lang);
    if (mine.length < COVERAGE.minLines) problems.push(lang + ': ' + mine.length + ' lines read; at least ' + COVERAGE.minLines + ' are needed');
    if (!mine.some(l => l.kind === 'question')) problems.push(lang + ': no question was read; questions rise in tone and the clone must hear that');
    if (!mine.some(l => l.kind === 'statement')) problems.push(lang + ': no statement was read');
  }
  return problems;
}

/** The lines the owner reads. Plain sentences, in a natural sales tone: not the agent's approved
    call lines, which are never recorded in a person's voice. */
export const RECORDING_SCRIPT: readonly RecordedLine[] = [
  { lang: 'en', kind: 'statement', text: 'Good morning, this is a reminder about your motor insurance renewal.' },
  { lang: 'en', kind: 'question', text: 'Is this a good time to talk for a minute?' },
  { lang: 'en', kind: 'statement', text: 'The renewal date is the fifteenth of January, and I can send the details on WhatsApp.' },
  { lang: 'en', kind: 'question', text: 'Would you like me to call back this evening instead?' },
  { lang: 'hi', kind: 'statement', text: 'Namaste, main aapki gaadi ke insurance ke baare mein baat kar raha hoon.' },
  { lang: 'hi', kind: 'question', text: 'Kya aap abhi do minute baat kar sakte hain?' },
  { lang: 'hi', kind: 'statement', text: 'Aapka renewal pandrah January ko hai, aur main details bhej deta hoon.' },
  { lang: 'hi', kind: 'question', text: 'Kya main shaam ko dobara phone karoon?' },
  { lang: 'hinglish', kind: 'statement', text: 'Aapki policy ka renewal due hai, main quote WhatsApp par bhej deta hoon.' },
  { lang: 'hinglish', kind: 'question', text: 'Aapko premium ka reminder kis time par chahiye?' },
  { lang: 'hinglish', kind: 'statement', text: 'Koi baat nahi, main kal subah dobara call kar lunga.' },
  { lang: 'hinglish', kind: 'question', text: 'Kya aap online payment karna prefer karenge?' },
];
