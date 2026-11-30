/* Calls over LiveKit where speech to text reads the customer's words from the browser (offline speech, SPEECH=offline):
   speech to text here is a few lines that read carrier.heard, as the offline speech module does. Covers a customer
   who only types (the carrier puts a short stretch of voiced audio in for each typed answer, so the call session
   hears "an answer"), and one whose browser recognises speech (the microphone carries the speech and the browser
   sends the words, as Chrome does). Real LiveKit server, bot customer, real script engine. */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { CallReport } from '../../src/core/kernel.js';
import { BusStt, callRig, guardrailProblems, RENEWAL_REPLIES, type CallRig, type TimedEvent } from './call-fixture.js';
import { hasLiveKitServer, startLiveKit, type BotCustomer, type LiveKitServer } from './harness.js';

const state = (s: string) => (e: TimedEvent): boolean => e.type === 'state' && (e.data as { state?: string }).state === s;

async function within<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([p, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(what + ' did not happen within ' + ms + ' ms')), ms); })]);
  } finally { clearTimeout(timer); }
}

function custLines(r: CallReport): { text?: string; intent: string | null }[] {
  return r.transcript.filter((t) => t.t === 'line' && t.who === 'cust')
    .map((t) => ({ text: (t as { text?: string }).text, intent: (t as { intent?: string }).intent ?? null }));
}

/** answer each of Ria's questions once she is listening and the bot has heard her finish */
async function answerAll(rig: CallRig, bot: BotCustomer, answer: (text: string) => Promise<void>): Promise<number[]> {
  const gaps: number[] = [];
  let from = 0;
  for (const r of RENEWAL_REPLIES) {
    const listening = await rig.waitEvent(state('listening'), 30_000, from);
    expect(listening, 'Ria waits for "' + r.text + '"').not.toBeNull();
    from = rig.events.indexOf(listening!) + 1;
    expect(await bot.waitUntilRiaQuiet(400, 10_000)).toBe(true);
    await answer(r.text);
    const sentAt = performance.now();
    const replyAt = await bot.waitUntilRiaTalks(20_000);
    expect(replyAt, 'Ria answers "' + r.text + '"').not.toBeNull();
    gaps.push(replyAt! - sentAt);
  }
  return gaps;
}

describe.skipIf(!hasLiveKitServer())('a renewal call over LiveKit with the browser\'s words (real server, bot customer)', () => {
  let lk: LiveKitServer;
  let rig: CallRig | null = null;

  beforeAll(async () => { lk = await startLiveKit(); }, 60_000);
  afterEach(async () => { await rig?.close(); rig = null; }, 30_000);
  afterAll(async () => { await lk?.stop(); }, 30_000);

  async function renewalCall(tag: string, mic: boolean, answer: (bot: BotCustomer, text: string) => Promise<void>): Promise<void> {
    const made: { stt?: BusStt } = {};
    rig = await callRig(lk, { stt: (c) => (made.stt = new BusStt(c)), tag });
    await rig.start();
    expect(await rig.waitEvent((e) => e.type === 'ringing', 10_000)).not.toBeNull();
    const bot = await rig.joinBot({ mic });
    expect(await rig.waitEvent((e) => e.type === 'answered', 10_000), 'the call is answered when the browser joins').not.toBeNull();
    const gaps = await answerAll(rig, bot, (text) => answer(bot, text));
    const report = await within(rig.report, 30_000, 'the call report');

    expect(report.status).toBe('completed');
    expect(report.result?.outcome).toBe('renewal_agreed');
    expect(custLines(report).map((l) => l.intent)).toEqual(RENEWAL_REPLIES.map((r) => r.intent));
    expect(made.stt!.heard).toEqual(RENEWAL_REPLIES.map((r) => r.text));
    expect(guardrailProblems(report)).toEqual([]);
    expect(rig.carrier.openCalls()).toBe(0);
    console.log('[' + tag + '] gap from the browser\'s words to the start of Ria\'s reply, as the bot hears it: ' + gaps.map((g) => Math.round(g) + ' ms').join(', '));
    for (const g of gaps) expect(g).toBeLessThan(4000);
  }

  it('typed answers only, with the microphone on but silent: the call still reaches the renewal', async () => {
    await renewalCall('TYPED', true, (bot, text) => bot.type(text));
  }, 120_000);

  /* The call stage joins without a microphone track when the browser refuses the microphone and the server uses
     offline speech (the words can be typed). The carrier answers a browser call only once the customer's audio
     track is subscribed, so such a call is never answered and ends as no_answer after the ring time. */
  it('typed answers only, with no microphone track at all (microphone refused): the call still reaches the renewal', async () => {
    await renewalCall('TYPED-NOMIC', false, (bot, text) => bot.type(text));
  }, 120_000);

  it('spoken answers recognised by the browser (audio plus words, as Chrome sends them): the call reaches the renewal', async () => {
    await renewalCall('SPOKEN', true, (bot, text) => bot.sayText(text, 900));
  }, 120_000);
});
