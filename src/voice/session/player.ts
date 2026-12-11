/* Plays one line's audio to the customer in real time, a carrier-sized frame at a time.

   Sending audio no faster than it is heard keeps the carrier's buffer short, so stopping Ria
   when the customer interrupts takes effect at once, and the session always knows how much of
   a line the customer actually heard. */
import type { AudioFormat, MediaStream } from '../contracts.js';
import { bytesForMs, durationMs, splitFrames } from '../audio/index.js';
import type { Clock, TimerId } from '../runtime/clock.js';

export type PlayResult = { kind: 'done'; playedMs: number } | { kind: 'interrupted'; playedMs: number };

export interface PlayerOptions {
  stream: MediaStream;
  clock: Clock;
  frameMs: number;
  /** how far ahead of real time audio may be queued at the carrier */
  leadMs: number;
  /** longest wait for the carrier to confirm the end of playback (marks) after the audio's own length */
  drainGraceMs: number;
  /** called with each frame at the moment it is due to be heard (for the recording) */
  onFrame?: (frame: Buffer, atMs: number) => void;
}

export class Player {
  private active: { stop: (kind: PlayResult['kind']) => void } | null = null;

  constructor(private o: PlayerOptions) {}

  get playing(): boolean { return this.active !== null; }

  /** the call came back on a new stream (RR-225): later lines go there */
  setStream(stream: MediaStream): void { this.o = { ...this.o, stream }; }

  /** stop the line now and drop what the carrier has queued */
  interrupt(): void {
    if (!this.active) return;
    this.o.stream.clear();
    this.active.stop('interrupted');
  }

  /** the line is over before its audio is (a silence standing in for a line the customer's browser said itself, and
      the browser has finished): drop what is queued and report the line as said in full */
  finish(): void {
    if (!this.active) return;
    this.o.stream.clear();
    this.active.stop('done');
  }

  play(audio: Buffer, format: AudioFormat): Promise<PlayResult> {
    if (this.active) throw new Error('a line is already playing');
    const { clock, stream, frameMs } = this.o;
    const frames = audio.length >= bytesForMs(frameMs, format) ? splitFrames(audio, format, frameMs) : [audio];
    const totalMs = durationMs(audio.length, format);
    const leadFrames = Math.max(1, Math.round(this.o.leadMs / frameMs));
    const t0 = clock.now();

    return new Promise<PlayResult>((resolve) => {
      let sent = 0;
      let timer: TimerId | null = null;
      let finished = false;
      const playedMs = (): number => Math.min(totalMs, Math.max(0, clock.now() - t0 - this.o.leadMs));
      const finish = (r: PlayResult): void => {
        if (finished) return;
        finished = true;
        if (timer !== null) clock.clearTimeout(timer);
        this.active = null;
        resolve(r);
      };
      this.active = { stop: (kind) => finish({ kind, playedMs: playedMs() }) };

      const pump = (): void => {
        timer = null;
        if (finished) return;
        // keep `leadFrames` frames queued ahead of the frame being heard now
        const due = Math.floor((clock.now() - t0) / frameMs) + leadFrames;
        while (sent < frames.length && sent < due) {
          const f = frames[sent];
          this.o.onFrame?.(f, t0 + sent * frameMs);
          stream.play(f);
          sent++;
        }
        if (sent < frames.length) {
          timer = clock.setTimeout(pump, frameMs);
          return;
        }
        // all queued: wait for the audio's own length, then for the carrier's confirmation, but not for ever
        const left = Math.max(0, t0 + totalMs - clock.now());
        timer = clock.setTimeout(() => {
          timer = clock.setTimeout(() => finish({ kind: 'done', playedMs: totalMs }), this.o.drainGraceMs);
          stream.drained().then(() => finish({ kind: 'done', playedMs: totalMs }), () => finish({ kind: 'done', playedMs: totalMs }));
        }, left);
      };
      pump();
    });
  }
}
