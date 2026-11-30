/* The server wires CARRIER=livekit and SPEECH=offline into the native runtime. LiveKit is a fake and offline
   speech is mocked: nothing here reaches a network. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../../src/server/contracts.js';
import type { HeardTextBus } from '../../src/voice/livekit/contracts.js';
import { FakeLiveKitSdk } from '../../src/voice/livekit/fake-sdk.js';
import { LiveKitCarrier } from '../../src/voice/livekit/carrier.js';
import { roomName } from '../../src/voice/livekit/contracts.js';
import type { OfflineSpeechOptions } from '../../src/voice/offline/index.js';
import { testConfig } from './helpers.js';

const offlineCalls: OfflineSpeechOptions[] = [];
vi.mock('../../src/voice/offline/index.js', () => ({
  offlineLineText: (s: string) => s,
  createOfflineSpeech: (o: OfflineSpeechOptions) => {
    offlineCalls.push(o);
    return {
      stt: { name: 'offline-browser', transcribe: async () => ({ text: '', english: '', audioSec: 0, ms: 0 }) },
      tts: { name: 'offline-pack', supports: () => true, voiceId: (l: string) => 'pack:' + l, synthesize: async () => { throw new Error('not in this test'); } },
    };
  },
}));

const { buildNative, BROWSER_CALLER_ID, voicePackDir } = await import('../../src/server/wiring/voice.js');

const quiet = { debug() {}, info() {}, warn() {}, error() {} };
const LK = { url: 'ws://127.0.0.1:7880', apiKey: 'devkey', apiSecret: 'secret', publicUrl: 'ws://127.0.0.1:7880' };

function config(voice: Partial<AppConfig['voice']>, over: Partial<AppConfig> = {}): AppConfig {
  return testConfig({
    dataDir: '/tmp/hd-livekit-wiring-test',
    voice: { mode: 'native', maxConcurrentCalls: 2, ttsModel: 'bulbul:v3', ttsSpeaker: 'ishita', ttsPace: 1, recordCalls: false, ...voice },
    ...over,
  });
}

const built: { native?: { close(): Promise<void> } }[] = [];
afterEach(async () => { while (built.length) await built.pop()!.native?.close(); offlineCalls.length = 0; });

describe('wiring calls over LiveKit', () => {
  it('browser calls with offline speech: the LiveKit carrier, offline speech on its words bus, no caller id needed', async () => {
    const sdk = new FakeLiveKitSdk();
    const b = buildNative(config({ carrier: 'livekit', speech: 'offline', livekit: { ...LK, mode: 'browser' } }), quiet, { livekitSdk: sdk });
    built.push(b);
    expect(b.livekit).toBeInstanceOf(LiveKitCarrier);
    expect(b.livekit!.mode).toBe('browser');
    expect(b.runtime.name).toBe('native:livekit');
    expect(offlineCalls).toHaveLength(1);
    expect(offlineCalls[0]!.heard).toBe(b.livekit!.heard as HeardTextBus);
    expect(offlineCalls[0]!.packDir).toBe(voicePackDir());

    const parts = Object.fromEntries(b.checks.map((c) => [c.part, c]));
    expect(parts['Carrier']).toMatchObject({ ok: true });
    expect(parts['Carrier']!.detail).toMatch(/browser calls.*nobody is dialled/);
    expect(parts['Caller id']).toMatchObject({ ok: true, detail: 'Not used: browser calls dial nobody.' });
    expect(parts['Speech to text']).toMatchObject({ ok: true, detail: 'offline-browser is set.' });
    expect(parts['Voice']).toMatchObject({ ok: true, detail: 'offline-pack is set.' });
    expect(parts['Speech']!.detail).toMatch(/^Offline/);
    expect(parts['Transfer to a person']!.detail).toMatch(/not transferred/);
    expect(b.checks.filter((c) => c.part === 'Carrier')).toHaveLength(1);

    // a call started without a number or caller id opens a room and waits for the browser
    await b.runtime.start({ callId: 'C1', policyNo: 'P1', to: '', input: {} as never });
    expect(sdk.created.map((c) => c.name)).toEqual([roomName('C1')]);
    expect(await b.livekit!.joinFor('C1')).toMatchObject({ room: roomName('C1'), identity: 'customer', url: LK.publicUrl });
    await b.runtime.stop('C1');
    expect(sdk.deleted).toEqual([roomName('C1')]);
    expect(BROWSER_CALLER_ID).toBe('browser-call');
  });

  it('sends Ria\'s lines to the browser through the runtime\'s line events', async () => {
    const sdk = new FakeLiveKitSdk();
    const b = buildNative(config({ carrier: 'livekit', speech: 'offline', livekit: { ...LK, mode: 'browser' } }), quiet, { livekitSdk: sdk });
    built.push(b);
    const sent: unknown[] = [];
    (b.livekit as LiveKitCarrier).sendLine = (callId, line) => { sent.push({ callId, line }); };
    // the runtime's own event listeners are called with what the session emits; emit one as the session would
    const runtime = b.runtime as unknown as { eventCbs: ((e: unknown) => void)[] };
    for (const cb of runtime.eventCbs) cb({ callId: 'C1', type: 'line', data: { key: 'k', lang: 'en', text: 'Your car ending [[d:2291]].' } });
    expect(sent).toEqual([{ callId: 'C1', line: { text: 'Your car ending 2291.', lang: 'en' } }]);
  });

  it('SIP calls with Sarvam speech: the carrier can transfer, and the checks name the trunk and the caller id', () => {
    const b = buildNative(config({
      carrier: 'livekit', speech: 'sarvam', sarvamApiKey: 'sk', callerId: '+911600123456', carrierAccount: { transferTo: '+911140000000' },
      livekit: { ...LK, mode: 'sip', sipTrunkId: 'ST_trunk' },
    }), quiet, { livekitSdk: new FakeLiveKitSdk() });
    built.push(b);
    expect(offlineCalls).toHaveLength(0);
    expect(b.livekit!.mode).toBe('sip');
    expect(typeof (b.livekit as LiveKitCarrier).transfer).toBe('function');
    const parts = Object.fromEntries(b.checks.map((c) => [c.part, c]));
    expect(parts['Carrier']!.detail).toContain('ST_trunk');
    expect(parts['Caller id']).toMatchObject({ ok: true });
    expect(parts['Speech to text']).toMatchObject({ ok: true });
    expect(parts['Transfer to a person']).toMatchObject({ ok: true });
  });

  it('flags a browser address that pages served over https cannot open', () => {
    const b = buildNative(config({ carrier: 'livekit', speech: 'offline', livekit: { ...LK, url: 'ws://10.0.0.5:7880', publicUrl: 'ws://lk.example.in:7880', mode: 'browser' } },
      { publicUrl: 'https://renewals.example.in' }), quiet, { livekitSdk: new FakeLiveKitSdk() });
    built.push(b);
    expect(b.checks.find((c) => c.part === 'LiveKit address for browsers')).toMatchObject({ ok: false });
  });

  it('refuses offline speech without LiveKit browser calls, and LiveKit without its settings', () => {
    expect(() => buildNative(config({ carrier: 'loopback', speech: 'offline', callerId: '1600123456' }), quiet)).toThrow(/SPEECH=offline/);
    expect(() => buildNative(config({ carrier: 'livekit', sarvamApiKey: 'sk' }), quiet)).toThrow(/LiveKit server/);
  });

  it('other carriers are wired as before', () => {
    const b = buildNative(config({ carrier: 'loopback', callerId: '1600123456', sarvamApiKey: 'sk' }), quiet);
    built.push(b);
    expect(b.livekit).toBeUndefined();
    expect(b.runtime.name).toBe('native:loopback');
    expect(b.checks.find((c) => c.part === 'Carrier')!.detail).toMatch(/^Loopback/);
  });
});
