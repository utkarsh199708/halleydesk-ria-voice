/* One whole call through the real voice runtime, with the real speech provider and no phone.

     SARVAM_API_KEY=... npx tsx tools/voice-loopback-call.ts [--lang en|ta] [--policy <index>] [--no-model]
       [--max-rupees 4] [--keep] [--dry-run] [--warm-cache <dir>] [--no-prepare]

   Ria's side is the product as the server wires it: createNativeVoice over the in-process
   loopback carrier, Sarvam speech to text and voice, createVoice over a FileAudioCache in a
   temporary directory, createNlu (rules, plus the Sarvam chat model unless --no-model) and the
   real script engine with one of the sample policies. The customer's side is a list of spoken
   replies, synthesized by the same voice provider with a different (male) speaker at phone
   quality and played into the loopback after Ria has finished her lines.

   It prints what the run will spend before it spends anything, refuses when that is above
   --max-rupees, then runs the call in real time and prints what was said and heard, the gap
   before each of Ria's replies, the outcome, the call's usage and what was spent.
   Exit code 0 only when the renewal was agreed and every guardrail of a normal call was met.

   Per turn it shows whether the audio of Ria's reply was ready before the customer's answer was
   understood (prepared ahead while the customer spoke) or had to be fetched after it.
   --warm-cache <dir> keeps Ria's audio cache in <dir> between runs (it is created if missing), so a
   second run shows the gaps with the fixed lines already cached; the estimate then counts only what
   is not cached yet. --no-prepare switches preparing ahead off, to compare.

   The key is read from SARVAM_API_KEY only and never printed. --fake (not for normal use) swaps
   the three providers for local fakes so the wiring and the turn loop can be checked without a key.
   --fake-delay-ms [voice[,stt]] makes the fakes take realistic time: Ria's voice 2500 ms per line and
   speech to text 1700 ms per utterance unless given (only with --fake). */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { CallReport, CallRequest, Dialogue, IntentOption, LangCode, SpokenLine, Turn } from '../src/core/kernel.js';
import type { CallFlags, DialogueInput, Policy } from '../src/core/types.js';
import { defaultRules } from '../src/core/types.js';
import { buildDialogueInput } from '../src/core/calls/index.js';
import { getPack } from '../src/core/langs/index.js';
import { samplePolicies } from '../src/core/sample/index.js';
import { createDialogue } from '../src/core/script/index.js';
import { MemoryStore } from '../src/core/testing/memory-store.js';
import { createNativeVoice, realClock, speechClip, LoopbackCarrier, type LoopbackScript } from '../src/voice/index.js';
import type {
  AudioFormat, CallProgress, ChatModel, Heard, HttpIn, HttpOut, LineAudio, MediaStream, PlaceCall, SpeechToText,
  Synthesized, SynthRequest, TelephonyProvider, TextToSpeech, Voice, WebSocketLike,
} from '../src/voice/contracts.js';
import { PHONE_AUDIO } from '../src/voice/contracts.js';
import { durationMs, rmsDb } from '../src/voice/audio/index.js';
import { FileAudioCache } from '../src/voice/cache/index.js';
import { createNlu } from '../src/voice/nlu/index.js';
import {
  chatCost, roughTokens, SarvamChat, SarvamSpeechToText, SarvamVoice, SARVAM_TTS_LANGS, sttCost, ttsCost,
} from '../src/voice/providers/sarvam/index.js';
import { Recorder } from '../src/voice/session/recorder.js';
import { SESSION_DEFAULTS } from '../src/voice/session/types.js';
import type { InProcessCarrier, CarrierInfo } from '../src/voice/telephony/types.js';
import { createVoice } from '../src/voice/voice.js';

/* ---------- the customer ---------- */

interface Reply { intent: string; text: string; english: string }

/** the intents the script engine should choose for each reply, in order */
const INTENTS = ['me', 'go', 'renew', 'wa'] as const;
const ENGLISH = ['Yes, speaking.', 'Yes, go ahead.', 'Yes, I want to renew.', 'WhatsApp is fine.'];

function repliesFor(lang: LangCode): Reply[] {
  if (lang === 'en') return INTENTS.map((intent, i) => ({ intent, text: ENGLISH[i], english: ENGLISH[i] }));
  // the language pack's own customer replies for the same answers (what the simulator plays)
  const pack = getPack(lang);
  return INTENTS.map((intent, i) => ({ intent, text: pack.replies[intent].says, english: ENGLISH[i] }));
}

const CUSTOMER_SPEAKER = 'shubh';
const RIA_MODEL = 'bulbul:v3';
/** about fourteen characters a second of speech (the smoke tool's figure; the lead measured 15 to 16) */
const CHARS_PER_SEC = 14;
/** the detector keeps 300 ms before and 200 ms after the speech; that is billed too */
const UTTERANCE_PAD_SEC = 0.5;
/** the language model, as the brief prices it: about Rs 0.005 a call */
const MODEL_RUPEES_PER_CALL = 0.005;

/* ---------- small helpers ---------- */

const rs = (n: number): string => 'Rs ' + n.toFixed(n < 1 ? 4 : 2);
const sec = (ms: number): string => (ms / 1000).toFixed(2) + ' s';
let secretKey = '';
/** every message printed from an error goes through this, so the key can never reach the screen */
function safe(s: string): string { return secretKey ? s.split(secretKey).join('***') : s; }
function errText(e: unknown): string { return safe(e instanceof Error ? e.name + ': ' + e.message : String(e)); }

/* ---------- fakes behind --fake ---------- */

const wait = (ms: number): Promise<void> => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

/** synthetic speech of about the length the text would take to say, after delayMs */
class FakeVoice implements TextToSpeech {
  readonly name: string;
  constructor(private speaker: string, private delayMs = 0) { this.name = 'fake-voice:' + speaker; }
  supports(lang: LangCode): boolean { return SARVAM_TTS_LANGS.includes(lang); }
  voiceId(lang: LangCode): string { return 'fake|' + this.speaker + '|' + lang; }
  async synthesize(req: SynthRequest): Promise<Synthesized> {
    const chars = [...req.text].length;
    const ms = Math.max(600, Math.round((chars / CHARS_PER_SEC) * 1000));
    await wait(this.delayMs);
    return { audio: speechClip(ms, req.format), format: req.format, chars, ms: this.delayMs };
  }
}

/** hears the scripted replies in order, after delayMs */
class FakeSpeechToText implements SpeechToText {
  readonly name = 'fake-stt';
  private i = 0;
  constructor(private replies: Reply[], private lang: LangCode, private delayMs = 0) {}
  async transcribe(audio: Buffer, format: AudioFormat): Promise<Heard> {
    const r = this.replies[this.i++];
    const s = durationMs(audio.length, format) / 1000;
    await wait(this.delayMs);
    if (!r) return { text: '', english: '', lang: this.lang, audioSec: s, ms: this.delayMs };
    // a non-English utterance goes to the real provider twice (own words and English)
    return { text: r.text, english: r.english, lang: this.lang, audioSec: s * (this.lang === 'en' ? 1 : 2), ms: this.delayMs };
  }
}

/** --fake-delay-ms: nothing, "voice" or "voice,stt" in ms */
function parseFakeDelay(v: string | undefined): { voiceMs: number; sttMs: number } | null {
  if (v === undefined) return null;
  const DEFAULT = { voiceMs: 2500, sttMs: 1700 };
  if (v === '' || v === 'default') return DEFAULT;
  const [a, b] = v.split(',').map((x) => x.trim());
  const voiceMs = a ? Number(a) : DEFAULT.voiceMs;
  const sttMs = b ? Number(b) : DEFAULT.sttMs;
  if (!Number.isFinite(voiceMs) || !Number.isFinite(sttMs) || voiceMs < 0 || sttMs < 0) throw new RangeError('--fake-delay-ms takes milliseconds: 2500 or 2500,1700');
  return { voiceMs, sttMs };
}

/** "--fake-delay-ms" may be given without a value: make it explicit for parseArgs */
function withDefaults(argv: string[]): string[] {
  const out: string[] = [];
  argv.forEach((a, i) => {
    out.push(a);
    if (a === '--fake-delay-ms' && (i + 1 >= argv.length || argv[i + 1].startsWith('--'))) out.push('default');
  });
  return out;
}

/** a model that never decides: if the rules cannot, the reply stays unclear */
class FakeModel implements ChatModel {
  readonly name = 'fake-model';
  async complete(): Promise<{ text: string; ms: number }> { return { text: '{"intent":"unclear"}', ms: 0 }; }
}

/* ---------- measuring wrappers (they change nothing that passes through) ---------- */

class CountingModel implements ChatModel {
  readonly name: string;
  requests = 0;
  tokensIn = 0;
  tokensOut = 0;
  constructor(private inner: ChatModel) { this.name = inner.name; }
  async complete(req: { system: string; user: string; maxTokens: number }): Promise<{ text: string; ms: number }> {
    this.requests++;
    this.tokensIn += roughTokens(req.system + req.user);
    const r = await this.inner.complete(req);
    this.tokensOut += roughTokens(r.text);
    return r;
  }
}

interface StreamWatch {
  /** clock ms of the end of each stretch of the customer's speech that Ria answered, and of her answer */
  gaps: { speechEndAt: number; riaAt: number }[];
  ria: Recorder | null;
  customer: Recorder | null;
}

/** the loopback stream with a tap on both directions: speech ends, Ria's starts, and the audio for --keep */
function watchStream(s: MediaStream, clock: { now(): number }, w: StreamWatch, keep: boolean): MediaStream {
  let lastVoicedEnd = 0;
  let customerSpoke = false;
  if (keep) { w.ria = new Recorder(s.format, clock.now()); w.customer = new Recorder(s.format, clock.now()); }
  return {
    format: s.format,
    onAudio(cb) {
      s.onAudio((frame) => {
        const now = clock.now();
        w.customer?.add(frame, now);
        // the voice-activity detector's own threshold
        if (rmsDb(frame, s.format) > -45) { lastVoicedEnd = now; customerSpoke = true; }
        cb(frame);
      });
    },
    play(audio) {
      const now = clock.now();
      w.ria?.add(audio, now);
      // the first audio Ria sends after the customer spoke is the start of her reply
      if (customerSpoke) {
        w.gaps.push({ speechEndAt: lastVoicedEnd, riaAt: now });
        customerSpoke = false;
      }
      s.play(audio);
    },
    clear() { s.clear(); },
    drained: () => s.drained(),
    onClose(cb) { s.onClose(cb); },
    close() { s.close(); },
  };
}

/** the loopback carrier as the runtime sees it, with the stream tapped */
function tappedLoopback(inner: LoopbackCarrier, wrap: (s: MediaStream) => MediaStream): TelephonyProvider & InProcessCarrier & CarrierInfo {
  return {
    name: inner.name,
    frameMs: inner.frameMs,
    connect(h) { inner.connect({ progress: (id: string, p: CallProgress) => h.progress(id, p), stream: (id: string, s: MediaStream) => h.stream(id, wrap(s)) }); },
    placeCall: (req: PlaceCall) => inner.placeCall(req),
    hangup: (id: string) => inner.hangup(id),
    transfer: (id: string, to: string) => inner.transfer(id, to),
    http: (req: HttpIn): Promise<HttpOut> => inner.http(req),
    attach: (socket: WebSocketLike) => inner.attach(socket),
  };
}

/* ---------- the plan: what the call will say, before anything is spent ---------- */

interface Plan { lines: SpokenLine[]; prepared: SpokenLine[]; reached: boolean; stopReason?: string }

/** what the call session prepares after a turn (its defaults: the top two answers, the second one's
    personal lines only up to SESSION_DEFAULTS.prepareSecondMaxChars) */
function preparedAfter(d: Dialogue, turn: Turn): SpokenLine[] {
  if (turn.end || !d.likely || !d.peek) return [];
  const ids = d.likely().slice(0, SESSION_DEFAULTS.prepareAnswers);
  return ids.flatMap((id, i) => {
    const lines = d.peek!(id);
    if (i === 0) return lines;
    const personal = lines.filter((l) => l.personal).reduce((n, l) => n + [...l.speak].length, 0);
    return personal <= SESSION_DEFAULTS.prepareSecondMaxChars ? lines : lines.filter((l) => !l.personal);
  });
}

/** walk the real script engine with the expected intents, without audio, to know what Ria will say
    and what will be prepared ahead of her answers (paid for even when not said) */
function planCall(input: DialogueInput, replies: Reply[], prepare: boolean): Plan {
  const d: Dialogue = createDialogue(input);
  const lines: SpokenLine[] = [];
  const ahead: SpokenLine[] = [];
  let turn: Turn = d.start();
  lines.push(...turn.say);
  if (prepare) ahead.push(...preparedAfter(d, turn));
  const finish = (p: Omit<Plan, 'prepared'>): Plan => {
    const said = new Set(p.lines.map((l) => l.lang + '|' + l.speak));
    return { ...p, prepared: ahead.filter((l) => !said.has(l.lang + '|' + l.speak)) };
  };
  for (const r of replies) {
    if (turn.end) return finish({ lines, reached: false, stopReason: 'the script ended before the reply "' + r.english + '"' });
    if (!turn.expect.some((o: IntentOption) => o.id === r.intent)) {
      return finish({ lines, reached: false, stopReason: 'the script does not offer "' + r.intent + '" where "' + r.english + '" is said (offers: ' + turn.expect.map((o) => o.id).join(', ') + ')' });
    }
    turn = d.handle(r.intent, { text: r.text });
    lines.push(...turn.say);
    if (prepare) ahead.push(...preparedAfter(d, turn));
  }
  if (!turn.end) return finish({ lines, reached: false, stopReason: 'the script had not ended after the last reply' });
  const outcome = d.result().outcome;
  return outcome === 'renewal_agreed' ? finish({ lines, reached: true }) : finish({ lines, reached: false, stopReason: 'the script would end with ' + outcome });
}

/* ---------- guardrails ---------- */

/** what the script engine sets on every correct, ordinary call */
function guardrailProblems(f: CallFlags | undefined): string[] {
  if (!f) return ['the report has no guardrail flags'];
  const out: string[] = [];
  const need: Array<[keyof CallFlags, string]> = [
    ['dnc', 'do-not-call list checked before dialling'],
    ['window', 'dialled inside calling hours'],
    ['ai', 'said she is an AI assistant in her first sentence'],
    ['rec', 'said the call may be recorded before any personal detail'],
    ['id', 'confirmed identity before policy details'],
    ['nopay', 'no card, OTP or password asked'],
  ];
  for (const [k, words] of need) if (f[k] !== true) out.push('not met: ' + words + ' (' + k + ')');
  if (f.voicemail) out.push('the call was treated as voicemail');
  const breaches = (f as CallFlags & { breaches?: string[] }).breaches ?? [];
  for (const b of breaches) out.push('rule broken: ' + b);
  return out;
}

/* ---------- main ---------- */

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      lang: { type: 'string', default: 'en' },
      policy: { type: 'string', default: '0' },
      'no-model': { type: 'boolean', default: false },
      'max-rupees': { type: 'string', default: '4' },
      keep: { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      fake: { type: 'boolean', default: false },
      'fake-delay-ms': { type: 'string' },
      'warm-cache': { type: 'string' },
      'no-prepare': { type: 'boolean', default: false },
    },
    args: withDefaults(process.argv.slice(2)),
    strict: true,
  });
  const lang = String(values.lang).toLowerCase();
  if (lang !== 'en' && lang !== 'ta') { console.error('--lang must be en or ta: the customer\'s replies exist only for those.'); return 2; }
  const maxRupees = Number(values['max-rupees']);
  if (!Number.isFinite(maxRupees) || maxRupees < 0) { console.error('--max-rupees must be a number of rupees, for example 4.'); return 2; }
  const fake = !!values.fake;
  let delay: { voiceMs: number; sttMs: number } | null;
  try { delay = parseFakeDelay(values['fake-delay-ms']); } catch (e) { console.error((e as Error).message); return 2; }
  if (delay && !fake) { console.error('--fake-delay-ms works only with --fake.'); return 2; }
  const prepare = !values['no-prepare'];
  const warmDir = values['warm-cache'] ? resolve(String(values['warm-cache'])) : null;
  const useModel = !values['no-model'];
  const keep = !!values.keep;
  secretKey = (process.env.SARVAM_API_KEY ?? '').trim();

  const now = new Date();
  const policies = samplePolicies(now);
  const index = Number(values.policy);
  if (!Number.isInteger(index) || index < 0 || index >= policies.length) {
    console.error('--policy must be 0 to ' + (policies.length - 1) + ':');
    policies.forEach((p, i) => console.error('  ' + i + '  ' + p.no + '  ' + p.name + (p.dnc ? '  (do not call)' : '')));
    return 2;
  }
  const policy: Policy = policies[index];
  // do not call means no contact, even on a pretend line
  if (policy.dnc) { console.error(policy.no + ' is on the do-not-call list. Pick another policy.'); return 2; }

  const rules = defaultRules();
  const store = new MemoryStore({ rules, docs: { policy: { [policy.no]: policy } } });
  const callId = 'LOOP-' + now.getTime().toString(36).toUpperCase();
  const input = await buildDialogueInput({ store, rules, now }, policy, { callId, lang });
  if (input.lang !== lang) { console.error('The script cannot start in ' + lang + ' with the default rules (it would use ' + input.lang + ').'); return 2; }
  const replies = repliesFor(lang);

  // the providers (Ria's voice, the customer's voice, speech to text, the model)
  const riaTts: TextToSpeech = fake ? new FakeVoice('ishita', delay?.voiceMs ?? 0) : new SarvamVoice({ apiKey: secretKey });
  const custTts: TextToSpeech = fake ? new FakeVoice(CUSTOMER_SPEAKER) : new SarvamVoice({ apiKey: secretKey, voice: { model: 'bulbul:v3', speaker: CUSTOMER_SPEAKER } });
  const stt: SpeechToText = fake ? new FakeSpeechToText(replies, lang, delay?.sttMs ?? 0) : new SarvamSpeechToText({ apiKey: secretKey });
  const model = useModel ? new CountingModel(fake ? new FakeModel() : new SarvamChat({ apiKey: secretKey })) : null;

  const dir = mkdtempSync(join(tmpdir(), 'voice-loopback-'));
  const cleanup = (): void => { if (!keep) rmSync(dir, { recursive: true, force: true }); };
  try {
    if (warmDir) mkdirSync(warmDir, { recursive: true });
    const cache = new FileAudioCache(warmDir ?? join(dir, 'cache'));
    const facade = createVoice({ tts: riaTts, cache });

    /* ----- estimate ----- */
    const plan = planCall(input, replies, prepare);
    const seen = new Set<string>();
    let riaChars = 0;
    let aheadChars = 0;
    let cachedLines = 0;
    const aheadKeys: string[] = [];
    for (const l of [...plan.lines, ...plan.prepared]) {
      const t = facade.textFor(l);
      // a line said twice in one call is paid for once: the second time comes from the cache
      if (seen.has(t)) continue;
      seen.add(t);
      if (warmDir && (await cache.get(facade.keyFor(l)))) { cachedLines++; continue; }
      if (plan.lines.includes(l)) riaChars += [...t].length;
      else { aheadChars += [...t].length; aheadKeys.push(l.key); }
    }
    const custChars = replies.reduce((s, r) => s + [...r.text].length, 0);
    const riaSec = riaChars / CHARS_PER_SEC;
    const custSec = replies.reduce((s, r) => s + Math.max(0.8, [...r.text].length / CHARS_PER_SEC), 0);
    const sendsTwice = lang !== 'en';
    const sttSec = replies.reduce((s, r) => s + Math.max(0.8, [...r.text].length / CHARS_PER_SEC) + UTTERANCE_PAD_SEC, 0) * (sendsTwice ? 2 : 1);
    const estVoice = ttsCost(riaChars + aheadChars + custChars, RIA_MODEL);
    const estStt = sttCost(sttSec);
    const estModel = useModel ? MODEL_RUPEES_PER_CALL : 0;
    const estTotal = estVoice + estStt + estModel;

    console.log('Loopback call ' + callId + ': ' + policy.no + ' (' + policy.name + '), in ' + getPack(lang).meta.name + (fake ? ', FAKE providers (--fake): nothing is sent anywhere' : ''));
    console.log('Ria will say ' + plan.lines.length + ' lines: ' + plan.lines.map((l) => l.key).join(', '));
    if (!plan.reached) console.log('Warning: walking the script with the expected answers did not reach a renewal: ' + plan.stopReason + '.');
    console.log('\nEstimate, at Sarvam pay-as-you-go list prices (' + (warmDir ? cachedLines + ' line(s) already in the cache at ' + warmDir + ' are not counted' : 'nothing is cached yet: every line is synthesized') + '):');
    console.log('  voice, Ria (' + RIA_MODEL + ', ishita): ' + riaChars + ' characters, about ' + riaSec.toFixed(1) + ' s of speech');
    console.log('  voice, Ria, prepared ahead for answers the customer does not give: ' + (prepare ? aheadChars + ' characters' + (aheadKeys.length ? ' (' + aheadKeys.join(', ') + ')' : '') : 'none (--no-prepare)'));
    console.log('  voice, customer (' + RIA_MODEL + ', ' + CUSTOMER_SPEAKER + '): ' + custChars + ' characters in ' + replies.length + ' replies, about ' + custSec.toFixed(1) + ' s');
    console.log('  voice total: ' + (riaChars + aheadChars + custChars) + ' characters at Rs 3 per 1,000 = ' + rs(estVoice));
    console.log('  speech to text: about ' + sttSec.toFixed(1) + ' s' + (sendsTwice ? ' (each utterance is sent twice: own words and English)' : '') + ' at Rs 0.49 a minute = ' + rs(estStt));
    console.log('  language model: ' + (useModel ? 'asked only when the rules cannot decide, about ' + rs(estModel) : 'not used (--no-model)'));
    console.log('  call length: about ' + (riaSec + custSec + replies.length * 3 + 2).toFixed(0) + ' s in real time');
    console.log('  total about ' + rs(estTotal) + (fake ? ' (not spent: fake providers)' : '') + '; limit Rs ' + maxRupees.toFixed(2));
    if (values['dry-run']) { console.log('\nDry run: nothing sent.'); return plan.reached ? 0 : 1; }
    if (!fake && estTotal > maxRupees) { console.error('\nThe estimate is above --max-rupees ' + maxRupees + '. Nothing was sent.'); return 2; }
    if (!fake && !secretKey) { console.error('\nSet SARVAM_API_KEY in the environment first. Nothing was sent.'); return 2; }
    if (!plan.reached) { console.error('\nNot starting: the call could not reach a renewal with these replies.'); return 1; }

    /* ----- the customer's audio ----- */
    console.log('\nPreparing the customer\'s replies (' + custTts.name + ', speaker ' + CUSTOMER_SPEAKER + ', ' + PHONE_AUDIO.encoding + ' ' + PHONE_AUDIO.sampleRate + ' Hz):');
    const clips: Buffer[] = [];
    let custSpentChars = 0;
    for (const r of replies) {
      const t0 = performance.now();
      const s = await custTts.synthesize({ text: r.text, lang, format: PHONE_AUDIO });
      if (s.format.encoding !== PHONE_AUDIO.encoding || s.format.sampleRate !== PHONE_AUDIO.sampleRate) throw new Error('the customer\'s voice came back in another format');
      custSpentChars += s.chars;
      clips.push(s.audio);
      console.log('  "' + r.text + '": ' + s.chars + ' characters, ' + sec(durationMs(s.audio.length, PHONE_AUDIO)) + ' of audio in ' + Math.round(performance.now() - t0) + ' ms');
    }

    /* ----- the runtime ----- */
    const clock = realClock();
    const watch: StreamWatch = { gaps: [], ria: null, customer: null };
    const script: LoopbackScript = { answerAfterMs: 1_500, steps: clips.map((c) => ({ say: c, afterMs: 300 })) };
    const loop = new LoopbackCarrier({ clock, format: PHONE_AUDIO, script: () => script });
    const carrier = tappedLoopback(loop, (s) => watchStream(s, clock, watch, keep));
    const cachedByKey = new Map<string, boolean>();
    /** when each line's audio was in hand (first time), by wording: to tell whether a reply was ready */
    const readyAt = new Map<string, { at: number; cached: boolean }>();
    const voice: Voice = {
      async lineAudio(line, scope): Promise<LineAudio> {
        const la = await facade.lineAudio(line, scope);
        cachedByKey.set(line.key, la.cached);
        const k = line.lang + '|' + line.text;
        if (!readyAt.has(k)) readyAt.set(k, { at: clock.now(), cached: la.cached });
        return la;
      },
      prewarm: (lines, scope) => facade.prewarm(lines, scope),
      supports: (l) => facade.supports(l),
    };
    const nlu = createNlu(model ? { model } : {});
    const native = createNativeVoice(
      { carrier: 'loopback', publicUrl: '', callerId: 'loopback', maxConcurrentCalls: 1, session: { prepareAhead: prepare } },
      { voice, stt, nlu, createDialogue, clock, carrier },
    );

    let answeredAt = 0;
    let lastHeardIntent: string | null = null;
    /** per understood answer: when it was understood, and the first line of the reply */
    const answers: { intent: string | null; at: number; reply?: { key: string; at: number; prepared: boolean; ready?: { at: number; cached: boolean } } }[] = [];
    native.runtime.onEvent((e) => {
      const d = (e.data ?? {}) as Record<string, unknown>;
      if (e.type === 'answered') { answeredAt = clock.now(); console.log('\n[answered]'); }
      else if (e.type === 'line') {
        const key = String(d.key);
        const from = (d.prepared ? 'prepared ahead, ' : '') + (cachedByKey.get(key) ? 'cache' : 'voice');
        const open = answers.at(-1);
        if (open && !open.reply) open.reply = { key, at: clock.now(), prepared: !!d.prepared, ready: readyAt.get(String(d.lang) + '|' + String(d.text)) };
        console.log('  +' + Number(d.at).toFixed(1).padStart(5) + ' s  Ria   [' + key + ', audio from ' + from + '] ' + String(d.text));
      } else if (e.type === 'heard') {
        lastHeardIntent = (d.intent as string | null) ?? null;
        answers.push({ intent: lastHeardIntent, at: clock.now() });
        const row = '  +' + Number(d.at).toFixed(1).padStart(5) + ' s  Cust  heard "' + String(d.text) + '"'
          + (d.english && d.english !== d.text ? ' | English "' + String(d.english) + '"' : '')
          + ' | language ' + String(d.lang ?? 'not reported')
          + ' | intent ' + (lastHeardIntent ?? 'unclear') + ' (' + String(d.source ?? 'nothing classified') + ', ' + Number(d.confidence).toFixed(2) + ')';
        console.log(row);
      } else if (e.type === 'state') {
        const st = String(d.state);
        if (st === 'language' || st === 'transfer' || st === 'voicemail') console.log('  [' + st + (d.lang ? ' ' + String(d.lang) : '') + ']');
      } else if (e.type === 'ringing') console.log('[ringing]');
    });
    const done = new Promise<CallReport>((resolve) => native.runtime.onFinished(async (r) => { resolve(r); }));

    const req: CallRequest = { callId, policyNo: policy.no, to: '+910000000000', input };
    console.log('\nCalling (loopback: nobody is dialled), in real time:');
    const t0 = clock.now();
    await native.runtime.start(req);
    const report = await done;
    await native.close();
    const wall = (clock.now() - t0) / 1000;

    /* ----- what happened ----- */
    console.log('\nWhat the customer said and what was understood:');
    replies.forEach((r, i) => console.log('  ' + (i + 1) + '. said "' + r.text + '"' + (r.text !== r.english ? ' (' + r.english + ')' : '') + ', expected intent ' + r.intent));
    const custItems = report.transcript.filter((t) => t.t === 'line' && t.who === 'cust');
    const intentsChosen = custItems.map((t) => (t as { intent?: string }).intent ?? 'unclear');
    console.log('  intents in the transcript: ' + (intentsChosen.join(', ') || 'none'));

    console.log('\nGap between the end of the customer\'s speech and the start of Ria\'s reply' + (prepare ? '' : ' (preparing ahead off)') + ':');
    watch.gaps.forEach((g, i) => {
      const a = answers[i];
      let detail = '';
      if (a) {
        detail = ' | understood ' + sec(a.at - g.speechEndAt) + ' after the speech ended (' + (a.intent ?? 'unclear') + ')';
        const r = a.reply;
        if (r?.ready) {
          const lead = a.at - r.ready.at;
          detail += lead >= 0
            ? ' | reply audio (' + r.key + ') READY ' + sec(lead) + ' before it was understood' + (r.prepared ? ', prepared ahead' : '') + (r.ready.cached ? ', from the cache' : ', synthesized')
            : ' | reply audio (' + r.key + ') not ready, fetched after it was understood: ' + (r.ready.cached ? 'read from the cache in ' : 'synthesized in ') + sec(-lead);
        } else if (r) detail += ' | reply audio (' + r.key + ') timing not recorded';
      }
      console.log('  turn ' + (i + 1) + ': ' + sec(g.riaAt - g.speechEndAt) + detail);
    });
    if (!watch.gaps.length) console.log('  none measured');
    else {
      const all = watch.gaps.map((g) => (g.riaAt - g.speechEndAt) / 1000);
      console.log('  average ' + (all.reduce((x, y) => x + y, 0) / all.length).toFixed(2) + ' s, longest ' + Math.max(...all).toFixed(2) + ' s');
    }

    console.log('\nOutcome: ' + (report.result?.outcome ?? 'none') + ', status ' + report.status + (report.failure ? ', failure: ' + safe(report.failure) : ''));
    console.log('Call: ' + report.durationSec + ' s connected (answered ' + (answeredAt ? sec(answeredAt - t0) : 'never') + ' after dialling), ' + wall.toFixed(1) + ' s of real time in all');
    console.log('Languages used: ' + report.langsUsed.join(', '));
    console.log('Guardrail flags: ' + JSON.stringify(report.flags ?? null));
    console.log('CallReport usage: ' + JSON.stringify(report.usage));

    const st = facade.stats();
    const modelReq = model?.requests ?? 0;
    const spentVoice = ttsCost(report.usage.ttsChars + custSpentChars, RIA_MODEL);
    const spentStt = sttCost(report.usage.sttSec);
    const spentModel = model ? chatCost(model.tokensIn, model.tokensOut) : 0;
    console.log('\nMeasured' + (fake ? ' (fake providers: nothing was actually spent)' : '') + ':');
    console.log('  voice, Ria: ' + report.usage.ttsChars + ' characters synthesized, said or prepared ahead (voice facade counted ' + st.synthesizedChars + '), ' + report.usage.ttsCachedChars + ' said from the cache');
    console.log('  voice, customer: ' + custSpentChars + ' characters');
    console.log('  voice total ' + rs(spentVoice) + '; speech to text ' + report.usage.sttSec + ' s ' + rs(spentStt)
      + '; model ' + (model ? modelReq + ' request(s), about ' + model.tokensIn + ' tokens in and ' + model.tokensOut + ' out, ' + rs(spentModel) : 'not used'));
    console.log('  total ' + rs(spentVoice + spentStt + spentModel) + ' (estimate was ' + rs(estTotal) + ')');
    if (report.usage.llmCalls !== modelReq) console.log('  note: the report counts ' + report.usage.llmCalls + ' model call(s), the model was asked ' + modelReq + ' time(s)');

    if (keep && watch.ria && watch.customer) {
      writeFileSync(join(dir, 'ria.wav'), watch.ria.wav());
      writeFileSync(join(dir, 'customer.wav'), watch.customer.wav());
      writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 2));
      console.log('\nKept ' + dir + ': ria.wav (what Ria sent), customer.wav (what the customer sent), report.json' + (warmDir ? '' : ', cache/'));
    }

    const problems: string[] = [];
    if (report.status !== 'completed') problems.push('status is ' + report.status);
    if (report.failure) problems.push('the call failed: ' + safe(report.failure));
    if (report.result?.outcome !== 'renewal_agreed') problems.push('outcome is ' + (report.result?.outcome ?? 'none') + ', not renewal_agreed');
    problems.push(...guardrailProblems(report.flags));
    if (problems.length) {
      console.log('\nFAIL');
      for (const p of problems) console.log('  ' + p);
      return 1;
    }
    console.log('\nPASS: renewal agreed, every guardrail met.');
    return 0;
  } finally {
    cleanup();
  }
}

main().then((code) => { process.exitCode = code; }, (e) => { console.error('Stopped: ' + errText(e)); process.exitCode = 1; });
