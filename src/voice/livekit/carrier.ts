/* LiveKit as an in-process carrier for the native runtime. One call is one LiveKit room, roomName(callId). Ria
   joins it from this process; the customer is a browser (mode 'browser', nobody is dialled) or a phone line
   joined through a SIP trunk (mode 'sip'). The customer's audio and Ria's audio are bridged into a MediaStream
   of 16 kHz PCM16 in 20 ms frames, so the call session runs exactly as it does on any other carrier.

   Browser calls with offline speech: the browser speaks the lines Ria's side has no recording of, and says on
   VOICE_TOPIC when it starts and finishes each, and when it stopped one because the customer spoke over Ria
   ('stopped'); the stream offers that to the call session as `farEnd` and gives the session silence instead of the
   customer's microphone while the browser speaks (see browser-voice.ts). The browser's
   final words (HEARD_TOPIC) go on the bus and are announced to the session (farEnd.onWords), which takes them as the
   customer's turn at once.

   The number to dial is handed to LiveKit in SIP mode and is otherwise ignored; it is never logged, and neither
   is a token. Log entries carry the call id and the room name only. */
import { z } from 'zod';
import type { AudioFormat, CallProgress, HttpIn, HttpOut, MediaStream, PlaceCall, TelephonyProvider, WebSocketLike } from '../contracts.js';
import { NotConfiguredError } from '../contracts.js';
import { bytesForMs, resampleSamples, samplesToPcm16, silence } from '../audio/index.js';
import { realClock, type Clock, type TimerId } from '../runtime/clock.js';
import { errorText, silentLog, type VoiceLog } from '../runtime/log.js';
import { speechClip } from '../telephony/loopback.js';
import { CarrierError, type CarrierInfo, type InProcessCarrier } from '../telephony/types.js';
import {
  CUSTOMER_IDENTITY, HEARD_TOPIC, LINE_TOPIC, RIA_IDENTITY, roomName, VOICE_TOPIC,
  type HeardMessage, type HeardTextBus, type LineMessage, type LiveKitCalls, type LiveKitJoin, type LiveKitMode, type LiveKitSettings,
  type VoiceMessage,
} from './contracts.js';
import { BrowserVoice } from './browser-voice.js';
import { MemoryHeardBus } from './heard-bus.js';
import { safeText, SipDialError, type AudioOut, type JoinedRoom, type LiveKitSdk, type RoomEvents } from './sdk.js';

/** what the stream carries both ways */
export const LIVEKIT_AUDIO: AudioFormat = { encoding: 'pcm16', sampleRate: 16000 };
const FRAME_MS = 20;
const FRAME_SAMPLES = (LIVEKIT_AUDIO.sampleRate * FRAME_MS) / 1000;

export interface LiveKitCarrierOptions {
  settings: LiveKitSettings;
  sdk: LiveKitSdk;
  clock?: Clock;
  log?: VoiceLog;
  /** the browser's words (one is made when absent) */
  heard?: HeardTextBus;
  /** how long a browser's join token is valid, seconds (default 600) */
  joinTtlSec?: number;
  /** length of the voiced audio put into the customer's side when they type an answer (default 600 ms) */
  typedSpeechMs?: number;
  /** mode 'sip': LiveKit's own limit on the call, as a backstop if this process stops mid-call */
  maxCallSec?: number;
  /** longest wait for LiveKit to open the room and let Ria in, ms (default 10 s); an unreachable server fails the call */
  openTimeoutMs?: number;
  /** browser calls: after Ria leaves, give the customer's browser this long to leave by itself before the room is
      deleted under it (deleting first makes the browser log connection errors). 0 deletes at once (the default). */
  roomCloseGraceMs?: number;
}

const OPEN_TIMEOUT_MS = 10_000;

class OpenTimeout extends Error {
  constructor(ms: number) {
    super('LiveKit did not respond within ' + Math.round(ms / 1000) + ' s; check that the LiveKit server (LIVEKIT_URL) is running and reachable from this server');
    this.name = 'OpenTimeout';
  }
}

/* ---------- the customer's words from the browser ---------- */

/** the longest text accepted from a browser */
export const HEARD_MAX_CHARS = 500;
const HEARD_MAX_BYTES = 8 * 1024;
const heardSchema = z.object({
  text: z.string().transform((s) => s.trim()).pipe(z.string().min(1).max(HEARD_MAX_CHARS)),
  lang: z.string().regex(/^[a-z]{2,3}$/).optional(),
  source: z.enum(['speech', 'typed']),
});

/** a HEARD_TOPIC payload as a HeardMessage, or null when it is not one */
export function parseHeard(payload: Uint8Array): HeardMessage | null {
  if (payload.length === 0 || payload.length > HEARD_MAX_BYTES) return null;
  let raw: unknown;
  try { raw = JSON.parse(new TextDecoder().decode(payload)); } catch { return null; }
  const r = heardSchema.safeParse(raw);
  if (!r.success) return null;
  return { text: r.data.text, source: r.data.source, ...(r.data.lang ? { lang: r.data.lang } : {}) };
}

const VOICE_MAX_BYTES = 1024;
const voiceSchema = z.object({
  state: z.enum(['speaking', 'done', 'stopped']),
  key: z.string().max(64).optional(),
  at: z.number().finite().optional(),
});

/** a VOICE_TOPIC payload as a VoiceMessage, or null when it is not one */
export function parseVoice(payload: Uint8Array): VoiceMessage | null {
  if (payload.length === 0 || payload.length > VOICE_MAX_BYTES) return null;
  let raw: unknown;
  try { raw = JSON.parse(new TextDecoder().decode(payload)); } catch { return null; }
  const r = voiceSchema.safeParse(raw);
  if (!r.success) return null;
  return { state: r.data.state, ...(r.data.key ? { key: r.data.key } : {}), ...(r.data.at !== undefined ? { at: r.data.at } : {}) };
}

/* ---------- SIP outcomes ---------- */

/** a SIP final response for a call that did not connect, as CallProgress */
export function sipFailureProgress(sipStatus: number | undefined, message: string): CallProgress {
  switch (sipStatus) {
    case 486: case 600: case 603: return { type: 'busy' };
    case 408: case 480: case 487: return { type: 'no_answer' };
    case 404: case 410: case 484: case 604: return { type: 'failed', reason: 'number not reachable (SIP ' + sipStatus + ')' };
    default: return { type: 'failed', reason: sipStatus ? 'SIP ' + sipStatus : message };
  }
}

/* ---------- the audio of one live call ---------- */

class LiveKitStream implements MediaStream {
  readonly format = LIVEKIT_AUDIO;
  private audioCbs: ((f: Buffer) => void)[] = [];
  private closeCbs: (() => void)[] = [];
  /* Ria's side: frames not yet handed to the track, and whether one is being handed over now */
  private queue: Int16Array[] = [];
  private pumping = false;
  /** goes up on every clear(), so audio handed over before an interruption is dropped again */
  private gen = 0;
  private drainWaiters: (() => void)[] = [];
  /* the customer's side: samples gathered into whole frames */
  private pending = new Int16Array(0);
  /** synthetic voiced audio standing in for a typed answer; while it plays, the customer's own audio is dropped */
  private inject: { audio: Buffer; off: number; t0: number; timer: TimerId | null } | null = null;
  closed = false;

  /** browser calls: when the customer's browser speaks Ria's lines itself (the call session reads it) */
  readonly farEnd?: BrowserVoice;

  constructor(private out: AudioOut, private clock: Clock, private log: VoiceLog, private callId: string, private onClosed: () => void, farEnd?: BrowserVoice) {
    if (farEnd) this.farEnd = farEnd;
  }

  onAudio(cb: (frame: Buffer) => void): void { this.audioCbs.push(cb); }
  onClose(cb: () => void): void { if (this.closed) cb(); else this.closeCbs.push(cb); }

  play(audio: Buffer): void {
    if (this.closed || audio.length < 2) return;
    const n = audio.length >> 1;
    for (let i = 0; i < n; i += FRAME_SAMPLES) {
      const len = Math.min(FRAME_SAMPLES, n - i);
      const f = new Int16Array(len);
      for (let j = 0; j < len; j++) f[j] = audio.readInt16LE((i + j) * 2);
      this.queue.push(f);
    }
    void this.pump();
  }

  clear(): void {
    if (this.closed) return;
    this.gen++;
    this.queue = [];
    this.safeClear();
    this.flushDrains();
  }

  drained(): Promise<void> {
    if (this.closed) return Promise.resolve();
    return new Promise((r) => { this.drainWaiters.push(r); this.checkDrain(); });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.queue = [];
    this.stopInject();
    this.flushDrains();
    for (const cb of this.closeCbs.splice(0)) {
      try { cb(); } catch (e) { this.log.warn({ callId: this.callId, err: errorText(e) }, 'stream close listener failed'); }
    }
    this.onClosed();
  }

  /** the customer's audio as the room delivers it, in any rate and channel count */
  pushInbound(samples: Int16Array, sampleRate: number, channels: number): void {
    if (this.closed || this.inject) return;
    let mono = samples;
    if (channels > 1) {
      mono = new Int16Array(Math.floor(samples.length / channels));
      for (let i = 0; i < mono.length; i++) {
        let sum = 0;
        for (let c = 0; c < channels; c++) sum += samples[i * channels + c];
        mono[i] = Math.round(sum / channels);
      }
    }
    if (sampleRate !== LIVEKIT_AUDIO.sampleRate) mono = resampleSamples(mono, sampleRate, LIVEKIT_AUDIO.sampleRate);
    /* while the browser speaks one of Ria's lines, its microphone hears her voice from the speakers: the session gets
       silence of the same length instead, so its timing goes on and nothing it hears is taken for the customer */
    if (this.farEnd?.speaking) mono = new Int16Array(mono.length);
    const all = new Int16Array(this.pending.length + mono.length);
    all.set(this.pending, 0);
    all.set(mono, this.pending.length);
    let off = 0;
    while (all.length - off >= FRAME_SAMPLES) {
      this.emit(samplesToPcm16(all.subarray(off, off + FRAME_SAMPLES)));
      off += FRAME_SAMPLES;
    }
    this.pending = all.slice(off);
  }

  /** play `audio` (in the stream's format) into the customer's side in real time, in place of their own audio */
  injectInbound(audio: Buffer): void {
    if (this.closed) return;
    this.stopInject();
    this.pending = new Int16Array(0);
    this.inject = { audio, off: 0, t0: this.clock.now(), timer: null };
    this.injectTick();
  }

  private injectTick(): void {
    const j = this.inject;
    if (!j || this.closed) return;
    j.timer = null;
    const size = bytesForMs(FRAME_MS, LIVEKIT_AUDIO);
    // frames are due at fixed times from the start, so a late timer is made up at once
    const due = (Math.floor((this.clock.now() - j.t0) / FRAME_MS) + 1) * size;
    while (j.off < j.audio.length && j.off < due) {
      let f = j.audio.subarray(j.off, j.off + size);
      if (f.length < size) f = Buffer.concat([f, silence(FRAME_MS, LIVEKIT_AUDIO).subarray(f.length)]);
      j.off += size;
      this.emit(f);
    }
    if (j.off >= j.audio.length) { this.inject = null; return; }
    j.timer = this.clock.setTimeout(() => this.injectTick(), FRAME_MS);
  }

  private stopInject(): void {
    if (this.inject?.timer != null) this.clock.clearTimeout(this.inject.timer);
    this.inject = null;
  }

  private emit(frame: Buffer): void {
    for (const cb of this.audioCbs) cb(frame);
  }

  /** hands queued frames to the track one at a time; the track takes a frame only when its short buffer has
      room, so this runs at the pace the customer hears */
  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (!this.closed && this.queue.length) {
        const f = this.queue.shift()!;
        const g = this.gen;
        try {
          await this.out.capture(f);
        } catch (e) {
          this.log.warn({ callId: this.callId, err: errorText(e) }, 'audio frame could not be sent to the room');
        }
        // an interruption came while this frame was being handed over: it went in after the clear, so clear again
        if (g !== this.gen) this.safeClear();
      }
    } finally {
      this.pumping = false;
    }
    this.checkDrain();
  }

  private checkDrain(): void {
    if (!this.drainWaiters.length || this.queue.length || this.pumping) return;
    const g = this.gen;
    const done = (): void => { if (g === this.gen && !this.queue.length && !this.pumping) this.flushDrains(); };
    this.out.waitForPlayout().then(done, done);
  }

  private safeClear(): void {
    try { this.out.clear(); } catch (e) { this.log.warn({ callId: this.callId, err: errorText(e) }, 'queued audio could not be cleared'); }
  }

  private flushDrains(): void { for (const r of this.drainWaiters.splice(0)) r(); }
}

/* ---------- the carrier ---------- */

type CallState = 'starting' | 'waiting' | 'live' | 'ended';

interface LkCall {
  callId: string;
  room: string;
  ringSec: number;
  state: CallState;
  /** placeCall has returned, so the runtime knows the call's provider id */
  placed: boolean;
  joined: JoinedRoom | null;
  customerIn: boolean;
  customerAudio: boolean;
  /** mode 'sip': the phone was picked up */
  sipAnswered: boolean;
  ringingSent: boolean;
  stream: LiveKitStream | null;
  /** the lines the customer's browser speaks itself, and when it speaks them */
  voice: BrowserVoice;
  timers: TimerId[];
  closing: Promise<void> | null;
}

export class LiveKitCarrier implements TelephonyProvider, InProcessCarrier, CarrierInfo, LiveKitCalls {
  readonly name = 'livekit';
  readonly frameMs = FRAME_MS;
  readonly mode: LiveKitMode;
  readonly heard: HeardTextBus;
  /** mode 'sip' only: a browser call has no phone line to pass on */
  readonly transfer?: (providerCallId: string, to: string) => Promise<void>;
  private handlers: Parameters<InProcessCarrier['connect']>[0] | null = null;
  private calls = new Map<string, LkCall>();
  private byRoom = new Map<string, LkCall>();
  private clock: Clock;
  private log: VoiceLog;

  constructor(private o: LiveKitCarrierOptions) {
    this.mode = o.settings.mode;
    this.heard = o.heard ?? new MemoryHeardBus(o.clock ? { clock: o.clock } : {});
    this.clock = o.clock ?? realClock();
    this.log = o.log ?? silentLog;
    if (this.mode === 'sip') this.transfer = (pid, to) => this.transferCall(pid, to);
  }

  connect(h: Parameters<InProcessCarrier['connect']>[0]): void { this.handlers = h; }

  /** calls whose room is open (tests and diagnostics) */
  openCalls(): number { return this.calls.size; }

  async placeCall(req: PlaceCall): Promise<{ providerCallId: string }> {
    if (!this.handlers) throw new Error('the LiveKit carrier is not connected to a runtime');
    if (this.mode === 'sip' && !this.o.settings.sipTrunkId) throw new NotConfiguredError('The LiveKit outbound SIP trunk (LIVEKIT_SIP_TRUNK_ID)');
    if (this.calls.has(req.callId)) throw new CarrierError('livekit', 409, 'this call already has a room');
    const room = roomName(req.callId);
    const call: LkCall = {
      callId: req.callId, room, ringSec: req.ringSec, state: 'starting', placed: false, joined: null,
      customerIn: false, customerAudio: false, sipAnswered: false, ringingSent: false, stream: null, voice: new BrowserVoice(this.clock), timers: [], closing: null,
    };
    this.calls.set(call.callId, call);
    this.byRoom.set(room, call);
    const limitMs = this.o.openTimeoutMs ?? OPEN_TIMEOUT_MS;
    let joining: Promise<JoinedRoom> | null = null;
    try {
      // the room outlives the ring time a little, so a browser that is slow to connect still finds it
      await this.within(this.o.sdk.createRoom(room, { emptyTimeoutSec: req.ringSec + 60, departureTimeoutSec: 10 }), limitMs);
      joining = this.o.sdk.join(room, RIA_IDENTITY, this.roomEvents(call), { sampleRate: LIVEKIT_AUDIO.sampleRate });
      const joined = await this.within(joining, limitMs);
      // hung up while the room was being opened: the room was closed without Ria in it, so she leaves now
      if (call.state === 'ended') {
        await this.closeRoom(call, joined);
        return { providerCallId: room };
      }
      call.joined = joined;
    } catch (e) {
      this.log.error({ callId: call.callId, room, err: safeText(errorText(e)) }, 'LiveKit call room could not be opened');
      // a join that completes after the time limit leaves again at once
      if (joining) joining.then((j) => j.leave()).catch(() => undefined);
      // not awaited: an unreachable LiveKit would hold the call slot through the room deletion as well
      void this.end(call);
      throw new CarrierError('livekit', 0, e instanceof OpenTimeout ? e.message : 'the call room could not be opened: ' + safeText(errorText(e)));
    }
    call.state = 'waiting';
    this.log.info({ callId: call.callId, room, mode: this.mode }, 'LiveKit call room open');
    if (this.mode === 'browser') {
      call.timers.push(this.clock.setTimeout(() => {
        if (call.state !== 'waiting') return;
        this.log.info({ callId: call.callId, room }, 'nobody joined the LiveKit call in time');
        this.report(call, { type: 'no_answer' });
        void this.end(call);
      }, req.ringSec * 1000));
    } else {
      this.dial(call, req);
    }
    call.placed = true;
    // reported after the runtime has the call's provider id
    call.timers.push(this.clock.setTimeout(() => { this.ringing(call); this.maybeAnswer(call); }, 0));
    return { providerCallId: room };
  }

  /** p, or an OpenTimeout when LiveKit takes longer than ms */
  private within<T>(p: Promise<T>, ms: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const t = this.clock.setTimeout(() => reject(new OpenTimeout(ms)), ms);
      p.then((v) => { this.clock.clearTimeout(t); resolve(v); }, (e: unknown) => { this.clock.clearTimeout(t); reject(e); });
    });
  }

  async hangup(providerCallId: string): Promise<void> {
    const call = this.byRoom.get(providerCallId);
    if (!call) return;
    await this.end(call);
  }

  async joinFor(callId: string): Promise<LiveKitJoin | null> {
    if (this.mode !== 'browser') return null;
    const call = this.calls.get(callId);
    // only before anyone has joined: a second browser with the same identity would push the first out of a live call
    if (!call || call.state !== 'waiting') return null;
    const ttlSec = this.o.joinTtlSec ?? 600;
    const token = await this.o.sdk.token({
      room: call.room, identity: CUSTOMER_IDENTITY, ttlSec, canPublishAudio: true, canPublishData: true, canSubscribe: true,
    });
    return { url: this.o.settings.publicUrl, token, room: call.room, identity: CUSTOMER_IDENTITY, ttlSec };
  }

  /** tell the customer's browser what Ria is saying (captions); nothing is sent unless the call is live. Each line gets
      a key the browser names it by on VOICE_TOPIC when it speaks the line itself (voiced: false), and its number in
      the call (seq), the order the browser says queued lines in. */
  sendLine(callId: string, line: LineMessage): void {
    const call = this.calls.get(callId);
    if (!call || call.state !== 'live' || !call.joined) return;
    const { key, seq } = call.voice.sentLine(line.voiced !== false);
    const msg: LineMessage = {
      text: line.text, lang: line.lang, key, seq,
      ...(typeof line.voiced === 'boolean' ? { voiced: line.voiced } : {}),
      ...(line.tone ? { tone: line.tone } : {}),
      ...(typeof line.speak === 'string' && line.speak ? { speak: line.speak, ...(line.speakLang ? { speakLang: line.speakLang } : {}) } : {}),
    };
    const payload = new TextEncoder().encode(JSON.stringify(msg));
    call.joined.sendData(LINE_TOPIC, payload, [CUSTOMER_IDENTITY]).catch((e) => {
      this.log.warn({ callId, room: call.room, err: safeText(errorText(e)) }, 'line caption could not be sent');
    });
  }

  async http(_req: HttpIn): Promise<HttpOut> {
    return { status: 404, body: 'The LiveKit carrier has no webhooks.' };
  }

  attach(_socket: WebSocketLike): Promise<{ callId: string; stream: MediaStream }> {
    return Promise.reject(new Error('The LiveKit carrier has no audio socket.'));
  }

  /* ---------- room events ---------- */

  private roomEvents(call: LkCall): RoomEvents {
    const customer = (id: string | undefined): boolean => id === CUSTOMER_IDENTITY;
    return {
      participantJoined: (id, attrs) => {
        if (!customer(id) || call.state === 'ended') return;
        call.customerIn = true;
        this.log.info({ callId: call.callId, room: call.room }, 'customer joined the LiveKit call');
        if (this.mode === 'sip') this.sipStatus(call, attrs['sip.callStatus']);
        this.maybeAnswer(call);
      },
      participantLeft: (id) => {
        if (!customer(id) || call.state === 'ended') return;
        call.customerIn = false;
        call.customerAudio = false;
        this.log.info({ callId: call.callId, room: call.room }, 'customer left the LiveKit call');
        // before the answer a browser may come back within the ring time; a SIP call's outcome comes from the dial
        if (call.state === 'live') this.farEnd(call);
      },
      attributesChanged: (id, attrs) => {
        if (customer(id) && this.mode === 'sip' && call.state !== 'ended') this.sipStatus(call, attrs['sip.callStatus']);
      },
      audioStarted: (id) => {
        if (!customer(id) || call.state === 'ended') return;
        call.customerAudio = true;
        this.maybeAnswer(call);
      },
      audio: (id, samples, rate, channels) => {
        if (customer(id) && call.state === 'live') call.stream?.pushInbound(samples, rate, channels);
      },
      data: (id, topic, payload) => {
        if (!customer(id) || call.state !== 'live') return;
        if (topic === HEARD_TOPIC) this.onHeard(call, payload);
        else if (topic === VOICE_TOPIC) this.onVoice(call, payload);
      },
      disconnected: (reason) => {
        if (call.state === 'ended') return;
        this.log.warn({ callId: call.callId, room: call.room, reason: safeText(reason) }, 'Ria lost her connection to the LiveKit call');
        if (call.state === 'live') this.farEnd(call);
        else {
          this.report(call, { type: 'failed', reason: 'the connection to LiveKit was lost' });
          void this.end(call);
        }
      },
    };
  }

  private onHeard(call: LkCall, payload: Uint8Array): void {
    const msg = parseHeard(payload);
    if (!msg) {
      this.log.warn({ callId: call.callId, room: call.room, bytes: payload.length }, 'a message from the browser was not understood and was dropped');
      return;
    }
    // on the bus first: the session that takes the words as the customer's turn reads them from it at once
    this.heard.publish(call.callId, msg);
    const taken = call.voice.words({ source: msg.source });
    // when the server had the words (for measuring how fast Ria answers); never the words themselves
    this.log.info({ callId: call.callId, room: call.room, source: msg.source, turn: taken }, 'customer words arrived from the browser');
    /* a session that listens only to the microphone (speech to text from a provider) hears a typed answer through a
       short stretch of voiced audio, then reads the typed words from the bus; a session that takes the words as the
       turn needs no sound */
    if (!taken && msg.source === 'typed' && call.stream) {
      const ms = this.o.typedSpeechMs ?? 600;
      call.stream.injectInbound(Buffer.concat([speechClip(ms, LIVEKIT_AUDIO), silence(1_000, LIVEKIT_AUDIO)]));
    }
  }

  private onVoice(call: LkCall, payload: Uint8Array): void {
    const msg = parseVoice(payload);
    if (!msg) {
      this.log.warn({ callId: call.callId, room: call.room, bytes: payload.length }, 'a voice message from the browser was not understood and was dropped');
      return;
    }
    call.voice.message(msg);
  }

  private ringing(call: LkCall): void {
    if (call.ringingSent || call.state !== 'waiting') return;
    call.ringingSent = true;
    this.report(call, { type: 'ringing' });
  }

  /** the call is answered when the customer is in the room with their audio (and, by phone, has picked up) */
  private maybeAnswer(call: LkCall): void {
    /* a browser counts as answered once it is in the room: its microphone may come later, or never (typed answers
       only, when the person refused the microphone); a phone call is answered when the SIP dial says so */
    if (call.state !== 'waiting' || !call.placed || !call.joined || !call.customerIn) return;
    if (this.mode === 'sip' && !call.sipAnswered) return;
    call.state = 'live';
    for (const t of call.timers.splice(0)) this.clock.clearTimeout(t);
    // only a browser speaks lines itself; a phone line never does
    const stream = new LiveKitStream(call.joined.out, this.clock, this.log, call.callId, () => { void this.end(call); }, this.mode === 'browser' ? call.voice : undefined);
    call.stream = stream;
    this.log.info({ callId: call.callId, room: call.room }, 'LiveKit call answered');
    this.report(call, { type: 'answered' });
    this.handlers?.stream(call.callId, stream);
  }

  /** the customer hung up or left */
  private farEnd(call: LkCall): void {
    if (call.state === 'ended') return;
    this.report(call, { type: 'ended' });
    void this.end(call);
  }

  private report(call: LkCall, p: CallProgress): void {
    if (call.state === 'ended') return;
    try { this.handlers?.progress(call.callId, p); } catch (e) {
      this.log.warn({ callId: call.callId, err: errorText(e) }, 'call progress listener failed');
    }
  }

  /** close the stream, leave and delete the room; safe to call more than once */
  private end(call: LkCall): Promise<void> {
    if (call.closing) return call.closing;
    let done!: () => void;
    call.closing = new Promise<void>((r) => { done = r; });
    call.state = 'ended';
    for (const t of call.timers.splice(0)) this.clock.clearTimeout(t);
    this.heard.clear(call.callId);
    if (this.calls.get(call.callId) === call) this.calls.delete(call.callId);
    if (this.byRoom.get(call.room) === call) this.byRoom.delete(call.room);
    call.stream?.close();
    void this.closeRoom(call, call.joined).finally(done);
    return call.closing;
  }

  private async closeRoom(call: LkCall, joined: JoinedRoom | null): Promise<void> {
    if (joined) {
      try { await joined.leave(); } catch (e) { this.log.warn({ callId: call.callId, room: call.room, err: safeText(errorText(e)) }, 'leaving the LiveKit room failed'); }
    }
    const grace = this.o.roomCloseGraceMs ?? 0;
    if (grace > 0 && this.mode === 'browser' && call.customerIn) await new Promise<void>((r) => { setTimeout(r, grace).unref?.(); });
    // deleting the room also disconnects the customer, which ends a SIP call
    try { await this.o.sdk.deleteRoom(call.room); } catch (e) {
      this.log.warn({ callId: call.callId, room: call.room, err: safeText(errorText(e)) }, 'LiveKit room could not be deleted; it closes itself when empty');
    }
    this.log.info({ callId: call.callId, room: call.room }, 'LiveKit call room closed');
  }

  /* ---------- SIP ---------- */

  private dial(call: LkCall, req: PlaceCall): void {
    const trunkId = this.o.settings.sipTrunkId!;
    this.o.sdk.dialSip({
      trunkId, to: req.to, ...(req.from ? { from: req.from } : {}), room: call.room, identity: CUSTOMER_IDENTITY, ringSec: req.ringSec,
      ...(this.o.maxCallSec ? { maxCallSec: this.o.maxCallSec } : {}),
    }).then(() => {
      if (call.state === 'ended') return;
      call.sipAnswered = true;
      this.maybeAnswer(call);
    }, (e: unknown) => {
      if (call.state !== 'waiting' && call.state !== 'starting') return;
      const p = e instanceof SipDialError ? sipFailureProgress(e.sipStatus, e.message) : { type: 'failed' as const, reason: 'the SIP call could not be placed' };
      this.log.info({ callId: call.callId, room: call.room, outcome: p.type, sipStatus: e instanceof SipDialError ? e.sipStatus ?? null : null }, 'SIP call did not connect');
      this.report(call, p);
      void this.end(call);
    });
    // backstop when LiveKit never reports an outcome
    call.timers.push(this.clock.setTimeout(() => {
      if (call.state !== 'waiting') return;
      this.report(call, call.sipAnswered ? { type: 'failed', reason: 'the call was answered but its audio did not connect' } : { type: 'no_answer' });
      void this.end(call);
    }, (req.ringSec + 20) * 1000));
  }

  /** LiveKit's sip.callStatus attribute: dialing, ringing, automation, active, hangup */
  private sipStatus(call: LkCall, status: string | undefined): void {
    if (status === 'ringing' || status === 'dialing') this.ringing(call);
    else if (status === 'active') { call.sipAnswered = true; this.maybeAnswer(call); }
    else if (status === 'hangup' && call.state === 'live') this.farEnd(call);
  }

  private async transferCall(providerCallId: string, to: string): Promise<void> {
    const call = this.byRoom.get(providerCallId);
    if (!call || call.state !== 'live') throw new CarrierError('livekit', 409, 'no live call to transfer');
    const uri = /^(tel|sip):/.test(to) ? to : 'tel:' + to.replace(/[^\d+]/g, '');
    if (!/^(tel:\+?\d{6,15}|sip:\S+)$/.test(uri)) throw new CarrierError('livekit', 400, 'the transfer number is not a phone number in international form');
    try {
      await this.o.sdk.transferSip(call.room, CUSTOMER_IDENTITY, uri);
    } catch (e) {
      throw new CarrierError('livekit', 0, 'the transfer failed: ' + safeText(errorText(e)));
    }
    this.log.info({ callId: call.callId, room: call.room }, 'SIP call transferred');
    // the phone line has left LiveKit for the team's number
    this.farEnd(call);
  }
}
