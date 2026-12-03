/* The browser speaking Ria's lines itself (VOICE_TOPIC): the per-call state, the message check, and the carrier
   holding back the customer's microphone while the browser speaks. */
import { describe, expect, it } from 'vitest';
import type { MediaStream } from '../contracts.js';
import { rmsDb } from '../audio/index.js';
import { VirtualClock } from '../runtime/clock.js';
import { BrowserVoice, ECHO_TAIL_MS, SPEAKING_MAX_MS } from './browser-voice.js';
import { LiveKitCarrier, parseVoice } from './carrier.js';
import { roomName, VOICE_TOPIC } from './contracts.js';
import { FakeLiveKitSdk } from './fake-sdk.js';
import type { FarEndVoice } from '../session/types.js';

const enc = (v: unknown): Uint8Array => new TextEncoder().encode(typeof v === 'string' ? v : JSON.stringify(v));

describe('what the browser says about its own voice', () => {
  it('follows each unvoiced line by its key: queued, speaking, done', () => {
    const clock = new VirtualClock();
    const v = new BrowserVoice(clock);
    expect(v.lastLine()).toBe('none');
    expect(v.sent(true)).toBe('L1'); // a recording: the browser does not speak it
    expect(v.lastLine()).toBe('none');
    const k = v.sent(false);
    expect(k).toBe('L2');
    expect(v.lastLine()).toBe('queued');
    expect(v.reports).toBe(false);
    let changes = 0;
    const off = v.onChange(() => changes++);
    v.message({ state: 'speaking', key: k });
    expect(v.reports).toBe(true);
    expect(v.lastLine()).toBe('speaking');
    expect(v.speaking).toBe(true);
    v.message({ state: 'done', key: k });
    expect(v.lastLine()).toBe('done');
    off();
    v.sent(false);
    expect(changes).toBe(2);
  });

  it('holds back the microphone while speaking and for a short tail after it', async () => {
    const clock = new VirtualClock();
    const v = new BrowserVoice(clock);
    const k = v.sent(false);
    expect(v.speaking).toBe(false); // sent, not started
    v.message({ state: 'speaking', key: k });
    expect(v.speaking).toBe(true);
    v.message({ state: 'done', key: k });
    expect(v.speaking).toBe(true);
    await clock.advance(ECHO_TAIL_MS);
    expect(v.speaking).toBe(false);
  });

  it('a "speaking" never followed by "done" stops holding back the microphone after SPEAKING_MAX_MS', async () => {
    const clock = new VirtualClock();
    const v = new BrowserVoice(clock);
    v.message({ state: 'speaking', key: v.sent(false) });
    await clock.advance(SPEAKING_MAX_MS - 1);
    expect(v.speaking).toBe(true);
    await clock.advance(1);
    expect(v.speaking).toBe(false);
  });

  it('without a key (or with one it never sent) a message is about the oldest line it can be about; a later line ends the earlier ones', () => {
    const v = new BrowserVoice(new VirtualClock());
    const a = v.sent(false);
    const b = v.sent(false);
    v.message({ state: 'speaking' });
    v.message({ state: 'done', key: 'something-else' });
    // a was done, and the browser speaks its queue back to back: b is being said now
    expect(v.lastLine()).toBe('speaking');
    v.message({ state: 'speaking' });
    expect(v.lastLine()).toBe('speaking');
    v.message({ state: 'done' });
    expect(v.lastLine()).toBe('done');
    // the browser skipped a line: the next one starting ends it
    const c = v.sent(false);
    const d = v.sent(false);
    v.message({ state: 'speaking', key: d });
    v.message({ state: 'done', key: c }); // late, about a line already over: changes nothing for d
    expect(v.lastLine()).toBe('speaking');
    expect([a, b, c, d]).toEqual(['L1', 'L2', 'L3', 'L4']);
  });

  it('lines sent together: "speaking" for the first and "done" for the last is enough; per-line reports are taken too', async () => {
    const clock = new VirtualClock();
    const v = new BrowserVoice(clock);
    const keys = [v.sentLine(false), v.sentLine(false), v.sentLine(false)];
    expect(keys.map((k) => k.seq)).toEqual([1, 2, 3]);
    expect(v.lastLine()).toBe('queued');
    v.message({ state: 'speaking', key: keys[0].key });
    // the last line is queued behind one being spoken: the browser is speaking the turn
    expect(v.lastLine()).toBe('speaking');
    await clock.advance(SPEAKING_MAX_MS + 1);
    expect(v.speaking).toBe(true); // two more lines to say: the microphone stays held
    v.message({ state: 'done', key: keys[2].key });
    expect(v.lastLine()).toBe('done');
    expect(v.speaking).toBe(true);
    await clock.advance(ECHO_TAIL_MS);
    expect(v.speaking).toBe(false);

    // per line: the browser reports each line's start and end
    const w = new BrowserVoice(clock);
    const [a, b] = [w.sent(false), w.sent(false)];
    w.message({ state: 'speaking', key: a });
    w.message({ state: 'done', key: a });
    expect(w.lastLine()).toBe('speaking'); // b follows a at once
    expect(w.speaking).toBe(true);
    w.message({ state: 'speaking', key: b });
    w.message({ state: 'done', key: b });
    expect(w.lastLine()).toBe('done');
  });

  it('the customer\'s words are announced to whoever takes them as the turn', () => {
    const v = new BrowserVoice(new VirtualClock());
    expect(v.words({ source: 'speech' })).toBe(false); // nobody listens
    const got: string[] = [];
    const off = v.onWords((w) => got.push(w.source));
    expect(v.words({ source: 'typed' })).toBe(true);
    off();
    expect(v.words({ source: 'speech' })).toBe(false);
    expect(got).toEqual(['typed']);
  });

  it('"stopped" (the customer spoke over Ria): that line is cut, the ones queued behind it dropped, the microphone heard at once', async () => {
    const clock = new VirtualClock();
    const v = new BrowserVoice(clock);
    const [a, b, c] = [v.sent(false), v.sent(false), v.sent(false)];
    v.message({ state: 'speaking', key: a });
    v.message({ state: 'done', key: a });
    expect(v.recent(3)).toEqual(['done', 'speaking', 'queued']);
    let changes = 0;
    v.onChange(() => changes++);
    v.message({ state: 'stopped', key: b, at: 5 });
    expect(changes).toBe(1);
    expect(v.recent(3)).toEqual(['done', 'cut', 'dropped']);
    expect(v.lastLine()).toBe('stopped');
    // no echo tail: the customer is talking
    expect(v.speaking).toBe(false);
    // the page's late 'done' for the line it cancelled changes nothing and holds back no microphone
    v.message({ state: 'done', key: b });
    v.message({ state: 'done', key: c });
    expect(v.recent(3)).toEqual(['done', 'cut', 'dropped']);
    expect(v.speaking).toBe(false);
    // the next turn's lines are followed as before
    const d = v.sent(false);
    expect(v.lastLine()).toBe('queued');
    v.message({ state: 'speaking', key: d });
    v.message({ state: 'done', key: d });
    expect(v.lastLine()).toBe('done');
    expect(v.recent(0)).toEqual([]);
  });

  it('"stopped" naming a line already said, or no line, stops the one the browser is on', () => {
    const v = new BrowserVoice(new VirtualClock());
    const [a, b] = [v.sent(false), v.sent(false)];
    v.message({ state: 'speaking', key: a });
    v.message({ state: 'done', key: a });
    v.message({ state: 'stopped', key: a });
    expect(v.recent(2)).toEqual(['done', 'cut']);
    const w = new BrowserVoice(new VirtualClock());
    w.sent(false); w.sent(false);
    w.message({ state: 'stopped' });
    expect(w.recent(2)).toEqual(['cut', 'dropped']);
    // nothing being said: nothing to stop
    const x = new BrowserVoice(new VirtualClock());
    const k = x.sent(false);
    x.message({ state: 'done', key: k });
    x.message({ state: 'stopped', key: k });
    expect(x.lastLine()).toBe('done');
    expect([a, b]).toEqual(['L1', 'L2']);
  });

  it('parseVoice takes only the agreed shape', () => {
    expect(parseVoice(enc({ state: 'speaking', key: 'L3', at: 1764661234000 }))).toEqual({ state: 'speaking', key: 'L3', at: 1764661234000 });
    expect(parseVoice(enc({ state: 'stopped', key: 'L4', at: 1764661235000 }))).toEqual({ state: 'stopped', key: 'L4', at: 1764661235000 });
    expect(parseVoice(enc({ state: 'done' }))).toEqual({ state: 'done' });
    expect(parseVoice(enc({ state: 'paused' }))).toBeNull();
    expect(parseVoice(enc({ state: 'done', key: 'x'.repeat(65) }))).toBeNull();
    expect(parseVoice(enc('not json'))).toBeNull();
    expect(parseVoice(enc({ state: 'done', pad: 'x'.repeat(2000) }))).toBeNull();
    expect(parseVoice(new Uint8Array(0))).toBeNull();
  });
});

describe('the LiveKit carrier and the browser\'s own voice', () => {
  async function liveCall() {
    const clock = new VirtualClock();
    const sdk = new FakeLiveKitSdk();
    const carrier = new LiveKitCarrier({ settings: { url: 'ws://lk', apiKey: 'k', apiSecret: 's', publicUrl: 'ws://lk', mode: 'browser' }, sdk, clock });
    let stream: MediaStream | null = null;
    carrier.connect({ progress: () => undefined, stream: (_id, s) => { stream = s; } });
    await carrier.placeCall({ callId: 'C1', to: '', from: '', ringSec: 30 });
    await clock.advance(0);
    const room = roomName('C1');
    sdk.customerJoins(room);
    sdk.customerPublishes(room);
    const frames: Buffer[] = [];
    stream!.onAudio((f) => frames.push(f));
    return { clock, sdk, carrier, room, stream: stream! as MediaStream & { farEnd?: FarEndVoice }, frames };
  }
  const loud = (): Int16Array => Int16Array.from({ length: 320 }, (_, i) => Math.round(8000 * Math.sin(i / 3)));

  it('gives the session the browser\'s voice state, and silence in place of the microphone while the browser speaks', async () => {
    const c = await liveCall();
    expect(c.stream.farEnd).toBeDefined();
    c.carrier.sendLine('C1', { text: 'Namaste', lang: 'hg', voiced: false });
    const key = (JSON.parse(c.sdk.room(c.room).sent[0].text) as { key: string }).key;
    c.sdk.customerAudio(c.room, loud());
    expect(rmsDb(c.frames.at(-1)!, { encoding: 'pcm16', sampleRate: 16000 })).toBeGreaterThan(-30);
    c.sdk.customerSends(c.room, { state: 'speaking', key, at: 1 }, VOICE_TOPIC);
    expect(c.stream.farEnd!.lastLine()).toBe('speaking');
    c.sdk.customerAudio(c.room, loud());
    expect(c.frames).toHaveLength(2);
    expect(c.frames[1].equals(Buffer.alloc(640))).toBe(true);
    c.sdk.customerSends(c.room, { state: 'done', key }, VOICE_TOPIC);
    await c.clock.advance(ECHO_TAIL_MS);
    c.sdk.customerAudio(c.room, loud());
    expect(c.frames[2].equals(Buffer.alloc(640))).toBe(false);
  });

  it('a "stopped" from the page gives the customer\'s microphone back at once', async () => {
    const c = await liveCall();
    c.carrier.sendLine('C1', { text: 'Namaste', lang: 'hg', voiced: false });
    c.carrier.sendLine('C1', { text: 'Kya baat ho rahi hai?', lang: 'hg', voiced: false });
    const key = (JSON.parse(c.sdk.room(c.room).sent[0].text) as { key: string }).key;
    c.sdk.customerSends(c.room, { state: 'speaking', key }, VOICE_TOPIC);
    c.sdk.customerAudio(c.room, loud());
    expect(c.frames[0].equals(Buffer.alloc(640))).toBe(true);
    c.sdk.customerSends(c.room, { state: 'stopped', key }, VOICE_TOPIC);
    expect(c.stream.farEnd!.lastLine()).toBe('stopped');
    expect(c.stream.farEnd!.recent!(2)).toEqual(['cut', 'dropped']);
    c.sdk.customerAudio(c.room, loud());
    expect(c.frames[1].equals(Buffer.alloc(640))).toBe(false);
  });

  it('a typed answer taken as the turn by the session plays no sound into the customer\'s side', async () => {
    const c = await liveCall();
    const got: string[] = [];
    c.stream.farEnd!.onWords!((w) => got.push(w.source));
    c.sdk.customerSends(c.room, { text: 'haan', source: 'typed' });
    expect(got).toEqual(['typed']);
    expect(await c.carrier.heard.next('C1', 0)).toMatchObject({ text: 'haan', source: 'typed' });
    await c.clock.advance(600);
    expect(c.frames).toHaveLength(0);
  });

  it('a typed answer is heard while the browser speaks; a malformed voice message is dropped', async () => {
    const c = await liveCall();
    c.carrier.sendLine('C1', { text: 'Namaste', lang: 'hg', voiced: false });
    c.sdk.customerSends(c.room, { state: 'speaking' }, VOICE_TOPIC);
    c.sdk.customerSends(c.room, { state: 'shouting' }, VOICE_TOPIC);
    expect(c.stream.farEnd!.lastLine()).toBe('speaking');
    c.sdk.customerSends(c.room, { text: 'haan', source: 'typed' });
    await c.clock.advance(600);
    expect(c.frames.some((f) => !f.equals(Buffer.alloc(640)))).toBe(true);
  });

  it('a phone line never speaks lines itself', async () => {
    const clock = new VirtualClock();
    const sdk = new FakeLiveKitSdk();
    const carrier = new LiveKitCarrier({ settings: { url: 'ws://lk', apiKey: 'k', apiSecret: 's', publicUrl: 'ws://lk', mode: 'sip', sipTrunkId: 'ST' }, sdk, clock });
    let stream: (MediaStream & { farEnd?: unknown }) | null = null;
    carrier.connect({ progress: () => undefined, stream: (_id, s) => { stream = s; } });
    await carrier.placeCall({ callId: 'C1', to: '+919876543210', from: '+911600123456', ringSec: 30 });
    await clock.advance(0);
    sdk.customerJoins(roomName('C1'));
    sdk.answerSip(roomName('C1'));
    await clock.advance(0);
    expect(stream).not.toBeNull();
    expect(stream!.farEnd).toBeUndefined();
  });
});
