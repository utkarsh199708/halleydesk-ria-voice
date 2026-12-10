/* A very light room tone under the voice (RR-282), so the silences of a call do not sound like a
   dead line. It is low-passed noise far below the level at which the voice-activity detector
   starts to notice sound, and it is added only to what Ria plays: customer audio is never
   touched, so speech recognition hears the same audio with or without it.

   Config: enabled (default off until someone has listened to it on a real call) and the level in
   dBFS, held at or below -58 dBFS RMS because the energy detector's own floor is -55 dBFS. */
import { z } from 'zod';
import type { AudioFormat } from '../contracts.js';
import { fromSamples, toSamples } from './pcm.js';

export const MAX_ROOM_TONE_DB = -58;

export const RoomToneSchema = z.object({
  enabled: z.boolean().default(false),
  /** RMS level of the tone, dBFS */
  levelDb: z.number().min(-90).max(MAX_ROOM_TONE_DB).default(-64),
}).strict();
export type RoomToneConfig = z.infer<typeof RoomToneSchema>;

export function parseRoomTone(input: unknown): RoomToneConfig {
  const r = RoomToneSchema.safeParse(input ?? {});
  if (!r.success) throw new RangeError('room tone: ' + r.error.issues[0].path.join('.') + ': ' + r.error.issues[0].message + ' (the tone must stay at or below ' + MAX_ROOM_TONE_DB + ' dBFS)');
  return r.data;
}

/** deterministic low-passed noise of `samples` length at the given RMS level (dBFS) */
export function roomToneSamples(samples: number, levelDb: number, seed = 1): Float64Array {
  const out = new Float64Array(samples);
  let state = seed >>> 0 || 1;
  let lp = 0;
  let sum = 0;
  for (let i = 0; i < samples; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const white = state / 4294967296 - 0.5;
    lp += 0.08 * (white - lp); // low-pass: soft, like air handling and distance, not hiss
    out[i] = lp;
    sum += lp * lp;
  }
  const rmsNow = Math.sqrt(sum / Math.max(1, samples)) || 1;
  const target = 32768 * Math.pow(10, levelDb / 20);
  const gain = target / rmsNow;
  for (let i = 0; i < samples; i++) out[i] *= gain;
  return out;
}

/** add the tone under `audio` (any supported format); returns `audio` itself when switched off */
export function mixRoomTone(audio: Buffer, format: AudioFormat, cfg: RoomToneConfig, seed = 1): Buffer {
  if (!cfg.enabled || audio.length === 0) return audio;
  const s = toSamples(audio, format);
  const tone = roomToneSamples(s.length, Math.min(cfg.levelDb, MAX_ROOM_TONE_DB), seed);
  const mixed = new Int16Array(s.length);
  for (let i = 0; i < s.length; i++) mixed[i] = Math.max(-32768, Math.min(32767, Math.round(s[i] + tone[i])));
  return fromSamples(mixed, format.encoding);
}

