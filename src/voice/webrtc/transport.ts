/* Real-time voice transport over WebRTC (RR-212).

   A transport owns one room per live call: the room is created when the call is
   answered and torn down when the call ends, so no audio path outlives its call.
   The browser joins with the token the room hands out; the server never dials
   through this path (dialling stays in src/voice/telephony).

   `LoopbackTransport` is the in-process implementation used by tests and by local
   development without a WebRTC server. A hosted SFU (for example LiveKit) plugs in
   behind the same `WebRtcTransport` interface without touching the call session. */
import { randomBytes } from 'node:crypto';

export interface WebRtcRoom {
  /** server-side handle, unique per transport */
  readonly id: string;
  /** the call this room carries */
  readonly callId: string;
  /** when the room was created */
  readonly createdAt: string;
  /** false once closed: a closed room carries no audio */
  readonly open: boolean;
  /** token the browser joins with (opaque to the server) */
  readonly token: string;
  /** tear the room down; safe to call twice */
  close(): Promise<void>;
}

export interface WebRtcTransport {
  readonly name: string;
  /** open a room for one call; throws when a room already exists for the call */
  createRoom(callId: string): Promise<WebRtcRoom>;
  room(callId: string): WebRtcRoom | undefined;
  rooms(): WebRtcRoom[];
  /** rooms still open */
  active(): number;
  /** close every room; the transport cannot be used afterwards */
  close(): Promise<void>;
}

export class DuplicateRoomError extends Error {
  constructor(public callId: string) { super(`A WebRTC room is already open for call ${callId}`); this.name = 'DuplicateRoomError'; }
}

interface RoomState {
  id: string;
  callId: string;
  createdAt: string;
  token: string;
  open: boolean;
}

/** In-process transport: rooms exist only as bookkeeping, no media flows. */
export class LoopbackTransport implements WebRtcTransport {
  readonly name = 'loopback';
  private readonly roomsByCall = new Map<string, RoomState>();
  private nextRoom = 1;
  private closed = false;

  async createRoom(callId: string): Promise<WebRtcRoom> {
    if (this.closed) throw new Error('This WebRTC transport is closed');
    if (!callId) throw new Error('A WebRTC room needs a call id');
    if (this.roomsByCall.has(callId)) throw new DuplicateRoomError(callId);
    const state: RoomState = {
      id: 'room-' + (this.nextRoom++),
      callId,
      createdAt: new Date().toISOString(),
      // a join token is a credential: it must not be derivable from the call id
      token: 'loopback-join-' + randomBytes(24).toString('base64url'),
      open: true,
    };
    this.roomsByCall.set(callId, state);
    return this.wrap(state);
  }

  room(callId: string): WebRtcRoom | undefined {
    const state = this.roomsByCall.get(callId);
    return state ? this.wrap(state) : undefined;
  }

  rooms(): WebRtcRoom[] {
    return [...this.roomsByCall.values()].map((s) => this.wrap(s));
  }

  active(): number {
    let n = 0;
    for (const s of this.roomsByCall.values()) if (s.open) n++;
    return n;
  }

  async close(): Promise<void> {
    this.closed = true;
    for (const s of this.roomsByCall.values()) s.open = false;
    this.roomsByCall.clear();
  }

  private wrap(state: RoomState): WebRtcRoom {
    return {
      id: state.id,
      callId: state.callId,
      createdAt: state.createdAt,
      get open() { return state.open; },
      token: state.token,
      close: async () => {
        state.open = false;
        if (this.roomsByCall.get(state.callId) === state) this.roomsByCall.delete(state.callId);
      },
    };
  }
}

/** Build the transport named by configuration. Only 'loopback' exists in this
    checkout; any other name throws, naming what is missing, so a deployment that
    needs a hosted server fails at start-up instead of at the first call. */
export function createTransport(name: string | undefined): WebRtcTransport {
  if (!name || name === 'loopback') return new LoopbackTransport();
  throw new Error(`WebRTC transport '${name}' is not configured: only 'loopback' exists in this checkout`);
}
