import { describe, expect, it } from 'vitest';
import type { CallReport } from '../../core/kernel.js';
import { NotConfiguredError, type HttpIn } from '../contracts.js';
import { FakeDialogue, FakeNlu, FakeSpeechToText, FakeVoice } from '../sim/fakes.js';
import { sampleInput } from '../sim/harness.js';
import { fakeFetch, FakeSocket } from '../telephony/fixtures.js';
import { twilioSignature } from '../telephony/twilio-compatible.js';
import { VirtualClock } from './clock.js';
import { createNativeVoice, HEADSET_NOTE, looksLike1600, voiceSelfCheck } from './create.js';

const PUBLIC = 'https://desk.example.in';
const SID = 'CA0123456789abcdef0123456789abcdef';

function signed(path: string, params: Record<string, string>): HttpIn {
  return { method: 'POST', path, query: {}, body: params, rawBody: new URLSearchParams(params).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': twilioSignature('tok', PUBLIC + path, params) } };
}

describe('createNativeVoice', () => {
  it('runs a whole call over the Twilio protocol: dial, callbacks, audio socket, hang-up', async () => {
    const clock = new VirtualClock();
    const f = fakeFetch((r) => ({ body: r.url.endsWith('/Calls.json') ? JSON.stringify({ sid: SID }) : '{}' }));
    const nv = createNativeVoice(
      { carrier: 'twilio', carrierAccount: { accountSid: 'AC1', authToken: 'tok' }, publicUrl: PUBLIC, callerId: '+911600123456', maxConcurrentCalls: 2 },
      { voice: new FakeVoice(), stt: new FakeSpeechToText(), nlu: new FakeNlu(), createDialogue: (i) => new FakeDialogue({ lang: i.lang }), clock, fetch: f.fn },
    );
    const reports: CallReport[] = [];
    const events: string[] = [];
    nv.runtime.onFinished(async (r) => { reports.push(r); });
    nv.runtime.onEvent((e) => events.push(e.type));
    await nv.runtime.start({ callId: 'CALL-1', policyNo: 'P1', to: '+919876543210', input: sampleInput('P1') });
    const token = /name="token" value="([0-9a-f]+)"/.exec(new URLSearchParams(f.requests[0].body).get('Twiml')!)![1];

    expect((await nv.http.http(signed('/voice/twilio/status/CALL-1', { CallSid: SID, CallStatus: 'ringing' }))).status).toBe(204);
    await nv.http.http(signed('/voice/twilio/status/CALL-1', { CallSid: SID, CallStatus: 'in-progress' }));
    expect((await nv.http.http({ method: 'POST', path: '/voice/plivo/x', query: {}, headers: {}, body: {} })).status).toBe(404);

    // the carrier opens the audio socket and plays its part: silence frames, and marks back
    const ws = new FakeSocket();
    ws.echoMarks = (m) => (m.event === 'mark' ? { event: 'mark', streamSid: 'MZ1', mark: m.mark } : null);
    nv.http.socket('/voice/twilio/stream', {}, ws);
    ws.emit({ event: 'connected', protocol: 'Call', version: '1.0.0' });
    ws.emit({ event: 'start', streamSid: 'MZ1', start: { streamSid: 'MZ1', callSid: SID, tracks: ['inbound'], mediaFormat: { encoding: 'audio/x-mulaw', sampleRate: 8000, channels: 1 }, customParameters: { callId: 'CALL-1', token } } });
    const frame = Buffer.alloc(160, 0xff).toString('base64');
    const tick = (): void => { if (ws.closedWith === null) { ws.emit({ event: 'media', streamSid: 'MZ1', media: { track: 'inbound', payload: frame } }); clock.setTimeout(tick, 20); } };
    tick();
    await clock.run(() => reports.length === 1);

    const r = reports[0];
    expect(r.status).toBe('completed');
    expect(r.result?.outcome).toBe('person_unavailable');
    expect(ws.events('media').length).toBeGreaterThan(100);
    // Ria hung up through the REST API
    const last = f.requests.at(-1)!;
    expect(last.url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC1/Calls/' + SID + '.json');
    expect(new URLSearchParams(last.body).get('Status')).toBe('completed');
    expect(events).toEqual(expect.arrayContaining(['ringing', 'answered', 'line', 'state', 'ended']));
    expect(JSON.stringify(reports)).not.toContain('9876543210');
    await nv.close();
  });

  it('refuses a socket for a carrier it does not run', () => {
    const clock = new VirtualClock();
    const nv = createNativeVoice({ carrier: 'loopback', publicUrl: 'http://localhost', maxConcurrentCalls: 1, callerId: '1600123456' },
      { voice: new FakeVoice(), stt: new FakeSpeechToText(), nlu: new FakeNlu(), createDialogue: () => new FakeDialogue(), clock });
    const ws = new FakeSocket();
    nv.http.socket('/voice/twilio/stream', {}, ws);
    expect(ws.closedWith).toBe(1008);
  });

  it('names what is missing instead of starting half-configured', () => {
    const deps = { voice: new FakeVoice(), stt: new FakeSpeechToText(), nlu: new FakeNlu(), createDialogue: () => new FakeDialogue() };
    expect(() => createNativeVoice({ carrier: 'plivo', carrierAccount: { authId: 'MA1' }, publicUrl: PUBLIC, maxConcurrentCalls: 1 }, deps)).toThrow(/plivo carrier account \(authToken\)/);
    expect(() => createNativeVoice({ carrier: 'exotel', carrierAccount: { accountSid: 'a', apiKey: 'k', apiToken: 't', webhookSecret: 's' }, publicUrl: 'http://x', maxConcurrentCalls: 1 }, deps)).toThrow(NotConfiguredError);
    expect(() => createNativeVoice({ carrier: 'twilio', carrierAccount: { accountSid: 'a', authToken: 't' }, publicUrl: PUBLIC, maxConcurrentCalls: 1, recordCalls: true }, deps)).toThrow(/recordings/);
  });
});

describe('the voice self-check', () => {
  it('says plainly what is configured and what is missing', () => {
    const items = voiceSelfCheck({ carrier: 'vobiz', carrierAccount: { authId: 'MA1' }, publicUrl: '', callerId: '+918047491899', maxConcurrentCalls: 4 }, { stt: null, tts: null, model: null });
    const by = Object.fromEntries(items.map((i) => [i.part, i]));
    expect(by.Carrier).toMatchObject({ ok: false, detail: 'vobiz is set, but these account settings are missing: authToken.' });
    expect(by['Public address'].ok).toBe(false);
    expect(by['Caller id']).toMatchObject({ ok: false });
    expect(by['Caller id'].detail).toMatch(/1600-series/);
    expect(by['Speech to text']).toMatchObject({ ok: false, detail: 'Not connected. Live calls cannot hear the customer.' });
    expect(by.Voice.ok).toBe(false);
    expect(by['Calls at once'].ok).toBe(true);
  });

  it('accepts a 1600-series caller id in its usual spellings', () => {
    for (const n of ['1600123456', '+91 1600 123 456', '01600123456', '+911600123456']) expect(looksLike1600(n)).toBe(true);
    for (const n of ['+918047491899', '140123456', '16001234']) expect(looksLike1600(n)).toBe(false);
    const ok = voiceSelfCheck({ carrier: 'twilio', carrierAccount: { accountSid: 'a', authToken: 't' }, publicUrl: PUBLIC, callerId: '+911600123456', maxConcurrentCalls: 2 },
      { stt: { name: 'sarvam-stt' } as never, tts: { name: 'sarvam-bulbul' } as never, model: { name: 'sarvam-m' } as never });
    expect(ok.every((i) => i.ok)).toBe(true);
    const setup = ok.find((i) => i.part === 'Listening setup');
    expect(setup).toMatchObject({ ok: true, detail: HEADSET_NOTE });
    expect(HEADSET_NOTE).toMatch(/headset/i);
    expect(HEADSET_NOTE).toMatch(/speakerphone/i);
  });
});
