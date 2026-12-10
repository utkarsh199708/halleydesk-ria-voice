/* The LiveKit carrier under the real native runtime and call session, with fake providers and a fake LiveKit:
   a browser customer joins, types each answer, and the session hears it through the voiced audio the carrier
   puts in and the words on the bus. */
import { describe, expect, it } from 'vitest';
import type { CallReport } from '../../core/kernel.js';
import type { Heard, SpeechToText } from '../contracts.js';
import { durationMs } from '../audio/index.js';
import { VirtualClock, type TimerId } from '../runtime/clock.js';
import { NativeVoiceRuntime, type VoiceEvent } from '../runtime/native.js';
import { FakeDialogue, FakeNlu, FakeVoice } from '../sim/fakes.js';
import { sampleInput } from '../sim/harness.js';
import { LIVEKIT_AUDIO, LiveKitCarrier } from './carrier.js';
import { roomName } from './contracts.js';
import { FakeLiveKitSdk } from './fake-sdk.js';

/** speech to text that reads what the browser sent, as offline speech does */
function busStt(carrier: LiveKitCarrier): SpeechToText & { heard: string[] } {
  const heard: string[] = [];
  return {
    name: 'bus', heard,
    async transcribe(audio, format, opts): Promise<Heard> {
      const m = await carrier.heard.next(opts.callId ?? '', 2_500);
      heard.push(m?.text ?? '');
      return { text: m?.text ?? '', english: m?.text ?? '', audioSec: durationMs(audio.length, format) / 1000, ms: 1 };
    },
  };
}

describe('a browser call over LiveKit through the native runtime', () => {
  it('runs the whole conversation on typed answers and reports it', async () => {
    const clock = new VirtualClock();
    const sdk = new FakeLiveKitSdk();
    const carrier = new LiveKitCarrier({ settings: { url: 'ws://lk', apiKey: 'k', apiSecret: 's', publicUrl: 'ws://lk', mode: 'browser' }, sdk, clock });
    const stt = busStt(carrier);
    const runtime = new NativeVoiceRuntime({
      carrier, voice: new FakeVoice(30, LIVEKIT_AUDIO), stt, nlu: new FakeNlu(), clock,
      createDialogue: (input) => new FakeDialogue({ lang: input.lang }),
      callerId: 'browser', maxConcurrentCalls: 1,
      // a typed answer reaches the microphone as a synthetic voiced clip: the energy detector hears it, as in the
      // loopback harness
      session: { vadBackend: 'energy' },
    });
    const reports: CallReport[] = [];
    const events: VoiceEvent[] = [];
    runtime.onFinished(async (r) => { reports.push(r); });
    runtime.onEvent((e) => events.push(e));

    const room = roomName('C1');
    const answers = ['yes', 'renew', 'whatsapp'];
    let feed: TimerId | null = null;
    runtime.onEvent((e) => {
      if (e.type === 'ringing') {
        // the browser fetches its token and joins, then its microphone sends quiet audio every 20 ms
        void carrier.joinFor('C1').then((j) => {
          expect(j?.room).toBe(room);
          sdk.customerJoins(room);
          sdk.customerPublishes(room);
          const tick = (): void => { sdk.customerAudio(room, new Int16Array(320)); feed = clock.setTimeout(tick, 20); };
          tick();
        });
      }
      if (e.type === 'state' && (e.data as { state: string }).state === 'listening' && answers.length) {
        const text = answers.shift()!;
        clock.setTimeout(() => sdk.customerSends(room, { text, source: 'typed' }), 400);
      }
      if (e.type === 'ended' && feed !== null) clock.clearTimeout(feed);
    });

    await runtime.start({ callId: 'C1', policyNo: 'P1', to: '', input: sampleInput('P1') });
    await clock.run(() => reports.length === 1, 10 * 60_000);
    const r = reports[0];
    expect(r.status).toBe('completed');
    expect(r.result?.outcome).toBe('renewal_agreed');
    expect(stt.heard).toEqual(['yes', 'renew', 'whatsapp']);
    // Ria's lines reached the room's audio track
    expect(sdk.room(room).out.capturedMs()).toBeGreaterThan(3_000);
    expect(sdk.deleted).toContain(room);
    expect(carrier.openCalls()).toBe(0);
  });

  it('an unreachable LiveKit server fails the call with a plain reason and frees the call slot', async () => {
    const clock = new VirtualClock();
    const sdk = new FakeLiveKitSdk();
    sdk.hangCreate = true;
    const carrier = new LiveKitCarrier({ settings: { url: 'ws://lk', apiKey: 'k', apiSecret: 's', publicUrl: 'ws://lk', mode: 'browser' }, sdk, clock });
    const runtime = new NativeVoiceRuntime({
      carrier, voice: new FakeVoice(30, LIVEKIT_AUDIO), stt: busStt(carrier), nlu: new FakeNlu(), clock,
      createDialogue: (input) => new FakeDialogue({ lang: input.lang }), callerId: 'browser', maxConcurrentCalls: 1,
    });
    const reports: CallReport[] = [];
    runtime.onFinished(async (r) => { reports.push(r); });
    const started = runtime.start({ callId: 'C1', policyNo: 'P1', to: '', input: sampleInput('P1') });
    await clock.run(() => reports.length === 1, 60_000);
    await started;
    expect(reports[0]).toMatchObject({ status: 'failed' });
    expect(reports[0]!.failure).toMatch(/LiveKit did not respond within 10 s/);
    expect(runtime.active()).toBe(0);
  });
});
