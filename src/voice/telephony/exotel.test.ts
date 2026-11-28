import { describe, expect, it } from 'vitest';
import type { CallProgress, HttpIn } from '../contracts.js';
import { VirtualClock } from '../runtime/clock.js';
import { ExotelCarrier, exotelProgress } from './exotel.js';
import { fakeFetch, FakeSocket } from './fixtures.js';

const PUBLIC = 'https://desk.example.in';
const SECRET = 'hook-secret-123';
const SID = 'a1b2c3d4e5f6';

function carrier(replies?: { status?: number; body: string }[]) {
  const f = fakeFetch(replies ?? [{ body: JSON.stringify({ Call: { Sid: SID, Status: 'in-progress', Direction: 'outbound-api' } }) }]);
  const c = new ExotelCarrier({ accountSid: 'acme1', apiKey: 'KEY', apiToken: 'TOK', publicUrl: PUBLIC, webhookSecret: SECRET, timeLimitSec: 660 }, { fetch: f.fn, clock: new VirtualClock() });
  return { c, f };
}

const status = (path: string, body: Record<string, unknown>): HttpIn => ({ method: 'POST', path, query: {}, headers: { 'content-type': 'application/json' }, body, rawBody: JSON.stringify(body) });

describe('Exotel carrier', () => {
  it('connects the call to our stream with the Connect Voice AI request', async () => {
    const { c, f } = carrier();
    const r = await c.placeCall({ callId: 'CALL-1', to: '+919876543210', from: '08047491899', ringSec: 30 });
    expect(r.providerCallId).toBe(SID);
    const req = f.requests[0];
    expect(req.url).toBe('https://api.in.exotel.com/v1/Accounts/acme1/Calls/connect');
    expect(req.headers.authorization).toBe('Basic ' + Buffer.from('KEY:TOK').toString('base64'));
    const b = new URLSearchParams(req.body);
    expect(b.get('From')).toBe('+919876543210');
    expect(b.get('CallerId')).toBe('08047491899');
    expect(b.get('StreamType')).toBe('bidirectional');
    expect(b.get('StreamUrl')).toMatch(/^wss:\/\/desk\.example\.in\/voice\/exotel\/stream\?callId=CALL-1&t=[0-9a-f]{32}&sample-rate=8000$/);
    expect(b.get('StatusCallback')).toBe(PUBLIC + '/voice/exotel/status/CALL-1/' + SECRET);
    expect(b.getAll('StatusCallbackEvents[]')).toEqual(['ringing', 'answered', 'terminal']);
    expect(b.get('TimeLimit')).toBe('660');
  });

  it('reads the call sid from an XML answer too', async () => {
    const { c } = carrier([{ body: '<TwilioResponse><Call><Sid>xml-sid-1</Sid></Call></TwilioResponse>' }]);
    expect((await c.placeCall({ callId: 'CALL-1', to: '+919876543210', from: '08047491899', ringSec: 30 })).providerCallId).toBe('xml-sid-1');
  });

  it('turns status callbacks into progress, including a machine on a leg, and refuses a wrong secret', async () => {
    const { c } = carrier();
    await c.placeCall({ callId: 'CALL-1', to: '+919876543210', from: '08047491899', ringSec: 30 });
    const seen: CallProgress[] = [];
    const on = (_i: string, p: CallProgress): number => seen.push(p);
    await c.http(status('/voice/exotel/status/CALL-1/' + SECRET, { CallSid: SID, EventType: 'answered', Status: 'in-progress', Legs: [{ OnCallDuration: 0, Status: 'in-progress', AnsweredBy: 'NA' }, { Status: 'in-progress', AnsweredBy: 'Machine' }] }), on);
    await c.http(status('/voice/exotel/status/CALL-1/' + SECRET, { CallSid: SID, EventType: 'terminal', Status: 'completed', ConversationDuration: 320 }), on);
    expect(seen).toEqual([{ type: 'answered', machine: true }, { type: 'ended', durationSec: 320 }]);
    const forged = await c.http(status('/voice/exotel/status/CALL-1/guess', { CallSid: SID, Status: 'completed' }), on);
    expect(forged.status).toBe(403);
    expect(seen).toHaveLength(2);
  });

  it('maps the documented terminal statuses', () => {
    expect(exotelProgress({ Status: 'busy' })).toEqual({ type: 'busy' });
    expect(exotelProgress({ Status: 'no-answer' })).toEqual({ type: 'no_answer' });
    expect(exotelProgress({ Status: 'failed' })).toEqual({ type: 'failed', reason: 'Exotel could not connect the call' });
    expect(exotelProgress({ CallSid: 'x', DateUpdated: '2024-01-15 14:30:45', Status: 'completed', RecordingUrl: 'null' })).toEqual({ type: 'ended' });
  });

  it('attaches the socket from the documented connected and start messages, and sends audio in accepted chunk sizes', async () => {
    const { c, f } = carrier();
    await c.placeCall({ callId: 'CALL-1', to: '+919876543210', from: '08047491899', ringSec: 30 });
    const url = new URL(new URLSearchParams(f.requests[0].body).get('StreamUrl')!);
    const ws = new FakeSocket();
    const attached = c.attach(ws, Object.fromEntries(url.searchParams));
    ws.emit({ event: 'connected' });
    ws.emit({
      event: 'start', sequence_number: '1', stream_sid: 'MZ9',
      start: { stream_sid: 'MZ9', call_sid: SID, account_sid: 'acme1', from: '+919876543210', to: '08047491899', custom_parameters: {}, media_format: { encoding: 'audio/x-raw', sample_rate: '8000', bit_rate: '16' } },
    });
    const { callId, stream } = await attached;
    expect(callId).toBe('CALL-1');
    expect(stream.format).toEqual({ encoding: 'pcm16', sampleRate: 8000 });
    const got: Buffer[] = [];
    stream.onAudio((b) => got.push(b));
    ws.emit({ event: 'media', sequence_number: '3', stream_sid: 'MZ9', media: { chunk: '2', timestamp: '200', payload: Buffer.alloc(1600).toString('base64') } });
    expect(got[0].length).toBe(1600);
    // the end of a line is padded to the 3,200-byte minimum, in multiples of 320
    stream.play(Buffer.alloc(1000, 1));
    stream.play(Buffer.alloc(3300, 1));
    const sizes = ws.events('media').map((m) => Buffer.from((m.media as { payload: string }).payload, 'base64').length);
    expect(sizes).toEqual([3200, 3520]);
    expect(ws.events('media')[0]).toMatchObject({ event: 'media', stream_sid: 'MZ9' });
    void stream.drained();
    expect(ws.events('mark')[0]).toMatchObject({ event: 'mark', stream_sid: 'MZ9' });
    stream.clear();
    expect(ws.events('clear')).toEqual([{ event: 'clear', stream_sid: 'MZ9' }]);
    let closed = false;
    stream.onClose(() => { closed = true; });
    ws.emit({ event: 'stop', sequence_number: '20', stream_sid: 'MZ9', stop: { call_sid: SID, account_sid: 'acme1', reason: 'callended' } });
    expect(closed).toBe(true);
  });

  it('refuses a socket with the wrong secret', async () => {
    const { c } = carrier();
    await c.placeCall({ callId: 'CALL-1', to: '+919876543210', from: '08047491899', ringSec: 30 });
    const ws = new FakeSocket();
    const attached = c.attach(ws, { callId: 'CALL-1', t: 'guess' });
    ws.emit({ event: 'start', stream_sid: 'MZ9', start: { stream_sid: 'MZ9', call_sid: SID } });
    await expect(attached).rejects.toThrow(/did not match/);
  });

  it('hangs up by closing the stream, and has no transfer', async () => {
    const { c } = carrier();
    expect('transfer' in c).toBe(false);
    await c.placeCall({ callId: 'CALL-1', to: '+919876543210', from: '08047491899', ringSec: 30 });
    const ws = new FakeSocket();
    const attached = c.attach(ws, { callId: 'CALL-1' });
    ws.emit({ event: 'start', stream_sid: 'MZ9', start: { stream_sid: 'MZ9', call_sid: SID } });
    await attached;
    await c.hangup(SID);
    expect(ws.closedWith).toBe(1000);
  });
});
