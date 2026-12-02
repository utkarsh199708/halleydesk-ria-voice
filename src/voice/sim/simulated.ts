/* A voice runtime with no audio and no carrier: it runs the script engine against a simulated
   customer and produces the same CallReport as a real call, with plausible timings and zero
   usage. Used by the product's demo mode, by tests of the whole system, and by the Live call
   screen's "play the customer yourself" mode. Nobody is dialled. */
import { isSideIntent } from '../../core/script/intents.js';
import { CommandError, type CallReport, type CallRequest, type CreateDialogue, type Dialogue, type IntentData, type IntentOption, type LangCode, type SpokenLine, type Turn, type VoiceRuntime } from '../../core/kernel.js';
import type { TranscriptItem } from '../../core/types.js';
import { istIso } from '../../core/time.js';
import { realClock, type Clock } from '../runtime/clock.js';
import { errorText, silentLog, type VoiceLog } from '../runtime/log.js';
import type { VoiceEvent } from '../runtime/native.js';
import { ManualCall } from './manual.js';

/** one reply of a scripted customer */
export type SimReply =
  | string                                    // an intent id
  | { intent: string; data?: IntentData; text?: string }
  | 'silence' | 'unclear' | 'hangup'
  | { unclear: string }
  | { lang: LangCode };                       // the customer switches language

export type SimCustomer =
  | { kind: 'scripted'; answer?: 'answer' | 'no_answer' | 'busy' | 'failed' | 'voicemail'; replies: SimReply[] }
  | { kind: 'random'; seed: number; weights?: Partial<RandomWeights> }
  | { kind: 'manual' };

export interface RandomWeights {
  noAnswer: number; busy: number; failed: number; voicemail: number;
  /** per turn */
  hangup: number; silence: number; unclear: number;
  /** relative weight of an intent id; ids not listed weigh 1 */
  intents: Record<string, number>;
}

export const RANDOM_DEFAULTS: RandomWeights = {
  noAnswer: 0.22, busy: 0.05, failed: 0.02, voicemail: 0.08,
  hangup: 0.02, silence: 0.04, unclear: 0.06,
  intents: { human: 0.3, stop: 0.2, dnc: 0.2, robot: 0.3, card: 0.1, wrongnum: 0.2 },
};

export interface SimulatedOptions {
  createDialogue: CreateDialogue;
  /** which simulated customer takes this call */
  customerFor(req: CallRequest): SimCustomer;
  clock?: Clock;
  /** 'instant' runs the whole call at once with simulated timings; 'realtime' plays it out on the clock */
  pace?: 'instant' | 'realtime';
  /** seconds a line takes to say, when known (the length of its recording); otherwise the estimate speakSec() */
  lineSeconds?: (line: SpokenLine) => number | undefined;
  maxConcurrentCalls?: number;
  log?: VoiceLog;
}

/** a small seeded generator (mulberry32), so a demo filled twice comes out the same */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** seconds Ria takes to say a line: about 14 characters a second, as in the voice's normal pace */
export function speakSec(text: string): number { return Math.round((0.3 + text.length / 14) * 10) / 10; }

export class SimulatedVoiceRuntime implements VoiceRuntime {
  readonly name = 'simulated';
  private finishedCbs: ((r: CallReport) => Promise<void>)[] = [];
  private eventCbs: ((e: VoiceEvent) => void)[] = [];
  private running = new Map<string, { stop: () => void }>();
  private manualCalls = new Map<string, ManualCall>();
  private clock: Clock;
  private log: VoiceLog;

  constructor(private o: SimulatedOptions) {
    this.clock = o.clock ?? realClock();
    this.log = o.log ?? silentLog;
  }

  onFinished(cb: (r: CallReport) => Promise<void>): void { this.finishedCbs.push(cb); }
  onEvent(cb: (e: VoiceEvent) => void): void { this.eventCbs.push(cb); }
  active(): number { return this.running.size + this.manualCalls.size; }

  /** the driver of a call whose customer is played by a person */
  manual(callId: string): ManualCall | undefined { return this.manualCalls.get(callId); }

  async start(req: CallRequest): Promise<void> {
    if (this.running.has(req.callId) || this.manualCalls.has(req.callId)) throw new CommandError('conflict', 'This call is already in progress.');
    const max = this.o.maxConcurrentCalls ?? Infinity;
    if (this.active() >= max) throw new CommandError('blocked', this.active() + ' calls are in progress, which is the limit. The call will be tried again when one ends.');
    const customer = this.o.customerFor(req);
    const { callId, policyNo } = req;
    const input = { ...req.input, callId };
    if (customer.kind === 'manual') {
      const dialogue = this.o.createDialogue(input);
      const now = (): Date => new Date(this.clock.now());
      const m = new ManualCall({
        callId, policyNo, dialogue, now,
        onEvent: (type, data) => this.emit(callId, type, data),
        onEnd: (r) => { this.manualCalls.delete(callId); void this.report(r); },
      });
      this.manualCalls.set(callId, m);
      this.emit(callId, 'ringing', {});
      m.start();
      return;
    }
    let stopped = false;
    this.running.set(callId, { stop: () => { stopped = true; } });
    const run = new SimRun(req, customer, this.o.createDialogue, this.clock, this.o.pace ?? 'instant', () => stopped, (t, d) => this.emit(callId, t, d), this.o.lineSeconds);
    const done = run.play().catch((e) => {
      this.log.error({ callId, policyNo, err: errorText(e) }, 'simulated call failed');
      return run.failed(errorText(e));
    }).then(async (r) => {
      this.running.delete(callId);
      await this.report(r);
    });
    if ((this.o.pace ?? 'instant') === 'instant') await done;
  }

  async stop(callId: string): Promise<void> {
    this.running.get(callId)?.stop();
    const m = this.manualCalls.get(callId);
    if (m && !m.ended) m.stop();
  }

  private async report(r: CallReport): Promise<void> {
    for (const cb of this.finishedCbs) {
      try { await cb(r); } catch (e) { this.log.error({ callId: r.callId, err: errorText(e) }, 'call report could not be saved'); }
    }
  }

  private emit(callId: string, type: VoiceEvent['type'], data: unknown): void {
    for (const cb of this.eventCbs) {
      try { cb({ callId, type, data }); } catch { /* a listener's failure does not stop the call */ }
    }
  }
}

/** one simulated call from dial to report */
class SimRun {
  private t0: number;
  /** simulated seconds since dialling */
  private sec = 0;
  private rnd: () => number;
  private answeredSec: number | null = null;
  private times: number[] = [];
  private unplayed = new Set<number>();
  private langs = new Set<LangCode>();
  private d: Dialogue | null = null;
  private replies: SimReply[];
  private weights: RandomWeights;

  constructor(private req: CallRequest, private c: Exclude<SimCustomer, { kind: 'manual' }>, private create: CreateDialogue, private clock: Clock,
    private pace: 'instant' | 'realtime', private stopped: () => boolean, private emit: (t: VoiceEvent['type'], d: unknown) => void,
    private lineSeconds?: (line: SpokenLine) => number | undefined) {
    this.t0 = clock.now();
    this.rnd = seededRandom(c.kind === 'random' ? (c.seed ^ hash(req.callId)) : hash(req.callId));
    this.replies = c.kind === 'scripted' ? [...c.replies] : [];
    this.weights = { ...RANDOM_DEFAULTS, ...(c.kind === 'random' ? c.weights : {}), intents: { ...RANDOM_DEFAULTS.intents, ...(c.kind === 'random' ? c.weights?.intents : {}) } };
  }

  private async wait(sec: number): Promise<void> {
    this.sec += sec;
    if (this.pace === 'realtime') await new Promise<void>((r) => this.clock.setTimeout(r, sec * 1000));
  }

  private between(a: number, b: number): number { return Math.round((a + (b - a) * this.rnd()) * 10) / 10; }

  private answerKind(): 'answer' | 'no_answer' | 'busy' | 'failed' | 'voicemail' {
    if (this.c.kind === 'scripted') {
      const first = this.replies[0];
      if (first === 'no_answer' || first === 'busy' || first === 'failed' || first === 'voicemail') { this.replies.shift(); return first; }
      return this.c.answer ?? 'answer';
    }
    const w = this.weights;
    const x = this.rnd();
    if (x < w.noAnswer) return 'no_answer';
    if (x < w.noAnswer + w.busy) return 'busy';
    if (x < w.noAnswer + w.busy + w.failed) return 'failed';
    if (x < w.noAnswer + w.busy + w.failed + w.voicemail) return 'voicemail';
    return 'answer';
  }

  async play(): Promise<CallReport> {
    this.emit('ringing', {});
    const kind = this.answerKind();
    if (kind === 'busy') { await this.wait(this.between(2, 5)); return this.unconnected('busy'); }
    if (kind === 'failed') { await this.wait(this.between(0.5, 2)); return this.unconnected('failed', 'The simulated network could not reach the number.'); }
    if (kind === 'no_answer') { await this.wait(30); return this.unconnected('no_answer'); }
    await this.wait(this.between(3, 12));
    if (this.stopped()) return this.unconnected('failed', 'Stopped from the Live call screen before the call was answered.');
    this.answeredSec = this.sec;
    this.emit('answered', { machine: kind === 'voicemail' });
    const d = this.create({ ...this.req.input, callId: this.req.callId });
    this.d = d;
    this.langs.add(d.lang);
    let turn = this.step(() => d.start());
    let status: CallReport['status'] = 'completed';
    let failure: string | undefined;
    if (kind === 'voicemail') {
      // the machine is noticed before Ria's opening is heard: only the voicemail message is said
      for (let i = 0; i < d.transcript().length; i++) this.unplayed.add(i);
      status = 'voicemail';
      this.emit('state', { state: 'voicemail' });
      turn = this.step(() => d.voicemail());
    }
    for (let n = 0; ; n++) {
      await this.say(turn);
      if (turn.end) break;
      if (this.stopped()) { d.hangup(); failure = 'Stopped from the Live call screen.'; break; }
      if (n >= 40) { d.hangup(); failure = 'The simulated call went past 40 turns and was ended.'; break; }
      const reply = this.nextReply(turn);
      if (reply === 'hangup') { await this.wait(this.between(0.5, 2)); d.hangup(); break; }
      if (reply === 'silence') { await this.wait(turn.listenMs / 1000); turn = this.step(() => d.silence()); continue; }
      await this.wait(this.between(0.8, 2.5));
      if (typeof reply === 'object' && 'lang' in reply) {
        // the reason lets the script engine bridge the switch with its short line (an engine without it ignores it)
        if ((d as Dialogue & { setLang(lang: LangCode, why?: 'spoke' | 'asked'): boolean }).setLang(reply.lang, 'spoke')) {
          this.langs.add(reply.lang); this.emit('state', { state: 'language', lang: reply.lang, why: 'spoke' });
        }
        continue;
      }
      if (reply === 'unclear' || (typeof reply === 'object' && 'unclear' in reply)) {
        const text = typeof reply === 'object' ? reply.unclear : 'Sorry, what?';
        this.emit('heard', { text, english: text, intent: null, label: null, confidence: 0, source: 'simulated', at: this.callSec() });
        turn = this.step(() => d.unclear(text));
        continue;
      }
      const r = typeof reply === 'string' ? { intent: reply } : reply;
      const option = turn.expect.find((x) => x.id === r.intent);
      if (!option) {
        // a scripted reply the script does not expect here is heard as unclear, as on a real call
        this.emit('heard', { text: r.text ?? r.intent, english: r.text ?? r.intent, intent: null, label: null, confidence: 0, source: 'simulated', at: this.callSec() });
        turn = this.step(() => d.unclear(r.text ?? r.intent));
        continue;
      }
      const text = r.text ?? option.examples[0] ?? option.label;
      this.emit('heard', { text, english: text, intent: option.id, label: option.label, confidence: 1, source: 'simulated', at: this.callSec() });
      turn = this.step(() => d.handle(option.id, { ...this.valueFor(option), ...r.data, text }));
    }
    return this.connected(status, failure);
  }

  private nextReply(turn: Turn): SimReply {
    if (this.c.kind === 'scripted') return this.replies.shift() ?? 'hangup';
    const w = this.weights;
    const x = this.rnd();
    if (x < w.hangup) return 'hangup';
    if (x < w.hangup + w.silence) return 'silence';
    if (x < w.hangup + w.silence + w.unclear) return 'unclear';
    return this.pick(turn.expect) ?? 'hangup';
  }

  private pick(options: IntentOption[]): string | null {
    if (!options.length) return null;
    /* questions and soft objections are on offer at nearly every point: a random customer asks one now and then */
    const ws = options.map((o) => this.weights.intents[o.id] ?? (isSideIntent(o.id) ? 0.05 : 1));
    let x = this.rnd() * ws.reduce((a, b) => a + b, 0);
    for (let i = 0; i < options.length; i++) { x -= ws[i]; if (x <= 0) return options[i].id; }
    return options[options.length - 1].id;
  }

  /** a value for an intent that carries one, so the script engine gets what a real customer would give */
  private valueFor(o: IntentOption): IntentData {
    if (o.takes === 'callback_slot') return { slotIndex: 0 };
    if (o.takes === 'quote_choice') return { quoteIndex: 0 };
    return {};
  }

  private async say(turn: Turn): Promise<void> {
    for (const l of turn.say) {
      this.emit('line', { key: l.key, lang: l.lang, text: l.text, personal: l.personal, at: this.callSec() });
      await this.wait(this.lineSeconds?.(l) ?? speakSec(l.text));
    }
  }

  private step(fn: () => Turn): Turn {
    const d = this.d!;
    const before = d.transcript().length;
    const turn = fn();
    const n = d.transcript().length;
    for (let i = before; i < n; i++) this.times[i] = this.callSec();
    return turn;
  }

  private callSec(): number { return Math.round((this.sec - (this.answeredSec ?? this.sec)) * 10) / 10; }

  private iso(sec: number): string { return istIso(this.t0 + sec * 1000); }

  private zero() { return { telephonySec: 0, sttSec: 0, ttsChars: 0, ttsCachedChars: 0, llmCalls: 0 }; }

  private unconnected(status: CallReport['status'], failure?: string): CallReport {
    this.emit('ended', { status, outcome: null, durationSec: 0 });
    return {
      callId: this.req.callId, policyNo: this.req.policyNo, status, startedAt: this.iso(0), endedAt: this.iso(this.sec),
      durationSec: 0, langsUsed: [], transcript: [], usage: this.zero(), ...(failure ? { failure } : {}),
    };
  }

  private connected(status: CallReport['status'], failure?: string): CallReport {
    const d = this.d!;
    const result = d.result();
    for (const l of result.langsUsed ?? []) this.langs.add(l);
    const transcript: TranscriptItem[] = d.transcript().flatMap((it, i) => (this.unplayed.has(i) ? [] : [this.times[i] === undefined ? it : { ...it, at: this.times[i] }]));
    const durationSec = Math.round(this.sec - (this.answeredSec ?? 0));
    this.emit('ended', { status, outcome: result.outcome, durationSec });
    return {
      callId: this.req.callId, policyNo: this.req.policyNo, status,
      startedAt: this.iso(0), answeredAt: this.iso(this.answeredSec ?? 0), endedAt: this.iso(this.sec), durationSec,
      langsUsed: [...this.langs], result, transcript, flags: d.flags(), usage: this.zero(), ...(failure ? { failure } : {}),
    };
  }

  failed(why: string): CallReport {
    try { this.d?.hangup(); } catch { /* the engine already failed */ }
    let result;
    try { result = this.d?.result(); } catch { result = undefined; }
    const r: CallReport = {
      callId: this.req.callId, policyNo: this.req.policyNo, status: 'failed', startedAt: this.iso(0), endedAt: this.iso(this.sec),
      durationSec: Math.round(this.sec - (this.answeredSec ?? this.sec)), langsUsed: [...this.langs], transcript: [], usage: this.zero(),
      failure: 'The simulated call failed: ' + why,
    };
    if (this.answeredSec !== null) r.answeredAt = this.iso(this.answeredSec);
    if (result) r.result = result;
    return r;
  }
}
