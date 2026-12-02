/* When the customer's browser speaks one of Ria's lines itself (offline speech: a line the voice pack has no recording
   of), per call. The carrier gives every line it sends a key, notes the ones sent unvoiced, and reads the browser's
   VOICE_TOPIC messages ('speaking', 'done'). From these:
   - the call session ends an unvoiced line when the browser says it is done, not when the estimated silence ends
     (a natural voice may take much longer, or less), see FarEndVoice;
   - the carrier does not pass on the customer's microphone while the browser speaks and for a short tail after it:
     on a laptop with speakers the microphone hears Ria's voice, and the server would take it for the customer.

   The browser speaks its lines in the order it gets them, so a message without a key (or with a key this call never
   sent) is taken as about the oldest line it can be about, and a line starting or finishing means every earlier line
   is over. A 'speaking' never followed by 'done' (the page was closed, its voice stopped) stops counting after
   SPEAKING_MAX_MS, so the customer is never shut out for good. */
import type { Clock } from '../runtime/clock.js';
import type { FarEndVoice, FarEndLine } from '../session/types.js';
import type { VoiceMessage } from './contracts.js';

/** a line the browser has been speaking for longer than this no longer holds back the customer's microphone */
export const SPEAKING_MAX_MS = 30_000;
/** the customer's microphone is held back this long after the browser's voice stops (the room's echo dies away) */
export const ECHO_TAIL_MS = 300;
/** unvoiced lines remembered per call */
const KEEP_LINES = 20;

interface SentLine { key: string; state: Exclude<FarEndLine, 'none'>; startedAt: number }

export class BrowserVoice implements FarEndVoice {
  private seq = 0;
  private lines: SentLine[] = [];
  private quietUntil = 0;
  private cbs = new Set<() => void>();
  private heardFrom = false;

  constructor(private clock: Clock) {}

  get reports(): boolean { return this.heardFrom; }

  /** a line is sent to the browser: its key; an unvoiced line is one the browser will speak */
  sent(voiced: boolean): string {
    const key = 'L' + ++this.seq;
    if (!voiced) {
      this.lines.push({ key, state: 'queued', startedAt: 0 });
      if (this.lines.length > KEEP_LINES) this.lines.splice(0, this.lines.length - KEEP_LINES);
      this.changed();
    }
    return key;
  }

  /** a VOICE_TOPIC message from the browser */
  message(m: VoiceMessage): void {
    this.heardFrom = true;
    const now = this.clock.now();
    let i = m.key ? this.lines.findIndex((l) => l.key === m.key) : -1;
    if (i < 0) {
      i = m.state === 'speaking'
        ? this.lines.findIndex((l) => l.state === 'queued')
        : this.lines.findIndex((l) => l.state !== 'done');
    }
    if (i >= 0) {
      for (let j = 0; j < i; j++) this.lines[j].state = 'done';
      const line = this.lines[i];
      if (m.state === 'speaking' && line.state === 'queued') { line.state = 'speaking'; line.startedAt = now; }
      else if (m.state === 'done') line.state = 'done';
    }
    if (m.state === 'done') this.quietUntil = now + ECHO_TAIL_MS;
    this.changed();
  }

  lastLine(): FarEndLine {
    return this.lines.length ? this.lines[this.lines.length - 1].state : 'none';
  }

  onChange(cb: () => void): () => void {
    this.cbs.add(cb);
    return () => { this.cbs.delete(cb); };
  }

  /** the browser is speaking one of Ria's lines (or its echo is dying away): the customer's microphone is not heard */
  get speaking(): boolean {
    const now = this.clock.now();
    if (now < this.quietUntil) return true;
    return this.lines.some((l) => l.state === 'speaking' && now - l.startedAt < SPEAKING_MAX_MS);
  }

  private changed(): void {
    for (const cb of [...this.cbs]) {
      try { cb(); } catch { /* a listener's failure must not stop the others */ }
    }
  }
}
