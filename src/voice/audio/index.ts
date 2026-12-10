/* Audio helpers for the voice runtime. Pure functions, no dependencies. Exports are stable:
   the call session builds on them. */
export { linearToMulaw, mulawToLinear, mulawToPcm16, pcm16ToMulaw, MULAW_SILENCE } from './mulaw.js';
export { pcm16ToSamples, samplesToPcm16, toSamples, fromSamples, reencode, rms, rmsDb, levelToDb, peak, normalizeSamples, normalizePcm16, OUTPUT_TARGET_PEAK } from './pcm.js';
export { resampleSamples } from './resample.js';
export { convertAudio, convertPcm16FromRate } from './convert.js';
export { bytesPerSample, bytesPerSecond, durationMs, bytesForMs, silence, splitFrames, joinFrames, sameFormat, describeFormat } from './frames.js';
export { writeWav, readWav, isWav, wavToMulaw, WavError } from './wav.js';
export type { WavAudio } from './wav.js';
export { createVad, VAD_DEFAULTS } from './vad.js';
export type { Vad, VadEvent, VadOptions } from './vad.js';
export { estimateWordTimings, wordsHeard, heardText } from './word-timing.js';
export type { WordTiming } from './word-timing.js';
