/* Whole renewal calls through the native runtime and the LiveKit carrier, over a real LiveKit server, with a bot
   customer in the room. Speech providers are fakes: speech to text hears the scripted answers in order; Ria's
   voice is synthetic speech. Each test has its own call, room, carrier and runtime; the file shares one server. */
import { RoomServiceClient } from 'livekit-server-sdk';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { CallReport } from '../../src/core/kernel.js';
import { LINE_TOPIC, roomName, type LineMessage } from '../../src/voice/livekit/contracts.js';
import { callRig, guardrailProblems, RENEWAL_REPLIES, ScriptedStt, type CallRig, type TimedEvent } from './call-fixture.js';
import { hasLiveKitServer, startLiveKit, type LiveKitServer } from './harness.js';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const state = (s: string) => (e: TimedEvent): boolean => e.type === 'state' && (e.data as { state?: string }).state === s;

async function within<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([p, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(what + ' did not happen within ' + ms + ' ms')), ms); })]);
  } finally { clearTimeout(timer); }
}

function custIntents(r: CallReport): (string | null)[] {
  return r.transcript.filter((t) => t.t === 'line' && t.who === 'cust').map((t) => (t as { intent?: string }).intent ?? null);
}

describe.skipIf(!hasLiveKitServer())('a renewal call over LiveKit (real server, bot customer)', () => {
  let lk: LiveKitServer;
  let rig: CallRig | null = null;

  beforeAll(async () => { lk = await startLiveKit(); }, 60_000);
  afterEach(async () => { await rig?.close(); rig = null; }, 30_000);
  afterAll(async () => { await lk?.stop(); }, 30_000);

  it('the customer answers each question by voice and agrees to renew', async () => {
    rig = await callRig(lk, { stt: () => new ScriptedStt(RENEWAL_REPLIES), tag: 'RENEW' });
    const t0 = performance.now();
    await rig.start();
    expect(await rig.waitEvent((e) => e.type === 'ringing', 10_000)).not.toBeNull();
    const bot = await rig.joinBot();
    expect(await rig.waitEvent((e) => e.type === 'answered', 10_000)).not.toBeNull();
    const answeredAt = performance.now();

    const gaps: number[] = [];
    let from = 0;
    for (const r of RENEWAL_REPLIES) {
      const listening = await rig.waitEvent(state('listening'), 30_000, from);
      expect(listening, 'Ria waits for "' + r.text + '"').not.toBeNull();
      from = rig.events.indexOf(listening!) + 1;
      // the runtime listens once its audio is handed over; the bot answers once it has heard the end of it
      expect(await bot.waitUntilRiaQuiet(400, 10_000)).toBe(true);
      await bot.say(900);
      const saidAt = performance.now();
      const replyAt = await bot.waitUntilRiaTalks(20_000);
      expect(replyAt, 'Ria answers "' + r.text + '"').not.toBeNull();
      gaps.push(replyAt! - saidAt);
    }
    const report = await within(rig.report, 30_000, 'the call report');
    const wall = performance.now() - t0;

    expect(report.status).toBe('completed');
    expect(report.result?.outcome).toBe('renewal_agreed');
    expect(custIntents(report)).toEqual(RENEWAL_REPLIES.map((r) => r.intent));
    expect(guardrailProblems(report)).toEqual([]);
    expect(report.failure).toBeUndefined();

    // the bot heard every line Ria said
    const lines = rig.events.filter((e) => e.type === 'line');
    expect(lines.length).toBeGreaterThanOrEqual(7);
    expect(bot.spurts.length).toBeGreaterThanOrEqual(RENEWAL_REPLIES.length + 1);
    expect(bot.heardVoicedMs).toBeGreaterThan(8000);
    // and got each line's words as a caption
    const captions = bot.messages<LineMessage>(LINE_TOPIC);
    expect(captions.map((c) => c.text)).toEqual(lines.map((e) => (e.data as { text: string }).text));
    expect(captions.every((c) => c.lang === 'en')).toBe(true);
    // the room is closed with the call
    expect(rig.carrier.openCalls()).toBe(0);
    expect(await bot.until(() => !bot.riaPresent(), 5000)).toBe(true);

    console.log('[call] renewal by voice: ' + lines.length + ' lines, ' + Math.round(bot.heardVoicedMs) + ' ms of Ria heard by the bot, answered '
      + Math.round(answeredAt - t0) + ' ms after start, report ' + Math.round(wall / 100) / 10 + ' s after start');
    console.log('[call] gap from the end of the customer\'s answer to the start of Ria\'s reply, as the bot hears it: '
      + gaps.map((g) => Math.round(g) + ' ms').join(', ') + ' (includes the 700 ms of silence that ends an answer)');
    for (const g of gaps) expect(g).toBeLessThan(3000);
  }, 120_000);

  it('the customer hangs up while Ria is talking: the report says the customer ended the call', async () => {
    rig = await callRig(lk, { stt: () => new ScriptedStt(RENEWAL_REPLIES), tag: 'HANGUP' });
    await rig.start();
    await rig.waitEvent((e) => e.type === 'ringing', 10_000);
    const bot = await rig.joinBot();
    expect(await rig.waitEvent(state('listening'), 30_000)).not.toBeNull();
    await bot.waitUntilRiaQuiet(400, 10_000);
    await bot.say(900);
    // Ria starts her next line; the customer leaves in the middle of it
    expect(await bot.waitUntilRiaTalks(20_000)).not.toBeNull();
    await sleep(500);
    const leftAt = performance.now();
    await bot.leave();
    const report = await within(rig.report, 15_000, 'the call report after the customer left');
    const reportedAfter = performance.now() - leftAt;

    expect(report.result?.hungUp).toBe(true);
    expect(report.result?.outcome).toBe('call_failed');
    expect(report.status).toBe('completed');
    expect(report.answeredAt).toBeDefined();
    expect(custIntents(report)).toEqual(['me']);
    expect(rig.carrier.openCalls()).toBe(0);
    console.log('[call] customer hung up mid-line: reported ' + Math.round(reportedAfter) + ' ms after the bot left; status '
      + report.status + ', outcome ' + report.result?.outcome + (report.failure ? ', failure "' + report.failure + '"' : ''));
    expect(reportedAfter).toBeLessThan(5000);

    // the carrier deletes the call's room
    const rooms = new RoomServiceClient(lk.httpUrl, lk.apiKey, lk.apiSecret);
    let left: string[] = ['?'];
    for (let i = 0; i < 20 && left.length; i++) {
      left = (await rooms.listRooms([roomName(rig.callId)])).map((r) => r.name);
      if (left.length) await sleep(250);
    }
    expect(left).toEqual([]);
  }, 90_000);

  it('nobody joins: the call is not answered within the ring time', async () => {
    rig = await callRig(lk, { stt: () => new ScriptedStt(RENEWAL_REPLIES), tag: 'NOANSWER', ringSec: 3 });
    const t0 = performance.now();
    await rig.start();
    expect(await rig.waitEvent((e) => e.type === 'ringing', 10_000)).not.toBeNull();
    // while it rings, a browser could still join
    expect(await rig.carrier.joinFor(rig.callId)).not.toBeNull();
    const report = await within(rig.report, 20_000, 'the no-answer report');
    const after = performance.now() - t0;
    expect(report.status).toBe('no_answer');
    expect(report.answeredAt).toBeUndefined();
    expect(report.transcript.filter((t) => t.t === 'line')).toEqual([]);
    console.log('[call] nobody joined: reported no_answer ' + Math.round(after) + ' ms after the start (ring time 3 s)');
    expect(after).toBeGreaterThan(2900);
    expect(after).toBeLessThan(8000);
    // the room is gone, and a late browser gets no token
    expect(rig.carrier.openCalls()).toBe(0);
    expect(await rig.carrier.joinFor(rig.callId)).toBeNull();
  }, 60_000);

  it('barge-in: when the customer talks over Ria, her audio stops', async () => {
    rig = await callRig(lk, { stt: () => new ScriptedStt(RENEWAL_REPLIES), tag: 'BARGE' });
    await rig.start();
    await rig.waitEvent((e) => e.type === 'ringing', 10_000);
    const bot = await rig.joinBot();
    // the opening cannot be interrupted; answer it after it ends
    const l1 = await rig.waitEvent(state('listening'), 30_000);
    expect(l1).not.toBeNull();
    await bot.waitUntilRiaQuiet(400, 10_000);
    await bot.say(900);
    // the next line ("confirmed") can be interrupted: talk over it 400 ms after it starts
    const lineEv = await rig.waitEvent((e) => e.type === 'line', 20_000, rig.events.indexOf(l1!) + 1);
    expect(lineEv).not.toBeNull();
    const lineKey = String((lineEv!.data as { key?: string }).key);
    const talkStart = await bot.waitUntilRiaTalks(10_000);
    expect(talkStart).not.toBeNull();
    await sleep(400);
    expect(bot.riaTalking()).toBe(true);
    const bargeAt = performance.now();
    const speaking = bot.say(1500);
    expect(await bot.waitUntilRiaQuiet(400, 5000)).toBe(true);
    const stopAfter = bot.lastVoicedAt - bargeAt;
    const heardOfLine = bot.lastVoicedAt - talkStart!;
    await speaking;

    // understood as the next answer ("go ahead"): Ria moves on to the offer
    const next = await rig.waitEvent((e) => e.type === 'line' && (e.data as { key?: string }).key !== lineKey, 20_000, rig.events.indexOf(lineEv!) + 1);
    expect(next).not.toBeNull();
    console.log('[call] barge-in on "' + lineKey + '": Ria\'s audio stopped reaching the customer ' + Math.round(stopAfter)
      + ' ms after the customer started talking (the session waits for 400 ms of speech before it interrupts); the customer heard '
      + Math.round(heardOfLine) + ' ms of the line; next line ' + String((next!.data as { key?: string }).key));
    expect(stopAfter).toBeLessThan(1000);
    // the line ("confirmed", about 2 s of audio) was cut short
    expect(heardOfLine).toBeLessThan(1800);
    await bot.leave();
    const report = await within(rig.report, 15_000, 'the call report');
    expect(custIntents(report).slice(0, 2)).toEqual(['me', 'go']);
  }, 90_000);
});
