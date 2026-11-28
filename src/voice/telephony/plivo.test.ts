import { describe, expect, it } from 'vitest';
import type { CallProgress, HttpIn } from '../contracts.js';
import { VirtualClock } from '../runtime/clock.js';
import { hmacBase64 } from './common.js';
import { fakeFetch, FakeSocket } from './fixtures.js';
import { hangupProgress, parseExtraHeaders, PlivoCarrier, plivoV3Base } from './plivo.js';

const TOKEN = 'plivo-auth-token';
const PUBLIC = 'https://desk.example.in';
const REQ = '9834029e-58b6-11e1-b8b7-a5bd0e4e126f';
const CALL = '57a1b60a-5c0b-11e7-9082-ef888d0400e9';

function carrier(flavour: 'plivo' | 'vobiz', replies?: { status?: number; body: string }[]) {
  const f = fakeFetch(replies ?? [{ body: JSON.stringify({ message: 'call fired', request_uuid: REQ, api_id: 'x' }) }]);
  const c = new PlivoCarrier({ flavour, authId: 'MA123', authToken: TOKEN, publicUrl: PUBLIC, machineDetection: true, timeLimitSec: 660 }, { fetch: f.fn, clock: new VirtualClock() });
  return { c, f };
}

function signedPlivo(path: string, params: Record<string, string>, token = TOKEN): HttpIn {
  const nonce = '12345678901234567890';
  const sig = hmacBase64('sha256', token, plivoV3Base(PUBLIC + path, 'POST', params, nonce));
  return { method: 'POST', path, query: {}, body: params, rawBody: new URLSearchParams(params).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded', 'X-Plivo-Signature-V3': sig, 'X-Plivo-Signature-V3-Nonce': nonce } };
}

function signedVobiz(path: string, params: Record<string, string>, token = TOKEN): HttpIn {
  const nonce = '98765432109876543210';
  const sig = hmacBase64('sha256', token, PUBLIC + path + '.' + nonce);
  return { method: 'POST', path, query: {}, body: params, rawBody: new URLSearchParams(params).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded', 'X-Vobiz-Signature-V3': sig, 'X-Vobiz-Signature-V3-Nonce': nonce } };
}

describe('Plivo carrier', () => {
  it('assembles the V3 signature string as in Plivo\'s example', () => {
    const params = { Digits: '1234', To: '+15555555555', From: '+15551111111', CallUUID: '4vbcpem8-0u46-x1ha-9af1-438vc92bf374' };
    expect(plivoV3Base('https://example.com/abcd?foo=bar', 'POST', params, 'kjsdhfsd87sd7yisud2'))
      .toBe('https://example.com/abcd?foo=bar.CallUUID4vbcpem8-0u46-x1ha-9af1-438vc92bf374Digits1234From+15551111111To+15555555555.kjsdhfsd87sd7yisud2');
  });

  it('places a call with answer, ring, hangup and machine detection addresses', async () => {
    const { c, f } = carrier('plivo');
    const r = await c.placeCall({ callId: 'CALL-1', to: '+919876543210', from: '+911600123456', ringSec: 30 });
    expect(r.providerCallId).toBe(REQ);
    const req = f.requests[0];
    expect(req.url).toBe('https://api.plivo.com/v1/Account/MA123/Call/');
    expect(req.headers.authorization).toBe('Basic ' + Buffer.from('MA123:' + TOKEN).toString('base64'));
    expect(JSON.parse(req.body!)).toEqual({
      from: '911600123456', to: '919876543210',
      answer_url: PUBLIC + '/voice/plivo/answer/CALL-1', answer_method: 'POST',
      ring_url: PUBLIC + '/voice/plivo/ring/CALL-1', ring_method: 'POST',
      hangup_url: PUBLIC + '/voice/plivo/hangup/CALL-1', hangup_method: 'POST',
      ring_timeout: 30, time_limit: 660,
      machine_detection: 'true', machine_detection_url: PUBLIC + '/voice/plivo/amd/CALL-1', machine_detection_method: 'POST',
    });
  });

  it('answers with a two-way stream document, reports progress, and refuses a bad signature', async () => {
    const { c } = carrier('plivo');
    await c.placeCall({ callId: 'CALL-1', to: '+919876543210', from: '+911600123456', ringSec: 30 });
    const seen: CallProgress[] = [];
    const on = (_i: string, p: CallProgress): number => seen.push(p);
    const base = { From: '911600123456', To: '919876543210', RequestUUID: REQ, CallUUID: CALL, Direction: 'outbound' };
    expect((await c.http(signedPlivo('/voice/plivo/ring/CALL-1', { ...base, Event: 'Ring', CallStatus: 'ringing' }), on)).status).toBe(204);
    const ans = await c.http(signedPlivo('/voice/plivo/answer/CALL-1', { ...base, Event: 'StartApp', CallStatus: 'in-progress' }), on);
    expect(ans.status).toBe(200);
    expect(ans.headers?.['content-type']).toBe('application/xml');
    expect(ans.body).toMatch(/<Response><Stream bidirectional="true" keepCallAlive="true" contentType="audio\/x-mulaw;rate=8000" streamTimeout="660" extraHeaders="t=[0-9a-f]{32}">wss:\/\/desk\.example\.in\/voice\/plivo\/stream<\/Stream><\/Response>$/);
    await c.http(signedPlivo('/voice/plivo/amd/CALL-1', { CallUUID: CALL, Machine: 'true', Event: 'MachineDetection' }), on);
    await c.http(signedPlivo('/voice/plivo/hangup/CALL-1', { ...base, Event: 'Hangup', CallStatus: 'completed', HangupCause: 'NORMAL_CLEARING', Duration: '61', AnswerTime: '2026-11-23 11:00:05' }), on);
    expect(seen).toEqual([{ type: 'ringing' }, { type: 'answered' }, { type: 'answered', machine: true }, { type: 'ended', durationSec: 61 }]);
    const bad = await c.http(signedPlivo('/voice/plivo/hangup/CALL-1', base, 'not-the-token'), on);
    expect(bad.status).toBe(403);
    const none = await c.http({ ...signedPlivo('/voice/plivo/hangup/CALL-1', base), headers: {} }, on);
    expect(none.status).toBe(403);
    expect(seen).toHaveLength(4);
  });

  it('reads busy, no answer and failure from the hangup callback', () => {
    expect(hangupProgress({ CallStatus: 'busy' }, false)).toEqual({ type: 'busy' });
    expect(hangupProgress({ CallStatus: 'completed', HangupCause: 'USER_BUSY' }, false)).toEqual({ type: 'busy' });
    expect(hangupProgress({ CallStatus: 'no-answer' }, false)).toEqual({ type: 'no_answer' });
    expect(hangupProgress({ CallStatus: 'timeout' }, false)).toEqual({ type: 'no_answer' });
    expect(hangupProgress({ CallStatus: 'failed', HangupCauseName: 'Unallocated number' }, false)).toEqual({ type: 'failed', reason: 'Unallocated number' });
  });

  it('attaches the audio socket from the documented start, media, playedStream and clearedAudio events', async () => {
    const { c } = carrier('plivo');
    await c.placeCall({ callId: 'CALL-1', to: '+919876543210', from: '+911600123456', ringSec: 30 });
    const ans = await c.http(signedPlivo('/voice/plivo/answer/CALL-1', { RequestUUID: REQ, CallUUID: CALL, CallStatus: 'in-progress' }), () => undefined);
    const t = /extraHeaders="t=([0-9a-f]+)"/.exec(ans.body!)![1];
    const ws = new FakeSocket();
    const attached = c.attach(ws, {});
    ws.emit({ event: 'start', sequenceNumber: 1, start: { callId: CALL, streamId: 'ST1', accountId: 'MA123', tracks: ['inbound'], mediaFormat: { encoding: 'audio/x-mulaw', sampleRate: 8000 } }, extra_headers: 't=' + t });
    const { callId, stream } = await attached;
    expect(callId).toBe('CALL-1');
    const got: Buffer[] = [];
    stream.onAudio((b) => got.push(b));
    ws.emit({ event: 'media', sequenceNumber: 2, streamId: 'ST1', media: { track: 'inbound', timestamp: '1705312200000', chunk: 1, payload: Buffer.alloc(160, 1).toString('base64') }, extra_headers: 't=' + t });
    expect(got[0].length).toBe(160);
    stream.play(Buffer.alloc(160, 0xff));
    expect(ws.events('playAudio')[0]).toEqual({ event: 'playAudio', streamId: 'ST1', media: { contentType: 'audio/x-mulaw', sampleRate: 8000, payload: Buffer.alloc(160, 0xff).toString('base64') } });
    let drained = false;
    void stream.drained().then(() => { drained = true; });
    const cp = ws.events('checkpoint')[0] as { name: string };
    expect(cp).toMatchObject({ event: 'checkpoint', streamId: 'ST1' });
    ws.emit({ event: 'playedStream', sequenceNumber: 3, streamId: 'ST1', name: cp.name });
    await Promise.resolve();
    expect(drained).toBe(true);
    stream.clear();
    expect(ws.events('clearAudio')).toEqual([{ event: 'clearAudio', streamId: 'ST1' }]);
  });

  it('refuses a socket without the call\'s secret', async () => {
    const { c } = carrier('plivo');
    await c.placeCall({ callId: 'CALL-1', to: '+919876543210', from: '+911600123456', ringSec: 30 });
    await c.http(signedPlivo('/voice/plivo/answer/CALL-1', { RequestUUID: REQ, CallUUID: CALL }), () => undefined);
    const ws = new FakeSocket();
    const attached = c.attach(ws, {});
    ws.emit({ event: 'start', start: { callId: CALL, streamId: 'ST1' }, extra_headers: 't=guess' });
    await expect(attached).rejects.toThrow(/did not match/);
  });

  it('hangs up by call uuid, waiting for it when only the request uuid is known, and transfers by a new document', async () => {
    const { c, f } = carrier('plivo', [{ body: JSON.stringify({ request_uuid: REQ }) }, { status: 204, body: '' }, { body: JSON.stringify({ message: 'call transferred' }) }]);
    await c.placeCall({ callId: 'CALL-1', to: '+919876543210', from: '+911600123456', ringSec: 30 });
    await c.hangup(REQ);
    expect(f.requests).toHaveLength(1);
    await c.http(signedPlivo('/voice/plivo/ring/CALL-1', { RequestUUID: REQ, CallUUID: CALL, CallStatus: 'ringing' }), () => undefined);
    expect(f.requests[1]).toMatchObject({ method: 'DELETE', url: 'https://api.plivo.com/v1/Account/MA123/Call/' + CALL + '/' });

    await c.transfer(REQ, '+911140000000');
    expect(f.requests[2].url).toBe('https://api.plivo.com/v1/Account/MA123/Call/' + CALL + '/');
    expect(JSON.parse(f.requests[2].body!)).toEqual({ legs: 'aleg', aleg_url: PUBLIC + '/voice/plivo/transfer/CALL-1', aleg_method: 'POST' });
    const doc = await c.http(signedPlivo('/voice/plivo/transfer/CALL-1', { CallUUID: CALL }), () => undefined);
    expect(doc.body).toContain('<Response><Dial callerId="911600123456"><Number>911140000000</Number></Dial></Response>');
  });

  it('parses both documented forms of extra headers', () => {
    expect(parseExtraHeaders('userId=12345;sessionId=abc-xyz')).toEqual({ userId: '12345', sessionId: 'abc-xyz' });
    expect(parseExtraHeaders('test1=12,test2=123')).toEqual({ test1: '12', test2: '123' });
  });
});

describe('Vobiz (Plivo-compatible) carrier', () => {
  it('uses the Vobiz address, X-Auth headers, and the request uuid as the call uuid', async () => {
    const { c, f } = carrier('vobiz', [{ body: JSON.stringify({ api_id: 'a', message: 'Call fired', request_uuid: REQ }) }, { status: 204, body: '' }]);
    expect(c.name).toBe('vobiz');
    await c.placeCall({ callId: 'CALL-1', to: '+919876543210', from: '+911600123456', ringSec: 30 });
    expect(f.requests[0].url).toBe('https://api.vobiz.ai/api/v1/Account/MA123/Call/');
    expect(f.requests[0].headers['x-auth-id']).toBe('MA123');
    expect(f.requests[0].headers['x-auth-token']).toBe(TOKEN);
    expect(f.requests[0].headers.authorization).toBeUndefined();
    expect(JSON.parse(f.requests[0].body!).answer_url).toBe(PUBLIC + '/voice/vobiz/answer/CALL-1');
    // no callback needed before a hang-up: the request uuid already names the call
    await c.hangup(REQ);
    expect(f.requests[1]).toMatchObject({ method: 'DELETE', url: 'https://api.vobiz.ai/api/v1/Account/MA123/Call/' + REQ + '/' });
  });

  it('checks the Vobiz V3 signature over the address and nonce, and refuses a bad one', async () => {
    const { c } = carrier('vobiz');
    await c.placeCall({ callId: 'CALL-1', to: '+919876543210', from: '+911600123456', ringSec: 30 });
    const seen: CallProgress[] = [];
    const ok = await c.http(signedVobiz('/voice/vobiz/answer/CALL-1', { CallUUID: REQ, Event: 'StartApp', CallStatus: 'in-progress' }), (_i, p) => seen.push(p));
    expect(ok.status).toBe(200);
    expect(ok.body).toContain('/voice/vobiz/stream</Stream>');
    expect(seen).toEqual([{ type: 'answered' }]);
    const bad = await c.http(signedVobiz('/voice/vobiz/hangup/CALL-1', { CallUUID: REQ }, 'wrong'), (_i, p) => seen.push(p));
    expect(bad.status).toBe(403);
    // a Plivo-style signature is not accepted by the Vobiz adapter
    const plivoStyle = await c.http(signedPlivo('/voice/vobiz/hangup/CALL-1', { CallUUID: REQ }), (_i, p) => seen.push(p));
    expect(plivoStyle.status).toBe(403);
    expect(seen).toHaveLength(1);
  });
});
