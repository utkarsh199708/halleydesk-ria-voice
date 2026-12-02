/* When the customer's browser speaks one of Ria's lines itself (offline speech: a line the voice pack has no recording
   of), per call. The carrier gives every line it sends a key, notes the ones sent unvoiced, and reads the browser's
   VOICE_TOPIC messages ('speaking', 'done'). From these:
   - the call session ends an unvoiced line when the browser says it is done, not when the estimated silence ends
     (a natural voice may take much longer, or less), see FarEndVoice;
   - the carrier does not pass on the customer's microphone while the browser speaks and for a short tail after it:
     on a laptop with speakers the microphone hears Ria's voice, and the server would take it for the customer;
   - the call session takes the customer's final words (HEARD_TOPIC) as their turn the moment they arrive (words(),
     onWords), instead of waiting for the end of the sound on the microphone.

   All the unvoiced lines of a turn are sent at once (each with its key and seq), and the browser speaks them back to
   back: the session waits for the 'done' of the last one. The page may say 'speaking' and 'done' for every line, or
   only 'speaking' for the first and 'done' for the last: a line still queued behind one being spoken is being spoken
   too, as far as the customer's microphone and the session's wait are concerned.

   The browser speaks its lines in the order it gets them, so a message without a key (or with a key this call never
   sent) is taken as about the oldest line it can be about, and a line starting or finishing means every earlier line
   is over, and a line finishing with another queued behind it means the browser has gone on to that one. A 'speaking'
   never followed by 'done' (the page was closed, its voice stopped) stops counting after SPEAKING_MAX_MS for each line
   it still had to say, so the customer is never shut out for good. */
import type { Clock } from '../runtime/clock.js';
import type { FarEndVoice, FarEndLine } from '../session/types.js';
import type { VoiceMessage } from './contracts.js';

/** a line the browser has been speaking for longer than this no longer holds back the customer's microphone */
export const SPEAKING_MAX_MS = 30_000;
/** the customer's microphone is held back this long after the browser's voice stops (the room's echo dies away; a
    natural voice's echo is gone well within it, and the session listens on the customer's words, not this audio) */
export const ECHO_TAIL_MS = 120;
/** unvoiced lines remembered per call */
const KEEP_LINES = 20;

interface SentLine { key: string; state: Exclude<FarEndLine, 'none'>; startedAt: number }

/** the customer's final words arrived from the browser (spoken or typed) */
export interface WordsArrived { source: 'speech' | 'typed' }

export class BrowserVoice implements FarEndVoice {
  private seq = 0;
  private lines: SentLine[] = [];
  private quietUntil = 0;
  private cbs = new Set<() => void>();
  private heardFrom = false;
  private wordCbs = new Set<(w: WordsArrived) => void>();

  constructor(private clock: Clock) {}

  get reports(): boolean { return this.heardFrom; }

  /** a line is sent to the browser: its key; an unvoiced line is one the browser will speak */
  sent(voiced: boolean): string { return this.sentLine(voiced).key; }

  /** a line is sent to the browser: its key and its number in the call (1, 2, ...: the order the browser keeps) */
  sentLine(voiced: boolean): { key: string; seq: number } {
    const seq = ++this.seq;
    const key = 'L' + seq;
    if (!voiced) {
      this.lines.push({ key, state: 'queued', startedAt: 0 });
      if (this.lines.length > KEEP_LINES) this.lines.splice(0, this.lines.length - KEEP_LINES);
      this.changed();
    }
    return { key, seq };
  }

  /** the customer's final words arrived: true when someone (the call session) takes them as the customer's turn */
  words(w: WordsArrived): boolean {
    if (!this.wordCbs.size) return false;
    for (const cb of [...this.wordCbs]) {
      try { cb(w); } catch { /* a listener's failure must not stop the others */ }
    }
    return true;
  }

  onWords(cb: (w: WordsArrived) => void): () => void {
    this.wordCbs.add(cb);
    return () => { this.wordCbs.delete(cb); };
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
      else if (m.state === 'done') {
        line.state = 'done';
        // the browser speaks its queue back to back: the next line starts as this one ends
        const next = this.lines[i + 1];
        if (next && next.state === 'queued') { next.state = 'speaking'; next.startedAt = now; }
      }
    }
    if (m.state === 'done') this.quietUntil = now + ECHO_TAIL_MS;
    this.changed();
  }

  /** the last line sent; still queued behind a line the browser is speaking, it counts as being spoken */
  lastLine(): FarEndLine {
    if (!this.lines.length) return 'none';
    const last = this.lines[this.lines.length - 1].state;
    return last === 'queued' && this.lines.some((l) => l.state === 'speaking') ? 'speaking' : last;
  }

  onChange(cb: () => void): () => void {
    this.cbs.add(cb);
    return () => { this.cbs.delete(cb); };
  }

  /** the browser is speaking one of Ria's lines (or its echo is dying away): the customer's microphone is not heard */
  get speaking(): boolean {
    const now = this.clock.now();
    if (now < this.quietUntil) return true;
    // a line being spoken holds the microphone for SPEAKING_MAX_MS, and for as long again for each line queued behind it
    return this.lines.some((l, i) => l.state === 'speaking'
      && now - l.startedAt < SPEAKING_MAX_MS * (1 + this.lines.slice(i + 1).filter((x) => x.state === 'queued').length));
  }

  private changed(): void {
    for (const cb of [...this.cbs]) {
      try { cb(); } catch { /* a listener's failure must not stop the others */ }
    }
  }
}
