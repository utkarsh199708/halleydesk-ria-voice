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
vi.mock('../../src/voice/offline/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/voice/offline/index.js')>()),
  createOfflineSpeech: (o: OfflineSpeechOptions) => {
    offlineCalls.push(o);
    return {
      stt: { name: 'offline-browser', transcribe: async () => ({ text: '', english: '', audioSec: 0, ms: 0 }) },
      tts: { name: 'offline-pack', supports: () => true, voiceId: (l: string) => 'pack:' + l, synthesize: async () => { throw new Error('not in this test'); } },
    };
  },
}));

const { buildNative, BROWSER_CALLER_ID, voicePackDir, isOpeningLine, lineHash, packCheck } = await import('../../src/server/wiring/voice.js');
const { getPack } = await import('../../src/core/langs/index.js');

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
    // a line the voice pack has no recording of is marked, so the browser speaks it
    for (const cb of runtime.eventCbs) cb({ callId: 'C1', type: 'line', data: { key: 'llm', lang: 'en', text: 'How can I help?', voiced: false } });
    expect(sent[1]).toEqual({ callId: 'C1', line: { text: 'How can I help?', lang: 'en', voiced: false } });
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

  it('logs a line missing from the voice pack by language and a short hash, never its words; the first line at error level', () => {
    const logged: { level: string; o: object; m: string }[] = [];
    const at = (level: string) => (o: object, m: string) => { logged.push({ level, o, m }); };
    const log = { debug: at('debug'), info: at('info'), warn: at('warn'), error: at('error') };
    const b = buildNative(config({ carrier: 'livekit', speech: 'offline', livekit: { ...LK, mode: 'browser' } }), log, { livekitSdk: new FakeLiveKitSdk() });
    built.push(b);
    const onMissing = offlineCalls[0]!.onMissing!;
    const opening = 'Good evening, this is Ria. I\'m an AI assistant calling on behalf of Sri Sai Insurance Brokers.';
    const offer = 'Your premium for TN 10 AB 2291 is 16,600 rupees.';
    onMissing({ lang: 'en', text: opening, reason: 'not_in_pack' });
    onMissing({ lang: 'en', text: offer, reason: 'not_in_pack' });
    const missing = logged.filter((l) => /voice pack/.test(l.m));
    expect(missing.map((l) => [l.level, l.o])).toEqual([
      ['error', { lang: 'en', line: lineHash(opening), reason: 'not_in_pack' }],
      ['warn', { lang: 'en', line: lineHash(offer), reason: 'not_in_pack' }],
    ]);
    expect(missing[0]!.m).toMatch(/first line of the call.*AI assistant/);
    expect(lineHash(offer)).toMatch(/^[0-9a-f]{10}$/);
    expect(JSON.stringify(logged)).not.toContain('2291');
  });

  it('tells the first line of a call apart in each language', () => {
    expect(isOpeningLine('en', 'Good morning, this is Ria. I\'m an AI assistant calling on behalf of HD Brokers.')).toBe(true);
    expect(isOpeningLine('en', 'This call may be recorded. Am I speaking with Ravi?')).toBe(false);
    const ta = getPack('ta').lines.open1.replace(/\{\{\w+\}\}/g, 'X');
    expect(isOpeningLine('ta', ta)).toBe(true);
    expect(isOpeningLine('ta', 'வணக்கம்')).toBe(false);
    expect(isOpeningLine('xx', 'anything')).toBe(false);
  });

  it('says at start-up how many recorded lines the voice pack has per language', () => {
    const b = buildNative(config({ carrier: 'livekit', speech: 'offline', livekit: { ...LK, mode: 'browser' } }), quiet, { livekitSdk: new FakeLiveKitSdk() });
    built.push(b);
    const pack = b.checks.find((c) => c.part === 'Voice pack');
    expect(pack).toMatchObject({ ok: true });
    expect(pack!.detail).toMatch(/^Recorded lines: English \d+, Tamil \d+\. Lines not in the pack are shown as text and read out by the browser's own voice\.$/);
    expect(packCheck('/nonexistent-pack')).toMatchObject({ ok: false, detail: expect.stringMatching(/has no recorded lines .*every line is shown as text and read out by the browser's own voice/) });
  });
});
