/* The product owner's failed call (C-261202-1254-00122, Neha Gupta, Hinglish), end to end on the server's side: the
   real native runtime, call session, script engine and understanding rules, offline speech to text reading the
   browser's words from the bus, and the LiveKit carrier on a fake LiveKit. Ria's Hinglish lines have no recording, so
   the server plays a silence of estimated length while the customer's browser speaks them with its own voice, which
   takes longer than the estimate. The laptop's microphone hears that voice from the speakers: the server's voice
   activity detector cuts utterances out of it, and the browser sends no words for them (its echo guard dropped them,
   or it recognised nothing).

   Since the latency round the browser's final words are the customer's turn the moment they arrive (no wait for the
   end of the sound, nor for words after it), and all the lines of a turn the browser speaks are sent to it at once.

   On the code of that day each of those utterances counted as an answer that was not understood, and the third in a
   row handed the call to a person before the customer had said a word. An utterance with no words is not an answer:
   Ria keeps listening, and the customer's real answers reach a renewal. A page that says when it speaks (ria.voice)
   makes the server wait for the end of its voice before listening, and the customer's audio meanwhile is not heard. */
import { describe, expect, it } from 'vitest';
import type { CallReport, SpokenLine } from '../../core/kernel.js';
import { createDialogue } from '../../core/script/index.js';
import { hindiSamplePolicies } from '../../core/sample/index.js';
import { buildSlots, istMoment } from '../../core/time.js';
import { defaultRules, type DialogueInput } from '../../core/types.js';
import type { LineAudio, Voice } from '../contracts.js';
import { silence } from '../audio/index.js';
import { LIVEKIT_AUDIO, LiveKitCarrier } from '../livekit/carrier.js';
import { roomName, VOICE_TOPIC } from '../livekit/contracts.js';
import { FakeLiveKitSdk } from '../livekit/fake-sdk.js';
import { lineMessage } from '../livekit/line.js';
import { createNlu } from '../nlu/index.js';
import { browserSpeechMs } from '../offline/index.js';
import { BrowserHeardStt } from '../offline/stt.js';
import { VirtualClock, type TimerId } from '../runtime/clock.js';
import { NativeVoiceRuntime, type VoiceEvent } from '../runtime/native.js';
import { speechClip } from '../telephony/loopback.js';
import { FakeDialogue, FakeNlu } from '../sim/fakes.js';
import { sampleInput } from '../sim/harness.js';

const now = istMoment('2026-12-02', 12 * 60 + 54);
const rules = defaultRules();
const policy = hindiSamplePolicies(now).find((p) => p.no === 'HD-MOT-2026-00122')!;

/** offline speech with no recording of any Hinglish line: each is a silence of the estimated length, not voiced */
class UnvoicedVoice implements Voice {
  async lineAudio(line: SpokenLine): Promise<LineAudio & { voiced: boolean }> {
    return { audio: silence(browserSpeechMs(line.text, line.lang), LIVEKIT_AUDIO), format: LIVEKIT_AUDIO, cached: false, chars: 0, voiced: false };
  }
  prewarm(): void { /* nothing to prepare */ }
  supports(): boolean { return true; }
}

interface PageOptions {
  /** the browser's natural voice takes this much longer than the server's estimate */
  slower: number;
  /** the page says on ria.voice when it speaks a line and when it is done */
  reportsVoice: boolean;
  /** the customer's answers, one per question, said once Ria's voice has stopped */
  answers: string[];
  /** the page never says 'done' for these lines (0-based, in the order it speaks them) */
  doneLost?: number[];
}

/** One browser call: the page (speaks unvoiced lines, its microphone hears that voice) and the customer. */
async function ownersCall(o: PageOptions) {
  const clock = new VirtualClock();
  const sdk = new FakeLiveKitSdk();
  const carrier = new LiveKitCarrier({ settings: { url: 'ws://lk', apiKey: 'k', apiSecret: 's', publicUrl: 'ws://lk', mode: 'browser' }, sdk, clock });
  const stt = new BrowserHeardStt(carrier.heard, { clock });
  const sttCalls: number[] = [];
  const runtime = new NativeVoiceRuntime({
    carrier, voice: new UnvoicedVoice(), nlu: createNlu({ clock: () => now }), clock,
    stt: { name: stt.name, transcribe: (a, f, x) => { sttCalls.push(clock.now()); return stt.transcribe(a, f, x); } },
    createDialogue: (input) => createDialogue(input),
    callerId: 'browser', maxConcurrentCalls: 1,
    // the microphone's sound here is synthetic: the energy detector hears it, as in the loopback harness
    session: { vadBackend: 'energy' },
  });
  const reports: CallReport[] = [];
  const events: VoiceEvent[] = [];
  runtime.onFinished(async (r) => { reports.push(r); });
  /** when each line started and when Ria began to listen, on the call's clock */
  const lineAt: number[] = [];
  const listenAt: number[] = [];
  runtime.onEvent((e) => {
    if (e.type === 'line') lineAt.push(clock.now());
    if (e.type === 'state' && (e.data as { state: string }).state === 'listening') listenAt.push(clock.now());
  });
  // the server's wiring: every line goes to the browser as a caption, marked not voiced
  runtime.onEvent((e) => {
    events.push(e);
    if (e.type !== 'line') return;
    const d = e.data as { text: string; lang: string; voiced?: boolean; speak?: string };
    carrier.sendLine(e.callId, lineMessage({ text: d.text, lang: d.lang, ...(typeof d.voiced === 'boolean' ? { voiced: d.voiced } : {}), ...(d.speak ? { speak: d.speak } : {}) }));
  });

  const room = roomName('C-OWNER');
  /* ---- the page ---- */
  const queue: { key: string | undefined; ms: number }[] = [];
  let speakingUntil = 0;
  let speakingNow = false;
  /** sound the microphone carries: Ria's voice from the speakers, or the customer */
  let micSpeech: Buffer | null = null;
  let micOff = 0;
  const spoken: { key: string | undefined; from: number; to: number }[] = [];
  const say = (ms: number): void => { micSpeech = speechClip(ms, LIVEKIT_AUDIO, 0.3); micOff = 0; };
  /** a voice reading a line: phrases of about two seconds with the pauses of commas and full stops between them */
  const echo = (ms: number): void => {
    const parts: Buffer[] = [];
    for (let left = ms; left > 0; left -= 2_800) parts.push(speechClip(Math.min(2_000, left), LIVEKIT_AUDIO, 0.2), silence(800, LIVEKIT_AUDIO));
    micSpeech = Buffer.concat(parts).subarray(0, Math.round(ms * 32) * 1);
    micOff = 0;
  };
  const speakNext = (): void => {
    const next = queue.shift();
    if (!next) { speakingNow = false; return; }
    speakingNow = true;
    const from = clock.now();
    speakingUntil = from + next.ms;
    if (o.reportsVoice) sdk.customerSends(room, { state: 'speaking', key: next.key, at: from }, VOICE_TOPIC);
    // the speakers' sound reaches the microphone (the page of that day did not mute it)
    echo(next.ms);
    clock.setTimeout(() => {
      spoken.push({ key: next.key, from, to: clock.now() });
      if (o.reportsVoice && !o.doneLost?.includes(spoken.length - 1)) sdk.customerSends(room, { state: 'done', key: next.key, at: clock.now() }, VOICE_TOPIC);
      speakNext();
    }, next.ms);
  };
  let sentSeen = 0;
  const readCaptions = (): void => {
    const sent = sdk.rooms.get(room)?.sent ?? [];
    for (; sentSeen < sent.length; sentSeen++) {
      const m = JSON.parse(sent[sentSeen].text) as { text: string; voiced?: boolean; key?: string };
      if (m.voiced !== false) continue;
      queue.push({ key: m.key, ms: Math.round(browserSpeechMs(m.text) * o.slower) });
      if (!speakingNow) speakNext();
    }
  };
  /* ---- the customer: answers each question once Ria's voice has stopped ---- */
  const answers = [...o.answers];
  /** when the customer's final words were sent */
  const wordsAt: number[] = [];
  let owed = false;
  const answerWhenQuiet = (): void => {
    if (speakingNow || clock.now() < speakingUntil) { clock.setTimeout(answerWhenQuiet, 100); return; }
    const text = answers.shift();
    if (text === undefined) return;
    clock.setTimeout(() => {
      say(1_200);
      // the recogniser's final result comes a moment after the words were said
      clock.setTimeout(() => { wordsAt.push(clock.now()); sdk.customerSends(room, { text, source: 'speech' }); }, 1_500);
    }, 800);
  };
  let feed: TimerId | null = null;
  runtime.onEvent((e) => {
    if (e.type === 'ringing') {
      void carrier.joinFor('C-OWNER').then(() => {
        sdk.customerJoins(room);
        sdk.customerPublishes(room);
        const tick = (): void => {
          readCaptions();
          let frame = new Int16Array(320);
          if (micSpeech) {
            const part = micSpeech.subarray(micOff, micOff + 640);
            frame = new Int16Array(320);
            for (let i = 0; i < part.length / 2; i++) frame[i] = part.readInt16LE(i * 2);
            micOff += 640;
            if (micOff >= micSpeech.length) micSpeech = null;
          }
          sdk.customerAudio(room, frame);
          feed = clock.setTimeout(tick, 20);
        };
        tick();
      });
    }
    if (e.type === 'line') owed = true;
    if (e.type === 'state' && (e.data as { state: string }).state === 'listening' && owed) { owed = false; answerWhenQuiet(); }
    if (e.type === 'ended' && feed !== null) clock.clearTimeout(feed);
  });

  const input: DialogueInput = {
    policy, rules, lang: 'hg', now, attempt: 1, reason: 'first', slots: buildSlots(now, rules),
    handoverTo: 'Kowsalya Ravi', langs: ['en', 'hi', 'hg'], checks: { dnc: true, window: true },
  };
  await runtime.start({ callId: 'C-OWNER', policyNo: policy.no, to: '', input });
  await clock.run(() => reports.length === 1, 10 * 60_000);
  const r = reports[0];
  const lines = events.filter((e) => e.type === 'line').map((e) => e.data as { key: string; at: number });
  const heard = events.filter((e) => e.type === 'heard').map((e) => e.data as { text: string; intent: string | null });
  const sent = sdk.rooms.get(room)?.sent.filter((m) => m.topic === 'ria.line').map((m) => JSON.parse(m.text) as { key?: string; seq?: number }) ?? [];
  const texts = lines.map((l) => (l as unknown as { text: string }).text);
  return { r, keys: lines.map((l) => l.key), texts, heard, spoken, sttCalls, events, lineAt, listenAt, sent, wordsAt };
}

const ANSWERS = ['haan ji, main Neha bol rahi hoon', 'haan boliye', 'haan renew kar do', 'WhatsApp pe bhej do'];

describe('the product owner\'s call: Ria\'s own voice from the speakers is not an answer', () => {
  it('a page that does not report its voice: echo utterances with no words are ignored, the real answers renew', async () => {
    const c = await ownersCall({ slower: 1.5, reportsVoice: false, answers: ANSWERS });
    expect(c.keys).not.toContain('unclear2');
    expect(c.keys).not.toContain('rephraseIdentity');
    expect(c.r.result?.outcome).toBe('renewal_agreed');
    expect(c.r.result?.handover).toBeNull();
    // the customer's words, each with what it was heard as, and nothing for the echo
    const cust = c.r.transcript.filter((t) => t.t === 'line' && t.who === 'cust');
    expect(cust.map((t) => t.text)).toEqual(ANSWERS);
    expect(cust.every((t) => t.heard && t.heard !== 'Not understood')).toBe(true);
    expect(c.heard.every((h) => h.text.trim() !== '')).toBe(true);
    // the words drive the turn: the echo the microphone carried never even reached speech to text
    expect(c.sttCalls.length).toBe(ANSWERS.length);
    for (let i = 0; i < ANSWERS.length; i++) expect(c.sttCalls[i]).toBe(c.wordsAt[i]);
  });

  it('a page that reports its voice: each line ends when the browser is done, Ria listens only after it, the echo is never heard', async () => {
    const c = await ownersCall({ slower: 1.5, reportsVoice: true, answers: ANSWERS });
    expect(c.r.result?.outcome).toBe('renewal_agreed');
    expect(c.keys).toEqual(['open1', 'open2', 'confirmed', 'offer1', 'offer2', 'renew1', 'renew2', 'linkDone']);
    // every line the browser spoke was named by the key the carrier gave it
    expect(c.sent.every((m) => typeof m.key === 'string')).toBe(true);
    expect(c.spoken.map((s) => s.key)).toEqual(c.sent.map((m) => m.key));
    // the browser says its lines one after the other; a turn's lines are sent together, the next turn only once the
    // browser has finished the one before (its voice is slower than the estimate)
    for (let i = 1; i < c.spoken.length; i++) expect(c.spoken[i].from).toBeGreaterThanOrEqual(c.spoken[i - 1].to);
    for (let i = 1; i < c.lineAt.length && i < c.spoken.length; i++) {
      if (c.lineAt[i] !== c.lineAt[i - 1]) expect(c.lineAt[i]).toBeGreaterThanOrEqual(c.spoken[i - 1].to);
    }
    // Ria never listens while her browser voice speaks
    for (const at of c.listenAt) expect(c.spoken.some((s) => at > s.from && at < s.to)).toBe(false);
    // the microphone carried Ria's voice the whole time, but only the customer's answers reached speech to text
    expect(c.sttCalls.length).toBe(ANSWERS.length);
    for (const at of c.sttCalls) expect(c.spoken.some((s) => at >= s.from && at <= s.to)).toBe(false);
    expect(c.r.transcript.filter((t) => t.t === 'line' && t.who === 'cust').map((t) => t.text)).toEqual(ANSWERS);
  });

  it('a browser voice faster than the estimate: Ria listens as soon as the browser is done', async () => {
    const c = await ownersCall({ slower: 0.6, reportsVoice: true, answers: ANSWERS });
    expect(c.r.result?.outcome).toBe('renewal_agreed');
    // open1 and open2 went together; Ria listens the moment the browser finishes open2, not at the end of the estimate
    expect(c.lineAt[1]).toBe(c.lineAt[0]);
    expect(c.listenAt[0] - c.spoken[1].to).toBeLessThan(200);
    expect(c.listenAt[0] - c.lineAt[0]).toBeLessThan(browserSpeechMs(c.texts[0]) + browserSpeechMs(c.texts[1]) - 1_000);
  });

  it('a page that never reports its voice: the estimate stands, waiting a little for the browser only on the first turn', async () => {
    const c = await ownersCall({ slower: 1, reportsVoice: false, answers: ANSWERS });
    expect(c.r.result?.outcome).toBe('renewal_agreed');
    const est = (i: number): number => browserSpeechMs(c.texts[i]);
    // open1 + open2: the estimate and the 3 s wait for a browser that may report; offer1 + offer2: the estimate alone
    expect(c.listenAt[0] - c.lineAt[0]).toBeGreaterThanOrEqual(est(0) + est(1) + 3_000);
    expect(c.listenAt[0] - c.lineAt[0]).toBeLessThan(est(0) + est(1) + 3_200);
    const offer1 = c.keys.indexOf('offer1');
    const listen = c.listenAt.find((t) => t > c.lineAt[offer1])!;
    expect(listen - c.lineAt[offer1]).toBeGreaterThanOrEqual(est(offer1) + est(offer1 + 1));
    expect(listen - c.lineAt[offer1]).toBeLessThan(est(offer1) + est(offer1 + 1) + 200);
  });

  it('a "done" that never comes holds a turn at most 15 s past its estimate', async () => {
    const c = await ownersCall({ slower: 1.2, reportsVoice: true, answers: ANSWERS, doneLost: [1] });
    expect(c.r.result?.outcome).toBe('renewal_agreed');
    const est = browserSpeechMs(c.texts[0]) + browserSpeechMs(c.texts[1]);
    expect(c.listenAt[0] - c.lineAt[0]).toBeGreaterThanOrEqual(est + 15_000);
    expect(c.listenAt[0] - c.lineAt[0]).toBeLessThan(est + 15_200);
  });
});

describe('the time Ria takes to answer on a browser call (server side, on a fake clock)', () => {
  it('the customer\'s final words -> Ria\'s next line sent within 150 ms; no voice activity pause, no wait for words', async () => {
    const c = await ownersCall({ slower: 1.3, reportsVoice: true, answers: ANSWERS });
    expect(c.r.result?.outcome).toBe('renewal_agreed');
    expect(c.wordsAt).toHaveLength(ANSWERS.length);
    const gaps = c.wordsAt.map((w) => c.lineAt.find((t) => t >= w)! - w);
    for (const g of gaps) expect(g).toBeLessThanOrEqual(150);
    // the words are taken as they arrive: speech to text is asked at that very moment
    expect(c.sttCalls).toEqual(c.wordsAt);
  });

  it('the lines of one turn are sent together, in order, and Ria listens the moment the browser finishes the last', async () => {
    const c = await ownersCall({ slower: 1.3, reportsVoice: true, answers: ANSWERS });
    const at = (key: string): number => c.lineAt[c.keys.indexOf(key)];
    expect(at('open2')).toBe(at('open1'));
    expect(at('offer2')).toBe(at('offer1'));
    expect(at('renew2')).toBe(at('renew1'));
    expect(at('offer1')).toBeGreaterThan(at('confirmed'));
    // numbered in the order sent, which is the order the browser says them in
    expect(c.sent.map((m) => m.seq)).toEqual(c.sent.map((_, i) => i + 1));
    expect(c.spoken.map((s) => s.key)).toEqual(c.sent.map((m) => m.key));
    // between the lines of a turn the browser goes straight on (no round trip to the server)
    for (const [a, b] of [['open1', 'open2'], ['offer1', 'offer2'], ['renew1', 'renew2']]) {
      const i = c.keys.indexOf(a);
      expect(c.keys[i + 1]).toBe(b);
      expect(c.spoken[i + 1].from - c.spoken[i].to).toBe(0);
    }
    // the end of a turn's speech is the browser's 'done' of its last line
    const lastOfTurn = c.spoken.filter((_, i) => i + 1 >= c.lineAt.length || c.lineAt[i + 1] !== c.lineAt[i]).slice(0, -1);
    for (const s of lastOfTurn) {
      const listen = c.listenAt.find((t) => t >= s.to);
      expect(listen! - s.to).toBe(0);
    }
  });
});

describe('interrupting Ria on a browser call', () => {
  /** the lines in `recorded` are recordings (voiced, 3 s); the rest are spoken by the browser (a silence of 3 s here) */
  async function interruptCall(recorded: string[]) {
    const clock = new VirtualClock();
    const sdk = new FakeLiveKitSdk();
    const carrier = new LiveKitCarrier({ settings: { url: 'ws://lk', apiKey: 'k', apiSecret: 's', publicUrl: 'ws://lk', mode: 'browser' }, sdk, clock });
    const voice: Voice = {
      async lineAudio(line): Promise<LineAudio & { voiced: boolean }> {
        const rec = recorded.includes(line.key);
        return { audio: rec ? speechClip(3_000, LIVEKIT_AUDIO, 0.05) : silence(3_000, LIVEKIT_AUDIO), format: LIVEKIT_AUDIO, cached: false, chars: 0, voiced: rec };
      },
      prewarm: () => undefined, supports: () => true,
    };
    const answers = ['yes', 'renew', 'whatsapp'];
    const runtime = new NativeVoiceRuntime({
      carrier, voice, nlu: new FakeNlu(), clock, callerId: 'browser', maxConcurrentCalls: 1,
      stt: new BrowserHeardStt(carrier.heard, { clock }),
      createDialogue: (input) => new FakeDialogue({ lang: input.lang }),
      // the customer's sound here is synthetic: the energy detector hears it, as in the loopback harness
      session: { vadBackend: 'energy' },
    });
    const reports: CallReport[] = [];
    runtime.onFinished(async (r) => { reports.push(r); });
    const room = roomName('C-INT');
    let feed: TimerId | null = null;
    let speech: Buffer | null = null;
    let off = 0;
    runtime.onEvent((e) => {
      if (e.type === 'line') {
        const d = e.data as { text: string; lang: string; voiced?: boolean; key: string };
        carrier.sendLine(e.callId, lineMessage({ text: d.text, lang: d.lang, ...(typeof d.voiced === 'boolean' ? { voiced: d.voiced } : {}) }));
        // the customer starts answering a second into the offer (and, in time, every other question)
        if (d.key === 'offer1' || d.key === 'renew1' || d.key === 'open2') {
          clock.setTimeout(() => {
            speech = speechClip(900, LIVEKIT_AUDIO, 0.3); off = 0;
            const text = answers.shift();
            if (text) clock.setTimeout(() => sdk.customerSends(room, { text, source: 'speech' }), 1_000);
          }, d.key === 'offer1' ? 1_000 : 3_500);
        }
      }
      if (e.type === 'ringing') {
        void carrier.joinFor('C-INT').then(() => {
          sdk.customerJoins(room);
          sdk.customerPublishes(room);
          const tick = (): void => {
            const frame = new Int16Array(320);
            if (speech) {
              for (let i = 0; i < 320 && off + i * 2 < speech.length; i++) frame[i] = speech.readInt16LE(off + i * 2);
              off += 640;
              if (off >= speech.length) speech = null;
            }
            sdk.customerAudio(room, frame);
            feed = clock.setTimeout(tick, 20);
          };
          tick();
        });
      }
      if (e.type === 'ended' && feed !== null) clock.clearTimeout(feed);
    });
    await runtime.start({ callId: 'C-INT', policyNo: 'P1', to: '', input: sampleInput('P1') });
    await clock.run(() => reports.length === 1, 10 * 60_000);
    return reports[0];
  }

  it('the customer can still speak over a recorded line', async () => {
    const r = await interruptCall(['open1', 'open2', 'offer1', 'offer2', 'renew1', 'linkDone']);
    expect(r.result?.outcome).toBe('renewal_agreed');
    expect(r.transcript.some((t) => t.key === 'offer2')).toBe(false);
    expect(r.transcript.some((t) => t.t === 'note' && /spoke over Ria/.test(t.text))).toBe(true);
  });

  it('a page that does not stop its voice: a line the browser speaks is not cut short on the server (it goes on speaking it)', async () => {
    const r = await interruptCall([]);
    expect(r.result?.outcome).toBe('renewal_agreed');
    expect(r.transcript.some((t) => t.key === 'offer2')).toBe(true);
    expect(r.transcript.some((t) => t.t === 'note' && /spoke over Ria/.test(t.text))).toBe(false);
  });
});

describe('words drive the turn on a browser call; recorded and browser-spoken lines keep their order', () => {
  /** something the customer does once Ria has started the line `after` (its next start after the act before) */
  interface Act { after: string; ms: number; sound?: number; words?: string; source?: 'speech' | 'typed'; wordsAfterMs?: number }

  /** FakeDialogue over the LiveKit carrier: the lines in `recorded` are recordings (3 s), the rest are said by a page
      that reports every line ('speaking', 'done') and takes 1.2 times the estimate of 3 s for each */
  async function pageCall(o: { recorded: string[]; acts: Act[]; listenMs?: number }) {
    const clock = new VirtualClock();
    const sdk = new FakeLiveKitSdk();
    const carrier = new LiveKitCarrier({ settings: { url: 'ws://lk', apiKey: 'k', apiSecret: 's', publicUrl: 'ws://lk', mode: 'browser' }, sdk, clock });
    const voice: Voice = {
      async lineAudio(line): Promise<LineAudio & { voiced: boolean }> {
        const rec = o.recorded.includes(line.key);
        return { audio: rec ? speechClip(3_000, LIVEKIT_AUDIO, 0.05) : silence(3_000, LIVEKIT_AUDIO), format: LIVEKIT_AUDIO, cached: false, chars: 0, voiced: rec };
      },
      prewarm: () => undefined, supports: () => true,
    };
    const stt = new BrowserHeardStt(carrier.heard, { clock });
    const sttCalls: number[] = [];
    const runtime = new NativeVoiceRuntime({
      carrier, voice, nlu: new FakeNlu(), clock, callerId: 'browser', maxConcurrentCalls: 1,
      stt: { name: stt.name, transcribe: (a, f, x) => { sttCalls.push(clock.now()); return stt.transcribe(a, f, x); } },
      createDialogue: (input) => new FakeDialogue({ lang: input.lang, ...(o.listenMs ? { listenMs: o.listenMs } : {}) }),
      // the customer's sound here is synthetic: the energy detector hears it, as in the loopback harness
      session: { vadBackend: 'energy' },
    });
    const reports: CallReport[] = [];
    runtime.onFinished(async (r) => { reports.push(r); });
    const room = roomName('C-PG');
    const lines: { key: string; at: number; voiced: boolean }[] = [];
    const spoken: { key: string; from: number; to: number }[] = [];
    const wordsAt: number[] = [];
    const acts = [...o.acts];
    let sound: Buffer | null = null;
    let off = 0;
    let feed: TimerId | null = null;
    /* the page: speaks the unvoiced lines it is sent, back to back, reporting each */
    const queue: string[] = [];
    let busy = false;
    const speakNext = (): void => {
      const key = queue.shift();
      if (!key) { busy = false; return; }
      busy = true;
      const from = clock.now();
      sdk.customerSends(room, { state: 'speaking', key, at: from }, VOICE_TOPIC);
      clock.setTimeout(() => {
        spoken.push({ key, from, to: clock.now() });
        sdk.customerSends(room, { state: 'done', key, at: clock.now() }, VOICE_TOPIC);
        speakNext();
      }, 3_600);
    };
    let seen = 0;
    runtime.onEvent((e) => {
      if (e.type === 'line') {
        const d = e.data as { text: string; lang: string; voiced?: boolean; key: string };
        lines.push({ key: d.key, at: clock.now(), voiced: d.voiced !== false });
        carrier.sendLine(e.callId, lineMessage({ text: d.text, lang: d.lang, ...(typeof d.voiced === 'boolean' ? { voiced: d.voiced } : {}) }));
        const sent = sdk.rooms.get(room)?.sent ?? [];
        for (; seen < sent.length; seen++) {
          const m = JSON.parse(sent[seen].text) as { voiced?: boolean; key: string };
          if (m.voiced === false) { queue.push(m.key); if (!busy) speakNext(); }
        }
        const act = acts[0];
        if (act && act.after === d.key) {
          acts.shift();
          clock.setTimeout(() => {
            if (act.sound) { sound = speechClip(act.sound, LIVEKIT_AUDIO, 0.3); off = 0; }
            if (act.words !== undefined) {
              clock.setTimeout(() => { wordsAt.push(clock.now()); sdk.customerSends(room, { text: act.words, source: act.source ?? 'speech' }); }, act.wordsAfterMs ?? 0);
            }
          }, act.ms);
        }
      }
      if (e.type === 'ringing') {
        void carrier.joinFor('C-PG').then(() => {
          sdk.customerJoins(room);
          sdk.customerPublishes(room);
          const tick = (): void => {
            const frame = new Int16Array(320);
            if (sound) {
              for (let i = 0; i < 320 && off + i * 2 < sound.length; i++) frame[i] = sound.readInt16LE(off + i * 2);
              off += 640;
              if (off >= sound.length) sound = null;
            }
            sdk.customerAudio(room, frame);
            feed = clock.setTimeout(tick, 20);
          };
          tick();
        });
      }
      if (e.type === 'ended' && feed !== null) clock.clearTimeout(feed);
    });
    await runtime.start({ callId: 'C-PG', policyNo: 'P1', to: '', input: sampleInput('P1') });
    await clock.run(() => reports.length === 1, 10 * 60_000);
    const at = (key: string): number => lines.find((l) => l.key === key)!.at;
    return { r: reports[0], lines, keys: lines.map((l) => l.key), spoken, wordsAt, sttCalls, at };
  }

  it('typed words while a recorded line plays stop Ria at once, with no sound on the microphone, and are the answer', async () => {
    const c = await pageCall({
      recorded: ['open1', 'open2', 'offer1', 'offer2', 'renew1', 'linkDone'],
      acts: [
        { after: 'open2', ms: 3_500, words: 'yes', source: 'typed' },
        { after: 'offer1', ms: 1_000, words: 'renew', source: 'typed' },
        { after: 'renew1', ms: 3_500, words: 'whatsapp', source: 'typed' },
      ],
    });
    expect(c.r.result?.outcome).toBe('renewal_agreed');
    expect(c.keys).toEqual(['open1', 'open2', 'offer1', 'renew1', 'linkDone']);
    expect(c.r.transcript.some((t) => t.t === 'note' && /spoke over Ria/.test(t.text))).toBe(true);
    // each answer's reply is sent the moment the words arrive (no stretch of sound to cut first)
    expect(c.at('offer1') - c.wordsAt[0]).toBeLessThanOrEqual(150);
    expect(c.at('renew1') - c.wordsAt[1]).toBeLessThanOrEqual(150);
    expect(c.at('linkDone') - c.wordsAt[2]).toBeLessThanOrEqual(150);
    expect(c.sttCalls).toEqual(c.wordsAt);
  });

  it('a turn that mixes a browser-spoken line and a recording says them in order', async () => {
    // open1 by the browser, then open2 recorded: the recording starts only once the browser is done
    const a = await pageCall({
      recorded: ['open2', 'offer1', 'linkDone'],
      acts: [
        { after: 'open2', ms: 3_500, words: 'yes' },
        { after: 'offer2', ms: 5_000, words: 'renew' },
        { after: 'renew1', ms: 5_000, words: 'whatsapp' },
      ],
    });
    expect(a.r.result?.outcome).toBe('renewal_agreed');
    const open1 = a.spoken.find((s) => s.key === 'L1')!;
    expect(a.at('open2')).toBeGreaterThanOrEqual(open1.to);
    expect(a.at('open2') - open1.to).toBeLessThanOrEqual(150);
    // offer1 recorded, then offer2 by the browser: offer2 is sent once the recording has played
    expect(a.at('offer2') - a.at('offer1')).toBeGreaterThanOrEqual(3_000);
    expect(a.lines.find((l) => l.key === 'offer2')!.voiced).toBe(false);
  });

  it('a final result with no words ("hmm") is not a miss; with no answer the silence prompt still comes', async () => {
    const c = await pageCall({
      recorded: [],
      listenMs: 6_000,
      acts: [
        { after: 'open2', ms: 4_500, sound: 600, words: 'hmm', wordsAfterMs: 900 },
        { after: 'still', ms: 4_500, words: 'yes' },
        { after: 'offer2', ms: 4_500, words: 'renew' },
        { after: 'renew1', ms: 4_500, words: 'whatsapp' },
      ],
    });
    expect(c.r.result?.outcome).toBe('renewal_agreed');
    expect(c.keys).toEqual(['open1', 'open2', 'still', 'offer1', 'offer2', 'renew1', 'linkDone']);
    // "hmm" reached speech to text, and was not taken as an answer
    expect(c.sttCalls).toHaveLength(4);
    expect(c.r.transcript.filter((t) => t.who === 'cust').map((t) => t.text)).toEqual(['yes', 'renew', 'whatsapp']);
  });

  it('when the time to answer runs out just as the customer stops speaking, their words that follow are the answer', async () => {
    const c = await pageCall({
      recorded: ['open1', 'open2', 'offer1', 'offer2', 'renew1', 'linkDone'],
      listenMs: 4_000,
      // open2 plays 3 s, then Ria waits 4 s: the customer speaks from 6.0 to 7.2 s, the words come 1.5 s after
      acts: [
        { after: 'open2', ms: 6_000, sound: 1_200, words: 'yes', wordsAfterMs: 2_700 },
        { after: 'offer2', ms: 3_500, words: 'renew' },
        { after: 'renew1', ms: 3_500, words: 'whatsapp' },
      ],
    });
    expect(c.r.result?.outcome).toBe('renewal_agreed');
    expect(c.keys).not.toContain('still');
    expect(c.at('offer1') - c.wordsAt[0]).toBeLessThanOrEqual(150);
  });
});
