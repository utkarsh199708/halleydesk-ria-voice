/* The part of LiveKit the carrier uses, behind one small interface, so the carrier can be tested with a fake and
   no network. The real implementation wraps @livekit/rtc-node (Ria as a participant in this process) and
   livekit-server-sdk (rooms, tokens, SIP).

   rtc-node loads a native library; it is imported only when Ria first joins a room, so a server that is not
   configured for LiveKit, and the unit tests, never load it. */
import { AccessToken, RoomServiceClient, SipClient, TrackSource as GrantSource } from 'livekit-server-sdk';

/** what happens in a room Ria has joined; identities are LiveKit participant identities */
export interface RoomEvents {
  participantJoined(identity: string, attributes: Record<string, string>): void;
  participantLeft(identity: string): void;
  attributesChanged(identity: string, attributes: Record<string, string>): void;
  /** this participant's audio is subscribed; its frames follow through audio() */
  audioStarted(identity: string): void;
  /** interleaved 16-bit samples */
  audio(identity: string, samples: Int16Array, sampleRate: number, channels: number): void;
  data(identity: string | undefined, topic: string | undefined, payload: Uint8Array): void;
  /** Ria's own connection to the room ended (the room was deleted, the server went away) */
  disconnected(reason: string): void;
}

/** Ria's published audio track */
export interface AudioOut {
  readonly sampleRate: number;
  /** hand one frame of mono samples to the track; resolves when the track's short buffer has taken it, so
      awaiting each frame in turn sends audio no faster than it is heard */
  capture(samples: Int16Array): Promise<void>;
  /** drop audio the track holds but has not yet sent */
  clear(): void;
  /** resolves when everything captured so far has been sent */
  waitForPlayout(): Promise<void>;
}

export interface JoinedRoom {
  readonly out: AudioOut;
  sendData(topic: string, payload: Uint8Array, toIdentities?: string[]): Promise<void>;
  leave(): Promise<void>;
}

export interface TokenRequest {
  room: string;
  identity: string;
  ttlSec: number;
  canPublishAudio: boolean;
  canPublishData: boolean;
  canSubscribe: boolean;
}

export interface SipDial {
  trunkId: string;
  /** E.164. Never log. */
  to: string;
  /** the caller id; the trunk's own number when absent */
  from?: string;
  room: string;
  identity: string;
  ringSec: number;
  maxCallSec?: number;
}

/** a SIP call that did not connect; the message never holds the dialled number */
export class SipDialError extends Error {
  constructor(public sipStatus: number | undefined, message: string) { super(message); this.name = 'SipDialError'; }
}

export interface LiveKitSdk {
  createRoom(name: string, o: { emptyTimeoutSec: number; departureTimeoutSec?: number }): Promise<void>;
  deleteRoom(name: string): Promise<void>;
  token(req: TokenRequest): Promise<string>;
  /** join as Ria: subscribe to everyone's audio, publish one audio track at `sampleRate` mono */
  join(room: string, identity: string, events: RoomEvents, o: { sampleRate: number }): Promise<JoinedRoom>;
  /** dial out over the trunk; resolves when the call is answered, rejects with SipDialError when it is not */
  dialSip(d: SipDial): Promise<void>;
  /** blind transfer of a SIP participant; `to` is a tel: or sip: URI */
  transferSip(room: string, identity: string, to: string): Promise<void>;
}

export interface LiveKitServer { url: string; apiKey: string; apiSecret: string }

/** ws(s):// becomes http(s):// for the server API, and the other way round for joining */
export function httpUrl(url: string): string { return url.replace(/^ws(s?):\/\//, 'http$1://'); }
export function wsUrl(url: string): string { return url.replace(/^http(s?):\/\//, 'ws$1://'); }

/** the native track buffer: short, so audio is paced in real time and an interruption cuts in quickly */
const TRACK_BUFFER_MS = 100;

/** a provider's error text may echo the request; long digit runs (a phone number) are masked */
export function safeText(s: string): string { return s.replace(/\+?\d[\d\s-]{6,}\d/g, '[number]').slice(0, 300); }

type Rtc = typeof import('@livekit/rtc-node');
let rtcModule: Promise<Rtc> | null = null;
const loadRtc = (): Promise<Rtc> => (rtcModule ??= import('@livekit/rtc-node'));

export function createLiveKitSdk(s: LiveKitServer): LiveKitSdk {
  const api = httpUrl(s.url);
  const rooms = new RoomServiceClient(api, s.apiKey, s.apiSecret);
  const sip = new SipClient(api, s.apiKey, s.apiSecret);

  const token = async (r: TokenRequest): Promise<string> => {
    const at = new AccessToken(s.apiKey, s.apiSecret, { identity: r.identity, ttl: r.ttlSec });
    at.addGrant({
      roomJoin: true, room: r.room,
      canPublish: r.canPublishAudio, canPublishData: r.canPublishData, canSubscribe: r.canSubscribe,
      ...(r.canPublishAudio ? { canPublishSources: [GrantSource.MICROPHONE] } : {}),
    });
    return at.toJwt();
  };

  return {
    async createRoom(name, o) {
      await rooms.createRoom({ name, emptyTimeout: o.emptyTimeoutSec, ...(o.departureTimeoutSec !== undefined ? { departureTimeout: o.departureTimeoutSec } : {}) });
    },
    async deleteRoom(name) { await rooms.deleteRoom(name); },
    token,
    async join(roomName, identity, ev, o) {
      const rtc = await loadRtc();
      const room = new rtc.Room();
      const readers = new Set<ReadableStreamDefaultReader<InstanceType<Rtc['AudioFrame']>>>();
      let left = false;
      room.on(rtc.RoomEvent.ParticipantConnected, (p) => ev.participantJoined(p.identity, { ...p.attributes }));
      room.on(rtc.RoomEvent.ParticipantDisconnected, (p) => ev.participantLeft(p.identity));
      room.on(rtc.RoomEvent.ParticipantAttributesChanged, (_changed, p) => {
        if (p.identity !== identity) ev.attributesChanged(p.identity, { ...p.attributes });
      });
      room.on(rtc.RoomEvent.TrackSubscribed, (track, _pub, p) => {
        if (track.kind !== rtc.TrackKind.KIND_AUDIO) return;
        const reader = new rtc.AudioStream(track, { sampleRate: o.sampleRate, numChannels: 1 }).getReader();
        readers.add(reader);
        ev.audioStarted(p.identity);
        void (async () => {
          try {
            for (;;) {
              const { done, value } = await reader.read();
              if (done || left) break;
              ev.audio(p.identity, value.data, value.sampleRate, value.channels);
            }
          } catch {
            // the track went away; the participant's departure is reported by its own event
          } finally {
            readers.delete(reader);
          }
        })();
      });
      room.on(rtc.RoomEvent.DataReceived, (payload, p, _kind, topic) => ev.data(p?.identity, topic, payload));
      room.on(rtc.RoomEvent.Disconnected, (reason) => { if (!left) ev.disconnected(String(reason)); });

      await room.connect(wsUrl(s.url), await token({ room: roomName, identity, ttlSec: 3600, canPublishAudio: true, canPublishData: true, canSubscribe: true }),
        { autoSubscribe: true, dynacast: false });
      const source = new rtc.AudioSource(o.sampleRate, 1, TRACK_BUFFER_MS);
      const track = rtc.LocalAudioTrack.createAudioTrack('ria', source);
      const publish = new rtc.TrackPublishOptions();
      publish.source = rtc.TrackSource.SOURCE_MICROPHONE;
      await room.localParticipant!.publishTrack(track, publish);
      // anyone already in the room; their tracks arrive through TrackSubscribed
      for (const p of room.remoteParticipants.values()) ev.participantJoined(p.identity, { ...p.attributes });

      const out: AudioOut = {
        sampleRate: o.sampleRate,
        capture: async (samples) => {
          if (left || samples.length === 0) return;
          await source.captureFrame(new rtc.AudioFrame(samples, o.sampleRate, 1, samples.length));
        },
        clear: () => { if (!left) source.clearQueue(); },
        waitForPlayout: () => (left ? Promise.resolve() : source.waitForPlayout()),
      };
      return {
        out,
        async sendData(topic, payload, to) {
          if (left) return;
          await room.localParticipant!.publishData(payload, { reliable: true, topic, ...(to ? { destination_identities: to } : {}) });
        },
        async leave() {
          if (left) return;
          left = true;
          for (const r of readers) void r.cancel().catch(() => undefined);
          try { await source.close(); } catch { /* already closed */ }
          await room.disconnect();
        },
      };
    },
    async dialSip(d) {
      try {
        await sip.createSipParticipant(d.trunkId, d.to, d.room, {
          participantIdentity: d.identity, participantName: 'Customer',
          ...(d.from ? { fromNumber: d.from } : {}),
          // the number stays out of the participant's attributes, which Ria's side and any log would see
          hidePhoneNumber: true,
          ringingTimeout: d.ringSec,
          ...(d.maxCallSec ? { maxCallDuration: d.maxCallSec } : {}),
          waitUntilAnswered: true,
          timeout: d.ringSec + 15,
        });
      } catch (e) {
        const meta = (e as { metadata?: Record<string, string> }).metadata ?? {};
        const code = Number((e as { sipStatusCode?: number }).sipStatusCode ?? meta.sip_status_code);
        const status = Number.isFinite(code) && code > 0 ? code : undefined;
        const words = meta.sip_status ? ' ' + meta.sip_status : '';
        throw new SipDialError(status, status ? 'SIP ' + status + safeText(words) : 'the SIP call could not be placed: ' + safeText(e instanceof Error ? e.message : String(e)));
      }
    },
    async transferSip(room, identity, to) {
      await sip.transferSipParticipant(room, identity, to, { playDialtone: false });
    },
  };
}
