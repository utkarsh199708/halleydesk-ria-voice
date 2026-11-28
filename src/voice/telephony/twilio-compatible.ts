/* Carriers that speak the Twilio Programmable Voice and Media Streams protocol.

   Written to these pages (read 22 November 2026):
     https://www.twilio.com/docs/voice/media-streams/websocket-messages   (connected, start, media, mark, stop; media, mark, clear back)
     https://www.twilio.com/docs/voice/twiml/stream                       (<Connect><Stream>, <Parameter>; no query string in the url)
     https://www.twilio.com/docs/voice/api/call-resource                  (create a call: To, From, Twiml, StatusCallback, StatusCallbackEvent,
                                                                           Timeout, TimeLimit, MachineDetection, AsyncAmd; update a call: Status, Twiml;
                                                                           status callback parameters CallSid, CallStatus, CallDuration)
     https://www.twilio.com/docs/voice/answering-machine-detection        (AnsweredBy: machine_start, machine_end_*, human, fax, unknown)
     https://www.twilio.com/docs/usage/security                           (X-Twilio-Signature: HMAC-SHA1 of the URL followed by the
                                                                           POST fields sorted by name, name and value with no delimiter,
                                                                           keyed by the auth token, base64)
   Providers that copy this protocol can be used by setting apiBase and name. */
import type { AudioFormat, CallProgress, HttpIn, HttpOut, MediaStream, PlaceCall, TelephonyProvider, WebSocketLike } from '../contracts.js';
import { PHONE_AUDIO } from '../contracts.js';
import type { Clock } from '../runtime/clock.js';
import { realClock } from '../runtime/clock.js';
import {
  basicAuth, form, globalFetch, header, hmacBase64, newToken, noContent, notFound, pathParts, publicAddress, refused,
  safeJson, sameSecret, send, socketBase, webhookParams, xmlEscape,
} from './common.js';
import type { CarrierInfo, FetchFn } from './types.js';
import { acceptSocket, field, type WsDialect, type WsInbound } from './ws-stream.js';

export interface TwilioConfig {
  accountSid: string;
  /** signs the webhooks; also used for the REST API unless an API key is given */
  authToken: string;
  apiKeySid?: string;
  apiKeySecret?: string;
  /** https://api.twilio.com, or a compatible provider's API */
  apiBase?: string;
  /** this deployment's public https address */
  publicUrl: string;
  /** the name in webhook paths: /voice/<name>/... */
  name?: string;
  /** ask the carrier to detect answering machines */
  machineDetection?: boolean;
  /** the carrier ends the call after this many seconds whatever happens */
  timeLimitSec?: number;
}

interface TwCall { callId: string; sid: string; from: string; token: string; answered: boolean }

export const twilioDialect: WsDialect = {
  carrier: 'twilio',
  marksOnClear: true,
  parse(m): WsInbound {
    switch (m.event) {
      case 'start': {
        const start = m.start as Record<string, unknown> | undefined;
        const params = (start?.customParameters ?? {}) as Record<string, unknown>;
        const p: Record<string, string> = {};
        for (const [k, v] of Object.entries(params)) if (typeof v === 'string') p[k] = v;
        return { kind: 'start', carrierCallId: field(start, 'callSid'), streamId: field(m, 'streamSid') || field(start, 'streamSid'), params: p };
      }
      case 'media': {
        // a bidirectional stream carries only the customer's track
        if (field(m, 'media', 'track') && field(m, 'media', 'track') !== 'inbound') return { kind: 'other' };
        return { kind: 'media', audio: Buffer.from(field(m, 'media', 'payload'), 'base64') };
      }
      case 'mark': return { kind: 'mark', name: field(m, 'mark', 'name') };
      case 'stop': return { kind: 'stop' };
      default: return { kind: 'other' };
    }
  },
  media: (streamSid, audio) => ({ event: 'media', streamSid, media: { payload: audio.toString('base64') } }),
  mark: (streamSid, name) => ({ event: 'mark', streamSid, mark: { name } }),
  clear: (streamSid) => ({ event: 'clear', streamSid }),
};

/** X-Twilio-Signature for a webhook */
export function twilioSignature(authToken: string, url: string, params: Record<string, string>): string {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join('');
  return hmacBase64('sha1', authToken, data);
}

export class TwilioCompatibleCarrier implements TelephonyProvider, CarrierInfo {
  readonly name: string;
  readonly frameMs = 20;
  private byCallId = new Map<string, TwCall>();
  private bySid = new Map<string, TwCall>();
  private fetch: FetchFn;
  private clock: Clock;
  private api: string;

  constructor(private c: TwilioConfig, deps: { fetch?: FetchFn; clock?: Clock } = {}) {
    this.name = c.name ?? 'twilio';
    this.fetch = deps.fetch ?? globalFetch;
    this.clock = deps.clock ?? realClock();
    this.api = (c.apiBase ?? 'https://api.twilio.com').replace(/\/+$/, '') + '/2010-04-01/Accounts/' + encodeURIComponent(c.accountSid);
  }

  private auth(): string {
    return this.c.apiKeySid && this.c.apiKeySecret ? basicAuth(this.c.apiKeySid, this.c.apiKeySecret) : basicAuth(this.c.accountSid, this.c.authToken);
  }

  private hook(kind: string, callId: string): string {
    return this.c.publicUrl.replace(/\/+$/, '') + '/voice/' + this.name + '/' + kind + '/' + encodeURIComponent(callId);
  }

  /** the answer document: connect the call to our audio socket, with the call id and its secret as stream parameters */
  answerTwiml(callId: string, token: string): string {
    return '<Response><Connect><Stream url="' + xmlEscape(socketBase(this.c.publicUrl) + '/voice/' + this.name + '/stream') + '">'
      + '<Parameter name="callId" value="' + xmlEscape(callId) + '"/><Parameter name="token" value="' + token + '"/>'
      + '</Stream></Connect></Response>';
  }

  async placeCall(req: PlaceCall): Promise<{ providerCallId: string }> {
    const token = newToken();
    const fields: [string, string][] = [
      ['To', req.to], ['From', req.from], ['Twiml', this.answerTwiml(req.callId, token)],
      ['StatusCallback', this.hook('status', req.callId)], ['StatusCallbackMethod', 'POST'],
      ['StatusCallbackEvent', 'initiated'], ['StatusCallbackEvent', 'ringing'], ['StatusCallbackEvent', 'answered'], ['StatusCallbackEvent', 'completed'],
      ['Timeout', String(req.ringSec)],
    ];
    if (this.c.timeLimitSec) fields.push(['TimeLimit', String(this.c.timeLimitSec)]);
    if (this.c.machineDetection) {
      fields.push(['MachineDetection', 'Enable'], ['AsyncAmd', 'true'], ['AsyncAmdStatusCallback', this.hook('amd', req.callId)], ['AsyncAmdStatusCallbackMethod', 'POST']);
    }
    const body = await send(this.fetch, this.name, this.api + '/Calls.json', {
      method: 'POST', headers: { authorization: this.auth(), 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: form(fields),
    });
    const sid = field(safeJson(body), 'sid');
    if (!sid) throw new Error(this.name + ' did not return a call sid');
    const call: TwCall = { callId: req.callId, sid, from: req.from, token, answered: false };
    this.byCallId.set(req.callId, call);
    this.bySid.set(sid, call);
    return { providerCallId: sid };
  }

  async hangup(providerCallId: string): Promise<void> {
    const call = this.bySid.get(providerCallId);
    // a call still ringing is canceled; an answered one is completed
    await this.update(providerCallId, [['Status', call && !call.answered ? 'canceled' : 'completed']]);
    this.forget(providerCallId);
  }

  async transfer(providerCallId: string, to: string): Promise<void> {
    const call = this.bySid.get(providerCallId);
    const callerId = call ? ' callerId="' + xmlEscape(call.from) + '"' : '';
    // new TwiML ends the <Connect><Stream> and dials the team
    await this.update(providerCallId, [['Twiml', '<Response><Dial' + callerId + '>' + xmlEscape(to) + '</Dial></Response>']]);
  }

  private async update(sid: string, fields: [string, string][]): Promise<void> {
    await send(this.fetch, this.name, this.api + '/Calls/' + encodeURIComponent(sid) + '.json', {
      method: 'POST', headers: { authorization: this.auth(), 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: form(fields),
    });
  }

  async http(req: HttpIn, onProgress: (callId: string, p: CallProgress) => void): Promise<HttpOut> {
    const [kind, callId] = pathParts(req.path, this.name);
    if (!callId || (kind !== 'status' && kind !== 'amd')) return notFound;
    const params = webhookParams(req);
    const sig = header(req, 'x-twilio-signature') ?? '';
    if (!sig || !sameSecret(sig, twilioSignature(this.c.authToken, publicAddress(this.c.publicUrl, req), params))) return refused;
    const call = this.byCallId.get(callId);
    if (call && params.CallSid && params.CallSid !== call.sid) return refused;
    const p = kind === 'amd' ? amdProgress(params.AnsweredBy) : statusProgress(params);
    if (p) {
      if (call && p.type === 'answered') call.answered = true;
      onProgress(callId, p);
      if (call && (p.type === 'ended' || p.type === 'busy' || p.type === 'no_answer' || p.type === 'failed')) this.forget(call.sid);
    }
    return noContent;
  }

  async attach(socket: WebSocketLike, _query: Record<string, string>): Promise<{ callId: string; stream: MediaStream }> {
    const stream = await acceptSocket({ socket, dialect: twilioDialect, clock: this.clock, format: (): AudioFormat => PHONE_AUDIO });
    const callId = stream.start.params.callId ?? '';
    const call = this.byCallId.get(callId);
    const token = stream.start.params.token ?? '';
    if (!call || !sameSecret(token, call.token) || (stream.start.carrierCallId && stream.start.carrierCallId !== call.sid)) {
      stream.close();
      throw new Error(this.name + ' audio socket did not match a call in progress');
    }
    call.answered = true;
    return { callId, stream };
  }

  private forget(sid: string): void {
    const c = this.bySid.get(sid);
    if (!c) return;
    this.bySid.delete(sid);
    this.byCallId.delete(c.callId);
  }
}

export function statusProgress(p: Record<string, string>): CallProgress | null {
  switch (p.CallStatus) {
    case 'ringing': return { type: 'ringing' };
    case 'in-progress': return { type: 'answered' };
    case 'completed': case 'canceled': {
      const d = Number(p.CallDuration);
      return Number.isFinite(d) ? { type: 'ended', durationSec: d } : { type: 'ended' };
    }
    case 'busy': return { type: 'busy' };
    case 'no-answer': return { type: 'no_answer' };
    case 'failed': return { type: 'failed', reason: 'the carrier could not connect the call' + (p.SipResponseCode ? ' (SIP ' + p.SipResponseCode + ')' : '') };
    default: return null;
  }
}

function amdProgress(answeredBy: string | undefined): CallProgress | null {
  if (!answeredBy) return null;
  if (answeredBy.startsWith('machine') || answeredBy === 'fax') return { type: 'answered', machine: true };
  return null;
}
