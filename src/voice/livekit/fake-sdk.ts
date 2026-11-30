/* A LiveKit SDK stand-in for tests: rooms, tokens and SIP calls are recorded, and the test plays the customer
   (joins, publishes audio, sends words, leaves) through the helper methods. No network, no native library. */
import { CUSTOMER_IDENTITY, HEARD_TOPIC } from './contracts.js';
import { SipDialError, type AudioOut, type JoinedRoom, type LiveKitSdk, type RoomEvents, type SipDial, type TokenRequest } from './sdk.js';

export class FakeAudioOut implements AudioOut {
  readonly sampleRate: number;
  readonly captured: Int16Array[] = [];
  clears = 0;
  /** while true, capture() waits for release(): a track whose buffer is full */
  hold = false;
  /** while true, waitForPlayout() waits for finishPlayout() */
  holdPlayout = false;
  private captureWaiters: (() => void)[] = [];
  private playoutWaiters: (() => void)[] = [];

  constructor(sampleRate: number) { this.sampleRate = sampleRate; }

  capture(samples: Int16Array): Promise<void> {
    this.captured.push(samples);
    if (!this.hold) return Promise.resolve();
    return new Promise((r) => this.captureWaiters.push(r));
  }

  /** let frames waiting in capture() through */
  release(n = Number.POSITIVE_INFINITY): void {
    for (let i = 0; i < n && this.captureWaiters.length; i++) this.captureWaiters.shift()!();
  }

  clear(): void { this.clears++; }

  waitForPlayout(): Promise<void> {
    if (!this.holdPlayout) return Promise.resolve();
    return new Promise((r) => this.playoutWaiters.push(r));
  }

  finishPlayout(): void { for (const r of this.playoutWaiters.splice(0)) r(); }

  capturedMs(): number { return this.captured.reduce((ms, f) => ms + (f.length / this.sampleRate) * 1000, 0); }
}

export interface FakeRoom {
  name: string;
  identity: string;
  events: RoomEvents;
  out: FakeAudioOut;
  sent: { topic: string; text: string; to?: string[] }[];
  left: boolean;
}

export class FakeLiveKitSdk implements LiveKitSdk {
  readonly created: { name: string; emptyTimeoutSec: number }[] = [];
  readonly deleted: string[] = [];
  readonly tokens: TokenRequest[] = [];
  readonly rooms = new Map<string, FakeRoom>();
  readonly dials: SipDial[] = [];
  readonly transfers: { room: string; identity: string; to: string }[] = [];
  /** make the next createRoom fail */
  failCreate: Error | null = null;
  /** createRoom never answers (an unreachable server) */
  hangCreate = false;
  /** join waits for releaseJoin() (a slow server) */
  holdJoin = false;
  private heldJoins: (() => void)[] = [];
  private dialOutcomes = new Map<string, { resolve: () => void; reject: (e: unknown) => void }>();

  async createRoom(name: string, o: { emptyTimeoutSec: number }): Promise<void> {
    if (this.failCreate) { const e = this.failCreate; this.failCreate = null; throw e; }
    if (this.hangCreate) await new Promise<never>(() => undefined);
    this.created.push({ name, emptyTimeoutSec: o.emptyTimeoutSec });
  }

  async deleteRoom(name: string): Promise<void> { this.deleted.push(name); }

  async token(req: TokenRequest): Promise<string> {
    this.tokens.push(req);
    return 'token-' + req.identity + '-' + req.room;
  }

  async join(room: string, identity: string, events: RoomEvents, o: { sampleRate: number }): Promise<JoinedRoom> {
    if (this.holdJoin) await new Promise<void>((r) => this.heldJoins.push(r));
    const r: FakeRoom = { name: room, identity, events, out: new FakeAudioOut(o.sampleRate), sent: [], left: false };
    this.rooms.set(room, r);
    return {
      out: r.out,
      sendData: async (topic, payload, to) => { r.sent.push({ topic, text: new TextDecoder().decode(payload), ...(to ? { to } : {}) }); },
      leave: async () => { r.left = true; },
    };
  }

  dialSip(d: SipDial): Promise<void> {
    this.dials.push(d);
    return new Promise((resolve, reject) => this.dialOutcomes.set(d.room, { resolve, reject }));
  }

  /** let joins held by holdJoin complete */
  releaseJoin(): void { for (const r of this.heldJoins.splice(0)) r(); }

  async transferSip(room: string, identity: string, to: string): Promise<void> { this.transfers.push({ room, identity, to }); }

  /* ---------- the customer's side ---------- */

  room(name: string): FakeRoom {
    const r = this.rooms.get(name);
    if (!r) throw new Error('Ria has not joined ' + name);
    return r;
  }

  customerJoins(room: string, attributes: Record<string, string> = {}): void { this.room(room).events.participantJoined(CUSTOMER_IDENTITY, attributes); }
  customerPublishes(room: string): void { this.room(room).events.audioStarted(CUSTOMER_IDENTITY); }
  customerAudio(room: string, samples: Int16Array, sampleRate = 16000, channels = 1): void {
    this.room(room).events.audio(CUSTOMER_IDENTITY, samples, sampleRate, channels);
  }
  customerSends(room: string, msg: unknown, topic = HEARD_TOPIC, identity = CUSTOMER_IDENTITY): void {
    const text = typeof msg === 'string' ? msg : JSON.stringify(msg);
    this.room(room).events.data(identity, topic, new TextEncoder().encode(text));
  }
  customerAttributes(room: string, attributes: Record<string, string>): void { this.room(room).events.attributesChanged(CUSTOMER_IDENTITY, attributes); }
  customerLeaves(room: string): void { this.room(room).events.participantLeft(CUSTOMER_IDENTITY); }
  riaDisconnected(room: string, reason = 'SERVER_SHUTDOWN'): void { this.room(room).events.disconnected(reason); }

  /** the SIP call to this room is answered, or fails with a SIP status */
  answerSip(room: string): void { this.dialOutcomes.get(room)?.resolve(); }
  failSip(room: string, sipStatus?: number, message = 'call failed'): void {
    this.dialOutcomes.get(room)?.reject(sipStatus === undefined ? new Error(message) : new SipDialError(sipStatus, 'SIP ' + sipStatus));
  }
}
