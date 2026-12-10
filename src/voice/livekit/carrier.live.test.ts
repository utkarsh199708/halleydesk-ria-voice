/* The LiveKit carrier against a real LiveKit server. Runs only when LIVEKIT_TEST_URL is set, for example
     LIVEKIT_TEST_URL=ws://127.0.0.1:7880 npx vitest run src/voice/livekit/carrier.live.test.ts
   (key and secret from LIVEKIT_TEST_KEY and LIVEKIT_TEST_SECRET, devkey and secret by default, as
   `livekit-server --dev` uses). A bot plays the customer's browser: it joins with the token joinFor gives,
   publishes a tone, sends a typed answer, and listens to Ria. */
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import type { MediaStream } from '../contracts.js';
import { rmsDb, samplesToPcm16 } from '../audio/index.js';
import { LIVEKIT_AUDIO, LiveKitCarrier } from './carrier.js';
import { HEARD_TOPIC, RIA_IDENTITY, roomName } from './contracts.js';
import { createLiveKitSdk } from './sdk.js';

const URL_ = process.env.LIVEKIT_TEST_URL ?? '';
const KEY = process.env.LIVEKIT_TEST_KEY ?? 'devkey';
const SECRET = process.env.LIVEKIT_TEST_SECRET ?? 'secret';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const tone = (ms: number, hz: number, rate = 16000, level = 8000): Int16Array => {
  const n = Math.round((ms / 1000) * rate);
  const s = new Int16Array(n);
  for (let i = 0; i < n; i++) s[i] = Math.round(level * Math.sin((2 * Math.PI * hz * i) / rate));
  return s;
};
async function until(cond: () => boolean, ms: number, what: string): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('timed out waiting for ' + what);
    await sleep(20);
  }
}

describe.skipIf(!URL_)('LiveKit carrier against a LiveKit server', () => {
  afterAll(async () => {
    const rtc = await import('@livekit/rtc-node');
    await rtc.dispose();
  });

  it('a browser customer joins, both sides hear each other, typed words arrive, an interruption stops Ria quickly', async () => {
    const rtc = await import('@livekit/rtc-node');
    const callId = 'live-' + randomUUID().slice(0, 8);
    const room = roomName(callId);
    const carrier = new LiveKitCarrier({ settings: { url: URL_, apiKey: KEY, apiSecret: SECRET, publicUrl: URL_, mode: 'browser' }, sdk: createLiveKitSdk({ url: URL_, apiKey: KEY, apiSecret: SECRET }) });
    const progress: string[] = [];
    let stream: MediaStream | null = null;
    carrier.connect({ progress: (_id, p) => progress.push(p.type), stream: (_id, s) => { stream = s; } });

    const placed = await carrier.placeCall({ callId, to: '', from: '', ringSec: 20 });
    expect(placed.providerCallId).toBe(room);
    const join = await carrier.joinFor(callId);
    expect(join).not.toBeNull();

    // the customer's browser
    const bot = new rtc.Room();
    const heardByBot: { at: number; db: number }[] = [];
    bot.on(rtc.RoomEvent.TrackSubscribed, (track, _pub, p) => {
      if (p.identity !== RIA_IDENTITY || track.kind !== rtc.TrackKind.KIND_AUDIO) return;
      void (async () => {
        for await (const f of new rtc.AudioStream(track, { sampleRate: 16000, numChannels: 1 })) {
          heardByBot.push({ at: Date.now(), db: rmsDb(samplesToPcm16(f.data), LIVEKIT_AUDIO) });
        }
      })();
    });
    await bot.connect(join!.url, join!.token, { autoSubscribe: true, dynacast: false });
    const mic = new rtc.AudioSource(16000, 1, 100);
    const publish = new rtc.TrackPublishOptions();
    publish.source = rtc.TrackSource.SOURCE_MICROPHONE;
    await bot.localParticipant!.publishTrack(rtc.LocalAudioTrack.createAudioTrack('mic', mic), publish);
    let talking = true;
    const micLoop = (async () => {
      const t = tone(20, 440);
      while (talking) await mic.captureFrame(new rtc.AudioFrame(t, 16000, 1, t.length));
    })();

    try {
      await until(() => stream !== null, 10_000, 'the answer');
      expect(progress).toEqual(['ringing', 'answered']);
      const s = stream as unknown as MediaStream;
      const inbound: Buffer[] = [];
      s.onAudio((f) => inbound.push(f));
      await until(() => inbound.filter((f) => rmsDb(f, LIVEKIT_AUDIO) > -30).length >= 25, 10_000, 'the customer\'s tone');
      expect(inbound.every((f) => f.length === 640)).toBe(true);

      // Ria speaks for a second: the customer hears it
      s.play(samplesToPcm16(tone(1_000, 300)));
      await s.drained();
      await until(() => heardByBot.filter((h) => h.db > -30).length >= 25, 5_000, 'Ria\'s audio at the customer');

      // typed words reach the bus, and voiced audio is put into the customer's side
      await bot.localParticipant!.publishData(new TextEncoder().encode(JSON.stringify({ text: 'renew', source: 'typed' })), { reliable: true, topic: HEARD_TOPIC });
      expect(await carrier.heard.next(callId, 5_000)).toMatchObject({ text: 'renew', source: 'typed' });

      // an interruption: Ria's audio stops reaching the customer soon after clear()
      s.play(samplesToPcm16(tone(5_000, 300)));
      await sleep(800);
      const clearedAt = Date.now();
      s.clear();
      await sleep(1_500);
      const loudAfter = heardByBot.filter((h) => h.at > clearedAt && h.db > -30);
      const lastLoud = loudAfter.length ? loudAfter[loudAfter.length - 1]!.at - clearedAt : 0;
      // what was already in flight (the track's short buffer and the network) may still arrive
      expect(lastLoud).toBeLessThan(500);

      // Ria hangs up: the room is gone and the customer is disconnected
      await carrier.hangup(room);
      await until(() => !bot.isConnected, 5_000, 'the customer to be disconnected');
    } finally {
      talking = false;
      await micLoop.catch(() => undefined);
      await bot.disconnect().catch(() => undefined);
      await carrier.hangup(room);
    }
  }, 60_000);

  it('the customer leaving ends the call; nobody joining is no answer', async () => {
    const rtc = await import('@livekit/rtc-node');
    const sdk = createLiveKitSdk({ url: URL_, apiKey: KEY, apiSecret: SECRET });
    const carrier = new LiveKitCarrier({ settings: { url: URL_, apiKey: KEY, apiSecret: SECRET, publicUrl: URL_, mode: 'browser' }, sdk });
    const progress: string[] = [];
    let closed = false;
    carrier.connect({ progress: (_id, p) => progress.push(p.type), stream: (_id, s) => { s.onClose(() => { closed = true; }); } });

    const quiet = 'live-' + randomUUID().slice(0, 8);
    await carrier.placeCall({ callId: quiet, to: '', from: '', ringSec: 2 });
    await until(() => progress.includes('no_answer'), 6_000, 'no answer');
    expect(await carrier.joinFor(quiet)).toBeNull();

    progress.length = 0;
    const callId = 'live-' + randomUUID().slice(0, 8);
    await carrier.placeCall({ callId, to: '', from: '', ringSec: 20 });
    const join = (await carrier.joinFor(callId))!;
    const bot = new rtc.Room();
    await bot.connect(join.url, join.token, { autoSubscribe: true, dynacast: false });
    const mic = new rtc.AudioSource(16000, 1, 100);
    const publish = new rtc.TrackPublishOptions();
    publish.source = rtc.TrackSource.SOURCE_MICROPHONE;
    await bot.localParticipant!.publishTrack(rtc.LocalAudioTrack.createAudioTrack('mic', mic), publish);
    const t = tone(20, 440);
    for (let i = 0; i < 25; i++) await mic.captureFrame(new rtc.AudioFrame(t, 16000, 1, t.length));
    await until(() => progress.includes('answered'), 10_000, 'the answer');
    await bot.disconnect();
    await until(() => closed && progress.includes('ended'), 10_000, 'the end of the call');
    expect(carrier.openCalls()).toBe(0);
  }, 60_000);
});
