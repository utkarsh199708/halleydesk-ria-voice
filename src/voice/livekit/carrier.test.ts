import { describe, expect, it } from 'vitest';
import type { CallProgress, MediaStream } from '../contracts.js';
import { NotConfiguredError } from '../contracts.js';
import { bytesForMs, rmsDb, samplesToPcm16 } from '../audio/index.js';
import { VirtualClock } from '../runtime/clock.js';
import type { VoiceLog } from '../runtime/log.js';
import { LIVEKIT_AUDIO, LiveKitCarrier, parseHeard, sipFailureProgress, type LiveKitCarrierOptions } from './carrier.js';
import { CUSTOMER_IDENTITY, HEARD_TOPIC, LINE_TOPIC, RIA_IDENTITY, roomName, type LineMessage, type LiveKitMode } from './contracts.js';
import { FakeLiveKitSdk } from './fake-sdk.js';

const NUMBER = '+919876543210';
const ROOM = roomName('C1');

function rig(mode: LiveKitMode = 'browser', extra: Partial<LiveKitCarrierOptions> = {}) {
  const clock = new VirtualClock();
  const sdk = new FakeLiveKitSdk();
  const logLines: string[] = [];
  const log: VoiceLog = {
    info: (o, m) => logLines.push(JSON.stringify(o) + ' ' + m),
    warn: (o, m) => logLines.push(JSON.stringify(o) + ' ' + m),
    error: (o, m) => logLines.push(JSON.stringify(o) + ' ' + m),
  };
  const carrier = new LiveKitCarrier({
    settings: { url: 'ws://lk.test:7880', apiKey: 'key', apiSecret: 'secret', publicUrl: 'wss://lk.example.in', mode, ...(mode === 'sip' ? { sipTrunkId: 'ST_trunk' } : {}) },
    sdk, clock, log, ...extra,
  });
  const progress: CallProgress[] = [];
  const streams = new Map<string, MediaStream>();
  carrier.connect({ progress: (_id, p) => progress.push(p), stream: (id, s) => streams.set(id, s) });
  const place = (callId = 'C1', ringSec = 30) => carrier.placeCall({ callId, to: NUMBER, from: '+911600123456', ringSec });
  const types = () => progress.map((p) => p.type);
  /** place a browser call and answer it */
  const live = async (): Promise<MediaStream> => {
    await place();
    await clock.advance(0);
    sdk.customerJoins(ROOM);
    sdk.customerPublishes(ROOM);
    const s = streams.get('C1');
    if (!s) throw new Error('no stream');
    return s;
  };
  return { clock, sdk, carrier, progress, streams, place, types, live, logLines };
}

const tone = (ms: number, rate = 16000, channels = 1, level = 8000): Int16Array => {
  const n = Math.round((ms / 1000) * rate);
  const s = new Int16Array(n * channels);
  for (let i = 0; i < n; i++) for (let c = 0; c < channels; c++) s[i * channels + c] = Math.round(level * Math.sin((2 * Math.PI * 220 * i) / rate));
  return s;
};

describe('LiveKit carrier, browser calls', () => {
  it('opens a room, joins as Ria, rings, and answers as soon as the customer is in the room', async () => {
    const r = rig();
    const placed = await r.place('C1', 30);
    expect(placed.providerCallId).toBe(ROOM);
    expect(r.sdk.created).toEqual([{ name: ROOM, emptyTimeoutSec: 90 }]);
    expect(r.sdk.room(ROOM).identity).toBe(RIA_IDENTITY);
    expect(r.carrier.frameMs).toBe(20);
    expect(r.carrier.transfer).toBeUndefined();
    await r.clock.advance(0);
    expect(r.types()).toEqual(['ringing']);

    r.sdk.customerJoins(ROOM);
    expect(r.types()).toEqual(['ringing', 'answered']); // the microphone may come later, or never (typed answers)
    r.sdk.customerPublishes(ROOM);
    expect(r.types()).toEqual(['ringing', 'answered']);
    const s = r.streams.get('C1')!;
    expect(s.format).toEqual(LIVEKIT_AUDIO);
  });

  it('gives a join token only while the call waits for a browser', async () => {
    const r = rig();
    expect(await r.carrier.joinFor('C1')).toBeNull();
    await r.place();
    const j = await r.carrier.joinFor('C1');
    expect(j).toEqual({ url: 'wss://lk.example.in', token: 'token-customer-' + ROOM, room: ROOM, identity: CUSTOMER_IDENTITY, ttlSec: 600 });
    expect(r.sdk.tokens.at(-1)).toEqual({ room: ROOM, identity: CUSTOMER_IDENTITY, ttlSec: 600, canPublishAudio: true, canPublishData: true, canSubscribe: true });
    await r.clock.advance(0);
    r.sdk.customerJoins(ROOM);
    r.sdk.customerPublishes(ROOM);
    // live: a second browser with the same identity would push the first one out
    expect(await r.carrier.joinFor('C1')).toBeNull();
    await r.carrier.hangup(ROOM);
    expect(await r.carrier.joinFor('C1')).toBeNull();
    expect(await r.carrier.joinFor('other')).toBeNull();
  });

  it('reports no answer when nobody joins within the ring time, and closes the room', async () => {
    const r = rig();
    await r.place('C1', 20);
    await r.clock.advance(19_999);
    expect(r.types()).toEqual(['ringing']);
    await r.clock.advance(1);
    expect(r.types()).toEqual(['ringing', 'no_answer']);
    expect(r.sdk.room(ROOM).left).toBe(true);
    expect(r.sdk.deleted).toEqual([ROOM]);
    expect(r.carrier.openCalls()).toBe(0);
    expect(await r.carrier.joinFor('C1')).toBeNull();
    // a late join changes nothing
    r.sdk.customerJoins(ROOM);
    r.sdk.customerPublishes(ROOM);
    expect(r.types()).toEqual(['ringing', 'no_answer']);
    expect(r.streams.size).toBe(0);
  });

  it('answers a customer who joins without a microphone (typed answers only), and reports no answer when nobody joins', async () => {
    const r = rig();
    await r.place('C1', 10);
    await r.clock.advance(0);
    r.sdk.customerJoins(ROOM);
    await r.clock.advance(10_000);
    expect(r.types()).toEqual(['ringing', 'answered']);
    const r2 = rig();
    await r2.place('C1', 10);
    await r2.clock.advance(10_000);
    expect(r2.types()).toEqual(['ringing', 'no_answer']);
  });

  it('closes the stream and reports the end when the customer leaves mid-call', async () => {
    const r = rig();
    const s = await r.live();
    let closed = false;
    s.onClose(() => { closed = true; });
    r.sdk.customerLeaves(ROOM);
    await r.clock.advance(0);
    expect(closed).toBe(true);
    expect(r.types()).toEqual(['ringing', 'answered', 'ended']);
    expect(r.sdk.room(ROOM).left).toBe(true);
    expect(r.sdk.deleted).toEqual([ROOM]);
    // the session's own hang-up afterwards is harmless
    await r.carrier.hangup(ROOM);
    expect(r.sdk.deleted).toEqual([ROOM]);
  });

  it('ends the call when Ria loses her connection to the room', async () => {
    const r = rig();
    const s = await r.live();
    let closed = false;
    s.onClose(() => { closed = true; });
    r.sdk.riaDisconnected(ROOM);
    await r.clock.advance(0);
    expect(closed).toBe(true);
    expect(r.types().at(-1)).toBe('ended');
  });

  it('hangs up when the session closes the stream', async () => {
    const r = rig();
    const s = await r.live();
    s.close();
    await r.clock.advance(0);
    expect(r.sdk.room(ROOM).left).toBe(true);
    expect(r.sdk.deleted).toEqual([ROOM]);
    expect(r.types()).toEqual(['ringing', 'answered']);
  });

  it('turns the customer\'s audio into 20 ms frames of 16 kHz PCM, whatever rate and channels the room delivers', async () => {
    const r = rig();
    const s = await r.live();
    const frames: Buffer[] = [];
    s.onAudio((f) => frames.push(f));
    for (let i = 0; i < 5; i++) r.sdk.customerAudio(ROOM, tone(10)); // 50 ms in 10 ms pieces
    expect(frames).toHaveLength(2);
    for (const f of frames) expect(f.length).toBe(bytesForMs(20, LIVEKIT_AUDIO));
    r.sdk.customerAudio(ROOM, tone(10)); // 60 ms in all
    expect(frames).toHaveLength(3);
    // 48 kHz stereo, 40 ms
    r.sdk.customerAudio(ROOM, tone(40, 48000, 2), 48000, 2);
    expect(frames).toHaveLength(5);
    expect(rmsDb(frames[4], LIVEKIT_AUDIO)).toBeGreaterThan(-20);
  });

  it('fails the call quickly when LiveKit does not answer, and leaves a room it joins too late', async () => {
    const r = rig();
    r.sdk.hangCreate = true;
    let err: unknown = null;
    const p = r.place().catch((e: unknown) => { err = e; });
    await r.clock.advance(9_999);
    expect(err).toBeNull();
    await r.clock.advance(1);
    await p;
    expect(String(err)).toMatch(/LiveKit did not respond within 10 s; check that the LiveKit server \(LIVEKIT_URL\) is running/);
    expect(r.carrier.openCalls()).toBe(0);
    expect(r.types()).toEqual([]);

    const s = rig('browser', { openTimeoutMs: 3_000 });
    s.sdk.holdJoin = true;
    let err2: unknown = null;
    const p2 = s.place().catch((e: unknown) => { err2 = e; });
    await s.clock.advance(3_000);
    await p2;
    expect(String(err2)).toMatch(/within 3 s/);
    s.sdk.releaseJoin();
    await s.clock.advance(0);
    expect(s.sdk.room(ROOM).left).toBe(true);
    expect(s.carrier.openCalls()).toBe(0);
  });

  it('refuses a second room for the same call and reports a room that cannot be opened', async () => {
    const r = rig();
    await r.place();
    await expect(r.place()).rejects.toThrow(/already has a room/);
    r.sdk.failCreate = new Error('connection refused');
    await expect(r.place('C2')).rejects.toThrow(/could not be opened/);
    expect(r.carrier.openCalls()).toBe(1);
  });
});

describe('LiveKit carrier, Ria\'s audio', () => {
  it('hands frames to the track one at a time, at the pace the track takes them', async () => {
    const r = rig();
    const s = await r.live();
    const out = r.sdk.room(ROOM).out;
    out.hold = true;
    s.play(samplesToPcm16(tone(100))); // five frames
    await r.clock.advance(0);
    expect(out.captured).toHaveLength(1);
    out.release(1);
    await r.clock.advance(0);
    expect(out.captured).toHaveLength(2);
    out.release();
    await r.clock.advance(0);
    out.release();
    await r.clock.advance(0);
    out.release();
    await r.clock.advance(0);
    out.release();
    await r.clock.advance(0);
    expect(out.captured).toHaveLength(5);
    expect(out.captured.every((f) => f.length === 320)).toBe(true);
    expect(Math.round(out.capturedMs())).toBe(100);
  });

  it('an interruption drops everything queued, clears the track, and clears again after a frame that was in flight', async () => {
    const r = rig();
    const s = await r.live();
    const out = r.sdk.room(ROOM).out;
    out.hold = true;
    s.play(samplesToPcm16(tone(1_000))); // fifty frames
    await r.clock.advance(0);
    expect(out.captured).toHaveLength(1);
    let drained = false;
    void s.drained().then(() => { drained = true; });
    s.clear();
    await r.clock.advance(0);
    expect(out.clears).toBe(1);
    // drained() resolves at once: nothing is left to play
    expect(drained).toBe(true);
    out.release();
    await r.clock.advance(0);
    // the frame that was being handed over went in after the clear, so it was cleared too, and nothing more was sent
    expect(out.clears).toBe(2);
    expect(out.captured).toHaveLength(1);
    // the next line plays normally
    out.hold = false;
    s.play(samplesToPcm16(tone(40)));
    await r.clock.advance(0);
    expect(out.captured).toHaveLength(3);
  });

  it('drained() waits until the queued audio has been handed over and played out', async () => {
    const r = rig();
    const s = await r.live();
    const out = r.sdk.room(ROOM).out;
    out.hold = true;
    out.holdPlayout = true;
    s.play(samplesToPcm16(tone(60)));
    let drained = false;
    void s.drained().then(() => { drained = true; });
    await r.clock.advance(0);
    expect(drained).toBe(false);
    out.release(); await r.clock.advance(0);
    out.release(); await r.clock.advance(0);
    out.release(); await r.clock.advance(0);
    expect(out.captured).toHaveLength(3);
    expect(drained).toBe(false); // all handed over, still playing
    out.finishPlayout();
    await r.clock.advance(0);
    expect(drained).toBe(true);
    // with nothing queued it resolves at once, and a closed stream never keeps anyone waiting
    out.holdPlayout = false;
    await s.drained();
    out.holdPlayout = true;
    s.play(samplesToPcm16(tone(20)));
    let late = false;
    void s.drained().then(() => { late = true; });
    s.close();
    await r.clock.advance(0);
    expect(late).toBe(true);
  });
});

describe('LiveKit carrier, words from the browser', () => {
  it('puts the customer\'s words on the bus, trimmed and checked', async () => {
    const r = rig();
    await r.live();
    r.sdk.customerSends(ROOM, { text: '  yes speaking ', source: 'speech', lang: 'en' });
    expect(await r.carrier.heard.next('C1', 0)).toEqual({ text: 'yes speaking', source: 'speech', lang: 'en', at: r.clock.now() });
    // dropped: too long, empty, not JSON, wrong source, another topic, another participant
    r.sdk.customerSends(ROOM, { text: 'x'.repeat(501), source: 'speech' });
    r.sdk.customerSends(ROOM, { text: '   ', source: 'typed' });
    r.sdk.customerSends(ROOM, 'not json');
    r.sdk.customerSends(ROOM, { text: 'yes', source: 'radio' });
    r.sdk.customerSends(ROOM, { text: 'yes', source: 'speech' }, 'other.topic');
    r.sdk.customerSends(ROOM, { text: 'yes', source: 'speech' }, HEARD_TOPIC, 'someone-else');
    expect(await r.carrier.heard.next('C1', 0)).toBeNull();
    // exactly 500 characters is accepted
    r.sdk.customerSends(ROOM, { text: 'y'.repeat(500), source: 'speech' });
    expect((await r.carrier.heard.next('C1', 0))?.text).toHaveLength(500);
  });

  it('ignores words sent before the call is answered, and forgets held words when the call ends', async () => {
    const r = rig();
    await r.place();
    r.sdk.customerSends(ROOM, { text: 'early', source: 'typed' }); // nobody is in the room yet: not a live call
    expect(await r.carrier.heard.next('C1', 0)).toBeNull();
    await r.clock.advance(0);
    r.sdk.customerJoins(ROOM);
    r.sdk.customerPublishes(ROOM);
    r.sdk.customerSends(ROOM, { text: 'yes', source: 'speech' });
    await r.carrier.hangup(ROOM);
    expect(await r.carrier.heard.next('C1', 0)).toBeNull();
  });

  it('a typed answer also plays a short stretch of voiced audio into the customer\'s side, in place of their own audio', async () => {
    const r = rig();
    const s = await r.live();
    const frames: Buffer[] = [];
    s.onAudio((f) => frames.push(f));
    r.sdk.customerSends(ROOM, { text: 'renew', source: 'typed' });
    expect(await r.carrier.heard.next('C1', 0)).toEqual({ text: 'renew', source: 'typed', at: r.clock.now() });
    // the customer's own (silent) audio during the clip is dropped
    r.sdk.customerAudio(ROOM, new Int16Array(320));
    await r.clock.advance(1_600);
    expect(frames).toHaveLength(80); // 600 ms of voice and 1 s of quiet, in 20 ms frames
    const voiced = frames.slice(0, 30).filter((f) => rmsDb(f, LIVEKIT_AUDIO) > -30).length;
    expect(voiced).toBeGreaterThan(20);
    expect(frames.slice(32).every((f) => rmsDb(f, LIVEKIT_AUDIO) < -60)).toBe(true);
    // afterwards the customer's own audio flows again
    r.sdk.customerAudio(ROOM, tone(20));
    expect(frames).toHaveLength(81);
  });

  it('spoken words need no extra audio: the microphone carries the sound', async () => {
    const r = rig();
    const s = await r.live();
    const frames: Buffer[] = [];
    s.onAudio((f) => frames.push(f));
    r.sdk.customerSends(ROOM, { text: 'yes', source: 'speech' });
    await r.clock.advance(1_000);
    expect(frames).toHaveLength(0);
  });

  it('sends Ria\'s line to the customer\'s browser only while the call is live', async () => {
    const r = rig();
    await r.place();
    r.carrier.sendLine('C1', { text: 'early', lang: 'en' });
    expect(r.sdk.room(ROOM).sent).toEqual([]);
    await r.clock.advance(0);
    r.sdk.customerJoins(ROOM);
    r.sdk.customerPublishes(ROOM);
    r.carrier.sendLine('C1', { text: 'Hello, this is Ria.', lang: 'en' });
    await r.clock.advance(0);
    expect(r.sdk.room(ROOM).sent).toEqual([{ topic: LINE_TOPIC, text: JSON.stringify({ text: 'Hello, this is Ria.', lang: 'en', key: 'L1', seq: 1 }), to: [CUSTOMER_IDENTITY] }]);
  });

  it('marks a line Ria\'s side has no recording of, so the browser speaks it itself', async () => {
    const r = rig();
    await r.place();
    await r.clock.advance(0);
    r.sdk.customerJoins(ROOM);
    r.sdk.customerPublishes(ROOM);
    r.carrier.sendLine('C1', { text: 'How can I help?', lang: 'en', voiced: false });
    r.carrier.sendLine('C1', { text: 'Recorded line.', lang: 'ta', voiced: true });
    await r.clock.advance(0);
    const sent = r.sdk.room(ROOM).sent.map((m) => JSON.parse(m.text) as LineMessage);
    expect(sent).toEqual([{ text: 'How can I help?', lang: 'en', key: 'L1', seq: 1, voiced: false }, { text: 'Recorded line.', lang: 'ta', key: 'L2', seq: 2, voiced: true }]);
  });

  it('carries the spoken form of a Hinglish line and its voice locale next to the caption', async () => {
    const r = rig();
    await r.place();
    await r.clock.advance(0);
    r.sdk.customerJoins(ROOM);
    r.sdk.customerPublishes(ROOM);
    r.carrier.sendLine('C1', { text: 'Toh kya renew kar dein?', lang: 'hg', voiced: false, speak: 'तो क्या रिन्यू कर दें?', speakLang: 'hi-IN' });
    await r.clock.advance(0);
    const sent = r.sdk.room(ROOM).sent.map((m) => JSON.parse(m.text) as LineMessage);
    expect(sent).toEqual([{ text: 'Toh kya renew kar dein?', lang: 'hg', key: 'L1', seq: 1, voiced: false, speak: 'तो क्या रिन्यू कर दें?', speakLang: 'hi-IN' }]);
  });

  it('parseHeard accepts only the agreed shape', () => {
    const enc = (v: unknown) => new TextEncoder().encode(typeof v === 'string' ? v : JSON.stringify(v));
    expect(parseHeard(enc({ text: 'ok', source: 'typed', lang: 'ta' }))).toEqual({ text: 'ok', source: 'typed', lang: 'ta' });
    expect(parseHeard(enc({ text: 'ok', source: 'typed', lang: 'Tamil' }))).toBeNull();
    expect(parseHeard(enc({ text: 5, source: 'typed' }))).toBeNull();
    expect(parseHeard(enc([]))).toBeNull();
    expect(parseHeard(new Uint8Array(0))).toBeNull();
    expect(parseHeard(new Uint8Array(9000).fill(32))).toBeNull();
  });
});

describe('LiveKit carrier, SIP calls', () => {
  it('dials the customer into the room through the trunk and answers when the phone is picked up', async () => {
    const r = rig('sip', { maxCallSec: 660 });
    await r.place('C1', 25);
    expect(r.sdk.dials).toEqual([{ trunkId: 'ST_trunk', to: NUMBER, from: '+911600123456', room: ROOM, identity: CUSTOMER_IDENTITY, ringSec: 25, maxCallSec: 660 }]);
    expect(await r.carrier.joinFor('C1')).toBeNull(); // nobody joins a phone call from a browser
    await r.clock.advance(0);
    r.sdk.customerJoins(ROOM, { 'sip.callStatus': 'dialing' });
    r.sdk.customerPublishes(ROOM);
    r.sdk.customerAttributes(ROOM, { 'sip.callStatus': 'ringing' });
    expect(r.types()).toEqual(['ringing']);
    r.sdk.customerAttributes(ROOM, { 'sip.callStatus': 'active' });
    expect(r.types()).toEqual(['ringing', 'answered']);
    expect(r.streams.has('C1')).toBe(true);
    // the dial request returning afterwards changes nothing
    r.sdk.answerSip(ROOM);
    await r.clock.advance(0);
    expect(r.types()).toEqual(['ringing', 'answered']);
    // the customer hangs up
    r.sdk.customerAttributes(ROOM, { 'sip.callStatus': 'hangup' });
    await r.clock.advance(0);
    expect(r.types()).toEqual(['ringing', 'answered', 'ended']);
    expect(r.sdk.deleted).toEqual([ROOM]);
  });

  it('answers when the dial request reports the answer before the status attribute does', async () => {
    const r = rig('sip');
    await r.place();
    await r.clock.advance(0);
    r.sdk.customerJoins(ROOM);
    r.sdk.customerPublishes(ROOM);
    r.sdk.answerSip(ROOM);
    await r.clock.advance(0);
    expect(r.types()).toEqual(['ringing', 'answered']);
  });

  it('maps SIP failures to busy, no answer and failed, and closes the room', async () => {
    for (const [status, type] of [[486, 'busy'], [603, 'busy'], [480, 'no_answer'], [408, 'no_answer'], [404, 'failed'], [undefined, 'failed']] as const) {
      const r = rig('sip');
      await r.place();
      await r.clock.advance(0);
      r.sdk.failSip(ROOM, status);
      await r.clock.advance(0);
      expect(r.types()).toEqual(['ringing', type]);
      expect(r.sdk.deleted).toEqual([ROOM]);
    }
    expect(sipFailureProgress(404, 'x')).toEqual({ type: 'failed', reason: 'number not reachable (SIP 404)' });
    expect(sipFailureProgress(503, 'x')).toEqual({ type: 'failed', reason: 'SIP 503' });
  });

  it('gives up when LiveKit never reports an outcome', async () => {
    const r = rig('sip');
    await r.place('C1', 20);
    await r.clock.advance(40_000);
    expect(r.types()).toEqual(['ringing', 'no_answer']);
  });

  it('transfers a live call to a tel: address and then lets the call go', async () => {
    const r = rig('sip');
    await r.place();
    await r.clock.advance(0);
    r.sdk.customerJoins(ROOM);
    r.sdk.customerPublishes(ROOM);
    r.sdk.answerSip(ROOM);
    await r.clock.advance(0);
    await r.carrier.transfer!(ROOM, '+91 11 4000 0000');
    expect(r.sdk.transfers).toEqual([{ room: ROOM, identity: CUSTOMER_IDENTITY, to: 'tel:+911140000000' }]);
    await r.clock.advance(0);
    expect(r.types().at(-1)).toBe('ended');
    await expect(r.carrier.transfer!(ROOM, '+911140000000')).rejects.toThrow(/no live call/);
  });

  it('needs the trunk id', async () => {
    const clock = new VirtualClock();
    const c = new LiveKitCarrier({ settings: { url: 'ws://x', apiKey: 'k', apiSecret: 's', publicUrl: 'ws://x', mode: 'sip' }, sdk: new FakeLiveKitSdk(), clock });
    c.connect({ progress: () => undefined, stream: () => undefined });
    await expect(c.placeCall({ callId: 'C1', to: NUMBER, from: '', ringSec: 30 })).rejects.toBeInstanceOf(NotConfiguredError);
  });
});

describe('LiveKit carrier, personal data', () => {
  it('never logs the dialled number or a token', async () => {
    const r = rig('sip');
    await r.place();
    await r.clock.advance(0);
    r.sdk.failSip(ROOM, 486);
    await r.clock.advance(0);
    const b = rig('browser');
    await b.place();
    const join = await b.carrier.joinFor('C1');
    await b.clock.advance(0);
    b.sdk.customerJoins(ROOM);
    const s = b.streams.get('C1')!;
    b.sdk.customerSends(ROOM, 'garbage');
    s.close();
    await b.clock.advance(0);
    const all = r.logLines.join('\n') + b.logLines.join('\n');
    expect(r.logLines.length + b.logLines.length).toBeGreaterThan(4);
    for (const form of [NUMBER, '9876543210', join!.token]) expect(all).not.toContain(form);
  });
});
