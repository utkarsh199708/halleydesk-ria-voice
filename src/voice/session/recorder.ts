/* Optional recording of both sides of a call, mixed to one mono WAV file. Each side's audio
   is placed at the moment it was heard, so the two voices line up as they did on the call. */
import type { AudioFormat } from '../contracts.js';
import { bytesForMs, convertAudio, pcm16ToSamples, samplesToPcm16, writeWav } from '../audio/index.js';

/** stores a finished recording and returns a reference the report can carry (a path relative to the data folder) */
export type SaveRecording = (name: string, wav: Buffer) => Promise<string>;

interface Piece { atMs: number; pcm: Buffer }

const OUT: AudioFormat = { encoding: 'pcm16', sampleRate: 8000 };

export class Recorder {
  private pieces: Piece[] = [];

  constructor(private format: AudioFormat, private startMs: number) {}

  add(audio: Buffer, atMs: number): void {
    this.pieces.push({ atMs: Math.max(0, atMs - this.startMs), pcm: convertAudio(audio, this.format, OUT) });
  }

  /** the mixed recording as a WAV file */
  wav(): Buffer {
    let total = 0;
    for (const p of this.pieces) total = Math.max(total, bytesForMs(p.atMs, OUT) + p.pcm.length);
    const mix = new Int32Array(total >> 1);
    for (const p of this.pieces) {
      const off = bytesForMs(p.atMs, OUT) >> 1;
      const s = pcm16ToSamples(p.pcm);
      for (let i = 0; i < s.length && off + i < mix.length; i++) mix[off + i] += s[i];
    }
    return writeWav(samplesToPcm16(mix), OUT);
  }
}
