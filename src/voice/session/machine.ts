/* Signs that an answering machine, not a person, picked up: a greeting that runs on without a
   pause, or the beep that invites a message. Used only at the start of a call and only as a
   fallback for carriers that do not detect machines themselves. */
import type { AudioFormat } from '../contracts.js';
import { levelToDb, toSamples } from '../audio/index.js';

export interface BeepOptions {
  format: AudioFormat;
  /** a beep is a steady tone in this band */
  minHz: number;
  maxHz: number;
  /** lasting at least this long */
  minMs: number;
  /** louder than this (dBFS) */
  minDb: number;
}

export const BEEP_DEFAULTS = { minHz: 500, maxHz: 2500, minMs: 160, minDb: -30 } as const;

/**
 * Tone detection by zero crossings: speech changes pitch and timbre from one 20 ms frame to
 * the next, a voicemail beep does not.
 */
export class BeepDetector {
  private runMs = 0;
  private lastHz = 0;
  private o: BeepOptions;

  constructor(o: Partial<BeepOptions> & { format: AudioFormat }) { this.o = { ...BEEP_DEFAULTS, ...o }; }

  /** feed one frame; true once a beep has been heard */
  push(frame: Buffer): boolean {
    const s = toSamples(frame, this.o.format);
    if (s.length < 16) return false;
    let crossings = 0;
    let sum = 0;
    for (let i = 0; i < s.length; i++) {
      sum += s[i] * s[i];
      if (i > 0 && (s[i - 1] < 0) !== (s[i] < 0)) crossings++;
    }
    const ms = (s.length / this.o.format.sampleRate) * 1000;
    const db = levelToDb(Math.sqrt(sum / s.length) / 32768);
    const hz = (crossings / 2) / (ms / 1000);
    const steady = this.lastHz > 0 && Math.abs(hz - this.lastHz) <= Math.max(25, this.lastHz * 0.04);
    const tone = db >= this.o.minDb && hz >= this.o.minHz && hz <= this.o.maxHz;
    if (tone && (steady || this.runMs === 0)) this.runMs += ms;
    else this.runMs = tone ? ms : 0;
    this.lastHz = tone ? hz : 0;
    return this.runMs >= this.o.minMs;
  }
}
