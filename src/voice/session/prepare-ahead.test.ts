/* Preparing the next lines while the customer speaks, with the real script engine, the real voice
   facade and cache, and a voice and speech to text that take realistic time on a virtual clock. */
import { describe, expect, it } from 'vitest';
import type { CallReport, SpokenLine } from '../../core/kernel.js';
import { createDialogue } from '../../core/script/index.js';
import { samplePolicies } from '../../core/sample/index.js';
import { buildSlots, istMoment } from '../../core/time.js';
import { defaultRules, type DialogueInput } from '../../core/types.js';
import type { AudioFormat, Heard, LineAudio, SpeechToText, Synthesized, SynthRequest, TextToSpeech, Voice } from '../contracts.js';
import { MemoryAudioCache } from '../cache/index.js';
import { durationMs, silence } from '../audio/index.js';
import type { Clock } from '../runtime/clock.js';
import type { VoiceEvent } from '../runtime/native.js';
import { loopbackRig } from '../sim/harness.js';
import type { ScriptedHeard } from '../sim/fakes.js';
import type { LoopbackStep } from '../telephony/loopback.js';
import { createVoice, type VoiceFacade } from '../voice.js';
import type { SessionTuning } from './types.js';

const now = istMoment('2026-11-23', 11 * 60);
const rules = defaultRules();
const policy = samplePolicies(now).find((p) => p.no === 'HD-MOT-2026-00101')!;
const input = (lang = 'en'): DialogueInput => ({
  policy, rules, lang, now, attempt: 1, reason: 'first', slots: buildSlots(now, rules),
  handoverTo: 'Kowsalya Ravi', langs: ['en', 'ta'], checks: { dnc: true, window: true },
});
const VOICE_MS = 2500;
const STT_MS = 1700;

/** a voice that takes VOICE_MS per line, with audio of about 15 characters a second */
class SlowTts implements TextToSpeech {
  readonly name = 'slow-tts';
  clock: Clock | null = null;
  supports(): boolean { return true; }
  voiceId(lang: string): string { return 'slow|' + lang; }
  synthesize(req: SynthRequest): Promise<Synthesized> {
    const chars = [...req.text].length;
    return new Promise((resolve) => this.clock!.setTimeout(() => resolve({ audio: silence(Math.max(600, chars * 66), req.format), format: req.format, chars, ms: VOICE_MS }), VOICE_MS));
  }
}

/** speech to text that takes STT_MS and returns the scripted words */
class SlowStt implements SpeechToText {
  readonly name = 'slow-stt';
  clock: Clock | null = null;
  constructor(private results: ScriptedHeard[]) {}
  transcribe(audio: Buffer, format: AudioFormat): Promise<Heard> {
    const r = this.results.shift() ?? { text: '' };
    const audioSec = durationMs(audio.length, format) / 1000;
    return new Promise((resolve) => this.clock!.setTimeout(() => resolve({ text: r.text, english: r.english ?? r.text, lang: r.lang, audioSec, ms: STT_MS }), STT_MS));
  }
}

interface Asked { line: SpokenLine; scope: string; at: number; cached?: boolean }

/** the facade with a record of every request the session made */
function watched(f: VoiceFacade, clock: () => Clock): { voice: Voice; asked: Asked[] } {
  const asked: Asked[] = [];
  const voice: Voice = {
    async lineAudio(line, scope): Promise<LineAudio> {
      const a: Asked = { line, scope, at: clock().now() };
      asked.push(a);
      const la = await f.lineAudio(line, scope);
      a.cached = la.cached;
      return la;
    },
    prewarm: (lines, scope) => f.prewarm(lines, scope),
    supports: (l) => f.supports(l),
  };
  return { voice, asked };
}

interface RunOpts { heard: string[]; steps?: LoopbackStep[]; tuning?: Partial<SessionTuning>; answerAfterMs?: number; answer?: 'answer' | 'no_answer'; cache?: MemoryAudioCache }

function rigFor(o: RunOpts) {
  const tts = new SlowTts();
  const stt = new SlowStt(o.heard.map((text) => ({ text })));
  const cache = o.cache ?? new MemoryAudioCache();
  const facade = createVoice({ tts, cache });
  let clockRef: Clock | null = null;
  const { voice, asked } = watched(facade, () => clockRef!);
  const steps = o.steps ?? o.heard.map((): LoopbackStep => ({ say: 800 }));
  const rig = loopbackRig({
    script: { steps, answer: o.answer ?? 'answer', answerAfterMs: o.answerAfterMs ?? 2000 },
    createDialogue: () => createDialogue(input()),
    runtime: { voice, stt, ...(o.tuning ? { session: o.tuning } : {}) },
  });
  clockRef = rig.clock;
  tts.clock = rig.clock;
  stt.clock = rig.clock;
  const timed: (VoiceEvent & { t: number })[] = [];
  rig.runtime.onEvent((e) => timed.push({ ...e, t: rig.clock.now() }));
  return { rig, facade, asked, timed, cache };
}

/** for each understood answer: the intent, ms from understanding to Ria's reply, and whether its audio was prepared */
function replies(timed: (VoiceEvent & { t: number })[]): { intent: string | null; ms: number; prepared: boolean }[] {
  const out: { intent: string | null; ms: number; prepared: boolean }[] = [];
  timed.forEach((e, i) => {
    if (e.type !== 'heard') return;
    const next = timed.slice(i + 1).find((x) => x.type === 'line');
    if (!next) return;
    out.push({ intent: (e.data as { intent: string | null }).intent, ms: next.t - e.t, prepared: !!(next.data as { prepared?: boolean }).prepared });
  });
  return out;
}

async function run(o: RunOpts, callId = 'CALL-1') {
  const r = rigFor(o);
  const report = await r.rig.call(callId, policy.no);
  return { ...r, report };
}

const charsOf = (facade: VoiceFacade, lines: SpokenLine[]): number => lines.reduce((n, l) => n + [...facade.textFor(l)].length, 0);
function spokenLines(report: CallReport, asked: Asked[]): SpokenLine[] {
  return report.transcript.filter((t) => t.t === 'line' && t.who === 'agent').map((t) => asked.find((a) => a.line.key === t.key && a.line.text === t.text)!.line);
}

const HAPPY = ['me', 'go', 'renew', 'wa'];
const WRONG = ['me', 'go', 'elsewhere', 'skip', 'expskip'];

describe('preparing the next lines while the customer speaks', () => {
  it('starts the reply as soon as the answer is understood when the guess was right', async () => {
    const on = await run({ heard: HAPPY });
    const off = await run({ heard: HAPPY, tuning: { prepareAhead: false } });
    expect(on.report.result?.outcome).toBe('renewal_agreed');
    expect(off.report.result?.outcome).toBe('renewal_agreed');
    const a = replies(on.timed);
    const b = replies(off.timed);
    expect(a.map((x) => x.intent)).toEqual(HAPPY);
    for (const x of a) { expect(x.prepared).toBe(true); expect(x.ms).toBeLessThan(100); }
    // without it every reply waits for the voice
    for (const x of b) { expect(x.prepared).toBe(false); expect(x.ms).toBeGreaterThanOrEqual(VOICE_MS); }
    // the same conversation either way
    expect(on.rig.linesSaid()).toEqual(off.rig.linesSaid());
  });

  it('costs no extra time when the guess was wrong', async () => {
    const on = await run({ heard: WRONG });
    const off = await run({ heard: WRONG, tuning: { prepareAhead: false } });
    expect(on.report.result?.outcome).toBe('already_renewed_elsewhere');
    const a = replies(on.timed);
    const b = replies(off.timed);
    const elsewhere = (xs: typeof a) => xs.find((x) => x.intent === 'elsewhere')!;
    expect(elsewhere(a).prepared).toBe(false);
    expect(elsewhere(a).ms).toBeGreaterThanOrEqual(VOICE_MS);
    expect(Math.abs(elsewhere(a).ms - elsewhere(b).ms)).toBeLessThanOrEqual(20);
    // the answers that were guessed still gain
    expect(a.find((x) => x.intent === 'go')!.ms).toBeLessThan(100);
  });

  it('counts every character sent to the voice, said or not, and never a prepared line as free', async () => {
    const right = await run({ heard: HAPPY });
    const st = right.facade.stats();
    expect(right.report.usage.ttsChars).toBe(st.synthesizedChars);
    // a fresh cache: every line said was paid for on this call, prepared ahead or not
    expect(right.report.usage.ttsCachedChars).toBe(0);
    const saidRight = charsOf(right.facade, spokenLines(right.report, right.asked));
    expect(right.report.usage.ttsChars).toBeGreaterThan(saidRight); // the second guesses that were not said

    const wrong = await run({ heard: WRONG });
    expect(wrong.report.usage.ttsChars).toBe(wrong.facade.stats().synthesizedChars);
    expect(wrong.report.usage.ttsCachedChars).toBe(0);
    const saidLines = spokenLines(wrong.report, wrong.asked);
    const said = charsOf(wrong.facade, saidLines);
    const unsaid = wrong.asked.filter((a) => a.cached === false && !saidLines.some((l) => l.key === a.line.key && l.text === a.line.text));
    expect(unsaid.map((a) => a.line.key)).toEqual(expect.arrayContaining(['renew1', 'renew2']));
    expect(wrong.report.usage.ttsChars).toBe(said + charsOf(wrong.facade, unsaid.map((a) => a.line)));
  });

  it('serves a second call to the same customer from the cache and counts it as cached', async () => {
    const first = await run({ heard: HAPPY });
    const second = await run({ heard: HAPPY, cache: first.cache }, 'CALL-2');
    expect(second.report.usage.ttsChars).toBe(0);
    expect(second.report.usage.ttsCachedChars).toBe(charsOf(second.facade, spokenLines(second.report, second.asked)));
  });

  it('counts audio still being prepared when the customer hangs up', async () => {
    const r = await run({ heard: ['me', 'go'], steps: [{ say: 800 }, { say: 800 }, { hangup: true, duringLine: true, afterMs: 300 }] });
    expect(r.rig.carrier.stats.get('CALL-1')?.hungUpBy).toBe('customer');
    // renew1 and renew2 were asked for while offer1 played and arrived after the hang-up
    const late = r.asked.filter((a) => a.line.key === 'renew1' || a.line.key === 'renew2');
    expect(late).toHaveLength(2);
    // let anything still on its way arrive: all of it is paid for
    await r.rig.clock.advance(20_000);
    expect(late.every((a) => a.cached === false)).toBe(true);
    expect(r.report.usage.ttsChars).toBe(r.facade.stats().synthesizedChars);
    expect(r.report.usage.ttsChars).toBe(charsOf(r.facade, r.asked.filter((a) => a.cached === false).map((a) => a.line)));
  });

  it('prepares nothing before the call is answered, and nothing at all for a call that is not answered', async () => {
    const r = await run({ heard: HAPPY, answerAfterMs: 6000 });
    const answered = r.timed.find((e) => e.type === 'answered')!.t;
    expect(r.asked.length).toBeGreaterThan(0);
    for (const a of r.asked) expect(a.at).toBeGreaterThanOrEqual(answered);
    const none = rigFor({ heard: HAPPY, answer: 'no_answer' });
    const rep = await none.rig.call('CALL-NA', policy.no);
    expect(rep.status).toBe('no_answer');
    expect(none.asked).toHaveLength(0);
  });

  it('keeps personal lines in the policy\'s own cache scope', async () => {
    const r = await run({ heard: HAPPY });
    const goHeard = r.timed.find((e) => e.type === 'heard' && (e.data as { intent: string }).intent === 'go')!.t;
    const offer1 = r.asked.find((a) => a.line.key === 'offer1')!;
    expect(offer1.at).toBeLessThan(goHeard); // prepared ahead
    for (const a of r.asked) expect(a.scope).toBe(a.line.personal ? 'policy:' + policy.no : 'shared');
    expect(r.asked.filter((a) => a.line.personal).length).toBeGreaterThan(0);
  });

  it('limits what is prepared: the top answers only, and a costly second answer only by its fixed lines', async () => {
    const r = await run({ heard: HAPPY });
    const keys = r.asked.map((a) => a.line.key);
    // the second answer at the offer (a price concern) has two personal quotes, over the limit
    expect(keys).toContain('price1');
    expect(keys).not.toContain('quote');
    // the third and later answers (call later, renewed elsewhere) are not prepared
    expect(keys).not.toContain('else1');
    const one = await run({ heard: HAPPY, tuning: { prepareAnswers: 1 } });
    expect(one.asked.map((a) => a.line.key)).not.toContain('price1');
    const wide = await run({ heard: HAPPY, tuning: { prepareSecondMaxChars: 10_000 } });
    expect(wide.asked.map((a) => a.line.key)).toContain('quote');
  });

  it('can be switched off: then only lines that are said are asked for', async () => {
    const r = await run({ heard: WRONG, tuning: { prepareAhead: false } });
    expect(new Set(r.asked.map((a) => a.line.key))).toEqual(new Set(r.rig.linesSaid()));
    expect(r.report.usage.ttsChars).toBe(charsOf(r.facade, spokenLines(r.report, r.asked)));
  });

  it('asks again when a prepared line failed, so the call goes on', async () => {
    const tts = new SlowTts();
    let fails = 1;
    const inner = tts.synthesize.bind(tts);
    tts.synthesize = (req) => (req.text.startsWith('Great') || /renew/i.test(req.text)) && fails-- > 0 ? Promise.reject(new Error('busy')) : inner(req);
    const facade = createVoice({ tts, cache: new MemoryAudioCache() });
    const stt = new SlowStt(HAPPY.map((text) => ({ text })));
    const rig = loopbackRig({ script: { steps: HAPPY.map(() => ({ say: 800 })) }, createDialogue: () => createDialogue(input()), runtime: { voice: facade, stt } });
    tts.clock = rig.clock; stt.clock = rig.clock;
    const rep = await rig.call('CALL-F', policy.no);
    expect(fails).toBeLessThan(1);
    expect(rep.result?.outcome).toBe('renewal_agreed');
    expect(rep.failure).toBeUndefined();
  });
});
