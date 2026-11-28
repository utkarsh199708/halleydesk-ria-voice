/* Small stand-ins for the providers and the script engine, for tests of the voice runtime and
   of anything built on it. They follow the interfaces in kernel.ts and contracts.ts and nothing
   more: the real script engine is src/core/script, the real providers are src/voice/providers. */
import type { Dialogue, IntentData, IntentOption, LangCode, SpokenLine, Turn } from '../../core/kernel.js';
import type { CallFlags, CallResult, TranscriptItem } from '../../core/types.js';
import type { AudioFormat, Heard, LineAudio, Nlu, NluInput, NluResult, SpeechToText, Voice } from '../contracts.js';
import { PHONE_AUDIO } from '../contracts.js';
import { durationMs, fromSamples } from '../audio/index.js';

/* ---------- a tiny renewal conversation ---------- */

const OPT = (id: string, label: string, examples: string[] = [id]): IntentOption => ({ id, label, hint: label, examples });
const OPENING = [OPT('me', 'Yes, speaking', ['yes', 'speaking']), OPT('human', 'Wants a person', ['person']), OPT('stop', 'Do not call', ['stop'])];
const OFFER = [OPT('renew', 'Renew', ['renew']), OPT('later', 'Call later', ['later']), OPT('human', 'Wants a person', ['person']), OPT('stop', 'Not interested', ['stop'])];
const CHANNEL = [OPT('wa', 'WhatsApp', ['whatsapp']), OPT('sms', 'SMS', ['sms'])];

export interface FakeDialogueOptions {
  lang?: LangCode;
  /** languages with a pack */
  langs?: LangCode[];
  policyNo?: string;
  listenMs?: number;
}

/**
 * Follows the kernel Dialogue contract with a fixed five-step script: opening (not
 * interruptible), identity, offer, channel, close. Unclear twice hands over; silence twice ends.
 */
export class FakeDialogue implements Dialogue {
  private langNow: LangCode;
  private items: TranscriptItem[] = [];
  private stage: 'opening' | 'offer' | 'channel' | 'ended' = 'opening';
  private unclearCount = 0;
  private silenceCount = 0;
  private resultValue: CallResult | null = null;
  private langsUsed: LangCode[];
  private idOk = false;
  private flagsValue: CallFlags = { dnc: true, window: true, ai: false, rec: false, id: false, nopay: true };
  readonly calls: string[] = [];

  constructor(private o: FakeDialogueOptions = {}) {
    this.langNow = o.lang ?? 'en';
    this.langsUsed = [this.langNow];
  }

  get lang(): LangCode { return this.langNow; }

  private line(key: string, text: string, personal = false): SpokenLine {
    const t = this.langNow === 'en' ? text : '[' + this.langNow + '] ' + text;
    const l: SpokenLine = { key, lang: this.langNow, text: t, speak: t, personal };
    this.items.push({ t: 'line', who: 'agent', text: t, key, lang: this.langNow });
    return l;
  }

  private turn(say: SpokenLine[], expect: IntentOption[], bargeIn = true): Turn {
    return { say, expect, listenMs: this.o.listenMs ?? 6_000, bargeIn };
  }

  private end(say: SpokenLine[], outcome: string, hangup: 'ria' | 'customer' | 'transfer' = 'ria'): Turn {
    this.stage = 'ended';
    this.resultValue = this.makeResult(outcome);
    return { say, expect: [], listenMs: 0, bargeIn: false, end: { outcome: outcome as CallResult['outcome'], hangup } };
  }

  private makeResult(outcome: string): CallResult {
    return { outcome, stage: this.stage, lang: this.langNow, langsUsed: [...this.langsUsed], identityConfirmed: this.idOk } as unknown as CallResult;
  }

  start(): Turn {
    this.calls.push('start');
    this.flagsValue.ai = true;
    this.flagsValue.rec = true;
    return this.turn([
      this.line('open1', 'Hello, this is Ria, an AI assistant calling for the broker.'),
      this.line('open2', 'This call may be recorded. Am I speaking with the policy holder?'),
    ], OPENING, false);
  }

  handle(intentId: string, data?: IntentData): Turn {
    this.calls.push('handle:' + intentId);
    this.unclearCount = 0;
    this.silenceCount = 0;
    this.items.push({ t: 'line', who: 'cust', text: data?.text ?? intentId, intent: intentId, lang: this.langNow });
    if (intentId === 'human') return this.end([this.line('human1', 'Sure. I will connect you to the team now. Please hold.')], 'transferred_to_human', 'transfer');
    if (intentId === 'stop') return this.end([this.line('notInt', 'Understood. Thank you for your time. Goodbye.')], 'not_interested');
    if (this.stage === 'opening' && intentId === 'me') {
      this.idOk = true;
      this.flagsValue.id = true;
      this.stage = 'offer';
      return this.turn([
        this.line('offer1', 'Your policy for the car ending 2291 ends on 30 November.', true),
        this.line('offer2', 'The renewal premium is ₹16,600. Shall I send the payment link?', true),
      ], OFFER);
    }
    if (this.stage === 'offer' && intentId === 'renew') {
      this.stage = 'channel';
      return this.turn([this.line('renew1', 'Great. WhatsApp or SMS?')], CHANNEL);
    }
    if (this.stage === 'offer' && intentId === 'later') return this.end([this.line('laterClose', 'Thank you. Talk to you then.')], 'callback_requested');
    if (this.stage === 'channel') return this.end([this.line('linkDone', 'Sent. Thank you, and have a good day.')], 'renewal_agreed');
    return this.unclear(intentId);
  }

  unclear(heard?: string): Turn {
    this.calls.push('unclear');
    if (heard) this.items.push({ t: 'line', who: 'cust', text: heard, lang: this.langNow });
    if (++this.unclearCount >= 2) return this.end([this.line('handUnclear', 'Sorry, I will ask our team to call you. Goodbye.')], 'human_followup_needed');
    return this.turn([this.line('repeat', 'Sorry, I did not catch that. Could you say it again?')], this.expectNow());
  }

  silence(): Turn {
    this.calls.push('silence');
    if (++this.silenceCount >= 2) return this.end([this.line('noReply', 'I will try again later. Goodbye.')], 'person_unavailable');
    return this.turn([this.line('still', 'Are you still there?')], this.expectNow());
  }

  voicemail(): Turn {
    this.calls.push('voicemail');
    this.flagsValue.voicemail = true;
    return this.end([this.line('voicemail', 'Hello, this is Ria, an AI assistant, calling about a vehicle insurance renewal. Please call us back.')], 'no_answer_voicemail');
  }

  hangup(): void {
    this.calls.push('hangup');
    if (this.stage !== 'ended') {
      this.resultValue = this.makeResult(this.idOk ? 'callback_requested' : 'call_failed');
      this.stage = 'ended';
    }
  }

  setLang(lang: LangCode): boolean {
    this.calls.push('setLang:' + lang);
    if (!(this.o.langs ?? ['en', 'ta', 'hi']).includes(lang)) return false;
    this.langNow = lang;
    if (!this.langsUsed.includes(lang)) this.langsUsed.push(lang);
    return true;
  }

  transcript(): TranscriptItem[] { return this.items.map((x) => ({ ...x })); }
  flags(): CallFlags { return { ...this.flagsValue }; }
  result(): CallResult {
    if (!this.resultValue) throw new Error('the call has not ended');
    return this.resultValue;
  }

  private expectNow(): IntentOption[] {
    return this.stage === 'opening' ? OPENING : this.stage === 'offer' ? OFFER : this.stage === 'channel' ? CHANNEL : [];
  }
}

/* ---------- providers ---------- */

/** a voice whose audio for a line lasts `msPerChar` per character of text, in phone audio */
export class FakeVoice implements Voice {
  readonly requests: { key: string; scope: string; cached: boolean }[] = [];
  readonly prewarmed: string[] = [];
  private cache = new Set<string>();
  /** make the nth lineAudio call (1-based) fail */
  failOn: number | null = null;
  private n = 0;

  constructor(private msPerChar = 40, private format: AudioFormat = PHONE_AUDIO) {}

  async lineAudio(line: SpokenLine, scope: string): Promise<LineAudio> {
    this.n++;
    if (this.failOn !== null && this.n >= this.failOn) throw new Error('voice provider unavailable');
    const k = scope + '|' + line.key + '|' + line.text;
    const cached = this.cache.has(k);
    this.cache.add(k);
    this.requests.push({ key: line.key, scope, cached });
    const ms = Math.max(200, line.text.length * this.msPerChar);
    return { audio: toneClip(ms, this.format), format: this.format, cached, chars: line.text.length };
  }

  prewarm(lines: SpokenLine[], scope: string): void { for (const l of lines) this.prewarmed.push(scope + '|' + l.key); }
  supports(): boolean { return true; }
}

function toneClip(ms: number, format: AudioFormat): Buffer {
  const n = Math.floor((ms / 1000) * format.sampleRate);
  const s = new Float64Array(n);
  for (let i = 0; i < n; i++) s[i] = 0.2 * 32767 * Math.sin(2 * Math.PI * 220 * (i / format.sampleRate));
  return fromSamples(s, format.encoding);
}

export interface ScriptedHeard { text: string; english?: string; lang?: LangCode }

/** speech to text that returns the next scripted result for each utterance it is sent */
export class FakeSpeechToText implements SpeechToText {
  readonly name = 'fake-stt';
  readonly received: { bytes: number; ms: number; langHint?: LangCode }[] = [];
  failOn: number | null = null;

  constructor(private results: ScriptedHeard[] = []) {}

  push(...r: ScriptedHeard[]): void { this.results.push(...r); }

  async transcribe(audio: Buffer, format: AudioFormat, opts: { langHint?: LangCode }): Promise<Heard> {
    const ms = durationMs(audio.length, format);
    this.received.push({ bytes: audio.length, ms, langHint: opts.langHint });
    if (this.failOn !== null && this.received.length >= this.failOn) throw new Error('speech to text unavailable');
    const r = this.results.shift() ?? { text: '' };
    return { text: r.text, english: r.english ?? r.text, lang: r.lang, audioSec: ms / 1000, ms: 5 };
  }
}

/** understanding by exact words: an option matches when the English text is its id or one of its examples */
export class FakeNlu implements Nlu {
  readonly inputs: NluInput[] = [];
  /** words answered by "the model" instead of the rules */
  modelWords = new Set<string>(['maybe-yes']);

  async classify(input: NluInput): Promise<NluResult> {
    this.inputs.push(input);
    const words = input.heard.english.trim().toLowerCase();
    const lang = /^switch to (\w+)$/.exec(words)?.[1];
    if (lang) return { intent: null, confidence: 0, data: { lang }, source: 'rules', ms: 1 };
    if (this.modelWords.has(words)) {
      const first = input.options[0];
      return { intent: first?.id ?? null, confidence: 0.8, source: 'model', ms: 3 };
    }
    const hit = input.options.find((o) => o.id === words || o.examples.some((e) => e.toLowerCase() === words));
    return hit ? { intent: hit.id, confidence: 0.95, source: 'rules', ms: 1 } : { intent: null, confidence: 0, source: 'rules', ms: 1 };
  }
}
