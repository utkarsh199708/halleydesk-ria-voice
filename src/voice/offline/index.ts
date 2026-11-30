/* Offline speech for a demo without a speech-provider key (SPEECH=offline, browser calls over LiveKit only).
   Ria speaks the recordings of the voice pack; the customer's words come from their browser through the
   HeardTextBus. Lines the pack does not have play as a short silence (see tts.ts). */
import type { LangCode } from '../../core/kernel.js';
import { displayText } from '../../core/format.js';
import type { SpeechToText, TextToSpeech } from '../contracts.js';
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
}

export interface OfflineSpeech { stt: SpeechToText; tts: TextToSpeech }

export function createOfflineSpeech(o: OfflineSpeechOptions): OfflineSpeech {
  const tts = new RecordedPackVoice({ packDir: o.packDir, ...(o.onMissing ? { onMissing: o.onMissing } : {}) });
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
