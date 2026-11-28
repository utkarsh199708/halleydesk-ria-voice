import { describe, expect, it } from 'vitest';
import type { CallProgress, HttpIn } from '../contracts.js';
import { VirtualClock } from '../runtime/clock.js';
import { CarrierError } from './types.js';
import { fakeFetch, FakeSocket } from './fixtures.js';
import { TwilioCompatibleCarrier, twilioSignature } from './twilio-compatible.js';

const TOKEN = 'test-auth-token';
const PUBLIC = 'https://desk.example.in';
const SID = 'CA0123456789abcdef0123456789abcdef';

function carrier(replies: { status?: number; body: string }[] = [{ body: JSON.stringify({ sid: SID, status: 'queued' }) }]) {
  const f = fakeFetch(replies);
  const clock = new VirtualClock();
  const c = new TwilioCompatibleCarrier({ accountSid: 'AC123', authToken: TOKEN, publicUrl: PUBLIC, machineDetection: true, timeLimitSec: 660 }, { fetch: f.fn, clock });
  return { c, f, clock };
}

/** a status callback as Twilio sends it, signed or not */
function callback(path: string, params: Record<string, string>, sign = TOKEN): HttpIn {
  const raw = new URLSearchParams(params).toString();
  return {
    method: 'POST', path, query: {}, body: params, rawBody: raw,
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'X-Twilio-Signature': twilioSignature(sign, PUBLIC + path, params) },
  };
}

describe('Twilio-compatible carrier', () => {
  it('computes the signature as in the worked example of Twilio\'s security documentation', () => {
    const params = { CallSid: 'CA1234567890ABCDE', Caller: '+14158675309', Digits: '1234', From: '+14158675309', To: '+18005551212' };
    expect(twilioSignature('12345', 'https://mycompany.com/myapp.php?foo=1&bar=2', params)).toBe('RSOYDt4T1cUTdK1PDd93/VVr8B8=');
  });

  it('places a call with the stream answer document, status callbacks and machine detection', async () => {
    const { c, f } = carrier();
    const r = await c.placeCall({ callId: 'CALL-1', to: '+919876543210', from: '+911600123456', ringSec: 30 });
    expect(r.providerCallId).toBe(SID);
    const req = f.requests[0];
    expect(req.url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC123/Calls.json');
    expect(req.headers.authorization).toBe('Basic ' + Buffer.from('AC123:' + TOKEN).toString('base64'));
    const body = new URLSearchParams(req.body);
    expect(body.get('To')).toBe('+919876543210');
    expect(body.get('From')).toBe('+911600123456');
    expect(body.get('Twiml')).toMatch(/^<Response><Connect><Stream url="wss:\/\/desk\.example\.in\/voice\/twilio\/stream"><Parameter name="callId" value="CALL-1"\/><Parameter name="token" value="[0-9a-f]{32}"\/><\/Stream><\/Connect><\/Response>$/);
    expect(body.get('StatusCallback')).toBe(PUBLIC + '/voice/twilio/status/CALL-1');
    expect(body.getAll('StatusCallbackEvent')).toEqual(['initiated', 'ringing', 'answered', 'completed']);
    expect(body.get('Timeout')).toBe('30');
    expect(body.get('TimeLimit')).toBe('660');
    expect(body.get('MachineDetection')).toBe('Enable');
    expect(body.get('AsyncAmdStatusCallback')).toBe(PUBLIC + '/voice/twilio/amd/CALL-1');
  });

  it('turns status callbacks into call progress, and refuses a bad signature', async () => {
    const { c } = carrier();
    await c.placeCall({ callId: 'CALL-1', to: '+919876543210', from: '+911600123456', ringSec: 30 });
    const seen: CallProgress[] = [];
    const on = (_id: string, p: CallProgress): number => seen.push(p);
    const base = { CallSid: SID, AccountSid: 'AC123', To: '+919876543210', From: '+911600123456', Direction: 'outbound-api' };
    expect((await c.http(callback('/voice/twilio/status/CALL-1', { ...base, CallStatus: 'ringing' }), on)).status).toBe(204);
    await c.http(callback('/voice/twilio/status/CALL-1', { ...base, CallStatus: 'in-progress' }), on);
    await c.http(callback('/voice/twilio/amd/CALL-1', { CallSid: SID, AccountSid: 'AC123', AnsweredBy: 'machine_start' }), on);
    await c.http(callback('/voice/twilio/status/CALL-1', { ...base, CallStatus: 'completed', CallDuration: '42' }), on);
    expect(seen).toEqual([{ type: 'ringing' }, { type: 'answered' }, { type: 'answered', machine: true }, { type: 'ended', durationSec: 42 }]);

    const forged = await c.http(callback('/voice/twilio/status/CALL-1', { ...base, CallStatus: 'completed' }, 'wrong-token'), on);
    expect(forged.status).toBe(403);
    const unsigned = await c.http({ ...callback('/voice/twilio/status/CALL-1', base), headers: {} }, on);
    expect(unsigned.status).toBe(403);
    expect(seen).toHaveLength(4);
  });

  it('maps busy, no answer and failed', async () => {
    const { c } = carrier();
    const seen: CallProgress[] = [];
    for (const s of ['busy', 'no-answer', 'failed']) await c.http(callback('/voice/twilio/status/X', { CallSid: 'CAx', CallStatus: s, SipResponseCode: '404' }), (_i, p) => seen.push(p));
    expect(seen).toEqual([{ type: 'busy' }, { type: 'no_answer' }, { type: 'failed', reason: 'the carrier could not connect the call (SIP 404)' }]);
  });

  it('attaches the audio socket from the documented messages and plays, marks and clears', async () => {
    const { c, f } = carrier();
    await c.placeCall({ callId: 'CALL-1', to: '+919876543210', from: '+911600123456', ringSec: 30 });
    const token = /name="token" value="([0-9a-f]+)"/.exec(new URLSearchParams(f.requests[0].body).get('Twiml')!)![1];
    const ws = new FakeSocket();
    const attached = c.attach(ws, {});
    ws.emit({ event: 'connected', protocol: 'Call', version: '1.0.0' });
    ws.emit({
      event: 'start', sequenceNumber: '1', streamSid: 'MZ1',
      start: { accountSid: 'AC123', streamSid: 'MZ1', callSid: SID, tracks: ['inbound'], mediaFormat: { encoding: 'audio/x-mulaw', sampleRate: 8000, channels: 1 }, customParameters: { callId: 'CALL-1', token } },
    });
    const { callId, stream } = await attached;
    expect(callId).toBe('CALL-1');
    expect(stream.format).toEqual({ encoding: 'mulaw', sampleRate: 8000 });
    const heard: Buffer[] = [];
    stream.onAudio((b) => heard.push(b));
    ws.emit({ event: 'media', sequenceNumber: '3', media: { track: 'inbound', chunk: '1', timestamp: '5', payload: Buffer.alloc(160, 0x7f).toString('base64') }, streamSid: 'MZ1' });
    expect(heard[0].length).toBe(160);

    stream.play(Buffer.alloc(160, 0xff));
    expect(ws.events('media')[0]).toEqual({ event: 'media', streamSid: 'MZ1', media: { payload: Buffer.alloc(160, 0xff).toString('base64') } });
    let drained = false;
    void stream.drained().then(() => { drained = true; });
    const mark = ws.events('mark')[0] as { mark: { name: string } };
    expect(mark).toMatchObject({ event: 'mark', streamSid: 'MZ1' });
    await Promise.resolve();
    expect(drained).toBe(false);
    ws.emit({ event: 'mark', sequenceNumber: '4', streamSid: 'MZ1', mark: { name: mark.mark.name } });
    await Promise.resolve();
    expect(drained).toBe(true);

    stream.clear();
    expect(ws.events('clear')).toEqual([{ event: 'clear', streamSid: 'MZ1' }]);
    let closed = false;
    stream.onClose(() => { closed = true; });
    ws.emit({ event: 'stop', sequenceNumber: '5', stop: { accountSid: 'AC123', callSid: SID }, streamSid: 'MZ1' });
    expect(closed).toBe(true);
  });

  it('refuses a socket whose token or call does not match', async () => {
    const { c } = carrier();
    await c.placeCall({ callId: 'CALL-1', to: '+919876543210', from: '+911600123456', ringSec: 30 });
    const ws = new FakeSocket();
    const attached = c.attach(ws, {});
    ws.emit({ event: 'start', streamSid: 'MZ1', start: { streamSid: 'MZ1', callSid: SID, customParameters: { callId: 'CALL-1', token: 'guess' } } });
    await expect(attached).rejects.toThrow(/did not match/);
    expect(ws.closedWith).not.toBeNull();
  });

  it('gives up on a socket that never says which call it is', async () => {
    const { c, clock } = carrier();
    const ws = new FakeSocket();
    const attached = c.attach(ws, {});
    const check = expect(attached).rejects.toThrow(/no start message/);
    await clock.advance(11_000);
    await check;
  });

  it('hangs up, cancels a ringing call, and transfers with new TwiML', async () => {
    const { c, f } = carrier([{ body: JSON.stringify({ sid: SID }) }, { body: '{}' }, { body: JSON.stringify({ sid: 'CA2' }) }, { body: '{}' }, { body: '{}' }]);
    await c.placeCall({ callId: 'CALL-1', to: '+919876543210', from: '+911600123456', ringSec: 30 });
    await c.hangup(SID);
    expect(f.requests[1].url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC123/Calls/' + SID + '.json');
    expect(new URLSearchParams(f.requests[1].body).get('Status')).toBe('canceled');
    await c.placeCall({ callId: 'CALL-2', to: '+919876543210', from: '+911600123456', ringSec: 30 });
    await c.http(callback('/voice/twilio/status/CALL-2', { CallSid: 'CA2', CallStatus: 'in-progress' }), () => undefined);
    await c.transfer('CA2', '+911140000000');
    expect(new URLSearchParams(f.requests[3].body).get('Twiml')).toBe('<Response><Dial callerId="+911600123456">+911140000000</Dial></Response>');
    await c.hangup('CA2');
    expect(new URLSearchParams(f.requests[4].body).get('Status')).toBe('completed');
  });

  it('never repeats the dialled number in an error', async () => {
    const { c } = carrier([{ status: 400, body: JSON.stringify({ code: 21211, message: "The 'To' number +919876543210 is not a valid phone number." }) }]);
    const e = await c.placeCall({ callId: 'CALL-1', to: '+919876543210', from: '+911600123456', ringSec: 30 }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(CarrierError);
    expect(String((e as Error).message)).not.toMatch(/9876543210/);
    expect(String((e as Error).message)).toContain('21211');
  });
});
