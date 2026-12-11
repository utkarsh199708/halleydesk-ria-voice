/* An in-process carrier for tests and for trying the product without a carrier account.

   It "rings", "answers" after a delay (or does not), and connects a MediaStream whose far end
   is a scripted customer: clips of synthetic speech (or real audio) played back in response to
   Ria finishing what she says, silence, or a hang-up. Audio flows in real time on the clock it
   is given, so with a VirtualClock a whole call runs in milliseconds. */
import type { AudioFormat, CallProgress, HttpIn, HttpOut, MediaStream, PlaceCall, TelephonyProvider, WebSocketLike } from '../contracts.js';
import { PHONE_AUDIO } from '../contracts.js';
import { bytesForMs, fromSamples, silence } from '../audio/index.js';
import type { Clock, TimerId } from '../runtime/clock.js';
import type { CarrierInfo, InProcessCarrier } from './types.js';

export type LoopbackStep =
  /** after Ria stops talking, wait afterMs, then say a clip (ms of synthetic speech, or audio in the stream's format) */
  | { say: number | Buffer; afterMs?: number }
  /** start a clip afterMs into Ria's next line (an interruption) */
  | { sayDuring: number | Buffer; afterMs: number }
  /** say nothing this time */
  | { silence: true }
  /** hang up afterMs after Ria stops talking, or during her next line */
  | { hangup: true; afterMs?: number; duringLine?: boolean };

export interface LoopbackScript {
  /** what the network does with the call */
  answer?: 'answer' | 'no_answer' | 'busy' | 'failed';
  answerAfterMs?: number;
  /** the carrier reports that a machine answered */
  machine?: boolean;
  /** an answering-machine greeting of this length starts as soon as the call is answered */
  greetingMs?: number;
  /** a voicemail beep this long after the greeting */
  beepMs?: number;
  steps?: LoopbackStep[];
  /** how long Ria must be quiet before the customer takes a turn */
  idleMs?: number;
}

export interface LoopbackCallStats {
  callId: string;
  /** ms of Ria's audio that reached the customer */
  heardMs: number;
  clears: number;
  hungUpBy: 'ria' | 'customer' | null;
  transferredTo: string | null;
  /** clips the customer said, in order */
  said: number;
  closed: boolean;
}

export interface LoopbackOptions {
  clock: Clock;
  format?: AudioFormat;
  frameMs?: number;
  /** a script per call; the default script answers and stays silent */
  script(callId: string): LoopbackScript;
}

/** synthetic "speech": voiced syllables of about a quarter second with short gaps between them, as real speech has */
export function speechClip(ms: number, format: AudioFormat, level = 0.25): Buffer {
  const n = Math.floor((ms / 1000) * format.sampleRate);
  const s = new Float64Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / format.sampleRate;
    const inSyllable = (t % 0.25) < 0.19 || t > ms / 1000 - 0.06;
    const f0 = 140 + 30 * Math.sin(2 * Math.PI * 3 * t);
    phase += (2 * Math.PI * f0) / format.sampleRate;
    const amp = level * 32767 * (inSyllable ? 1 : 0.01);
    s[i] = amp * (0.6 * Math.sin(phase) + 0.3 * Math.sin(2.1 * phase) + 0.1 * Math.sin(3.3 * phase));
  }
  return fromSamples(s, format.encoding);
}

/** a voicemail beep: a steady 1 kHz tone */
export function beepClip(ms: number, format: AudioFormat): Buffer {
  const n = Math.floor((ms / 1000) * format.sampleRate);
  const s = new Float64Array(n);
  for (let i = 0; i < n; i++) s[i] = 0.5 * 32767 * Math.sin(2 * Math.PI * 1000 * (i / format.sampleRate));
  return fromSamples(s, format.encoding);
}

/** at most this many overdue frames are sent in one go (one second of 20 ms frames) */
const MAX_CATCH_UP_FRAMES = 50;

class LoopbackStream implements MediaStream {
  private audioCbs: ((f: Buffer) => void)[] = [];
  private closeCbs: (() => void)[] = [];
  private out: Buffer[] = [];
  private drainWaiters: (() => void)[] = [];
  private tick: TimerId | null = null;
  private speaking: Buffer | null = null;
  private speakOff = 0;
  private ria = false;
  private quietSince: number;
  private steps: LoopbackStep[];
  /** the customer has taken their turn since Ria last started talking */
  private turnTaken = true;
  private pendingTimer: TimerId | null = null;
  /** an interruption is due or being said: Ria's next line of the same turn does not open a new turn for the
      customer (they are already taking it); her reply after the interruption does */
  private interrupting = false;
  /** clock time the next frame is due: frames are timed from the start, so late timers do not add up */
  private nextFrameAt: number;
  closed = false;
  private linkDown = false;
  private dropCbs: (() => void)[] = [];

  constructor(readonly format: AudioFormat, private clock: Clock, private frameMs: number, private script: LoopbackScript,
    private stats: LoopbackCallStats, private onFarHangup: () => void) {
    this.steps = [...(script.steps ?? [])];
    this.quietSince = clock.now();
    const pre: Buffer[] = [];
    // a machine picks up, then plays its greeting
    if (script.greetingMs) pre.push(silence(300, format), speechClip(script.greetingMs, format));
    if (script.beepMs) pre.push(silence(400, format), beepClip(script.beepMs, format));
    if (pre.length) this.speaking = Buffer.concat(pre);
    this.nextFrameAt = clock.now() + frameMs;
    this.tick = clock.setTimeout(() => this.onTick(), frameMs);
  }

  onAudio(cb: (frame: Buffer) => void): void { this.audioCbs.push(cb); }
  onClose(cb: () => void): void { if (this.closed) cb(); else this.closeCbs.push(cb); }
  onDrop(cb: () => void): void { this.dropCbs.push(cb); }

  /** the network between the customer and the server goes away (RR-225): nothing is heard either way
      and the customer's side stands still until the link is restored */
  dropLink(): void {
    if (this.closed || this.linkDown) return;
    this.linkDown = true;
    this.out = [];
    this.flushDrains();
    for (const cb of this.dropCbs.slice()) cb();
  }
  restoreLink(): void { this.linkDown = false; }

  play(audio: Buffer): void { if (!this.closed && !this.linkDown && audio.length) this.out.push(audio); }

  clear(): void {
    if (this.closed) return;
    this.out = [];
    this.stats.clears++;
    this.flushDrains();
  }

  drained(): Promise<void> {
    if (this.closed || this.out.length === 0) return Promise.resolve();
    return new Promise((r) => this.drainWaiters.push(r));
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.stats.closed = true;
    if (this.tick !== null) this.clock.clearTimeout(this.tick);
    if (this.pendingTimer !== null) this.clock.clearTimeout(this.pendingTimer);
    this.flushDrains();
    for (const cb of this.closeCbs.splice(0)) cb();
  }

  private flushDrains(): void { for (const r of this.drainWaiters.splice(0)) r(); }

  /** one frame of time: Ria's audio is heard, the customer's audio is sent */
  private frame(): void {
    if (this.closed || this.linkDown) return;
    const size = bytesForMs(this.frameMs, this.format);
    // Ria's side
    let need = size;
    while (need > 0 && this.out.length) {
      const head = this.out[0];
      if (head.length <= need) { need -= head.length; this.out.shift(); } else { this.out[0] = head.subarray(need); need = 0; }
    }
    const playedNow = size - need;
    if (playedNow > 0) {
      this.stats.heardMs += this.frameMs * (playedNow / size);
      if (!this.ria) { this.ria = true; this.onRiaStarts(); }
    }
    if (this.out.length === 0) {
      this.flushDrains();
      if (this.ria) { this.ria = false; this.quietSince = this.clock.now(); }
      else if (!this.turnTaken && !this.speaking && this.clock.now() - this.quietSince >= (this.script.idleMs ?? 400)) this.onRiaQuiet();
    }
    // the customer's side
    let f: Buffer;
    if (this.speaking) {
      f = this.speaking.subarray(this.speakOff, this.speakOff + size);
      this.speakOff += size;
      if (this.speakOff >= this.speaking.length) { this.speaking = null; this.speakOff = 0; }
      if (f.length < size) f = Buffer.concat([f, silence(this.frameMs, this.format).subarray(f.length)]);
    } else {
      f = silence(this.frameMs, this.format);
    }
    for (const cb of this.audioCbs) cb(f);
  }

  /** frames are due at fixed times from the start: a late timer is made up by the next one coming
      sooner, and frames a whole frame or more overdue go at once, as a carrier delivers after a stall */
  private onTick(): void {
    this.tick = null;
    let n = 0;
    do {
      this.frame();
      this.nextFrameAt += this.frameMs;
      n++;
    } while (!this.closed && this.clock.now() >= this.nextFrameAt && n < MAX_CATCH_UP_FRAMES);
    if (this.closed) return;
    // stalled for longer than catching up is worth: start counting again from now
    if (this.clock.now() >= this.nextFrameAt) this.nextFrameAt = this.clock.now() + this.frameMs;
    this.tick = this.clock.setTimeout(() => this.onTick(), this.nextFrameAt - this.clock.now());
  }

  private clip(c: number | Buffer): Buffer { return typeof c === 'number' ? speechClip(c, this.format) : c; }

  private onRiaStarts(): void {
    if (this.interrupting && (this.pendingTimer !== null || this.speaking)) return;
    this.interrupting = false;
    this.turnTaken = false;
    const s = this.steps[0];
    if (!s) return;
    if ('sayDuring' in s) {
      this.steps.shift();
      this.turnTaken = true;
      this.interrupting = true;
      this.later(s.afterMs, () => this.startSpeaking(this.clip(s.sayDuring)));
    } else if ('hangup' in s && s.duringLine) {
      this.steps.shift();
      this.turnTaken = true;
      this.later(s.afterMs ?? 200, () => this.hangUp());
    }
  }

  private onRiaQuiet(): void {
    this.turnTaken = true;
    const s = this.steps[0];
    // an interruption waits for Ria's next line
    if (!s || 'sayDuring' in s || ('hangup' in s && s.duringLine)) return;
    this.steps.shift();
    if ('say' in s) this.later(s.afterMs ?? 300, () => this.startSpeaking(this.clip(s.say)));
    else if ('hangup' in s) this.later(s.afterMs ?? 0, () => this.hangUp());
    // silence: say nothing and wait for Ria again
  }

  private startSpeaking(audio: Buffer): void {
    if (this.closed) return;
    this.stats.said++;
    this.speaking = audio;
    this.speakOff = 0;
  }

  private later(ms: number, fn: () => void): void {
    if (this.pendingTimer !== null) this.clock.clearTimeout(this.pendingTimer);
    this.pendingTimer = this.clock.setTimeout(() => { this.pendingTimer = null; fn(); }, ms);
  }

  private hangUp(): void {
    if (this.closed) return;
    this.stats.hungUpBy = 'customer';
    this.close();
    this.onFarHangup();
  }
}

interface LoopCall { callId: string; providerCallId: string; stats: LoopbackCallStats; stream: LoopbackStream | null; timers: TimerId[]; ended: boolean }

export class LoopbackCarrier implements TelephonyProvider, InProcessCarrier, CarrierInfo {
  readonly name = 'loopback';
  readonly frameMs: number;
  private format: AudioFormat;
  private handlers: Parameters<InProcessCarrier['connect']>[0] | null = null;
  private calls = new Map<string, LoopCall>();
  private seq = 0;
  /** what happened on each call, for tests and for the try-it screen */
  readonly stats = new Map<string, LoopbackCallStats>();
  /** numbers are never kept: only how many were dialled */
  dialled = 0;

  constructor(private o: LoopbackOptions) {
    this.format = o.format ?? PHONE_AUDIO;
    this.frameMs = o.frameMs ?? 20;
  }

  connect(h: Parameters<InProcessCarrier['connect']>[0]): void { this.handlers = h; }

  async placeCall(req: PlaceCall): Promise<{ providerCallId: string }> {
    if (!this.handlers) throw new Error('loopback carrier is not connected to a runtime');
    this.dialled++;
    const providerCallId = 'LB' + String(++this.seq).padStart(6, '0');
    const stats: LoopbackCallStats = { callId: req.callId, heardMs: 0, clears: 0, hungUpBy: null, transferredTo: null, said: 0, closed: false };
    this.stats.set(req.callId, stats);
    const call: LoopCall = { callId: req.callId, providerCallId, stats, stream: null, timers: [], ended: false };
    this.calls.set(providerCallId, call);
    const script = this.o.script(req.callId);
    const progress = (p: CallProgress): void => { if (!call.ended) this.handlers?.progress(req.callId, p); };
    const at = (ms: number, fn: () => void): void => { call.timers.push(this.o.clock.setTimeout(fn, ms)); };
    const answer = script.answer ?? 'answer';
    if (answer === 'failed') { at(50, () => { progress({ type: 'failed', reason: 'number not reachable' }); call.ended = true; }); return { providerCallId }; }
    at(200, () => progress({ type: 'ringing' }));
    if (answer === 'busy') at(1_500, () => { progress({ type: 'busy' }); call.ended = true; });
    else if (answer === 'no_answer') at(req.ringSec * 1000, () => { progress({ type: 'no_answer' }); call.ended = true; });
    else {
      at(script.answerAfterMs ?? 2_000, () => {
        progress({ type: 'answered', ...(script.machine ? { machine: true } : {}) });
        const s = new LoopbackStream(this.format, this.o.clock, this.frameMs, script, stats, () => this.ended(call));
        call.stream = s;
        this.handlers?.stream(req.callId, s);
      });
    }
    return { providerCallId };
  }

  /** RR-225: the link to a live call drops for `ms`, then the same call comes back on the same stream.
      The runtime hands it to the session when the session is still waiting; later than its grace time the
      session has already ended the call and the stream is closed. */
  dropLink(callId: string, ms: number): void {
    const call = [...this.calls.values()].find((c) => c.callId === callId);
    const s = call?.stream;
    if (!call || !s || s.closed) return;
    s.dropLink();
    call.timers.push(this.o.clock.setTimeout(() => {
      if (s.closed || call.ended) return;
      s.restoreLink();
      this.handlers?.stream(callId, s);
    }, ms));
  }

  async hangup(providerCallId: string): Promise<void> {
    const call = this.calls.get(providerCallId);
    if (!call || call.ended) return;
    for (const t of call.timers) this.o.clock.clearTimeout(t);
    if (call.stream && !call.stream.closed) { call.stats.hungUpBy = 'ria'; call.stream.close(); }
    this.ended(call);
  }

  async transfer(providerCallId: string, to: string): Promise<void> {
    const call = this.calls.get(providerCallId);
    if (!call || call.ended || !call.stream) throw new Error('no live call to transfer');
    // the team's number, not the customer's, so it may be kept
    call.stats.transferredTo = to;
    call.stream.close();
    this.ended(call);
  }

  async http(_req: HttpIn): Promise<HttpOut> {
    return { status: 404, body: 'The loopback carrier has no webhooks.' };
  }

  attach(_socket: WebSocketLike): Promise<{ callId: string; stream: MediaStream }> {
    return Promise.reject(new Error('The loopback carrier has no audio socket.'));
  }

  private ended(call: LoopCall): void {
    if (call.ended) return;
    call.ended = true;
    this.handlers?.progress(call.callId, { type: 'ended' });
  }
}
