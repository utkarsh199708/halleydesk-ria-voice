/* The Sarvam path over LiveKit, as the product owner will run it: the browser demo's settings with SPEECH=offline
   removed and SARVAM_API_KEY added. The server's own configuration loader and wiring (loadConfigWithNotes,
   buildNative) build the call: LiveKit browser carrier, Sarvam Saaras speech to text, Sarvam Bulbul voice through
   the audio cache, the default renewals agent (its own speaker, pace and speech-to-text mode), the real script
   engine and understanding. Sarvam itself is the local stand-in in fake-sarvam.ts (SARVAM_BASE_URL), and the
   customer is a bot in the LiveKit room that speaks audio. Nothing leaves this machine.

   The customer answers in English, then in Hindi, then in English again, then in Hinglish: Ria follows each
   switch, every line is voiced by Bulbul in the line's language (Hinglish as hi-IN) with the agent's speaker, and
   the call ends with the renewal agreed. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CallReport, CallRequest } from '../../src/core/kernel.js';
import { buildDialogueInput } from '../../src/core/calls/index.js';
import { sampleAgents } from '../../src/core/agents/sample.js';
import { samplePolicies } from '../../src/core/sample/index.js';
import { MemoryStore } from '../../src/core/testing/memory-store.js';
import { defaultRules, OUTCOMES, type Policy } from '../../src/core/types.js';
import { loadConfigWithNotes } from '../../src/server/config.js';
import type { ServerDeps } from '../../src/server/contracts.js';
import { buildNative, type BuiltVoice } from '../../src/server/wiring/voice.js';
import { LINE_TOPIC, type LineMessage } from '../../src/voice/livekit/contracts.js';
import type { LiveKitCarrier } from '../../src/voice/livekit/carrier.js';
import { detectSpokenLang } from '../../src/voice/nlu/detect-lang.js';
import { paceFor } from '../../src/voice/providers/sarvam/tts.js';
import { TONES } from '../../src/core/langs/tone.js';
import type { VoiceEvent } from '../../src/voice/index.js';
import { FIXED_NOW } from './call-fixture.js';
import { startFakeSarvam, type FakeSarvam, type FakeUtterance } from './fake-sarvam.js';
import { BotCustomer, hasLiveKitServer, startLiveKit, type LiveKitServer } from './harness.js';

const KEY = 'sk-fake-sarvam-' + 'a1b2c3d4e5f6';
const CUSTOMER_NUMBER = '+919800011122';
const SPEAKER = 'priya';
const PACE = 1.1;

/* what the customer says, and what Saaras reports for it (`lang`: the language it detects). `on` is Ria's language
   when the answer is given, `then` the one she answers in, `intent` how the answer is understood. */
interface Turn extends FakeUtterance { say: string; on: 'en' | 'hg'; then: 'en' | 'hg'; intent: string }
const TURNS: Turn[] = [
  // English
  { say: 'Yes, speaking.', on: 'en', then: 'en', intent: 'me', lang: 'en-IN', english: 'Yes, speaking.' },
  // Hindi on an English call: only the translate request goes out; Ria moves to the Hindi family (Hinglish)
  { say: 'हाँ, बताइए।', on: 'en', then: 'hg', intent: 'go', lang: 'hi-IN', english: 'Yes, tell me.', native: 'हाँ, बताइए।', codemix: 'हाँ, बताइए।' },
  // a long English answer on the Hinglish call: back to English
  { say: 'Yes, I want to renew it.', on: 'hg', then: 'en', intent: 'renew', lang: 'en-IN', english: 'Yes, I want to renew it.', native: 'यस, आई वांट टू रिन्यू इट।', codemix: 'Yes, I want to renew it.' },
  // Hinglish on the English call: the Hindi family again
  { say: 'Main card number abhi bata deti hoon.', on: 'en', then: 'hg', intent: 'card', lang: 'hi-IN', english: 'I will tell you my card number now.', native: 'मैं कार्ड नंबर अभी बता देती हूँ।', codemix: 'मैं card number अभी बता देती हूँ।' },
  // Hinglish (codemix: Hindi in Devanagari, English words in Roman) on the Hinglish call: understood from its own words
  { say: 'Haan, WhatsApp pe bhej dijiye.', on: 'hg', then: 'hg', intent: 'wa', lang: 'hi-IN', english: 'Yes, send it on WhatsApp.', native: 'हाँ, व्हाट्सएप पे भेज दीजिए।', codemix: 'हाँ, WhatsApp पे भेज दीजिए।' },
];

const state = (s: string) => (e: VoiceEvent): boolean => e.type === 'state' && (e.data as { state?: string }).state === s;

async function within<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([p, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(what + ' did not happen within ' + ms + ' ms')), ms); })]);
  } finally { clearTimeout(timer); }
}

describe.skipIf(!hasLiveKitServer())('the Sarvam path over LiveKit (real wiring, fake Sarvam, bot customer)', () => {
  let lk: LiveKitServer;
  let sarvam: FakeSarvam;
  let dataDir: string;

  beforeAll(async () => {
    lk = await startLiveKit();
    sarvam = await startFakeSarvam({ key: KEY, heard: (i) => TURNS[i] });
    dataDir = mkdtempSync(join(tmpdir(), 'hd-sarvam-path-'));
  }, 60_000);
  afterAll(async () => {
    await lk?.stop();
    await sarvam?.close();
    if (dataDir) rmSync(dataDir, { recursive: true, force: true });
  }, 30_000);

  it('a whole renewal call in English, Hindi and Hinglish, voiced by Bulbul and heard by Saaras', async () => {
    /* the demo's .env (docs/RUN-DEMO-WINDOWS.md) with SPEECH=offline removed and the key added */
    const { config, notes } = loadConfigWithNotes({
      DEMO: 'true', APP_ENV: 'development', DATA_DIR: dataDir, LOG_LEVEL: 'debug',
      VOICE_MODE: 'native', CARRIER: 'livekit', LIVEKIT_URL: lk.url, LIVEKIT_API_KEY: lk.apiKey, LIVEKIT_API_SECRET: lk.apiSecret,
      SARVAM_API_KEY: KEY, SARVAM_BASE_URL: sarvam.url,
    });
    expect(config.voice.speech).toBe('sarvam');
    expect(notes.join('\n')).toContain('Sarvam speech and voice requests go to ' + sarvam.url);
    expect(notes.join('\n')).not.toMatch(/Speech is offline/);

    const logged: { level: string; o: object; m: string }[] = [];
    const at = (level: string) => (o: unknown, m?: string) => { logged.push({ level, o: (typeof o === 'object' && o) || {}, m: typeof o === 'string' ? o : m ?? '' }); };
    const log = { debug: at('debug'), info: at('info'), warn: at('warn'), error: at('error') } as unknown as ServerDeps['log'];
    const built: BuiltVoice = buildNative(config, log);
    const carrier = built.livekit as LiveKitCarrier;
    const runtime = built.runtime;

    // the start-up lines the product owner sees
    const parts = Object.fromEntries(built.checks.map((c) => [c.part, c]));
    expect(parts['Speech to text']).toMatchObject({ ok: true });
    expect(parts['Voice']).toMatchObject({ ok: true });
    expect(parts['Speech']).toBeUndefined();
    expect(parts['Voice pack']).toBeUndefined();
    expect(parts['Carrier']!.detail).toMatch(/browser calls/);

    // a Hindi-speaking renewal customer's policy, with the demo's rules and its default agent (the sample renewals
    // agent, given its own speaker, pace and the codemix mode as an administrator would on the Agents screen)
    const rules = defaultRules();
    const policy = samplePolicies(FIXED_NOW).find((p: Policy) => !p.dnc && p.lang === 'en')!;
    const store = new MemoryStore({ rules, docs: { policy: { [policy.no]: policy } } });
    const set = await sampleAgents(store, rules, FIXED_NOW, { demo: true, voice: { tts: { model: 'bulbul:v3', speaker: SPEAKER, pace: PACE }, sttModel: 'saaras:v4' } });
    const rv = set!.versions[0]!;
    await store.put('agentVersion', rv.id, { ...rv, config: { ...rv.config, voice: { ...rv.config.voice, stt: { ...rv.config.voice.stt, mode: 'codemix' } } } });
    const callId = 'E2E-SARVAM-' + process.pid;
    const input = await buildDialogueInput({ store, rules, now: FIXED_NOW }, policy, { callId, lang: 'en' });
    expect(input.agent?.name).toBe('Motor renewals');
    expect(input.langs).toEqual(expect.arrayContaining(['en', 'hi', 'hg']));

    const events: VoiceEvent[] = [];
    const waiters: (() => void)[] = [];
    runtime.onEvent((e) => { events.push(e as VoiceEvent); for (const w of waiters.splice(0)) w(); });
    const report = new Promise<CallReport>((resolve) => runtime.onFinished(async (r) => { resolve(r); }));
    const waitEvent = async (pred: (e: VoiceEvent) => boolean, timeoutMs: number, from = 0): Promise<VoiceEvent | null> => {
      const end = performance.now() + timeoutMs;
      for (;;) {
        const hit = events.slice(from).find(pred);
        if (hit) return hit;
        const left = end - performance.now();
        if (left <= 0) return null;
        await new Promise<void>((r) => { waiters.push(r); setTimeout(r, Math.min(100, left)); });
      }
    };

    let bot: BotCustomer | undefined;
    try {
      const req: CallRequest = { callId, policyNo: policy.no, to: CUSTOMER_NUMBER, input };
      await runtime.start(req);
      expect(await waitEvent((e) => e.type === 'ringing', 10_000)).not.toBeNull();
      const join = await carrier.joinFor(callId);
      bot = await BotCustomer.join(join!.url, join!.token, { mic: true });
      expect(await waitEvent((e) => e.type === 'answered', 10_000)).not.toBeNull();

      let from = 0;
      for (const [i, t] of TURNS.entries()) {
        const listening = await waitEvent(state('listening'), 30_000, from);
        expect(listening, 'Ria waits for "' + t.say + '"').not.toBeNull();
        from = events.indexOf(listening!) + 1;
        expect(await bot.waitUntilRiaQuiet(400, 15_000)).toBe(true);
        // each answer a little longer than the last, so no two utterances are the same audio
        await bot.say(900 + i * 120);
        expect(await bot.waitUntilRiaTalks(20_000), 'Ria answers "' + t.say + '"').not.toBeNull();
      }
      const r = await within(report, 30_000, 'the call report');

      /* the call */
      expect(r.status).toBe('completed');
      expect(r.result?.outcome).toBe('renewal_agreed');
      expect(OUTCOMES[r.result!.outcome!].label).toBe('Renewal agreed');
      expect(r.failure).toBeUndefined();
      const cust = r.transcript.filter((x) => x.t === 'line' && x.who === 'cust') as { text?: string; intent?: string; lang?: string }[];
      expect(cust.map((c) => c.intent ?? null)).toEqual(TURNS.map((t) => t.intent));

      /* what Saaras was asked: one utterance per answer; an English call sends only "translate" (language detected),
         a Hindi-family call also asks for the customer's own words in the codemix mode */
      expect(sarvam.refused).toEqual([]);
      expect(sarvam.utterances()).toBe(TURNS.length);
      for (const [i, t] of TURNS.entries()) {
        const asked = sarvam.stt.filter((s) => s.utterance === i);
        expect(asked.map((s) => s.mode).sort(), 'Saaras requests for "' + t.say + '"').toEqual(t.on === 'en' ? ['translate'] : ['codemix', 'translate']);
        for (const s of asked) expect(s).toMatchObject({ model: 'saaras:v4', language_code: 'unknown', keyterms: null });
      }
      // what the session heard, with the language it was in
      const heard = events.filter((e) => e.type === 'heard').map((e) => e.data as { text: string; lang: string | null });
      expect(heard.map((h) => h.lang)).toEqual(TURNS.map((t) => t.then === 'en' ? 'en' : 'hg'));
      expect(heard[4]!.text).toBe('हाँ, WhatsApp पे भेज दीजिए।');

      /* Ria followed every switch */
      const switches = events.filter(state('language')).map((e) => (e.data as { lang: string }).lang);
      expect(switches).toEqual(['hg', 'en', 'hg']);
      const lines = events.filter((e) => e.type === 'line').map((e) => e.data as { key: string; lang: string; text: string });
      // the answer to each turn is in the language Ria moved to
      const lineLangs = [...new Set(lines.map((l) => l.lang))];
      expect(lineLangs.sort()).toEqual(['en', 'hg']);
      expect(lines.at(-1)).toMatchObject({ key: 'linkDone', lang: 'hg' });
      expect(lines.filter((l) => l.key === 'switched').map((l) => l.lang)).toEqual(['hg', 'en', 'hg']);

      /* Bulbul: the agent's speaker and pace, 16 kHz for LiveKit, and each line in its own language (Hinglish as
         hi-IN): every request whose words say clearly which language they are in was sent in that language */
      expect(sarvam.tts.length).toBeGreaterThanOrEqual(lines.length);
      // the agent's pace, times the line's tone (src/core/langs/tone.ts): an apology a little slower, a greeting quicker
      const paces = TONES.map((t) => paceFor(PACE, t));
      for (const q of sarvam.tts) {
        expect(q).toMatchObject({ model: 'bulbul:v3', speaker: SPEAKER, speech_sample_rate: 16000, output_audio_codec: 'wav' });
        expect(paces).toContain(q.pace);
        expect(['en-IN', 'hi-IN']).toContain(q.language_code);
        const said = detectSpokenLang(q.text, ['en', 'hg']);
        if (said) expect(q.language_code, 'Bulbul language for "' + q.text + '"').toBe(said === 'en' ? 'en-IN' : 'hi-IN');
      }
      const hiLines = lines.filter((l) => l.lang === 'hg').length;
      const enLines = lines.filter((l) => l.lang === 'en').length;
      expect(sarvam.tts.filter((q) => q.language_code === 'hi-IN').length).toBeGreaterThanOrEqual(hiLines);
      expect(sarvam.tts.filter((q) => q.language_code === 'en-IN').length).toBeGreaterThanOrEqual(enLines);
      // the Hinglish bridge line was voiced as Hindi
      const bridge = lines.find((l) => l.key === 'switched' && l.lang === 'hg')!;
      expect(sarvam.tts.some((q) => q.language_code === 'hi-IN' && (q.text === bridge.text || /[ऀ-ॿ]/u.test(q.text)))).toBe(true);

      /* the browser heard Ria and got every line as a caption in its language */
      expect(bot.heardVoicedMs).toBeGreaterThan(8000);
      const captions = bot.messages<LineMessage>(LINE_TOPIC);
      expect(captions.map((c) => c.lang)).toEqual(lines.map((l) => l.lang));

      /* the key reached only the stand-in; neither the key nor the customer's number is in the server's log */
      expect([...sarvam.keysSeen]).toEqual([KEY]);
      const logText = JSON.stringify(logged);
      expect(logText).not.toContain(KEY);
      expect(logText).not.toContain(CUSTOMER_NUMBER);
      expect(logText).not.toContain(CUSTOMER_NUMBER.slice(3));
      expect(logged.filter((l) => l.level === 'error')).toEqual([]);
      expect(carrier.openCalls()).toBe(0);
      console.log('[sarvam] ' + lines.length + ' lines (' + enLines + ' English, ' + hiLines + ' Hinglish), ' + sarvam.tts.length + ' Bulbul requests, '
        + sarvam.stt.length + ' Saaras requests for ' + sarvam.utterances() + ' answers, ' + sarvam.chat + ' chat requests; switches ' + switches.join(' -> '));
    } finally {
      await bot?.leave();
      await built.native?.close();
    }
  }, 150_000);
});
