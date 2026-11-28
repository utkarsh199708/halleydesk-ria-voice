/* Plivo, and Vobiz (an Indian carrier whose voice API follows Plivo's).

   Plivo, written to these pages (read 22 November 2026):
     https://plivo.com/docs/voice/api/calls                                        (make a call: from, to, answer_url, ring_url, hangup_url,
                                                                                    ring_timeout, time_limit, machine_detection(_url); response
                                                                                    request_uuid; hang up: DELETE .../Call/{call_uuid}/; transfer:
                                                                                    POST .../Call/{call_uuid}/ with legs and aleg_url)
     https://plivo.com/docs/voice-agents/audio-streaming/xml/stream                (<Stream bidirectional keepCallAlive contentType extraHeaders>)
     https://plivo.com/docs/voice-agents/audio-streaming/concepts/audio-streaming-reference
                                                                                   (start, media, playedStream, clearedAudio; playAudio, checkpoint, clearAudio)
     https://plivo.com/docs/voice/xml/overview                                     (callback CallStatus values and HangupCause)
     https://plivo.com/docs/voice/concepts/signature-validation                    (X-Plivo-Signature-V3, -Ma-V3, -V3-Nonce: HMAC-SHA256)
     https://plivo.com/docs/voice/concepts/machine-detection                       (Machine=true on machine_detection_url)
     https://plivo.com/docs/voice/use-cases/transfer-to-human-agent/did-forward    (transfer with <Dial><Number>; close the socket when transferring)
   Vobiz, written to these pages (read 22 November 2026):
     https://www.vobiz.ai/docs/call/make-call           (POST https://api.vobiz.ai/api/v1/Account/{auth_id}/Call/, X-Auth-ID and X-Auth-Token
                                                         headers, request_uuid is the call_uuid)
     https://www.vobiz.ai/docs/call/hangup-call         (DELETE .../Call/{call_uuid}/)
     https://www.vobiz.ai/docs/call/transfer-call       (POST .../Call/{call_uuid}/ with legs, aleg_url)
     https://www.vobiz.ai/docs/call/machine-detection   (Machine, Event=MachineDetection)
     https://www.vobiz.ai/docs/xml/stream               (<Stream>; extraHeaders letters and digits only)
     https://www.vobiz.ai/docs/concepts/streaming-websockets
     https://www.vobiz.ai/docs/concepts/validating-callbacks  (X-Vobiz-Signature-V3: HMAC-SHA256 of the URL without its query, ".", nonce) */
import type { AudioFormat, CallProgress, HttpIn, HttpOut, MediaStream, PlaceCall, TelephonyProvider, WebSocketLike } from '../contracts.js';
import { PHONE_AUDIO } from '../contracts.js';
import type { Clock } from '../runtime/clock.js';
import { realClock } from '../runtime/clock.js';
import {
  basicAuth, globalFetch, header, hmacBase64, newToken, noContent, notFound, pathParts, publicAddress, refused,
  safeJson, sameSecret, send, socketBase, webhookParams, xml, xmlEscape,
} from './common.js';
import type { CarrierInfo, FetchFn } from './types.js';
import { acceptSocket, field, type WsDialect, type WsInbound } from './ws-stream.js';

export interface PlivoConfig {
  /** 'plivo' or 'vobiz': endpoints, authentication and webhook signatures differ */
  flavour?: 'plivo' | 'vobiz';
  authId: string;
  authToken: string;
  apiBase?: string;
  publicUrl: string;
  machineDetection?: boolean;
  timeLimitSec?: number;
}

interface Dialect {
  name: 'plivo' | 'vobiz';
  apiBase: string;
  headers(authId: string, token: string): Record<string, string>;
  /** Vobiz: the request uuid of a new call is its call uuid */
  requestIsCall: boolean;
  verify(token: string, req: HttpIn, url: string, params: Record<string, string>): boolean;
}

/** Plivo V3: the URL, then for a POST the fields sorted by name (name and value, no delimiter), then "." and the nonce */
export function plivoV3Base(url: string, method: string, params: Record<string, string>, nonce: string): string {
  let base = url;
  if (method.toUpperCase() === 'POST') {
    const keys = Object.keys(params).sort();
    if (keys.length) base += (url.includes('?') ? '.' : '?') + keys.map((k) => k + params[k]).join('');
  }
  return base + '.' + nonce;
}

function anyMatch(list: string | undefined, expected: string): boolean {
  if (!list) return false;
  return list.split(',').map((s) => s.trim()).some((s) => sameSecret(s, expected));
}

const PLIVO: Dialect = {
  name: 'plivo',
  apiBase: 'https://api.plivo.com/v1',
  headers: (id, token) => ({ authorization: basicAuth(id, token) }),
  requestIsCall: false,
  verify(token, req, url, params) {
    const nonce = header(req, 'x-plivo-signature-v3-nonce');
    if (!nonce) return false;
    const expected = hmacBase64('sha256', token, plivoV3Base(url, req.method, params, nonce));
    return anyMatch(header(req, 'x-plivo-signature-v3'), expected) || anyMatch(header(req, 'x-plivo-signature-ma-v3'), expected);
  },
};

const VOBIZ: Dialect = {
  name: 'vobiz',
  apiBase: 'https://api.vobiz.ai/api/v1',
  headers: (id, token) => ({ 'x-auth-id': id, 'x-auth-token': token }),
  requestIsCall: true,
  verify(token, req, url) {
    const nonce = header(req, 'x-vobiz-signature-v3-nonce');
    if (!nonce) return false;
    const base = url.split('?')[0];
    const expected = hmacBase64('sha256', token, base + '.' + nonce);
    return anyMatch(header(req, 'x-vobiz-signature-v3'), expected) || anyMatch(header(req, 'x-vobiz-signature-ma-v3'), expected);
  },
};

export const plivoStreamDialect = (carrier: string): WsDialect => ({
  carrier,
  marksOnClear: false,
  parse(m): WsInbound {
    switch (m.event) {
      case 'start': {
        const start = m.start as Record<string, unknown> | undefined;
        return { kind: 'start', carrierCallId: field(start, 'callId'), streamId: field(start, 'streamId') || field(m, 'streamId'), params: parseExtraHeaders(field(m, 'extra_headers')) };
      }
      case 'media': return { kind: 'media', audio: Buffer.from(field(m, 'media', 'payload'), 'base64') };
      case 'playedStream': return { kind: 'mark', name: field(m, 'name') };
      case 'clearedAudio': return { kind: 'cleared' };
      case 'stop': return { kind: 'stop' };
      default: return { kind: 'other' };
    }
  },
  media: (streamId, audio, format) => ({
    event: 'playAudio', streamId,
    media: { contentType: format.encoding === 'mulaw' ? 'audio/x-mulaw' : 'audio/x-l16', sampleRate: format.sampleRate, payload: audio.toString('base64') },
  }),
  mark: (streamId, name) => ({ event: 'checkpoint', streamId, name }),
  clear: (streamId) => ({ event: 'clearAudio', streamId }),
});

/** "a=1;b=2" (Plivo's example) or "a=1,b=2" (Vobiz's example) */
export function parseExtraHeaders(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of s.split(/[;,]/)) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

interface PvCall {
  callId: string;
  requestUuid: string;
  callUuid: string | null;
  from: string;
  token: string;
  answered: boolean;
  transferTo: string | null;
  hangupWhenKnown: boolean;
  stream: MediaStream | null;
}

/** digits only: the documented examples give numbers as 14157654321 */
const digits = (n: string): string => n.replace(/[^\d]/g, '');

export class PlivoCarrier implements TelephonyProvider, CarrierInfo {
  readonly name: 'plivo' | 'vobiz';
  readonly frameMs = 20;
  private d: Dialect;
  private byCallId = new Map<string, PvCall>();
  private byUuid = new Map<string, PvCall>();
  private fetch: FetchFn;
  private clock: Clock;
  private api: string;

  constructor(private c: PlivoConfig, deps: { fetch?: FetchFn; clock?: Clock } = {}) {
    this.d = c.flavour === 'vobiz' ? VOBIZ : PLIVO;
    this.name = this.d.name;
    this.fetch = deps.fetch ?? globalFetch;
    this.clock = deps.clock ?? realClock();
    this.api = (c.apiBase ?? this.d.apiBase).replace(/\/+$/, '') + '/Account/' + encodeURIComponent(c.authId);
  }

  private hook(kind: string, callId: string): string {
    return this.c.publicUrl.replace(/\/+$/, '') + '/voice/' + this.name + '/' + kind + '/' + encodeURIComponent(callId);
  }

  private headers(): Record<string, string> {
    return { ...this.d.headers(this.c.authId, this.c.authToken), 'content-type': 'application/json', accept: 'application/json' };
  }

  async placeCall(req: PlaceCall): Promise<{ providerCallId: string }> {
    const body: Record<string, string | number> = {
      from: digits(req.from), to: digits(req.to),
      answer_url: this.hook('answer', req.callId), answer_method: 'POST',
      ring_url: this.hook('ring', req.callId), ring_method: 'POST',
      hangup_url: this.hook('hangup', req.callId), hangup_method: 'POST',
      ring_timeout: req.ringSec,
    };
    if (this.c.timeLimitSec) body.time_limit = this.c.timeLimitSec;
    if (this.c.machineDetection) { body.machine_detection = 'true'; body.machine_detection_url = this.hook('amd', req.callId); body.machine_detection_method = 'POST'; }
    const res = await send(this.fetch, this.name, this.api + '/Call/', { method: 'POST', headers: this.headers(), body: JSON.stringify(body) });
    const requestUuid = field(safeJson(res), 'request_uuid');
    if (!requestUuid) throw new Error(this.name + ' did not return a request uuid');
    const call: PvCall = {
      callId: req.callId, requestUuid, callUuid: this.d.requestIsCall ? requestUuid : null, from: req.from, token: newToken(),
      answered: false, transferTo: null, hangupWhenKnown: false, stream: null,
    };
    this.byCallId.set(req.callId, call);
    this.byUuid.set(requestUuid, call);
    return { providerCallId: requestUuid };
  }

  async hangup(providerCallId: string): Promise<void> {
    const call = this.byUuid.get(providerCallId);
    const uuid = call ? call.callUuid : providerCallId;
    if (!uuid) {
      // Plivo names the call only in its first callback; the hang-up is sent then
      if (call) call.hangupWhenKnown = true;
      return;
    }
    await send(this.fetch, this.name, this.api + '/Call/' + encodeURIComponent(uuid) + '/', { method: 'DELETE', headers: this.headers() });
  }

  async transfer(providerCallId: string, to: string): Promise<void> {
    const call = this.byUuid.get(providerCallId);
    if (!call?.callUuid) throw new Error('the call is not connected');
    call.transferTo = to;
    await send(this.fetch, this.name, this.api + '/Call/' + encodeURIComponent(call.callUuid) + '/', {
      method: 'POST', headers: this.headers(), body: JSON.stringify({ legs: 'aleg', aleg_url: this.hook('transfer', call.callId), aleg_method: 'POST' }),
    });
    // with keepCallAlive the transfer document runs once our socket closes
    call.stream?.close();
  }

  /** the answer document: a two-way stream to our socket, with the call's secret in the extra headers */
  answerXml(call: PvCall): string {
    const attrs = 'bidirectional="true" keepCallAlive="true" contentType="audio/x-mulaw;rate=8000"'
      + (this.c.timeLimitSec ? ' streamTimeout="' + this.c.timeLimitSec + '"' : '')
      + ' extraHeaders="t=' + call.token + '"';
    return '<Response><Stream ' + attrs + '>' + xmlEscape(socketBase(this.c.publicUrl) + '/voice/' + this.name + '/stream') + '</Stream></Response>';
  }

  async http(req: HttpIn, onProgress: (callId: string, p: CallProgress) => void): Promise<HttpOut> {
    const [kind, callId] = pathParts(req.path, this.name);
    if (!callId || !['answer', 'ring', 'hangup', 'amd', 'transfer'].includes(kind)) return notFound;
    const params = webhookParams(req);
    if (!this.d.verify(this.c.authToken, req, publicAddress(this.c.publicUrl, req), params)) return refused;
    const call = this.byCallId.get(callId);
    if (call && params.CallUUID && !call.callUuid) await this.learnUuid(call, params.CallUUID);
    if (call && params.CallUUID && call.callUuid && params.CallUUID !== call.callUuid && kind !== 'transfer') return refused;
    switch (kind) {
      case 'ring':
        onProgress(callId, { type: 'ringing' });
        return noContent;
      case 'answer':
        if (!call) return xml('<Response><Hangup/></Response>');
        call.answered = true;
        onProgress(callId, { type: 'answered' });
        return xml(this.answerXml(call));
      case 'amd':
        if (params.Machine === 'true') onProgress(callId, { type: 'answered', machine: true });
        return noContent;
      case 'transfer':
        if (!call?.transferTo) return xml('<Response><Hangup/></Response>');
        return xml('<Response><Dial callerId="' + xmlEscape(digits(call.from)) + '"><Number>' + xmlEscape(digits(call.transferTo)) + '</Number></Dial></Response>');
      case 'hangup': {
        const p = hangupProgress(params, call?.answered ?? false);
        onProgress(callId, p);
        if (call) this.forget(call);
        return noContent;
      }
    }
    return notFound;
  }

  async attach(socket: WebSocketLike, _query: Record<string, string>): Promise<{ callId: string; stream: MediaStream }> {
    const stream = await acceptSocket({
      socket, dialect: plivoStreamDialect(this.name), clock: this.clock,
      format: (_s, given): AudioFormat => given ?? PHONE_AUDIO,
    });
    const call = this.byUuid.get(stream.start.carrierCallId) ?? [...this.byCallId.values()].find((c) => c.callUuid === stream.start.carrierCallId);
    if (!call || !sameSecret(stream.start.params.t ?? '', call.token)) {
      stream.close();
      throw new Error(this.name + ' audio socket did not match a call in progress');
    }
    call.stream = stream;
    return { callId: call.callId, stream };
  }

  private async learnUuid(call: PvCall, uuid: string): Promise<void> {
    call.callUuid = uuid;
    this.byUuid.set(uuid, call);
    if (call.hangupWhenKnown) {
      call.hangupWhenKnown = false;
      await this.hangup(call.requestUuid).catch(() => undefined);
    }
  }

  private forget(call: PvCall): void {
    this.byCallId.delete(call.callId);
    this.byUuid.delete(call.requestUuid);
    if (call.callUuid) this.byUuid.delete(call.callUuid);
  }
}

/** what a hangup callback means for the call */
export function hangupProgress(p: Record<string, string>, answered: boolean): CallProgress {
  const status = (p.CallStatus ?? '').toLowerCase();
  const cause = (p.HangupCause ?? '').toUpperCase();
  const name = p.HangupCauseName ?? '';
  if (answered || p.AnswerTime) {
    const d = Number(p.Duration ?? p.BillDuration);
    return Number.isFinite(d) ? { type: 'ended', durationSec: d } : { type: 'ended' };
  }
  if (status === 'busy' || cause === 'USER_BUSY' || /busy/i.test(name)) return { type: 'busy' };
  if (status === 'no-answer' || status === 'timeout' || cause === 'NO_ANSWER' || /no answer|timeout/i.test(name)) return { type: 'no_answer' };
  if (/machine/i.test(name)) return { type: 'answered', machine: true };
  if (status === 'cancel' || /cancel/i.test(name)) return { type: 'ended' };
  return { type: 'failed', reason: name || cause || 'the carrier could not connect the call' };
}
