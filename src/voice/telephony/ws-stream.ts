/* A carrier's two-way audio WebSocket as a MediaStream. Each carrier describes its JSON
   messages with a WsDialect; this class does the rest: waiting for the message that says which
   call the socket belongs to, decoding the customer's audio, sending Ria's audio, marks for
   "finished playing", clearing on an interruption, and closing. */
import type { AudioFormat, MediaStream, WebSocketLike } from '../contracts.js';
import { MULAW_SILENCE } from '../audio/index.js';
import type { Clock } from '../runtime/clock.js';
import { safeJson } from './common.js';

export type WsInbound =
  | { kind: 'start'; carrierCallId: string; streamId: string; params: Record<string, string>; format?: AudioFormat }
  | { kind: 'media'; audio: Buffer }
  | { kind: 'mark'; name: string }
  | { kind: 'cleared' }
  | { kind: 'stop' }
  | { kind: 'other' };

export interface WsDialect {
  readonly carrier: string;
  parse(msg: Record<string, unknown>): WsInbound;
  media(streamId: string, audio: Buffer, format: AudioFormat): Record<string, unknown>;
  mark(streamId: string, name: string): Record<string, unknown>;
  clear(streamId: string): Record<string, unknown>;
  /** the carrier sends marks back for audio dropped by a clear (Twilio does) */
  readonly marksOnClear: boolean;
  /** smallest audio message the carrier accepts and the size it must be a multiple of (Exotel) */
  readonly minChunkBytes?: number;
  readonly chunkMultiple?: number;
}

export interface StartInfo { carrierCallId: string; streamId: string; params: Record<string, string> }

const str = (x: unknown): string => (typeof x === 'string' ? x : typeof x === 'number' ? String(x) : '');
export const field = (o: unknown, ...path: string[]): string => {
  let cur: unknown = o;
  for (const p of path) cur = cur && typeof cur === 'object' ? (cur as Record<string, unknown>)[p] : undefined;
  return str(cur);
};

export class WsMediaStream implements MediaStream {
  private audioCbs: ((f: Buffer) => void)[] = [];
  private closeCbs: (() => void)[] = [];
  private markSeq = 0;
  /** marks sent and not yet echoed, oldest first */
  private outstanding: string[] = [];
  private waiters: { mark: string; resolve: () => void }[] = [];
  private sentSinceMark = false;
  private closed = false;

  constructor(private socket: WebSocketLike, private dialect: WsDialect, readonly format: AudioFormat, readonly start: StartInfo) {}

  /** a message from the carrier after the start message */
  receive(m: WsInbound): void {
    if (this.closed) return;
    switch (m.kind) {
      case 'media': for (const cb of this.audioCbs) cb(m.audio); break;
      case 'mark': this.markDone(m.name); break;
      case 'cleared': this.allDone(); break;
      case 'stop': this.close(); break;
      default: break;
    }
  }

  onAudio(cb: (frame: Buffer) => void): void { this.audioCbs.push(cb); }
  onClose(cb: () => void): void { if (this.closed) cb(); else this.closeCbs.push(cb); }

  play(audio: Buffer): void {
    if (this.closed || audio.length === 0) return;
    this.send(this.dialect.media(this.start.streamId, this.padded(audio), this.format));
    this.sentSinceMark = true;
  }

  clear(): void {
    if (this.closed) return;
    this.send(this.dialect.clear(this.start.streamId));
    // without an echo of each mark, a clear is taken as the end of everything queued
    if (!this.dialect.marksOnClear) this.allDone();
  }

  drained(): Promise<void> {
    if (this.closed) return Promise.resolve();
    if (this.sentSinceMark) {
      const name = 'm' + (++this.markSeq);
      this.outstanding.push(name);
      this.send(this.dialect.mark(this.start.streamId, name));
      this.sentSinceMark = false;
    }
    const last = this.outstanding[this.outstanding.length - 1];
    if (!last) return Promise.resolve();
    return new Promise((resolve) => this.waiters.push({ mark: last, resolve }));
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.allDone();
    try { this.socket.close(1000); } catch { /* already closed */ }
    for (const cb of this.closeCbs.splice(0)) cb();
  }

  /** the socket closed from the far side */
  closedByCarrier(): void { this.close(); }

  private padded(audio: Buffer): Buffer {
    const min = this.dialect.minChunkBytes ?? 0;
    const mult = this.dialect.chunkMultiple ?? 1;
    let len = Math.max(audio.length, min);
    if (len % mult) len += mult - (len % mult);
    if (len === audio.length) return audio;
    // the end of a line is padded with silence to a size the carrier accepts
    return Buffer.concat([audio, Buffer.alloc(len - audio.length, this.format.encoding === 'mulaw' ? MULAW_SILENCE : 0)]);
  }

  private markDone(name: string): void {
    const i = this.outstanding.indexOf(name);
    if (i < 0) return;
    const done = new Set(this.outstanding.splice(0, i + 1));
    this.waiters = this.waiters.filter((w) => { if (done.has(w.mark)) { w.resolve(); return false; } return true; });
  }

  private allDone(): void {
    this.outstanding = [];
    this.sentSinceMark = false;
    for (const w of this.waiters.splice(0)) w.resolve();
  }

  private send(msg: Record<string, unknown>): void {
    try { this.socket.send(JSON.stringify(msg)); } catch { this.close(); }
  }
}

/**
 * Wait for the carrier's start message, then hand back a stream. Media that arrives in the
 * same burst as the start message is passed on once the session listens.
 */
export function acceptSocket(opts: {
  socket: WebSocketLike;
  dialect: WsDialect;
  format: (start: StartInfo, given?: AudioFormat) => AudioFormat;
  clock: Clock;
  timeoutMs?: number;
}): Promise<WsMediaStream> {
  const { socket, dialect, clock } = opts;
  return new Promise<WsMediaStream>((resolve, reject) => {
    let stream: WsMediaStream | null = null;
    let early: WsInbound[] = [];
    let settled = false;
    const timer = clock.setTimeout(() => {
      if (settled) return;
      settled = true;
      try { socket.close(1008); } catch { /* closed */ }
      reject(new Error(dialect.carrier + ' audio socket sent no start message'));
    }, opts.timeoutMs ?? 10_000);
    socket.on('message', (data) => {
      const raw = typeof data === 'string' ? data : data.toString('utf8');
      const j = safeJson(raw);
      if (!j || typeof j !== 'object') return;
      const m = dialect.parse(j as Record<string, unknown>);
      if (stream) {
        if (early.length) { const e = early; early = []; for (const x of e) stream.receive(x); }
        stream.receive(m);
        return;
      }
      if (m.kind !== 'start') { if (m.kind === 'media') early.push(m); return; }
      settled = true;
      clock.clearTimeout(timer);
      const info: StartInfo = { carrierCallId: m.carrierCallId, streamId: m.streamId, params: m.params };
      stream = new WsMediaStream(socket, dialect, opts.format(info, m.format), info);
      resolve(stream);
    });
    socket.on('close', () => {
      if (stream) stream.closedByCarrier();
      else if (!settled) { settled = true; clock.clearTimeout(timer); reject(new Error(dialect.carrier + ' audio socket closed before it started')); }
    });
    socket.on('error', () => { if (stream) stream.closedByCarrier(); });
  });
}
