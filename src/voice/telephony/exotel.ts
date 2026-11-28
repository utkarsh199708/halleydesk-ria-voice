/* Exotel: an outbound call connected straight to our bot over a two-way WebSocket
   (AgentStream, "Connect Voice AI").

   Written to these pages (read 22 November 2026):
     https://developer.exotel.com/docs/agentstream/connect-voice-ai          (POST https://api.in.exotel.com/v1/Accounts/{AccountSid}/Calls/connect
                                                                              with From, CallerId, StreamUrl, StreamType=bidirectional,
                                                                              StatusCallback, StatusCallbackEvents, TimeLimit, CustomField;
                                                                              HTTP Basic auth with the API key and token; response Call.Sid)
     https://developer.exotel.com/docs/agentstream/websocket-protocol        (connected, start, media, mark, stop; media, mark, clear back;
                                                                              raw 16-bit PCM, 8 kHz by default)
     https://developer.exotel.com/docs/agentstream/stream-voicebot-applet    (chunks of 3,200 to 100,000 bytes in multiples of 320;
                                                                              custom parameters in the stream URL)
     https://developer.exotel.com/docs/references/webhooks                   (StatusCallback payload: CallSid, Status, EventType,
                                                                              Legs[].AnsweredBy; "validate the source" by Exotel's IP ranges)
   Exotel does not sign its webhooks: each status address carries a secret of ours, and the
   documented advice is to also allow only Exotel's IP ranges at the firewall. */
import type { AudioFormat, CallProgress, HttpIn, HttpOut, MediaStream, PlaceCall, TelephonyProvider, WebSocketLike } from '../contracts.js';
import type { Clock } from '../runtime/clock.js';
import { realClock } from '../runtime/clock.js';
import { basicAuth, form, globalFetch, newToken, noContent, notFound, pathParts, refused, safeJson, sameSecret, send, socketBase, webhookParams } from './common.js';
import type { CarrierInfo, FetchFn } from './types.js';
import { acceptSocket, field, type WsDialect, type WsInbound } from './ws-stream.js';

export interface ExotelConfig {
  accountSid: string;
  apiKey: string;
  apiToken: string;
  /** api.in.exotel.com (India, the default) or api.exotel.com (Singapore) */
  subdomain?: string;
  publicUrl: string;
  /** our secret in the status callback address (Exotel does not sign webhooks) */
  webhookSecret: string;
  timeLimitSec?: number;
  /** 8000 (default), 16000 or 24000 */
  sampleRate?: 8000 | 16000 | 24000;
}

export const exotelDialect: WsDialect = {
  carrier: 'exotel',
  marksOnClear: false,
  // 3,200 bytes is 200 ms of 8 kHz 16-bit audio
  minChunkBytes: 3200,
  chunkMultiple: 320,
  parse(m): WsInbound {
    switch (m.event) {
      case 'start': {
        const start = m.start as Record<string, unknown> | undefined;
        const p: Record<string, string> = {};
        const cp = start?.custom_parameters;
        if (cp && typeof cp === 'object') for (const [k, v] of Object.entries(cp as Record<string, unknown>)) if (typeof v === 'string') p[k] = v;
        const rate = Number(field(start, 'media_format', 'sample_rate'));
        const format: AudioFormat | undefined = rate === 16000 || rate === 24000 || rate === 8000 ? { encoding: 'pcm16', sampleRate: rate } : undefined;
        return { kind: 'start', carrierCallId: field(start, 'call_sid'), streamId: field(m, 'stream_sid') || field(start, 'stream_sid'), params: p, ...(format ? { format } : {}) };
      }
      case 'media': return { kind: 'media', audio: Buffer.from(field(m, 'media', 'payload'), 'base64') };
      case 'mark': return { kind: 'mark', name: field(m, 'mark', 'name') };
      case 'stop': return { kind: 'stop' };
      default: return { kind: 'other' };
    }
  },
  media: (stream_sid, audio) => ({ event: 'media', stream_sid, media: { payload: audio.toString('base64') } }),
  mark: (stream_sid, name) => ({ event: 'mark', stream_sid, mark: { name } }),
  clear: (stream_sid) => ({ event: 'clear', stream_sid }),
};

interface ExCall { callId: string; sid: string; token: string; answered: boolean; stream: MediaStream | null; hangupWhenConnected: boolean }

export class ExotelCarrier implements TelephonyProvider, CarrierInfo {
  readonly name = 'exotel';
  /** Exotel takes audio in chunks of at least 200 ms */
  readonly frameMs = 200;
  private byCallId = new Map<string, ExCall>();
  private bySid = new Map<string, ExCall>();
  private fetch: FetchFn;
  private clock: Clock;
  private api: string;

  constructor(private c: ExotelConfig, deps: { fetch?: FetchFn; clock?: Clock } = {}) {
    this.fetch = deps.fetch ?? globalFetch;
    this.clock = deps.clock ?? realClock();
    this.api = 'https://' + (c.subdomain ?? 'api.in.exotel.com') + '/v1/Accounts/' + encodeURIComponent(c.accountSid);
  }

  streamUrl(callId: string, token: string): string {
    const q = new URLSearchParams({ callId, t: token, 'sample-rate': String(this.c.sampleRate ?? 8000) });
    return socketBase(this.c.publicUrl) + '/voice/exotel/stream?' + q.toString();
  }

  async placeCall(req: PlaceCall): Promise<{ providerCallId: string }> {
    const token = newToken();
    const status = this.c.publicUrl.replace(/\/+$/, '') + '/voice/exotel/status/' + encodeURIComponent(req.callId) + '/' + encodeURIComponent(this.c.webhookSecret);
    const fields: [string, string][] = [
      ['From', req.to], ['CallerId', req.from], ['StreamUrl', this.streamUrl(req.callId, token)], ['StreamType', 'bidirectional'],
      ['StatusCallback', status], ['StatusCallbackEvents[]', 'ringing'], ['StatusCallbackEvents[]', 'answered'], ['StatusCallbackEvents[]', 'terminal'],
      ['CustomField', req.callId],
    ];
    if (this.c.timeLimitSec) fields.push(['TimeLimit', String(this.c.timeLimitSec)]);
    const res = await send(this.fetch, this.name, this.api + '/Calls/connect', {
      method: 'POST', headers: { authorization: basicAuth(this.c.apiKey, this.c.apiToken), 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: form(fields),
    });
    // JSON by the documented example; the older v1 APIs answer in XML
    const sid = field(safeJson(res), 'Call', 'Sid') || /<Sid>([^<]+)<\/Sid>/.exec(res)?.[1] || '';
    if (!sid) throw new Error('exotel did not return a call sid');
    const call: ExCall = { callId: req.callId, sid, token, answered: false, stream: null, hangupWhenConnected: false };
    this.byCallId.set(req.callId, call);
    this.bySid.set(sid, call);
    return { providerCallId: sid };
  }

  /**
   * No hang-up request is documented for calls connected this way: closing our socket ends the
   * stream, and with nothing after it the call ends. A call still ringing is closed as soon as
   * its audio connects.
   */
  async hangup(providerCallId: string): Promise<void> {
    const call = this.bySid.get(providerCallId);
    if (!call) return;
    if (call.stream) { call.stream.close(); this.forget(call); } else call.hangupWhenConnected = true;
  }

  async http(req: HttpIn, onProgress: (callId: string, p: CallProgress) => void): Promise<HttpOut> {
    const [kind, callId, secret] = pathParts(req.path, this.name);
    if (kind !== 'status' || !callId) return notFound;
    if (!secret || !sameSecret(secret, this.c.webhookSecret)) return refused;
    const params = webhookParams(req);
    const call = this.byCallId.get(callId);
    if (call && params.CallSid && params.CallSid !== call.sid) return refused;
    const p = exotelProgress(params);
    if (p) {
      if (call && p.type === 'answered') call.answered = true;
      onProgress(callId, p);
      if (call && p.type !== 'answered' && p.type !== 'ringing') this.forget(call);
    }
    return noContent;
  }

  async attach(socket: WebSocketLike, query: Record<string, string>): Promise<{ callId: string; stream: MediaStream }> {
    const stream = await acceptSocket({
      socket, dialect: exotelDialect, clock: this.clock,
      format: (_s, given): AudioFormat => given ?? { encoding: 'pcm16', sampleRate: this.c.sampleRate ?? 8000 },
    });
    const callId = query.callId ?? stream.start.params.callId ?? this.bySid.get(stream.start.carrierCallId)?.callId ?? '';
    const call = this.byCallId.get(callId);
    const token = query.t ?? stream.start.params.t ?? '';
    const sidOk = !!stream.start.carrierCallId && stream.start.carrierCallId === call?.sid;
    // the secret in the address is checked when Exotel passes it on; otherwise the call sid must match
    if (!call || (token ? !sameSecret(token, call.token) : !sidOk)) {
      stream.close();
      throw new Error('exotel audio socket did not match a call in progress');
    }
    call.stream = stream;
    call.answered = true;
    if (call.hangupWhenConnected) { stream.close(); this.forget(call); }
    return { callId, stream };
  }

  private forget(call: ExCall): void {
    this.byCallId.delete(call.callId);
    this.bySid.delete(call.sid);
  }
}

/** a status callback as call progress */
export function exotelProgress(p: Record<string, string>): CallProgress | null {
  const status = (p.Status ?? '').toLowerCase();
  const event = (p.EventType ?? '').toLowerCase();
  const legs = safeJson(p.Legs ?? '');
  const machine = Array.isArray(legs) && legs.some((l) => /^machine$/i.test(field(l, 'AnsweredBy')));
  if (event === 'answered' || status === 'in-progress') return { type: 'answered', ...(machine ? { machine: true } : {}) };
  if (status === 'ringing') return { type: 'ringing' };
  switch (status) {
    case 'completed': {
      const d = Number(p.ConversationDuration);
      return Number.isFinite(d) ? { type: 'ended', durationSec: d } : { type: 'ended' };
    }
    case 'canceled': return { type: 'ended' };
    case 'busy': return { type: 'busy' };
    case 'no-answer': return { type: 'no_answer' };
    case 'failed': return { type: 'failed', reason: 'Exotel could not connect the call' };
    default: return null;
  }
}
