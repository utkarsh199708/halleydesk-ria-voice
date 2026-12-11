/* The harness itself, against a real LiveKit server: the server starts and stops on free ports, two of them
   run at once, two bots hear each other's audio, and data messages arrive on the contract's topic. */
import { createServer } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CUSTOMER_IDENTITY, HEARD_TOPIC, RIA_IDENTITY, roomName, type HeardMessage } from '../../src/voice/livekit/contracts.js';
import { BotCustomer, hasLiveKitServer, startLiveKit, tokenFor, type LiveKitServer } from './harness.js';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!hasLiveKitServer())('LiveKit test harness (real server)', () => {
  let lk: LiveKitServer;
  const bots: BotCustomer[] = [];

  beforeAll(async () => { lk = await startLiveKit(); }, 60_000);
  afterAll(async () => {
    for (const b of bots) await b.leave();
    await lk?.stop();
  }, 30_000);

  async function bot(room: string, identity: string, listenTo: string, mic = true): Promise<BotCustomer> {
    const b = await BotCustomer.join(lk.url, await tokenFor(lk, room, identity), { identity, listenTo, mic });
    bots.push(b);
    return b;
  }

  it('starts a server of its own on free ports, separate from the shared one', async () => {
    expect(lk.url).toMatch(/^ws:\/\/127\.0\.0\.1:\d+$/);
    expect(lk.ports.http).not.toBe(7880);
    expect(new Set([lk.ports.http, lk.ports.rtcTcp]).size).toBe(2);
    const res = await fetch(lk.httpUrl + '/');
    expect(res.ok).toBe(true);
  });

  it('runs a second server at the same time, and stop() ends it and frees its port', async () => {
    const second = await startLiveKit();
    try {
      expect(second.ports.http).not.toBe(lk.ports.http);
      expect(second.ports.rtcUdp).not.toBe(lk.ports.rtcUdp);
      expect((await fetch(second.httpUrl + '/')).ok).toBe(true);
    } finally {
      await second.stop();
    }
    await expect(fetch(second.httpUrl + '/', { signal: AbortSignal.timeout(1000) })).rejects.toThrow();
    // the port can be taken again: nothing is left listening on it
    await new Promise<void>((resolve, reject) => {
      const s = createServer();
      s.once('error', reject);
      s.listen(second.ports.http, '127.0.0.1', () => s.close(() => resolve()));
    });
    await second.stop();
  }, 60_000);

  it('refuses a port that is already in use instead of using the server found there', async () => {
    await expect(startLiveKit({ port: lk.ports.http })).rejects.toThrow(/in use/);
  });

  it('rejects a token signed with another secret', async () => {
    const wrong = await tokenFor({ apiKey: lk.apiKey, apiSecret: 'not-the-secret-of-this-server-000000' }, 'room-x', 'someone');
    await expect(BotCustomer.join(lk.url, wrong)).rejects.toThrow();
  }, 30_000);

  it('two bots hear each other: speech is heard at about its length, silence is not heard', async () => {
    const room = roomName('HARNESS-AUDIO');
    const ria = await bot(room, RIA_IDENTITY, CUSTOMER_IDENTITY);
    const cust = await bot(room, CUSTOMER_IDENTITY, RIA_IDENTITY);
    expect(await cust.until(() => cust.riaPresent() && cust.heardFramesMs > 300, 10_000)).toBe(true);
    // both microphones carry silence so far
    expect(cust.heardVoicedMs).toBe(0);
    expect(ria.heardVoicedMs).toBe(0);

    const saidAt = performance.now();
    const said = ria.say(1500);
    const turn = await cust.waitForRiaTurn(600, 10_000);
    await said;
    expect(turn).not.toBeNull();
    const first = turn![0];
    const latency = first.startAt - saidAt;
    const length = turn!.at(-1)!.endAt - first.startAt;
    console.log('[harness] bot-to-bot: speech heard ' + Math.round(latency) + ' ms after it was queued; heard ' + Math.round(length) + ' ms of a 1500 ms clip; voiced ' + Math.round(cust.heardVoicedMs) + ' ms');
    expect(latency).toBeLessThan(1500);
    expect(length).toBeGreaterThan(1100);
    expect(length).toBeLessThan(2100);

    // the other direction
    await cust.say(800);
    expect(await ria.until(() => ria.heardVoicedMs > 400, 5000)).toBe(true);
  }, 60_000);

  it('a typed answer and a spoken one arrive on the heard topic as JSON', async () => {
    const room = roomName('HARNESS-DATA');
    const ria = await bot(room, RIA_IDENTITY, CUSTOMER_IDENTITY);
    const cust = await bot(room, CUSTOMER_IDENTITY, RIA_IDENTITY);
    expect(await ria.until(() => ria.others().includes(CUSTOMER_IDENTITY), 10_000)).toBe(true);
    await cust.type('Yes, speaking.');
    expect(await ria.until(() => ria.messages(HEARD_TOPIC).length >= 1, 5000)).toBe(true);
    const voicedBefore = ria.heardVoicedMs;
    await cust.sayText('WhatsApp is fine.');
    expect(await ria.until(() => ria.messages(HEARD_TOPIC).length >= 2, 5000)).toBe(true);
    const msgs = ria.messages<HeardMessage>(HEARD_TOPIC);
    expect(msgs).toEqual([{ text: 'Yes, speaking.', source: 'typed' }, { text: 'WhatsApp is fine.', source: 'speech' }]);
    expect(ria.data.every((d) => d.from === CUSTOMER_IDENTITY)).toBe(true);
    // the spoken one came with audio
    await sleep(300);
    expect(ria.heardVoicedMs - voicedBefore).toBeGreaterThan(600);
  }, 60_000);

  it('a bot without a microphone joins, types, and sends no audio', async () => {
    const room = roomName('HARNESS-TYPED');
    const ria = await bot(room, RIA_IDENTITY, CUSTOMER_IDENTITY);
    const cust = await bot(room, CUSTOMER_IDENTITY, RIA_IDENTITY, false);
    await expect(cust.say(100)).rejects.toThrow(/no microphone/);
    await cust.type('Yes');
    expect(await ria.until(() => ria.messages(HEARD_TOPIC).length === 1, 5000)).toBe(true);
    await sleep(500);
    expect(ria.heardFramesMs).toBe(0);
  }, 60_000);

  it('a bot that leaves is gone from the room for the others', async () => {
    const room = roomName('HARNESS-LEAVE');
    const ria = await bot(room, RIA_IDENTITY, CUSTOMER_IDENTITY);
    const cust = await bot(room, CUSTOMER_IDENTITY, RIA_IDENTITY);
    expect(await ria.until(() => ria.others().includes(CUSTOMER_IDENTITY), 10_000)).toBe(true);
    const t0 = performance.now();
    await cust.leave();
    expect(await ria.until(() => !ria.others().includes(CUSTOMER_IDENTITY), 10_000)).toBe(true);
    console.log('[harness] the others see a bot leave ' + Math.round(performance.now() - t0) + ' ms after leave()');
  }, 60_000);
});
