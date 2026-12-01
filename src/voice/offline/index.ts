/* Offline speech for a demo without a speech-provider key (SPEECH=offline, browser calls over LiveKit only).
   Ria speaks the recordings of the voice pack; the customer's words come from their browser through the
   HeardTextBus. Lines the pack does not have play as silence (see tts.ts); the line event and the LiveKit
   caption then carry `voiced: false`, and the customer's browser speaks the line with its own speech synthesis.

   Offline speech ignores an agent's voice and speech-to-text settings: there is only the recorded pack and the
   browser's words (a prompted agent's lines are all new, so the browser speaks every one of them). */
import type { LangCode } from '../../core/kernel.js';
import { displayText } from '../../core/format.js';
import type { LineAudio, SpeechToText, TextToSpeech, Voice } from '../contracts.js';
import type { HeardTextBus } from '../livekit/contracts.js';
import type { Clock } from '../runtime/clock.js';
import { stripMarkup } from '../text/index.js';
import { loadPack, packLang } from './pack.js';
import { BrowserHeardStt } from './stt.js';
import { RecordedPackVoice, type MissingLine } from './tts.js';

export { BrowserHeardStt } from './stt.js';
export { RecordedPackVoice } from './tts.js';
export type { MissingLine, MissingReason, PackSynthesized, RecordedPackVoiceOptions } from './tts.js';
export { loadPack, normaliseLine, PackIndex } from './pack.js';
export type { PackClip, PackLang, PackLoad, VoicePack } from './pack.js';

export interface OfflineSpeechOptions {
  /** the recorded voice pack: a folder holding index.json and <lang>/<clip> files (tools/voice-pack.mjs) */
  packDir: string;
  /** the customer's words as their browser recognised or typed them */
  heard: HeardTextBus;
  /** how long to wait for the browser's words after the customer stops speaking, ms (default 2500) */
  waitMs?: number;
  /** the clock the heard-text bus stamps messages with (the carrier's); the machine's clock by default */
  clock?: Clock;
  /** told about each line that had no recording and played as silence */
  onMissing?: (m: MissingLine) => void;
  /** how long a line with no recording lasts (see browserSpeechMs); a short fixed silence by default */
  silenceFor?: (text: string, lang: LangCode) => number;
}

export interface OfflineSpeech { stt: SpeechToText; tts: RecordedPackVoice }

export function createOfflineSpeech(o: OfflineSpeechOptions): OfflineSpeech {
  const tts = new RecordedPackVoice({ packDir: o.packDir, ...(o.onMissing ? { onMissing: o.onMissing } : {}), ...(o.silenceFor ? { silenceFor: o.silenceFor } : {}) });
  const stt = new BrowserHeardStt(o.heard, { ...(o.waitMs === undefined ? {} : { waitMs: o.waitMs }), ...(o.clock ? { clock: o.clock } : {}) });
  return { stt, tts };
}

/** how many recorded lines the pack has for a language; 0 when the pack or the language is not there */
export function packCoverage(packDir: string, lang: LangCode): number {
  const loaded = loadPack(packDir);
  if (!loaded.ok) return 0;
  return packLang(loaded.pack, lang)?.clips.size ?? 0;
}

/**
 * The text to look a line up by, for createVoice's `prepare` when speech is offline: the line as the
 * transcript shows it (digit markers and phoneme links removed), which is how the pack is keyed. Without it
 * the voice facade hands over spelled-out numbers; those are matched too, but less exactly.
 */
export function offlineLineText(speak: string, _lang?: LangCode): string {
  return displayText(stripMarkup(speak));
}

/** about how long a browser's speech synthesis takes to say a line at its normal rate, ms */
export function browserSpeechMs(text: string, _lang?: LangCode): number {
  const chars = [...displayText(stripMarkup(String(text ?? '')))].length;
  return Math.max(600, Math.min(20_000, 500 + chars * 75));
}

/** LineAudio, plus whether it is a recording (false: silence stood in, and the browser should speak the line) */
export type VoicedLineAudio = LineAudio & { voiced: boolean };

/**
 * The voice facade over the recorded pack, with each line's audio marked `voiced` when the pack had a recording
 * of it. The call session puts the flag on its line events. `prepare` must be the facade's own (offlineLineText).
 */
export function withVoicedFlag<V extends Voice>(voice: V, tts: RecordedPackVoice, prepare: (speak: string, lang: LangCode) => string = offlineLineText): V {
  const voiced = (lang: LangCode, speak: string): boolean => {
    try {
      const text = prepare(speak, lang).trim();
      return !!text && tts.supports(lang) && !!tts.find(lang, text);
    } catch { return false; }
  };
  return {
    ...voice,
    lineAudio: async (line, scope): Promise<VoicedLineAudio> => {
      const la = await voice.lineAudio(line, scope);
      return { ...la, voiced: voiced(line.lang, line.speak) };
    },
  };
}
