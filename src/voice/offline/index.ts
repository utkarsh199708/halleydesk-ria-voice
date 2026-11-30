/* Offline speech for a demo without a speech-provider key (SPEECH=offline, browser calls over LiveKit only).
   STUB: replaced by the real implementation (agent B). The signature is the contract. */
import type { SpeechToText, TextToSpeech } from '../contracts.js';
import type { HeardTextBus } from '../livekit/contracts.js';

export interface OfflineSpeechOptions {
  /** the recorded voice pack: a folder holding index.json and <lang>/<clip> files (tools/voice-pack.mjs) */
  packDir: string;
  /** the customer's words as their browser recognised or typed them */
  heard: HeardTextBus;
  /** how long to wait for the browser's words after the customer stops speaking, ms (default 2500) */
  waitMs?: number;
}

export interface OfflineSpeech { stt: SpeechToText; tts: TextToSpeech }

export function createOfflineSpeech(_o: OfflineSpeechOptions): OfflineSpeech {
  throw new Error('Offline speech is not built yet');
}
