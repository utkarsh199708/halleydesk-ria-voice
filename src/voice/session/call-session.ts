/* One live call: Ria's lines out, the customer's words in, the script engine deciding every
   line. The session is the turn taking around the engine:

     play the turn's lines -> listen -> speech to text (only the utterance) -> understanding
     -> dialogue.handle / unclear / silence -> next turn ... until a turn ends the call.

   Preparing ahead: once a turn's own audio is in hand, the audio of the lines Ria would say after the
   most likely answers (Dialogue.likely and Dialogue.peek) is requested too, so while the customer
   speaks and speech to text runs it is synthesized or read from the cache. When the answer is one of
   them, the reply starts as soon as it is understood. Every character sent to the voice counts in
   usage.ttsChars whether or not the line is ever said; a prepared line that is said is not counted
   again, and counts as cached only when its audio came from the cache.

   Prompted agents (Dialogue.respond): after speech to text there is no understanding step; the dialogue gets
   the words and decides what Ria says with its language model and tools. A reply that does not come within
   respondTimeoutMs, or fails, is answered with the dialogue's own fixed "say it again" line (unclear()) and
   the call goes on. While the model runs a tool the dialogue may have a line said at once (the filler):
   it calls the function given to its setInterim(), and the session plays that line while it waits.

   An utterance with no words (speech to text found none, or only "hmm" and the like) is not an answer: most often it
   is noise, or Ria's own voice heard by a laptop's microphone from its speakers. Ria goes on listening, and the time
   she waits for an answer runs on as if nothing had been said; it never counts as not understood.

   A far end that speaks some lines itself (FarEndVoice: a browser call with offline speech, a line the voice pack has
   no recording of): the silence the session plays for the line is only an estimate of how long the browser takes to
   say it. The line ends when the browser says it is done (earlier or later than the estimate, within farEndMaxMs),
   and the session listens only after it. A page that never says when it speaks keeps the estimate.
   The customer interrupts such a line through the page (barge-in): it stops Ria's voice when the customer speaks over
   her and says so ('stopped', FarEndLine). That line is cut (the transcript says so), the lines handed over after it
   and the rest of the turn are not said, and the customer's words that come with the stop are the answer at once. A
   turn that is said in full (the opening with the AI and recording disclosure, a closing, an agent with interruptions
   off) goes on instead: the rest of its lines are handed over again, and a cut opening line is said again once.
   The lines of a turn the far end speaks are handed to it all at once (one 'line' event
   each, at the same moment), so it says them back to back; the session waits for the end of the last. A recorded line
   between them keeps its place: the lines before it are handed over and waited for, it plays, then the rest.

   Words drive the turn (a far end that sends the customer's words, read by the browser's speech to text): a final
   result from the customer's browser is their answer the moment it arrives, with no wait for the end of the sound on
   the microphone or for words after it. The session's own voice activity detection then only lets the customer speak
   over a recorded line and keeps Ria waiting while someone is talking when the time to answer is up; the utterances it
   cuts are not answers. Words that arrive while Ria speaks a recorded line stop her (the customer spoke over her);
   during a line the far end speaks (and the page did not stop her), or while Ria thinks, they wait and are the
   answer once she listens.

   Speaking over a recorded line (LiveKit agents' interruption rules): sound stops Ria only after minBargeInMs of speech
   (500 ms; the agent's bargeInMs when it is longer), a recognised word from the customer's browser at once. A line of a
   turn said in full (the opening disclosure) is never stopped. When sound alone stopped her and no words come within
   falseInterruptionMs (2 s), or what came had no words, the stop was false (a cough, a door): she says the cut line again
   and the rest of the turn, once per line, instead of going silent. A line the browser speaks and the page stopped
   (it stops her only for real words) is never resumed.

   Whatever goes wrong, run() resolves with a report that says what happened; it never throws. */
import type { CallReport, CallUsage, Dialogue, IntentData, LangCode, SpokenLine, Turn } from '../../core/kernel.js';
import type { CallFlags, CallResult, TranscriptItem } from '../../core/types.js';
import { istIso } from '../../core/time.js';
import type { AudioFormat, Heard, LineAudio, NluResult } from '../contracts.js';
import { convertAudio, durationMs, rmsDb, sameFormat, VAD_DEFAULTS } from '../audio/index.js';
import type { Clock, TimerId } from '../runtime/clock.js';
import { errorText, silentLog, type VoiceLog } from '../runtime/log.js';
import { CallEnded, Ender, type EndReason } from './ender.js';
import { Listener, type Utterance } from './listener.js';
import { Player, type PlayResult } from './player.js';
import { noWords } from './no-words.js';
import { Recorder } from './recorder.js';
import { SESSION_DEFAULTS, type CallSessionOptions, type FarEndVoice, type SessionTuning } from './types.js';
import { BROWSER_STT_NAME } from '../offline/stt.js';
import { LISTEN_MS } from '../../core/script/dialogue.js';
import { clearSwitch, detectSpokenLang, HINDI_FAMILY, sameSpokenLanguage, type LangExpectation } from '../nlu/detect-lang.js';

/** answers after the customer asked for a language during which Ria stays in it whatever language the words are in */
const REQUEST_HOLD_ANSWERS = 2;
/** after that, clear answers in a row in another language before she leaves the language the customer asked for */
const REQUEST_LEAVE_AFTER = 2;

/** the offline voice says whether it had a recording of the line (LineAudio & { voiced }); other voices say nothing */
function voicedOf(la: LineAudio): { voiced?: boolean } {
  const v = (la as LineAudio & { voiced?: unknown }).voiced;
  return typeof v === 'boolean' ? { voiced: v } : {};
}

/** the far end of the stream when it speaks some lines itself (see the top of the file) */
function farEndOf(stream: unknown): FarEndVoice | null {
  const f = (stream as { farEnd?: Partial<FarEndVoice> } | null)?.farEnd;
  return f && typeof f.lastLine === 'function' && typeof f.onChange === 'function' ? f as FarEndVoice : null;
}

/** a provider or the script engine failed; the call cannot go on */
class SessionFailure extends Error {
  constructor(public part: string, detail: string) {
    super(part.charAt(0).toUpperCase() + part.slice(1) + ' failed: ' + detail);
    this.name = 'SessionFailure';
  }
}
/** the session's own backstops (turn count, unclear turns) */
class LimitReached extends Error {
  constructor(message: string) { super(message); this.name = 'LimitReached'; }
}

interface Fetched { line: SpokenLine; promise: Promise<LineAudio>; prepared: boolean }
interface Prepared { line: SpokenLine; promise: Promise<LineAudio>; settled: LineAudio | null; used: boolean }

/** a recorded line stopped by sound alone, to be said again if no words come (see the top of the file) */
interface FalseStop { fetched: Fetched[]; from: number; resumed: Set<number>; deadline: number }

type Waiter = { resolve: (u: Utterance | null) => void; deadline: TimerId | null; expired: boolean };

/** what a prompted dialogue offers besides the kernel's Dialogue (see src/voice/prompted) */
interface PromptedExtras {
  setInterim?: (say: ((line: SpokenLine) => void) | null) => void;
  usage?: () => { llmCalls: number };
}

export class CallSession {
  private t: SessionTuning;
  private clock: Clock;
  private log: VoiceLog;
  private ender = new Ender();
  private player: Player;
  private listener: Listener;
  private recorder: Recorder | null;
  private d: Dialogue;

  private usage: Omit<CallUsage, 'telephonySec'> = { sttSec: 0, ttsChars: 0, ttsCachedChars: 0, llmCalls: 0 };
  private langs = new Set<LangCode>();
  private stateNow = '';
  private dialogueEnded = false;
  private hungUp = false;
  private transferred = false;
  private failure: string | null = null;
  private technical = false;
  private voicemail = false;
  private machinePending = false;
  private understood = false;
  private muted = false;
  private quietWaiter: (() => void) | null = null;
  private farEnd: FarEndVoice | null;
  /** unvoiced lines after which a far end that never reported its voice was waited for in vain */
  private farEndSilentLines = 0;
  /** the customer's words from their browser are their turn (see the top of the file) */
  private wordsDrive = false;
  private wordsOff: (() => void) | null = null;
  /** when the voice activity detector last heard speech end, and when that speech began (words-driven turns) */
  private soundEndedAt = -Infinity;
  private soundStartedAt = -Infinity;

  /* turn taking */
  private bargeInNow = false;
  private interrupted = false;
  /** what stopped the recorded line being played: sound (the voice activity detector) or the customer's words */
  private stopCause: 'sound' | 'words' | null = null;
  /** the speech that stops a recorded line (bargeInMs, at least minBargeInMs) */
  private bargeMs: number;
  /** when the customer's side was last loud (only tracked while Ria may be stopped), and a stop by sound waiting for
      the sound to go on: the detector holds "speaking" through its end pause, so a 300 ms cough still counts as
      speaking 500 ms after it began; the stop needs sound that is still going on */
  private lastLoudAt = -Infinity;
  private bargePending = false;
  /** the last recorded line was stopped by sound alone: said again when no words come (see the top of the file) */
  private falseStop: FalseStop | null = null;
  /** the turn to play next goes on from its cut line (a false interruption) */
  private resumeFrom: FalseStop | null = null;
  private queue: Utterance[] = [];
  private waiter: Waiter | null = null;
  private otherLang: { lang: LangCode; count: number } | null = null;
  /** the Hindi-family language (Hindi or Hinglish) the call last spoke, to go back to it from English */
  private hindiUsed: LangCode | null = null;
  /** the language the customer asked for, and the answers with words since (see spokenSwitch) */
  private requested: { lang: LangCode; answers: number } | null = null;
  private unclearRun = 0;
  private turns = 0;
  /** the lines of the turn being answered, in English, for understanding */
  private turnEnglish = '';
  private limitTimer: TimerId | null = null;
  private closing: { lang: LangCode; line: SpokenLine; audio: Promise<Buffer | null> } | null = null;

  /* transcript timing: index in dialogue.transcript() -> seconds since answer */
  private times = new Map<number, number>();
  private unplayed = new Set<number>();
  private cutShort = new Map<number, 'customer' | 'machine' | 'again' | 'resumed'>();
  private seen = 0;
  private lastHeardSec = 0;

  /* audio requested ahead of need, by line (scope, language and wording) */
  private prepared = new Map<string, Prepared>();
  private preparing = new Set<Promise<unknown>>();

  constructor(private o: CallSessionOptions) {
    this.t = { ...SESSION_DEFAULTS, ...o.tuning };
    this.bargeMs = Math.max(this.t.bargeInMs, this.t.minBargeInMs);
    this.clock = o.clock;
    this.log = o.log ?? silentLog;
    this.d = o.dialogue;
    this.recorder = o.record ? new Recorder(o.stream.format, o.answeredAt) : null;
    this.player = new Player({
      stream: o.stream, clock: o.clock, frameMs: o.frameMs, leadMs: this.t.leadMs, drainGraceMs: this.t.drainGraceMs,
      onFrame: (f, at) => this.recorder?.add(f, at),
    });
    this.listener = new Listener(o.stream.format, o.clock, { ...this.t, bargeInMs: this.bargeMs }, {
      onSpeech: () => this.onSpeech(),
      onUtterance: (u) => this.onUtterance(u),
      onMachine: (why) => this.onMachine(why),
      onBlip: () => this.onBlip(),
    }, o.frameMs);
    this.langs.add(this.d.lang);
    if (HINDI_FAMILY.has(this.d.lang)) this.hindiUsed = this.d.lang;
    if (o.machineAtAnswer) this.machinePending = true;
    this.farEnd = farEndOf(o.stream);
    // a far end that speaks lines itself is a person's browser: never an answering machine (Ria's own voice from its
    // speakers would otherwise sound like a long greeting)
    if (this.farEnd) this.listener.disarmMachineChecks();
    if (this.farEnd?.onWords && o.stt.name === BROWSER_STT_NAME) {
      this.wordsDrive = true;
      this.wordsOff = this.farEnd.onWords((w) => this.onWords(w.source));
    }
    const extras = this.d as Dialogue & PromptedExtras;
    if (typeof this.d.respond === 'function' && typeof extras.setInterim === 'function') extras.setInterim((line) => this.sayInterim(line));
  }

  /* ---------- what the runtime calls ---------- */

  /** the carrier's machine detection answered after the call connected */
  machineDetected(): void { this.onMachine('carrier'); }

  /** the carrier reports that the call ended (the customer hung up) */
  remoteHangup(): void { this.ender.end({ kind: 'customer_hangup' }); }

  /** an operator pressed stop, or the server is shutting down */
  stop(kind: 'operator' | 'shutdown'): void { this.ender.end({ kind }); }

  async run(): Promise<CallReport> {
    const { stream } = this.o;
    stream.onAudio((f) => this.onFrame(f));
    stream.onClose(() => this.ender.end({ kind: 'stream_closed' }));
    this.ender.onEnd(() => { this.player.interrupt(); this.wake(null); });
    this.limitTimer = this.clock.setTimeout(() => this.ender.end({ kind: 'time_limit' }), this.t.maxCallMs);
    this.emit('state', { state: 'answered' });
    try {
      let turn = this.step(() => this.d.start());
      this.prefetchClosing();
      for (;;) {
        if (this.machinePending && !turn.end) { await this.untilGreetingEnds(); turn = this.toVoicemail(); }
        const resume = this.resumeFrom;
        this.resumeFrom = null;
        await this.playTurn(turn, resume);
        if (turn.end) { await this.finish(turn); break; }
        if (this.machinePending) continue;
        turn = await this.listenAndUnderstand(turn);
        if (++this.turns >= this.t.maxTurns) throw new LimitReached('The call went past ' + this.t.maxTurns + ' turns and was ended.');
        if (this.unclearRun >= this.t.maxUnclearTurns && !turn.end) {
          throw new LimitReached('The customer was not understood ' + this.unclearRun + ' times in a row and the call was ended.');
        }
      }
    } catch (e) {
      await this.endEarly(e);
    }
    await this.settlePreparing();
    return this.report();
  }

  /* ---------- playing ---------- */

  /** `resume`: the turn was played before and a false interruption cut it; it goes on from the cut line, which is said
      again (its audio is the one fetched then) */
  private async playTurn(turn: Turn, resume: FalseStop | null = null): Promise<void> {
    // closing lines are always said in full
    this.bargeInNow = this.t.allowBargeIn && turn.bargeIn && !turn.end;
    this.interrupted = false;
    this.stopCause = null;
    this.falseStop = null;
    const fetched = resume ? resume.fetched : turn.say.map((line) => this.fetch(line));
    if (!resume) this.prepareNext(turn, fetched.map((f) => f.promise));
    const slots = this.lastSlots;
    const audioOf = (i: number): Promise<LineAudio> => this.ender.race(this.within(fetched[i].promise, this.t.voiceTimeoutMs, 'voice'));
    /** lines of this turn already said again after the customer spoke over them */
    const again = new Set<number>();
    /** recorded lines of this turn already said again after a false interruption */
    const resumed = resume ? resume.resumed : new Set<number>();
    if (resume) {
      const cut = slots[resume.from];
      if (cut !== undefined) this.cutShort.set(cut, 'resumed');
      for (let j = resume.from; j < slots.length; j++) { const s = slots[j]; if (s !== undefined) this.unplayed.delete(s); }
    }
    for (let i = resume ? resume.from : 0; i < fetched.length;) {
      if (this.interrupted || (this.machinePending && !this.voicemail)) {
        this.markUnplayed(slots, i);
        break;
      }
      const first = await audioOf(i);
      /* lines the far end speaks: this one and those right after it go together (see the top of the file); the
         next line's audio is in hand by now on an offline voice, so asking for it here costs nothing */
      const run: { i: number; la: LineAudio }[] = [{ i, la: first }];
      if (this.farEnd && voicedOf(first).voiced === false) {
        for (let j = i + 1; j < fetched.length; j++) {
          const la = await audioOf(j);
          if (voicedOf(la).voiced !== false) break;
          run.push({ i: j, la });
        }
      }
      const spokenThere = this.farEnd && voicedOf(first).voiced === false ? this.farEnd : null;
      // the far end's voice cannot be stopped from here: such a line is not interrupted
      this.bargeInNow = !spokenThere && this.t.allowBargeIn && turn.bargeIn && !turn.end;
      this.setState('speaking');
      const at = this.sinceAnswer();
      const parts: Buffer[] = [];
      let offsetMs = 0;
      for (const { i: k, la } of run) {
        // the line said again after a false interruption was counted when it first played
        const replay = resume !== null && k === resume.from;
        if (la.cached && !replay) this.usage.ttsCachedChars += la.chars;
        const audio = this.toStream(la.audio, la.format);
        parts.push(audio);
        // a line queued at the far end is timed from when its estimated turn comes
        const lineAt = at + offsetMs / 1000;
        offsetMs += durationMs(audio.length, this.o.stream.format);
        const slot = slots[k];
        if (slot !== undefined && !(replay && this.times.has(slot))) this.times.set(slot, lineAt);
        const { line } = fetched[k];
        this.emit('line', { key: line.key, lang: line.lang, text: line.text, speak: line.speak, personal: line.personal, at: lineAt, prepared: fetched[k].prepared, ...voicedOf(la) });
      }
      const audio = parts.length === 1 ? parts[0] : Buffer.concat(parts);
      const r = await this.ender.race(spokenThere ? this.playSpokenThere(audio, spokenThere) : this.player.play(audio, this.o.stream.format));
      const next = run[run.length - 1].i + 1;
      if (r.kind === 'interrupted' && spokenThere) {
        const goOn = this.stoppedThere(turn, spokenThere, run.map((x) => x.i), slots, again);
        if (goOn === null) { this.markUnplayed(slots, next); break; }
        i = goOn;
        continue;
      }
      if (r.kind === 'interrupted') {
        const slot = slots[i];
        if (slot !== undefined) this.cutShort.set(slot, this.machinePending ? 'machine' : 'customer');
        // lines handed to the far end with the one cut short were not said either
        for (const { i: k } of run.slice(1)) { const s = slots[k]; if (s !== undefined) this.unplayed.add(s); }
        this.markUnplayed(slots, next);
        // stopped by sound alone: said again if no words come (see the top of the file), once per line
        if (!spokenThere && !this.machinePending && this.stopCause === 'sound' && this.t.falseInterruptionMs > 0 && !resumed.has(i) && !this.ender.reason) {
          this.falseStop = { fetched, from: i, resumed: new Set([...resumed, i]), deadline: this.clock.now() + this.t.falseInterruptionMs };
        }
        break;
      }
      i = next;
    }
    this.bargeInNow = false;
  }

  /** The far end stopped Ria's voice because the customer spoke over her (see the top of the file). `run` holds the
      turn's indexes of the lines handed over together. Returns null when the turn stops here (barge-in), or the index
      of the line to go on from in a turn said in full. */
  private stoppedThere(turn: Turn, far: FarEndVoice, run: number[], slots: (number | undefined)[], again: Set<number>): number | null {
    const states = far.recent?.(run.length) ?? [];
    let c = states.findIndex((st) => st === 'cut');
    if (c < 0) c = Math.max(0, states.findIndex((st) => st !== 'done'));
    const k = run[c];
    const slot = slots[k];
    const full = turn.end || !turn.bargeIn || !this.t.allowBargeIn;
    this.log.info({ callId: this.o.callId, line: c + 1, of: run.length, fullTurn: !!full }, 'the customer spoke over a line the browser was saying');
    if (!full) {
      if (slot !== undefined) this.cutShort.set(slot, 'customer');
      for (const x of run.slice(c + 1)) { const s = slots[x]; if (s !== undefined) this.unplayed.add(s); }
      this.interrupted = true;
      return null;
    }
    /* a turn said in full: the lines after the cut one are handed over again (the far end dropped them); a cut line of
       the opening carries the AI and recording disclosure, so it is said again, once */
    if (!turn.end && !again.has(k)) {
      again.add(k);
      if (slot !== undefined) this.cutShort.set(slot, 'again');
      return k;
    }
    if (slot !== undefined && this.cutShort.get(slot) !== 'again') this.cutShort.set(slot, 'customer');
    return k + 1;
  }

  /** A line the far end speaks itself (see the top of the file): the silence plays as the estimate, and the far end's
      'done' ends the line, before the silence is over or after it. After the estimate, a line the far end has not
      started is waited for farEndStartMs (only for the first such line when the far end never reports), a line it is
      speaking for farEndMaxMs. */
  private playSpokenThere(audio: Buffer, far: FarEndVoice): Promise<PlayResult> {
    const t0 = this.clock.now();
    return new Promise<PlayResult>((resolve) => {
      let overAt: number | null = null;
      let settled = false;
      let timer: TimerId | null = null;
      let off: () => void = () => undefined;
      const finish = (r: PlayResult): void => {
        if (settled) return;
        settled = true;
        off();
        if (timer !== null) this.clock.clearTimeout(timer);
        resolve(r);
      };
      const check = (): void => {
        if (settled) return;
        const st = far.lastLine();
        // the customer spoke over Ria and the far end stopped her: the silence stops too
        if (st === 'stopped') {
          if (overAt === null) { this.player.interrupt(); return; }
          finish({ kind: 'interrupted', playedMs: this.clock.now() - t0 });
          return;
        }
        if (st === 'done') {
          // the player's own end comes back here
          if (overAt === null) { this.player.finish(); return; }
          finish({ kind: 'done', playedMs: this.clock.now() - t0 });
          return;
        }
        if (overAt === null) return;
        if (st === 'none') { finish({ kind: 'done', playedMs: this.clock.now() - t0 }); return; }
        const limit = st === 'speaking' ? this.t.farEndMaxMs
          : far.reports || this.farEndSilentLines === 0 ? this.t.farEndStartMs : 0;
        const waited = this.clock.now() - overAt;
        if (waited >= limit) {
          if (st === 'queued' && !far.reports) this.farEndSilentLines++;
          if (limit > 0) this.log.info({ callId: this.o.callId, state: st, waitedMs: waited }, 'the browser did not say it had finished the line in time; going on');
          finish({ kind: 'done', playedMs: this.clock.now() - t0 });
          return;
        }
        if (timer !== null) this.clock.clearTimeout(timer);
        timer = this.clock.setTimeout(() => { timer = null; check(); }, limit - waited);
      };
      off = far.onChange(check);
      this.player.play(audio, this.o.stream.format).then((r) => {
        if (r.kind === 'interrupted') { finish(r); return; }
        overAt = this.clock.now();
        check();
      });
    });
  }

  private markUnplayed(slots: (number | undefined)[], from: number): void {
    for (let j = from; j < slots.length; j++) {
      const s = slots[j];
      if (s !== undefined) this.unplayed.add(s);
    }
  }

  /** personal lines stay in this policy's own cache scope; fixed lines are shared */
  private scopeOf(line: SpokenLine): string { return line.personal ? 'policy:' + this.o.policyNo : 'shared'; }

  private keyOf(line: SpokenLine, scope: string): string { return scope + '\n' + line.lang + '\n' + line.speak; }

  /** start getting a line's audio now (or take what was prepared); the promise is awaited when the line is due */
  private fetch(line: SpokenLine): Fetched {
    const scope = this.scopeOf(line);
    const ready = this.prepared.get(this.keyOf(line, scope));
    if (ready && !ready.used) {
      ready.used = true;
      // a preparation that failed is asked for again, so its error surfaces here only if it fails twice
      const promise = ready.promise.catch(() => this.request(line, scope));
      promise.catch(() => undefined);
      return { line, promise, prepared: true };
    }
    return { line, promise: this.request(line, scope), prepared: false };
  }

  /** one request to the voice facade; characters it had to synthesize are counted as soon as they are paid for */
  private request(line: SpokenLine, scope: string): Promise<LineAudio> {
    const promise = this.o.voice.lineAudio(line, scope).then((la) => {
      if (!la.cached) this.usage.ttsChars += la.chars;
      return la;
    });
    // a line skipped after an interruption is never awaited
    promise.catch(() => undefined);
    return promise;
  }

  /** after this turn's own audio, prepare the lines of the most likely answers (see the top of the file) */
  private prepareNext(turn: Turn, current: Promise<LineAudio>[]): void {
    const d = this.d;
    if (!this.t.prepareAhead || turn.end || this.voicemail || this.machinePending) return;
    if (typeof d.likely !== 'function' || typeof d.peek !== 'function') return;
    let plan: SpokenLine[][];
    try {
      // read now: the conversation does not move until the customer's answer is understood
      const ids = d.likely().slice(0, Math.max(0, Math.min(2, Math.floor(this.t.prepareAnswers))));
      plan = ids.map((id) => d.peek!(id));
    } catch (e) {
      this.log.warn({ callId: this.o.callId, err: errorText(e) }, 'the likely next lines could not be read');
      return;
    }
    plan = plan.map((lines, i) => {
      if (i === 0) return lines;
      const personalChars = lines.filter((l) => l.personal).reduce((n, l) => n + [...l.speak].length, 0);
      return personalChars <= this.t.prepareSecondMaxChars ? lines : lines.filter((l) => !l.personal);
    });
    if (!plan.some((lines) => lines.length)) return;
    // the lines needed now go first; the provider is not asked for both at once
    const job = Promise.allSettled(current).then(async () => {
      for (const lines of plan) {
        if (this.ender.reason || this.dialogueEnded) return;
        await Promise.allSettled(lines.map((l) => this.prepare(l)));
      }
    });
    this.preparing.add(job);
    void job.finally(() => this.preparing.delete(job));
  }

  private prepare(line: SpokenLine): Promise<unknown> {
    const scope = this.scopeOf(line);
    const key = this.keyOf(line, scope);
    if (this.prepared.has(key)) return Promise.resolve();
    const entry: Prepared = { line, promise: this.request(line, scope), settled: null, used: false };
    entry.promise.then((la) => { entry.settled = la; }, () => undefined);
    this.prepared.set(key, entry);
    return entry.promise;
  }

  /** what was requested ahead is paid for when it arrives: wait for it, so the report counts it */
  private async settlePreparing(): Promise<void> {
    const pending = [...this.preparing, ...[...this.prepared.values()].map((p) => p.promise)];
    if (pending.length) {
      try { await this.within(Promise.allSettled(pending), this.t.voiceTimeoutMs, 'voice'); } catch { /* counted what arrived */ }
    }
    const all = [...this.prepared.values()];
    if (!all.length) return;
    const unused = all.filter((p) => !p.used);
    this.log.info({
      callId: this.o.callId,
      prepared: all.length,
      said: all.length - unused.length,
      unsaidChars: unused.reduce((n, p) => n + (p.settled && !p.settled.cached ? p.settled.chars : 0), 0),
    }, 'lines prepared ahead');
  }

  /** the closing line is fetched once the call is answered, so it can be said even if a provider fails later */
  private prefetchClosing(): void {
    const lang = this.d.lang;
    if (this.closing?.lang === lang) return;
    const line = this.o.closingLine?.(lang);
    if (!line) { this.closing = null; return; }
    const f = this.fetch(line);
    this.closing = { lang, line, audio: f.promise.then((la) => this.toStream(la.audio, la.format), () => null) };
  }

  private toStream(audio: Buffer, format: AudioFormat): Buffer {
    const to = this.o.stream.format;
    return sameFormat(format, to) ? audio : convertAudio(audio, format, to);
  }

  /* ---------- listening ---------- */

  private async listenAndUnderstand(turn: Turn): Promise<Turn> {
    // utterances with no words do not stop this clock (see the top of the file)
    const until = this.clock.now() + this.listenFor(turn);
    let heard: Heard;
    let words: string;
    for (;;) {
      this.setState('listening');
      // after a stop by sound, words are waited for only until the false interruption's deadline
      const fs = this.falseStop;
      const waitUntil = fs ? Math.min(until, fs.deadline) : until;
      const u = await this.ender.race(this.nextUtterance(Math.max(0, waitUntil - this.clock.now())));
      if (this.machinePending) { this.falseStop = null; await this.untilGreetingEnds(); return this.toVoicemail(); }
      if (!u && fs && this.falseStop === fs) return this.resumeAfterFalseStop(turn, 'no words came');
      if (!u) {
        this.lastHeardSec = this.sinceAnswer();
        return this.step(() => this.d.silence());
      }
      this.setState('thinking');
      // words that took the turn are on the bus already: speech to text waits for nothing (BrowserHeardStt's `ready`)
      const opts: Parameters<CallSessionOptions['stt']['transcribe']>[2] & { ready?: boolean } = {
        langHint: this.d.lang, callId: this.o.callId, spokenAt: u.startedAt, ...(this.o.langs ? { langs: this.o.langs } : {}), ...(u.words ? { ready: true } : {}),
      };
      heard = await this.ender.race(this.within(this.o.stt.transcribe(u.audio, u.format, opts), this.t.sttTimeoutMs, 'speech to text'));
      this.usage.sttSec += heard.audioSec > 0 ? heard.audioSec : durationMs(u.audio.length, u.format) / 1000;
      // a provider may return only one of the two renderings: either is enough to understand
      words = heard.text.trim() ? heard.text : heard.english.trim() ? heard.english : '';
      if (!noWords(words)) {
        this.falseStop = null;
        this.lastHeardSec = Math.max(0, (u.startedAt - this.o.answeredAt) / 1000);
        if (this.requested) this.requested.answers++;
        heard = this.inContext(heard, words);
        break;
      }
      this.log.info({ callId: this.o.callId, speechMs: u.speechMs, filler: words ? true : false, fromWords: u.words === true }, 'an utterance with no words was not taken as an answer; listening on');
      // the sound that stopped her had no words: a false interruption
      if (this.falseStop) return this.resumeAfterFalseStop(turn, 'the sound had no words');
    }
    if (typeof this.d.respond === 'function') { this.followLanguage(heard); return this.respondTo(heard, words); }
    /* the language the words are in is decided first, so the answer is understood in the language Ria will reply in
       (the call's language after the switch, not before it) */
    const spoken = this.spokenSwitch(heard);
    let nlu: NluResult | null = null;
    if (words) {
      nlu = await this.ender.race(this.within(this.o.nlu.classify({
        heard, options: turn.expect, lang: spoken[0] ?? this.d.lang, lastLineEnglish: this.turnEnglish,
      }), this.t.nluTimeoutMs, 'understanding'));
      if (nlu.source === 'model') this.usage.llmCalls++;
    }
    /* a language the customer asked for ("Hindi mein baat karo") wins over the language the words are in (that
       request is in Hinglish); either way the switch comes before the answer is handled, so the reply is in it */
    const langBefore = this.d.lang;
    if (nlu?.data?.lang) this.switchLanguage(nlu.data.lang, 'asked');
    else for (const l of spoken) if (this.switchLanguage(l, 'spoke')) break;
    // an answer that moved the call into another language is not a miss, even if it is still not understood
    const switched = this.d.lang !== langBefore;
    const option = nlu?.intent ? turn.expect.find((x) => x.id === nlu!.intent) : undefined;
    const confident = !!option && nlu!.confidence >= this.t.minConfidence;
    this.emit('heard', {
      text: heard.text.trim() ? heard.text : words, english: heard.english, lang: heard.lang ?? null, at: this.lastHeardSec,
      intent: confident ? option!.id : null, label: confident ? option!.label : null,
      confidence: nlu?.confidence ?? 0, source: nlu?.source ?? null,
    });
    if (confident) {
      this.unclearRun = 0;
      this.understood = true;
      this.listener.disarmMachineChecks();
      const data: IntentData = { ...nlu!.data, text: nlu!.data?.text ?? words, confidence: nlu!.data?.confidence ?? nlu!.confidence };
      return this.step(() => this.d.handle(option!.id, data));
    }
    if (!switched) this.unclearRun++;
    return this.step(() => this.d.unclear(words));
  }

  /** A false interruption (see the top of the file): the same turn is played again from its cut line. The script engine
      is not asked (nothing was said), so the turn's transcript entries stay as they are. */
  private resumeAfterFalseStop(turn: Turn, why: string): Turn {
    const fs = this.falseStop!;
    this.falseStop = null;
    this.resumeFrom = fs;
    this.log.info({ callId: this.o.callId, line: fs.from + 1, of: turn.say.length, why }, 'Ria stopped for a sound with no words; she says the cut line again');
    return turn;
  }

  /** prompted agents: the dialogue answers the words itself (see the top of the file) */
  private async respondTo(heard: Heard, words: string): Promise<Turn> {
    this.emit('heard', {
      text: heard.text.trim() ? heard.text : words, english: heard.english, lang: heard.lang ?? null, at: this.lastHeardSec,
      intent: words ? 'free' : null, label: null, confidence: words ? 1 : 0, source: words ? 'model' : null,
    });
    if (!words) {
      this.unclearRun++;
      return this.step(() => this.d.unclear());
    }
    this.understood = true;
    this.listener.disarmMachineChecks();
    const before = this.modelCalls();
    let turn: Turn | null = null;
    try {
      turn = await this.ender.race(this.within(this.d.respond!({ text: heard.text, english: heard.english, ...(heard.lang ? { lang: heard.lang } : {}) }),
        this.t.respondTimeoutMs, 'language model'));
    } catch (e) {
      if (e instanceof CallEnded) throw e;
      this.log.warn({ callId: this.o.callId, err: errorText(e) }, 'the agent\'s language model gave no answer in time; Ria asks again');
    } finally {
      const after = this.modelCalls();
      this.usage.llmCalls += after === null || before === null ? 1 : Math.max(0, after - before);
    }
    // a line said while the model worked finishes before the answer starts
    if (this.interimPlaying) { const p = this.interimPlaying; this.interimPlaying = null; await this.ender.race(p); }
    if (!turn) {
      this.unclearRun++;
      return this.step(() => this.d.unclear());
    }
    const answer = turn;
    this.unclearRun = 0;
    return this.step(() => answer);
  }

  /** language model requests the dialogue says it made, or null when it does not say */
  private modelCalls(): number | null {
    const u = (this.d as Dialogue & PromptedExtras).usage;
    if (typeof u !== 'function') return null;
    try { const n = u.call(this.d).llmCalls; return Number.isFinite(n) ? n : null; } catch { return null; }
  }

  private interimPlaying: Promise<void> | null = null;

  /** a line the dialogue says while it is still working (prompted agents: the filler while a tool runs) */
  private sayInterim(line: SpokenLine): void {
    const slots = this.absorbTranscript();
    const slot = slots.length ? slots[slots.length - 1] : undefined;
    const prev = this.interimPlaying ?? Promise.resolve();
    const job = prev.then(async () => {
      if (this.ender.reason) { if (slot !== undefined) this.unplayed.add(slot); return; }
      try {
        const f = this.fetch(line);
        const la = await this.ender.race(this.within(f.promise, this.t.voiceTimeoutMs, 'voice'));
        if (la.cached) this.usage.ttsCachedChars += la.chars;
        const audio = this.toStream(la.audio, la.format);
        this.setState('speaking');
        const at = this.sinceAnswer();
        if (slot !== undefined) this.times.set(slot, at);
        this.emit('line', { key: line.key, lang: line.lang, text: line.text, speak: line.speak, personal: line.personal, at, prepared: f.prepared, ...voicedOf(la) });
        await this.ender.race(this.player.play(audio, this.o.stream.format));
        this.setState('thinking');
      } catch (e) {
        if (slot !== undefined && !this.times.has(slot)) this.unplayed.add(slot);
        if (!(e instanceof CallEnded)) this.log.warn({ callId: this.o.callId, err: errorText(e) }, 'a line said while the model worked could not be played');
      }
    });
    this.interimPlaying = job;
  }

  /** how long to wait for an answer: the turn's own wait, or the agent's silence setting */
  private listenFor(turn: Turn): number {
    const agent = this.t.silenceMs;
    if (agent === undefined || !(agent > 0)) return turn.listenMs;
    // a turn that waits longer than usual (the customer has to think of a time) keeps its longer wait
    return turn.listenMs > LISTEN_MS ? Math.max(turn.listenMs, agent) : agent;
  }

  /** the next utterance, or null when the customer said nothing within listenMs */
  private nextUtterance(listenMs: number): Promise<Utterance | null> {
    if (this.queue.length) return Promise.resolve(this.takeQueued());
    return new Promise<Utterance | null>((resolve) => {
      const w: Waiter = { resolve, deadline: null, expired: false };
      w.deadline = this.clock.setTimeout(() => {
        w.deadline = null;
        w.expired = true;
        // someone is talking: wait for the end of what they say
        if (!this.listener.speaking) this.expire(w);
      }, listenMs);
      this.waiter = w;
    });
  }

  /** what the customer said while Ria could not be interrupted is heard as one utterance */
  private takeQueued(): Utterance {
    const all = this.queue.splice(0);
    if (all.length === 1) return all[0];
    return {
      audio: Buffer.concat(all.map((u) => u.audio)), format: all[0].format, startedAt: all[0].startedAt,
      speechMs: all.reduce((s, u) => s + u.speechMs, 0), cut: all.some((u) => u.cut),
      ...(all.some((u) => u.words) ? { words: true } : {}),
    };
  }

  /** The time to answer is up and nobody is talking: silence. When words drive the turn and the customer stopped
      making sound only a moment ago, their words may still be on the way (a recogniser's final result lags the
      sound): they are waited for up to wordsGraceMs after the sound ended. */
  private expire(w: Waiter): void {
    if (this.waiter !== w) return;
    const left = this.wordsDrive ? this.soundEndedAt + this.t.wordsGraceMs - this.clock.now() : 0;
    if (!(left > 0)) { this.wake(null); return; }
    if (w.deadline !== null) this.clock.clearTimeout(w.deadline);
    w.deadline = this.clock.setTimeout(() => {
      w.deadline = null;
      if (!this.listener.speaking) this.expire(w);
    }, left);
  }

  /** the customer's final words arrived from their browser: their turn (see the top of the file) */
  private onWords(source: 'speech' | 'typed'): void {
    if (this.muted || this.ender.reason || this.voicemail) return;
    // words while a recorded line plays: the customer spoke over Ria
    if (this.bargeInNow && !this.interrupted) {
      this.interrupted = true;
      this.stopCause = 'words';
      this.player.interrupt();
    }
    // words already waiting are read with these (speech to text takes everything on the bus)
    if (this.queue.some((u) => u.words)) return;
    const now = this.clock.now();
    // spoken words are timed from the start of the sound they came from, when the detector heard it a moment ago
    const recent = source === 'speech' && (this.listener.speaking || now - this.soundEndedAt <= 5_000);
    const startedAt = recent ? Math.min(now, Math.max(this.soundStartedAt, now - 15_000)) : now;
    const u: Utterance = { audio: Buffer.alloc(0), format: this.o.stream.format, speechMs: 0, startedAt, cut: false, words: true };
    if (this.waiter) this.wake(u);
    else this.queue.push(u);
  }

  private wake(u: Utterance | null): void {
    const w = this.waiter;
    if (!w) return;
    this.waiter = null;
    if (w.deadline !== null) this.clock.clearTimeout(w.deadline);
    w.resolve(u);
  }

  private onFrame(frame: Buffer): void {
    this.recorder?.add(frame, this.clock.now());
    if (this.muted || this.ender.reason) return;
    const watch = this.bargeInNow || this.bargePending;
    if (watch && rmsDb(frame, this.o.stream.format) > (this.t.vadThresholdDb ?? VAD_DEFAULTS.thresholdDb) - 3) this.lastLoudAt = this.clock.now();
    this.listener.push(frame);
    if (this.bargePending) {
      if (!this.listener.speaking) this.bargePending = false;
      else if (this.soundGoingOn()) this.stopForSound();
    }
    if (this.quietWaiter && !this.listener.speaking) this.quietWaiter();
  }

  /** the customer's side was loud a moment ago (within two frames) */
  private soundGoingOn(): boolean {
    return this.clock.now() - this.lastLoudAt <= Math.max(60, 2 * this.o.frameMs);
  }

  /** speech lasted bargeMs (the detector says so): Ria stops if the sound is still going on, or as soon as it goes on
      again within the same utterance (see lastLoudAt) */
  private onSpeech(): void {
    if (this.wordsDrive) this.soundStartedAt = this.clock.now() - this.bargeMs;
    if (!this.bargeInNow || this.interrupted) return;
    if (this.soundGoingOn()) this.stopForSound();
    else this.bargePending = true;
  }

  private stopForSound(): void {
    this.bargePending = false;
    if (!this.bargeInNow || this.interrupted) return;
    this.interrupted = true;
    this.stopCause = 'sound';
    this.player.interrupt();
  }

  private onUtterance(u: Utterance): void {
    this.bargePending = false;
    if (this.wordsDrive) {
      // the sound is not the answer, the words are (see the top of the file)
      this.soundStartedAt = u.startedAt;
      this.soundEnded();
      return;
    }
    if (this.waiter) this.wake(u);
    else this.queue.push(u);
  }

  private onBlip(): void {
    this.bargePending = false;
    if (this.wordsDrive) { this.soundEnded(); return; }
    if (this.waiter?.expired) this.wake(null);
  }

  private soundEnded(): void {
    this.soundEndedAt = this.clock.now();
    if (this.waiter?.expired) this.expire(this.waiter);
  }

  private onMachine(why: 'long_greeting' | 'beep' | 'carrier'): void {
    if (this.understood || this.voicemail || this.dialogueEnded || this.ender.reason) return;
    this.log.info({ callId: this.o.callId, why }, 'answering machine detected');
    this.machinePending = true;
    this.player.interrupt();
    this.wake(null);
  }

  /** a message left while the machine's greeting still plays is not recorded: wait for it to end */
  private untilGreetingEnds(): Promise<void> {
    if (!this.listener.speaking) return Promise.resolve();
    this.setState('voicemail');
    const quiet = new Promise<void>((r) => { this.quietWaiter = r; });
    return this.ender.race(Promise.race([quiet, this.delay(20_000)])).finally(() => { this.quietWaiter = null; });
  }

  private toVoicemail(): Turn {
    this.machinePending = false;
    this.voicemail = true;
    this.muted = true;
    this.queue = [];
    this.setState('voicemail');
    return this.step(() => this.d.voicemail());
  }

  /* ---------- language ---------- */

  /** prompted agents: Ria follows the language of the words at once when the rules say so */
  private followLanguage(heard: Heard): void {
    for (const l of this.spokenSwitch(heard)) if (this.switchLanguage(l, 'spoke')) break;
  }

  /** The languages to follow the customer into after this answer, best first (empty: stay). Ria follows after
      langSwitchAfter clear answers in another language in a row; never when it is 0. Hindi and Hinglish are one
      spoken language: the recogniser chooses the script, so the call never moves between them on the words alone
      (only when the customer asks). Into the Hindi family the call goes back to the one it used before, else
      Hinglish, else Hindi; between English and the Hindi family it moves on one clear answer (clearSwitch).
      A language the customer asked for holds: for the REQUEST_HOLD_ANSWERS answers after the request Ria stays in it
      whatever the words are in (a recogniser still set to the old language writes the new one badly), and after
      that she leaves it only on REQUEST_LEAVE_AFTER clear answers in a row in another language. */
  private spokenSwitch(heard: Heard): LangCode[] {
    const said = heard.lang;
    const cur = this.d.lang;
    if (!said || sameSpokenLanguage(said, cur)) { this.otherLang = null; return []; }
    const targets = HINDI_FAMILY.has(said) ? this.hindiTargets() : [said];
    if (!targets.length) { this.otherLang = null; return []; }
    // too little to go on (a Hinglish speaker's "yes, correct"): neither a step towards a switch nor away from one
    if (!clearSwitch(cur, said, heard.text.trim() || heard.english, this.expectation())) return [];
    const key = targets[0];
    this.otherLang = this.otherLang?.lang === key ? { lang: key, count: this.otherLang.count + 1 } : { lang: key, count: 1 };
    if (this.t.langSwitchAfter <= 0) return [];
    const req = this.requested;
    if (req && sameSpokenLanguage(req.lang, cur)) {
      if (req.answers <= REQUEST_HOLD_ANSWERS) return [];
      return this.otherLang.count >= Math.max(REQUEST_LEAVE_AFTER, this.t.langSwitchAfter) ? targets : [];
    }
    return this.otherLang.count >= this.t.langSwitchAfter ? targets : [];
  }

  /** English is expected when the call is in English or the customer asked for it */
  private expectation(): LangExpectation {
    return { english: this.d.lang === 'en' || this.requested?.lang === 'en' };
  }

  /** The language of the words, read again when English is expected: a browser still listening in hi-IN writes English
      in Devanagari with words that are also Hindi ("सो टेल मी व्हाट इस थे मैटर"), which the speech to text reports as
      Hindi (see detect-lang.ts) */
  private inContext(heard: Heard, words: string): Heard {
    if (!this.expectation().english || !/[ऀ-ॿ]/u.test(words) || heard.lang === 'en') return heard;
    if (heard.lang && !HINDI_FAMILY.has(heard.lang)) return heard;
    const l = detectSpokenLang(words, this.o.langs ?? [], { english: true });
    return l === 'en' ? { ...heard, lang: 'en' } : heard;
  }

  /** the Hindi-family languages this call may move into, best first */
  private hindiTargets(): LangCode[] {
    const order: LangCode[] = this.hindiUsed && HINDI_FAMILY.has(this.hindiUsed) ? [this.hindiUsed, 'hg', 'hi'] : ['hg', 'hi'];
    return [...new Set(order)].filter((l) => this.mayUse(l));
  }

  /** a language enabled for this call (all when the runtime did not say) */
  private mayUse(lang: LangCode): boolean {
    return !this.o.langs || this.o.langs.map((l) => l.toLowerCase()).includes(lang.toLowerCase());
  }

  /** true when the call is now in lang. A language the customer asked for is remembered (see spokenSwitch); following
      their words into another one forgets it. The language event goes out at once, before Ria says anything in the new
      language, so the customer's browser listens in it from now on. */
  private switchLanguage(lang: LangCode, why: 'spoke' | 'asked'): boolean {
    this.otherLang = null;
    if (lang === this.d.lang) {
      if (why === 'asked') this.requested = { lang, answers: 0 };
      return true;
    }
    if (!this.mayUse(lang)) return false;
    let ok = false;
    /* the reason goes to the script engine, which bridges a switch it did not ask for with a short line in the new
       language; the kernel's Dialogue takes the language only, and an engine without the reason ignores it */
    const d = this.d as Dialogue & { setLang(lang: LangCode, why?: 'spoke' | 'asked'): boolean };
    try { ok = d.setLang(lang, why); } catch (e) { throw new SessionFailure('script engine', errorText(e)); }
    if (!ok) return false;
    if (why === 'asked') this.requested = { lang, answers: 0 };
    else if (this.requested && !sameSpokenLanguage(this.requested.lang, lang)) this.requested = null;
    this.langs.add(lang);
    if (HINDI_FAMILY.has(lang)) this.hindiUsed = lang;
    this.emit('state', { state: 'language', lang, why });
    this.prefetchClosing();
    return true;
  }

  /* ---------- ending ---------- */

  private async finish(turn: Turn): Promise<void> {
    const end = turn.end!;
    this.setState('ending');
    this.muted = true;
    if (end.hangup === 'transfer') {
      if (this.o.transferOff) {
        this.note('Transfers are off for this agent. The call was ended; the team has the handover.');
      } else if (this.o.transfer && this.o.transferTo) {
        this.setState('transfer');
        try {
          await this.within(this.o.transfer(this.o.transferTo), this.t.transferTimeoutMs, 'transfer');
          this.transferred = true;
          return;
        } catch (e) {
          if (e instanceof CallEnded) throw e;
          this.note('The transfer to the team did not go through (' + errorText(e) + '). The call was ended; the team has the handover.');
        }
      } else {
        this.note(this.o.transfer ? 'No number is set for transfers. The call was ended; the team has the handover.'
          : 'This carrier cannot transfer calls. The call was ended; the team has the handover.');
      }
    }
    await this.hangupOnce();
  }

  /** the call ends before the script ended it */
  private async endEarly(e: unknown): Promise<void> {
    const reason: EndReason | null = e instanceof CallEnded ? e.reason : this.ender.reason;
    let sayClosing = false;
    if (e instanceof CallEnded) {
      if (reason?.kind === 'operator') this.failure = 'Stopped from the Live call screen.';
      else if (reason?.kind === 'shutdown') { this.failure = 'The server was stopping, so the call was ended.'; this.technical = true; sayClosing = true; }
      else if (reason?.kind === 'time_limit') { this.failure = 'The call reached the limit of ' + Math.round(this.t.maxCallMs / 60_000) + ' minutes and was ended.'; sayClosing = true; }
    } else if (e instanceof LimitReached) {
      this.failure = e.message;
      sayClosing = true;
    } else {
      this.failure = e instanceof SessionFailure ? e.message : 'Unexpected error in the call: ' + errorText(e);
      this.technical = true;
      sayClosing = true;
      this.log.error({ callId: this.o.callId, policyNo: this.o.policyNo, err: errorText(e) }, 'call session failed');
    }
    this.muted = true;
    this.player.interrupt();
    if (!this.dialogueEnded) {
      try { this.d.hangup(); } catch (err) { this.log.error({ callId: this.o.callId, err: errorText(err) }, 'script engine failed on hang-up'); }
      this.dialogueEnded = true;
    }
    const customerGone = reason?.kind === 'customer_hangup' || reason?.kind === 'stream_closed';
    if (sayClosing && !customerGone && !this.voicemail) await this.sayClosing();
    await this.hangupOnce();
  }

  /** the customer is never left listening to silence: say the closing line if its audio is at hand */
  private async sayClosing(): Promise<void> {
    if (!this.closing) return;
    try {
      const audio = await this.within(this.closing.audio, 2_000, 'voice');
      if (!audio || !this.closing.line) return;
      this.setState('ending');
      const line = this.closing.line;
      const at = Math.round(this.sinceAnswer() * 10) / 10;
      this.emit('line', { key: line.key, lang: line.lang, text: line.text, speak: line.speak, personal: line.personal, at });
      // a fresh player: the session's own one was stopped when the call ended
      const p = new Player({ stream: this.o.stream, clock: this.clock, frameMs: this.o.frameMs, leadMs: this.t.leadMs, drainGraceMs: this.t.drainGraceMs, onFrame: (f, at) => this.recorder?.add(f, at) });
      const closed = new Promise<void>((r) => this.o.stream.onClose(r));
      await Promise.race([p.play(audio, this.o.stream.format), closed, this.delay(durationMs(audio.length, this.o.stream.format) + 3_000)]);
      this.notes.push({ after: this.seen, item: { t: 'line', who: 'agent', text: line.text, key: line.key, lang: line.lang, at } });
    } catch {
      // no audio for the closing line: hang up without it
    }
  }

  private async hangupOnce(): Promise<void> {
    if (this.hungUp || this.transferred) return;
    this.hungUp = true;
    this.player.interrupt();
    try {
      await this.within(this.o.hangup(), 10_000, 'carrier');
    } catch (e) {
      this.log.warn({ callId: this.o.callId, err: errorText(e) }, 'hang-up request failed');
    }
  }

  /* ---------- the dialogue and its transcript ---------- */

  private lastSlots: (number | undefined)[] = [];

  /** call the script engine and note where its new transcript entries are */
  private step(fn: () => Turn): Turn {
    const langBefore = this.d.lang;
    let turn: Turn;
    try { turn = fn(); } catch (e) { throw new SessionFailure('script engine', errorText(e)); }
    if (turn.end) this.dialogueEnded = true;
    this.turnEnglish = this.englishOf(turn);
    // the script may switch language itself (the customer chose one of its language replies): a request
    if (this.d.lang !== langBefore) this.requested = { lang: this.d.lang, answers: 0 };
    if (!this.langs.has(this.d.lang)) { this.langs.add(this.d.lang); this.emit('state', { state: 'language', lang: this.d.lang, why: 'asked' }); }
    if (HINDI_FAMILY.has(this.d.lang)) this.hindiUsed = this.d.lang;
    if (this.closing && this.closing.lang !== this.d.lang) this.prefetchClosing();
    const now = this.sinceAnswer();
    const agentSlots = this.absorbTranscript();
    // the engine's new agent lines are this turn's lines, in order
    this.lastSlots = agentSlots.length === turn.say.length ? agentSlots : turn.say.map(() => undefined);
    if (agentSlots.length !== turn.say.length) for (const i of agentSlots) this.times.set(i, now);
    return turn;
  }

  /** take the dialogue's new transcript entries: the customer's and the notes are timed now, Ria's lines are
      returned (they are timed when they play) */
  private absorbTranscript(): number[] {
    const items = this.d.transcript();
    const now = this.sinceAnswer();
    const agentSlots: number[] = [];
    for (let i = this.seen; i < items.length; i++) {
      const it = items[i];
      if (it.t === 'line' && it.who === 'agent') agentSlots.push(i);
      else this.times.set(i, it.who === 'cust' ? this.lastHeardSec : now);
    }
    this.seen = items.length;
    return agentSlots;
  }

  /** the turn's lines in English: the engine renders them with its English pack when it can */
  private englishOf(turn: Turn): string {
    const render = (this.d as Dialogue & { englishLines?: () => SpokenLine[] }).englishLines;
    if (typeof render === 'function') {
      try {
        const lines = render.call(this.d);
        if (Array.isArray(lines) && lines.length === turn.say.length) return lines.map((l) => l.text).join(' ');
      } catch (e) {
        this.log.warn({ callId: this.o.callId, err: errorText(e) }, 'the English wording of the turn could not be read');
      }
    }
    // without it, only lines that are English already can be passed as English
    return turn.say.length && turn.say.every((l) => l.lang === 'en') ? turn.say.map((l) => l.text).join(' ') : '';
  }

  private notes: { after: number; item: TranscriptItem }[] = [];
  private note(text: string): void {
    this.notes.push({ after: this.seen, item: { t: 'note', text, kind: 'warn', at: this.sinceAnswer() } });
  }

  private finalTranscript(): TranscriptItem[] {
    let items: TranscriptItem[] = [];
    try { items = this.d.transcript(); } catch { items = []; }
    const out: TranscriptItem[] = [];
    const pushNotes = (after: number): void => { for (const n of this.notes) if (n.after === after) out.push(n.item); };
    items.forEach((it, i) => {
      pushNotes(i);
      if (this.unplayed.has(i)) return;
      const at = this.times.get(i);
      out.push(at === undefined ? { ...it } : { ...it, at: Math.round(at * 10) / 10 });
      const cut = this.cutShort.get(i);
      if (cut) {
        out.push({
          t: 'note', kind: 'warn', at: Math.round((at ?? 0) * 10) / 10,
          text: cut === 'machine' ? 'An answering machine picked up, so Ria stopped this line and left the voicemail message.'
            : cut === 'again' ? 'The customer spoke over Ria during this line, so she said it again.'
              : cut === 'resumed' ? 'A sound stopped Ria during this line and no words followed, so she said it again.'
              : 'The customer spoke over Ria, so the rest of this line was not said.',
        });
      }
    });
    pushNotes(items.length);
    for (const n of this.notes) if (n.after > items.length) out.push(n.item);
    return out;
  }

  private report(): CallReport {
    if (this.limitTimer !== null) this.clock.clearTimeout(this.limitTimer);
    this.wordsOff?.();
    this.wordsOff = null;
    this.listener.close();
    const endedAt = this.clock.now();
    let result: CallResult | undefined;
    let flags: CallFlags | undefined;
    try { result = this.d.result(); } catch (e) { this.log.error({ callId: this.o.callId, err: errorText(e) }, 'script engine gave no result'); }
    try { flags = this.d.flags(); } catch { flags = undefined; }
    if (result?.langsUsed) for (const l of result.langsUsed) this.langs.add(l);
    const connectedSec = Math.max(0, (endedAt - this.o.answeredAt) / 1000);
    const report: CallReport = {
      callId: this.o.callId,
      policyNo: this.o.policyNo,
      status: this.voicemail ? 'voicemail' : this.technical ? 'failed' : 'completed',
      startedAt: istIso(this.o.startedAt),
      answeredAt: istIso(this.o.answeredAt),
      endedAt: istIso(endedAt),
      durationSec: Math.round(connectedSec),
      langsUsed: [...this.langs],
      transcript: this.finalTranscript(),
      usage: { telephonySec: Math.round(connectedSec * 10) / 10, ...this.usage, sttSec: Math.round(this.usage.sttSec * 100) / 100 },
    };
    if (result) report.result = result;
    if (flags) report.flags = flags;
    if (this.failure) report.failure = this.failure;
    return report;
  }

  /** the recording, when the call was recorded (written after the report is built) */
  async saveRecording(): Promise<string | undefined> {
    if (!this.recorder || !this.o.record) return undefined;
    try {
      return await this.o.record(this.o.callId + '.wav', this.recorder.wav());
    } catch (e) {
      this.log.error({ callId: this.o.callId, err: errorText(e) }, 'recording could not be saved');
      return undefined;
    }
  }

  /* ---------- small helpers ---------- */

  private sinceAnswer(): number { return Math.max(0, (this.clock.now() - this.o.answeredAt) / 1000); }

  private setState(state: string): void {
    if (state === this.stateNow) return;
    this.stateNow = state;
    this.emit('state', { state });
  }

  private emit(type: 'line' | 'heard' | 'state', data: Record<string, unknown>): void {
    try { this.o.onEvent?.(type, data); } catch (e) { this.log.warn({ callId: this.o.callId, err: errorText(e) }, 'event listener failed'); }
  }

  private delay(ms: number): Promise<void> {
    return new Promise((r) => this.clock.setTimeout(r, ms));
  }

  /** p, or a SessionFailure naming the part when it takes longer than ms */
  private within<T>(p: Promise<T>, ms: number, part: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = this.clock.setTimeout(() => reject(new SessionFailure(part, 'no answer within ' + Math.round(ms / 1000) + ' seconds')), ms);
      p.then(
        (v) => { this.clock.clearTimeout(timer); resolve(v); },
        (e) => { this.clock.clearTimeout(timer); reject(e instanceof CallEnded || e instanceof SessionFailure ? e : new SessionFailure(part, errorText(e))); },
      );
    });
  }
}
