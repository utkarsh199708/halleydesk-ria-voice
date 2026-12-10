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

   Whatever goes wrong, run() resolves with a report that says what happened; it never throws. */
import type { CallReport, CallUsage, Dialogue, IntentData, LangCode, SpokenLine, Turn } from '../../core/kernel.js';
import type { CallFlags, CallResult, TranscriptItem } from '../../core/types.js';
import { istIso } from '../../core/time.js';
import type { AudioFormat, Heard, MediaStream, LineAudio, NluResult, SpeechRecognitionStream } from '../contracts.js';
import { bytesForMs, convertAudio, durationMs, sameFormat } from '../audio/index.js';
import type { Clock, TimerId } from '../runtime/clock.js';
import { errorText, silentLog, type VoiceLog } from '../runtime/log.js';
import { CallEnded, Ender, type EndReason } from './ender.js';
import { Listener, type Utterance } from './listener.js';
import { Player } from './player.js';
import { Recorder } from './recorder.js';
import { endpointPauseForPrompt } from './turn-timing.js';
import { SESSION_DEFAULTS, type CallSessionOptions, type SessionTuning } from './types.js';
import { heardWordPrefix, isBackchannel, isHoldRequest, realWordCount } from './caller-cues.js';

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

type Waiter = { resolve: (u: Utterance | null) => void; deadline: TimerId | null; expired: boolean };
interface InterruptedPlayback {
  turn: Turn;
  lineIndex: number;
  line: SpokenLine;
  slot?: number;
  audio: Buffer;
  byteOffset: number;
  totalMs: number;
}
interface CutLine { source: 'customer' | 'machine'; playedMs: number; totalMs: number }

const ENGLISH_FALSE_INTERRUPTION_BRIDGE: SpokenLine = {
  key: 'falseInterruptionBridge', lang: 'en', text: 'Sorry, as I was saying…', speak: 'Sorry, as I was saying…', personal: false,
};

export class CallSession {
  private t: SessionTuning;
  private clock: Clock;
  private log: VoiceLog;
  private ender = new Ender();
  private player: Player;
  private listener: Listener;
  private recorder: Recorder | null;
  private d: Dialogue;
  private realtime: SpeechRecognitionStream | null = null;
  private countedStreamAudioSec = 0;
  private streamGap = false;
  private currentStreamMeta: { eligible: boolean; gap: boolean } | null = null;
  private utteranceStreamMeta = new WeakMap<Utterance, { eligible: boolean; gap: boolean }>();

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
  /** the person on the Live call screen muted the customer (RR-225): nothing they say is heard or kept */
  private userMuted = false;
  /** the link dropped and the call is waiting to be picked up again (RR-225) */
  private dropped: { at: number; timer: TimerId } | null = null;
  private stream: MediaStream;
  private quietWaiter: (() => void) | null = null;

  /* turn taking */
  private bargeInNow = false;
  private interrupted = false;
  private currentNonInterruptible = false;
  private interruptAfterCurrentLine = false;
  private pendingResume: InterruptedPlayback | null = null;
  private bridgePending = false;
  private interruptibleLinesPlayed = 0;
  private falseBargeIns = 0;
  private skipPlayback = new WeakSet<Turn>();
  private queue: Utterance[] = [];
  private overlappedAgent = new WeakSet<Utterance>();
  private waiter: Waiter | null = null;
  private otherLang: { lang: LangCode; count: number } | null = null;
  private unclearRun = 0;
  private turns = 0;
  /** the lines of the turn being answered, in English, for understanding */
  private turnEnglish = '';
  private limitTimer: TimerId | null = null;
  private closing: { lang: LangCode; line: SpokenLine; audio: Promise<Buffer | null> } | null = null;

  /* transcript timing: index in dialogue.transcript() -> seconds since answer */
  private times = new Map<number, number>();
  private unplayed = new Set<number>();
  private cutShort = new Map<number, CutLine>();
  private seen = 0;
  private lastHeardSec = 0;

  /* audio requested ahead of need, by line (scope, language and wording) */
  private prepared = new Map<string, Prepared>();
  private preparing = new Set<Promise<unknown>>();

  constructor(private o: CallSessionOptions) {
    this.t = { ...SESSION_DEFAULTS, ...o.tuning };
    this.clock = o.clock;
    this.log = o.log ?? silentLog;
    this.d = o.dialogue;
    this.stream = o.stream;
    this.recorder = o.record ? new Recorder(o.stream.format, o.answeredAt) : null;
    this.player = new Player({
      stream: o.stream, clock: o.clock, frameMs: o.frameMs, leadMs: this.t.leadMs, drainGraceMs: this.t.drainGraceMs,
      onFrame: (f, at) => this.recorder?.add(f, at),
    });
    this.listener = new Listener(o.stream.format, o.clock, this.t, {
      onSpeech: () => this.onSpeech(),
      onUtterance: (u) => this.onUtterance(u),
      onMachine: (why) => this.onMachine(why),
      onBlip: () => this.onBlip(),
      onVadBackend: (backend, fallbackReason) => {
        if (fallbackReason) this.log.warn({ callId: o.callId, backend, reason: fallbackReason }, 'Silero VAD is unavailable; using a fallback detector');
        else this.log.info({ callId: o.callId, backend }, 'voice-activity detector ready');
      },
    }, o.frameMs);
    this.langs.add(this.d.lang);
    const streamStt = o.stt as typeof o.stt & { openStream?: (format: AudioFormat, opts: { langHint?: LangCode; keyterms?: string[] }) => SpeechRecognitionStream };
    if (typeof streamStt.openStream === 'function') {
      try {
        this.realtime = streamStt.openStream(o.stream.format, { langHint: this.d.lang, keyterms: o.sttKeyterms });
        this.realtime.onProgress((event) => {
          if (this.muted || this.userMuted || this.ender.reason) return;
          const timing = { providerAtMs: event.atMs, speechStartedAtMs: event.speechStartedAtMs, at: this.sinceAnswer() };
          if (event.type === 'speech_start' || event.type === 'speech_end') {
            this.emit(event.type, timing);
            if (event.type === 'speech_end' && this.stateNow === 'listening' && !this.streamGap) this.listener.endSpeech();
          } else if (event.type === 'partial' && this.stateNow === 'listening' && event.text.trim()) {
            this.emit('partial', { ...timing, text: event.text, lang: event.lang ?? this.d.lang,
              firstPartialMs: Math.max(0, Math.round(event.atMs - event.speechStartedAtMs)) });
          } else if (event.type === 'final') {
            this.emit('stt_final', { ...timing, text: event.heard.text, english: event.heard.english, lang: event.heard.lang ?? this.d.lang,
              recognitionMs: event.heard.ms, audioSec: event.heard.audioSec });
          }
        });
        this.realtime.onGap((gapMs) => {
          if (gapMs === 0) {
            this.streamGap = true;
            if (this.currentStreamMeta?.eligible) this.currentStreamMeta.gap = true;
            this.log.warn({ callId: this.o.callId, at: this.sinceAnswer() }, 'speech recognition stream disconnected');
          } else {
            this.streamGap = false;
            this.log.warn({ callId: this.o.callId, gapMs }, 'speech recognition stream reconnected after a gap');
          }
        });
        // a real failure also arrives through onGap; a rejection from a replaced connection must not stick
        void this.realtime.ready.then(
          () => this.log.info({ callId: this.o.callId, atMs: Math.round(this.sinceAnswer() * 1000) }, 'realtime speech recognition connection open'),
          (e: unknown) => {
            this.log.warn({ callId: this.o.callId, err: errorText(e) }, 'realtime speech recognition is unavailable; utterances will use REST');
          });
      } catch (e) {
        this.log.warn({ callId: this.o.callId, err: errorText(e) }, 'realtime speech recognition could not start; utterances will use REST');
      }
    }
    if (o.machineAtAnswer) this.machinePending = true;
  }

  /* ---------- what the runtime calls ---------- */

  /** the carrier's machine detection answered after the call connected */
  machineDetected(): void { this.onMachine('carrier'); }

  /** the carrier reports that the call ended (the customer hung up) */
  remoteHangup(): void { this.ender.end({ kind: 'customer_hangup' }); }

  /** an operator pressed stop, or the server is shutting down */
  stop(kind: 'operator' | 'shutdown'): void { this.ender.end({ kind }); }

  /** RR-225: mute or unmute the customer. While muted nothing they say is listened to, transcribed or
      recorded; a word half said when muting is dropped. Returns false once the call has ended. */
  setMuted(on: boolean): boolean {
    if (this.ender.reason) return false;
    if (on === this.userMuted) return true;
    this.userMuted = on;
    if (on) this.listener.reset();
    this.emit('state', { state: 'mute', muted: on });
    return true;
  }
  get isMuted(): boolean { return this.userMuted; }

  /** the link dropped and the call is waiting for a new stream */
  get awaitingReconnect(): boolean { return this.dropped !== null && !this.ender.reason; }

  /** RR-225: the call came back on a stream within the grace time. The conversation, its slots and its
      transcript are untouched; lines said while the link was down were not heard and are not repeated. */
  resume(stream: MediaStream): boolean {
    const d = this.dropped;
    if (!d || this.ender.reason) return false;
    this.clock.clearTimeout(d.timer);
    this.dropped = null;
    const prev = this.stream;
    this.stream = stream;
    this.player.setStream(stream);
    this.listener.reset();
    if (stream !== prev) this.attach(stream);
    this.emit('state', { state: 'reconnected', gapMs: Math.max(0, this.clock.now() - d.at) });
    return true;
  }

  private attach(stream: MediaStream): void {
    stream.onAudio((f) => { if (stream === this.stream) this.onFrame(f); });
    stream.onClose(() => { if (stream === this.stream) this.ender.end({ kind: 'stream_closed' }); });
    stream.onDrop?.(() => { if (stream === this.stream) this.onDrop(); });
  }

  private onDrop(): void {
    if (this.ender.reason || this.dropped) return;
    const at = this.clock.now();
    this.log.warn({ callId: this.o.callId, at: this.sinceAnswer() }, 'the call link dropped; waiting to reconnect');
    this.dropped = { at, timer: this.clock.setTimeout(() => {
      if (!this.dropped) return;
      this.dropped = null;
      this.ender.end({ kind: 'stream_closed' });
    }, this.t.reconnectGraceMs) };
    this.emit('state', { state: 'reconnecting' });
  }

  async run(): Promise<CallReport> {
    this.attach(this.stream);
    this.ender.onEnd(() => { if (this.dropped) { this.clock.clearTimeout(this.dropped.timer); this.dropped = null; } this.player.interrupt(); this.realtime?.close(); this.wake(null); });
    this.limitTimer = this.clock.setTimeout(() => this.ender.end({ kind: 'time_limit' }), this.t.maxCallMs);
    this.emit('state', { state: 'answered' });
    try {
      let turn = this.step(() => this.d.start());
      this.prefetchClosing();
      for (;;) {
        if (this.machinePending && !turn.end) { await this.untilGreetingEnds(); turn = this.toVoicemail(); }
        await this.playTurn(turn);
        if (turn.end) { await this.finish(turn); break; }
        if (this.machinePending) continue;
        const next = await this.listenAndUnderstand(turn);
        // A short acknowledgement or noise during playback resumes the same prompt. It is
        // not a new script turn and must not consume the session's turn limit.
        if (!next) continue;
        turn = next;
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

  /** an interrupted line can only be resumed while its own turn is still the current one */
  private dropResume(): void {
    this.pendingResume = null;
    this.bridgePending = false;
  }

  private async playTurn(turn: Turn): Promise<void> {
    if (this.pendingResume && this.pendingResume.turn !== turn) this.dropResume();
    this.listener.setEndPauseMs(endpointPauseForPrompt(this.turnEnglish, this.t));
    if (this.skipPlayback.has(turn)) {
      this.skipPlayback.delete(turn);
      return;
    }
    const resume = this.pendingResume?.turn === turn ? this.pendingResume : null;
    this.interrupted = false;
    this.interruptAfterCurrentLine = false;
    const fetched = turn.say.map((line, i) => resume && i === resume.lineIndex
      ? { line, promise: Promise.resolve({ audio: resume.audio, format: this.o.stream.format, cached: true, chars: 0, ms: 0 }), prepared: true }
      : this.fetch(line));
    this.prepareNext(turn, fetched.map((f) => f.promise));
    const slots = this.lastSlots;
    const english = this.englishLinesOf(turn);
    const playedEnglish = resume ? english.slice(0, resume.lineIndex) : [];
    if (resume && this.bridgePending) {
      this.bridgePending = false;
      await this.speakFalseInterruptionBridge();
    }
    for (let i = resume?.lineIndex ?? 0; i < fetched.length; i++) {
      if (this.interrupted || (this.machinePending && !this.voicemail)) {
        this.markUnplayed(slots, i);
        break;
      }
      if (turn.bargeIn && this.queue.length) {
        this.markUnplayed(slots, i + (resume && i === resume.lineIndex ? 1 : 0));
        this.turnEnglish = playedEnglish.filter(Boolean).join(' ');
        this.pendingResume = null;
        break;
      }
      if (this.listener.speaking) {
        await this.waitForCallerToFinish();
        // A ready answer takes priority over a new, interruptible line.
        if (turn.bargeIn && this.queue.length) {
          this.markUnplayed(slots, i + (resume && i === resume.lineIndex ? 1 : 0));
          this.turnEnglish = playedEnglish.filter(Boolean).join(' ');
          this.pendingResume = null;
          break;
        }
      }
      const { line } = fetched[i];
      this.currentNonInterruptible = !turn.bargeIn || this.t.nonInterruptibleLineKeys.includes(line.key);
      this.bargeInNow = !turn.end && turn.bargeIn && !this.currentNonInterruptible;
      const la = await this.ender.race(this.within(fetched[i].promise, this.t.voiceTimeoutMs, 'voice'));
      if (la.cached) this.usage.ttsCachedChars += la.chars;
      const fullAudio = this.toStream(la.audio, la.format);
      let audio = fullAudio;
      const resumingThisLine = !!resume && i === resume.lineIndex;
      if (resumingThisLine) audio = audio.subarray(Math.min(resume.byteOffset, audio.length));
      // Speech can begin while a cached clip or synthesis request is in flight. Recheck at
      // the last possible point before sending the first frame to the carrier.
      if (this.listener.speaking) {
        await this.waitForCallerToFinish();
        if (turn.bargeIn && this.queue.length) {
          this.markUnplayed(slots, i + (resume && i === resume.lineIndex ? 1 : 0));
          this.turnEnglish = playedEnglish.filter(Boolean).join(' ');
          this.pendingResume = null;
          break;
        }
      }
      if (this.bargeInNow) this.interruptibleLinesPlayed++;
      this.setState('speaking');
      const at = this.sinceAnswer();
      const slot = slots[i];
      if (!resumingThisLine) {
        if (slot !== undefined) this.times.set(slot, at);
        this.emit('line', { key: line.key, lang: line.lang, text: line.text, personal: line.personal, at, prepared: fetched[i].prepared });
      }
      const r = await this.ender.race(this.player.play(audio, this.o.stream.format));
      if (r.kind === 'interrupted') {
        this.emit('barge_in', { key: line.key, playedMs: r.playedMs, at: this.sinceAnswer() });
        const base = resumingThisLine ? resume.byteOffset : 0;
        const frameBytes = Math.max(1, bytesForMs(this.o.frameMs, this.o.stream.format));
        const byteOffset = Math.min(fullAudio.length, Math.floor((base + bytesForMs(r.playedMs, this.o.stream.format)) / frameBytes) * frameBytes);
        if (byteOffset >= fullAudio.length) {
          if (slot !== undefined) this.cutShort.delete(slot);
          this.pendingResume = null;
          this.bridgePending = false;
          playedEnglish.push(english[i] ?? line.text);
          this.turnEnglish = playedEnglish.filter(Boolean).join(' ');
          this.markUnplayed(slots, i + 1);
          break;
        }
        if (slot !== undefined) this.cutShort.set(slot, {
          source: this.machinePending ? 'machine' : 'customer', playedMs: durationMs(byteOffset, this.o.stream.format),
          totalMs: durationMs(fullAudio.length, this.o.stream.format),
        });
        /* RR-307: the Live call screen shows only the words she got out before the caller cut in */
        this.emit('state', { state: 'interrupted', key: line.key, spoken: heardWordPrefix(line.text, byteOffset / Math.max(1, fullAudio.length)) });
        if (!this.machinePending) this.pendingResume = { turn, lineIndex: i, line, ...(slot !== undefined ? { slot } : {}), audio: fullAudio, byteOffset, totalMs: durationMs(fullAudio.length, this.o.stream.format) };
        this.turnEnglish = playedEnglish.concat(heardWordPrefix(english[i] ?? line.text, byteOffset / Math.max(1, fullAudio.length))).filter(Boolean).join(' ');
        this.markUnplayed(slots, i + 1);
        break;
      }
      this.emit('audio_played', { key: line.key, at: this.sinceAnswer() });
      playedEnglish.push(english[i] ?? line.text);
      if (resumingThisLine) {
        if (slot !== undefined) this.cutShort.delete(slot);
        this.pendingResume = null;
      }
      if (this.interruptAfterCurrentLine && turn.bargeIn) {
        this.markUnplayed(slots, i + 1);
        break;
      }
    }
    if (!this.pendingResume && playedEnglish.length === fetched.length) this.turnEnglish = playedEnglish.filter(Boolean).join(' ');
    this.currentNonInterruptible = false;
    this.bargeInNow = false;
  }

  private async waitForCallerToFinish(): Promise<void> {
    while (this.listener.speaking) {
      const quiet = new Promise<void>((resolve) => { this.quietWaiter = resolve; });
      await this.ender.race(Promise.race([quiet, this.delay(this.t.maxUtteranceMs + this.t.endPauseMs + 250)]));
      this.quietWaiter = null;
    }
  }

  private async speakFalseInterruptionBridge(): Promise<void> {
    const line = this.o.falseInterruptionBridge?.(this.d.lang)
      ?? (this.d.lang === 'en' ? ENGLISH_FALSE_INTERRUPTION_BRIDGE : undefined);
    if (!line) return;
    try {
      const fetched = this.fetch(line);
      const la = await this.ender.race(this.within(fetched.promise, this.t.voiceTimeoutMs, 'voice'));
      const audio = this.toStream(la.audio, la.format);
      if (this.listener.speaking) await this.waitForCallerToFinish();
      if (this.listener.speaking || this.queue.length) return;
      if (la.cached) this.usage.ttsCachedChars += la.chars;
      const at = this.sinceAnswer();
      this.emit('line', { key: line.key, lang: line.lang, text: line.text, personal: false, at, prepared: fetched.prepared });
      this.notes.push({ after: this.seen, item: { t: 'line', who: 'agent', text: line.text, key: line.key, lang: line.lang, at } });
      this.setState('speaking');
      this.currentNonInterruptible = true;
      this.bargeInNow = false;
      this.interruptAfterCurrentLine = false;
      await this.ender.race(this.player.play(audio, this.o.stream.format));
    } catch (e) {
      if (!(e instanceof CallEnded)) this.log.warn({ callId: this.o.callId, err: errorText(e) }, 'the interruption bridge could not be spoken');
    } finally {
      this.currentNonInterruptible = false;
      this.interruptAfterCurrentLine = false;
    }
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

  /** the script's next turn, or null to carry on with this one (nothing was answered) */
  private async listenAndUnderstand(turn: Turn): Promise<Turn | null> {
    this.setState('listening');
    const listenMs = Math.max(1, Math.min(turn.listenMs || this.t.silenceRePromptMs, this.t.silenceRePromptMs));
    let u = await this.ender.race(this.nextUtterance(listenMs));
    if (this.machinePending) { await this.untilGreetingEnds(); return this.toVoicemail(); }
    if (!u) {
      this.dropResume();
      this.lastHeardSec = this.sinceAnswer();
      return this.step(() => this.d.silence());
    }
    this.setState('thinking');
    let heard = await this.transcribe(u);
    while (isHoldRequest(heard.english) || isHoldRequest(heard.text)) {
      const heldAt = this.clock.now();
      this.log.info({ callId: this.o.callId }, 'caller asked for a moment');
      let returned: { u: Utterance; heard: Heard } | null = null;
      let remaining = Math.min(this.t.holdWaitMs, this.t.holdMaxMs);
      this.setState('listening');
      while (remaining > 0 && !returned) {
        const next = await this.ender.race(this.nextUtterance(remaining));
        if (!next) break;
        const nextHeard = await this.transcribe(next);
        if (!isHoldRequest(nextHeard.english) && !isHoldRequest(nextHeard.text)) returned = { u: next, heard: nextHeard };
        else remaining = Math.min(this.t.holdWaitMs, this.t.holdMaxMs - (this.clock.now() - heldAt));
      }
      if (!returned) {
        // The hold window expired without another prompt. The script supplies its normal
        // gentle check-in and counts it as one silence.
        this.dropResume();
        this.lastHeardSec = this.sinceAnswer();
        return this.step(() => this.d.silence());
      }
      u = returned.u;
      heard = returned.heard;
      this.setState('thinking');
    }
    this.lastHeardSec = Math.max(0, (u.startedAt - this.o.answeredAt) / 1000);
    this.followLanguage(heard);

    // a provider may return only one of the two renderings: either is enough to understand
    const words = heard.text.trim() ? heard.text : heard.english.trim() ? heard.english : '';
    let nlu: NluResult | null = null;
    const nluStartedAt = this.clock.now();
    if (words) {
      nlu = await this.ender.race(this.within(this.o.nlu.classify({
        heard, options: turn.expect, lang: this.d.lang, lastLineEnglish: this.turnEnglish,
      }), this.t.nluTimeoutMs, 'understanding'));
      if (nlu.source === 'model') this.usage.llmCalls++;
      if (nlu.data?.lang && nlu.data.lang !== this.d.lang) this.switchLanguage(nlu.data.lang, 'asked');
    }
    const option = nlu?.intent ? turn.expect.find((x) => x.id === nlu!.intent) : undefined;
    const transcriptConfidence = heard.transcriptConfidence;
    const transcriptClear = transcriptConfidence == null
      || (Number.isFinite(transcriptConfidence) && transcriptConfidence >= this.t.transcriptConfidenceMin);
    const confident = !!option && nlu!.confidence >= this.t.minConfidence && transcriptClear;
    this.emit('heard', {
      text: heard.text, english: heard.english, lang: heard.lang ?? null, at: this.lastHeardSec,
      intent: confident ? option!.id : null, label: confident ? option!.label : null,
      confidence: nlu?.confidence ?? 0, source: nlu?.source ?? null,
      nluMs: words ? Math.max(0, this.clock.now() - nluStartedAt) : 0,
      transcriptConfidence: transcriptConfidence ?? null,
      languageConfidence: heard.languageConfidence ?? heard.confidence ?? null,
      ...(heard.wordConfidence ? { wordConfidence: heard.wordConfidence } : {}),
    });
    const backchannel = isBackchannel(words) || isBackchannel(heard.english);
    const realWords = Math.max(realWordCount(words), realWordCount(heard.english));
    const weakInterruption = this.pendingResume && this.overlappedAgent.has(u) && (
      backchannel || !words || (realWords < 2 && (!nlu || nlu.confidence < this.t.minConfidence))
    );
    if (weakInterruption) {
      const interrupted = this.pendingResume;
      this.falseBargeIns++;
      this.note('A short backchannel or unclear sound was ignored while Ria resumed her line.');
      this.warnOnFalseBargeInRate();
      this.bridgePending = true;
      if (interrupted?.slot !== undefined) this.cutShort.delete(interrupted.slot);
      this.turnEnglish = this.englishOf(turn);
      return null;
    }
    if (this.pendingResume) { this.pendingResume = null; this.bridgePending = false; }
    if (this.overlappedAgent.has(u) && backchannel) {
      // Acknowledgements while the agent is speaking do not answer the script prompt.
      this.note('A caller backchannel during Ria’s line was ignored.');
      this.setState('listening');
      const next = await this.ender.race(this.nextUtterance(listenMs));
      if (!next) {
        this.lastHeardSec = this.sinceAnswer();
        return this.step(() => this.d.silence());
      }
      // Re-enter this turn with the next utterance without making the acknowledgement an answer.
      this.queue.unshift(next);
      this.skipPlayback.add(turn);
      return null;
    }
    if (confident) {
      this.unclearRun = 0;
      this.understood = true;
      this.listener.disarmMachineChecks();
      const data: IntentData = { ...nlu!.data, text: nlu!.data?.text ?? words };
      return this.step(() => this.d.handle(option!.id, data));
    }
    this.unclearRun++;
    return this.step(() => this.d.unclear(words));
  }

  private async transcribe(u: Utterance): Promise<Heard> {
    const meta = this.utteranceStreamMeta.get(u);
    let heard: Heard | null = null;
    let usedRealtime = false;
    if (this.realtime && meta?.eligible && !meta.gap && !this.streamGap) {
      try { heard = await this.ender.race(this.realtime.nextFinal(Math.min(this.t.sttTimeoutMs, 1_500))); }
      catch (e) { this.log.warn({ callId: this.o.callId, err: errorText(e) }, 'realtime speech final failed; using REST'); }
      usedRealtime = !!heard && (!!heard.text.trim() || !!heard.english.trim());
    }
    if (!heard || (!heard.text.trim() && !heard.english.trim())) {
      if (this.realtime && meta?.eligible) {
        this.countRealtimeAudio();
        this.realtime.restart();
        void this.realtime.ready.catch((e: unknown) => this.log.warn({ callId: this.o.callId, err: errorText(e) }, 'realtime speech recognition reconnect failed'));
      }
      heard = await this.ender.race(this.within(
        this.o.stt.transcribe(u.audio, u.format, { langHint: this.d.lang, keyterms: this.o.sttKeyterms }), this.t.sttTimeoutMs, 'speech to text'));
    }
    if (this.realtime && usedRealtime) this.countedStreamAudioSec = this.realtime.audioSecSent;
    this.usage.sttSec += heard.audioSec > 0 ? heard.audioSec : durationMs(u.audio.length, u.format) / 1000;
    return heard;
  }

  private warnOnFalseBargeInRate(): void {
    const rate = this.interruptibleLinesPlayed > 0 ? this.falseBargeIns / this.interruptibleLinesPlayed : 0;
    if (rate > 0.05) {
      this.log.warn({ callId: this.o.callId, falseBargeIns: this.falseBargeIns, interruptibleLinesPlayed: this.interruptibleLinesPlayed, rate },
        'false barge-in rate exceeded 5% in this call');
    }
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
        if (!this.listener.speaking) this.wake(null);
      }, listenMs);
      this.waiter = w;
    });
  }

  /** what the customer said while Ria could not be interrupted is heard as one utterance */
  private takeQueued(): Utterance {
    const all = this.queue.splice(0);
    if (all.length === 1) return all[0];
    const merged: Utterance = {
      audio: Buffer.concat(all.map((u) => u.audio)), format: all[0].format, startedAt: all[0].startedAt,
      speechMs: all.reduce((s, u) => s + u.speechMs, 0), cut: all.some((u) => u.cut),
    };
    if (all.some((u) => this.overlappedAgent.has(u))) this.overlappedAgent.add(merged);
    return merged;
  }

  private wake(u: Utterance | null): void {
    const w = this.waiter;
    if (!w) return;
    this.waiter = null;
    if (w.deadline !== null) this.clock.clearTimeout(w.deadline);
    w.resolve(u);
  }

  private onFrame(frame: Buffer): void {
    if (this.userMuted) return;
    this.recorder?.add(frame, this.clock.now());
    if (this.muted || this.ender.reason) return;
    const wasSpeaking = this.listener.speaking;
    this.listener.push(frame);
    if (this.stateNow === 'listening') this.realtime?.sendAudio(frame);
    if (wasSpeaking && !this.listener.speaking) this.realtime?.flushAudio();
    if (this.quietWaiter && !this.listener.speaking) this.quietWaiter();
  }

  private onSpeech(): void {
    this.currentStreamMeta = { eligible: this.stateNow === 'listening', gap: this.streamGap };
    if (this.currentNonInterruptible) {
      this.interruptAfterCurrentLine = true;
      return;
    }
    if (this.bargeInNow && !this.interrupted) {
      this.interrupted = true;
      this.player.interrupt();
    }
  }

  private onUtterance(u: Utterance): void {
    if (this.player.playing || this.currentNonInterruptible || this.bargeInNow || this.interrupted) this.overlappedAgent.add(u);
    if (this.currentStreamMeta) this.utteranceStreamMeta.set(u, this.currentStreamMeta);
    this.currentStreamMeta = null; // never carried to a later utterance too short to confirm
    if (this.waiter) this.wake(u);
    else this.queue.push(u);
  }

  private onBlip(): void {
    // Local VAD discarded this too-short sound. Drop any corresponding server-side final so it
    // cannot be paired with the next accepted utterance.
    if (this.stateNow !== 'listening') { if (this.waiter?.expired) this.wake(null); return; } // nothing was streamed
    this.currentStreamMeta = null;
    this.countRealtimeAudio();
    this.realtime?.restart();
    if (this.realtime) void this.realtime.ready.catch((e: unknown) => this.log.warn({ callId: this.o.callId, err: errorText(e) }, 'realtime speech recognition reconnect failed after a discarded blip'));
    if (this.waiter?.expired) this.wake(null);
  }

  private onMachine(why: 'long_greeting' | 'beep' | 'carrier'): void {
    if (this.understood || this.voicemail || this.dialogueEnded || this.ender.reason) return;
    this.log.info({ callId: this.o.callId, why }, 'answering machine detected');
    this.machinePending = true;
    this.pendingResume = null;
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

  private followLanguage(heard: Heard): void {
    const lang = heard.lang;
    if (!lang || lang === this.d.lang) { this.otherLang = null; return; }
    const sample = (heard.text || heard.english).normalize('NFC').toLowerCase();
    const words = sample.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
    const borrowed = new Set(['hello', 'hi', 'hey', 'yes', 'no', 'ok', 'okay', 'thanks', 'thank', 'you', 'sorry', 'please', 'good', 'morning', 'afternoon', 'evening', 'night', 'right', 'the', 'and', 'is', 'are', 'my', 'for', 'to', 'with', 'call', 'insurance', 'renewal', 'policy', 'premium', 'how', 'what', 'where', 'when', 'why', 'this', 'that', 'have', 'would', 'will', 'can', 'haan', 'han', 'nahi', 'nahin', 'nai', 'theek', 'thik', 'accha', 'acha', 'ji', 'arre', 'yaar', 'chalo', 'bas', 'sahi', 'kya', 'matlab', 'hai', 'hain', 'ka', 'ke', 'ko', 'mein', 'me', 'aur', 'toh', 'abhi']);
    const meaningful = words.filter((word) => !borrowed.has(word));
    // A single borrowed word ("hello", "okay", "premium") does not indicate a language change.
    if (!meaningful.length) { this.otherLang = null; return; }
    const languageConfidence = heard.languageConfidence ?? heard.confidence;
    if (languageConfidence !== undefined && (!Number.isFinite(languageConfidence) || languageConfidence < 0.6)) {
      this.otherLang = null;
      return;
    }
    const count = this.otherLang?.lang === lang ? this.otherLang.count + 1 : 1;
    this.otherLang = { lang, count };
    if (meaningful.length >= 3 && languageConfidence !== undefined && languageConfidence >= 0.75) {
      this.switchLanguage(lang, 'spoke');
    } else if (count >= this.t.langSwitchAfter) this.switchLanguage(lang, 'spoke');
  }

  private switchLanguage(lang: LangCode, why: 'spoke' | 'asked'): void {
    this.otherLang = null;
    if (lang === this.d.lang) return;
    let ok = false;
    try { ok = this.d.setLang(lang); } catch (e) { throw new SessionFailure('script engine', errorText(e)); }
    if (!ok) return;
    this.langs.add(lang);
    this.realtime?.setLanguage?.(lang);
    this.emit('state', { state: 'language', lang, why });
    this.prefetchClosing();
  }

  /* ---------- ending ---------- */

  private async finish(turn: Turn): Promise<void> {
    const end = turn.end!;
    this.setState('ending');
    this.muted = true;
    if (end.hangup === 'transfer') {
      if (this.o.transfer && this.o.transferTo) {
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
    // the Live call screen's state indicator must not be left on "thinking" after an error
    this.setState('ending');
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
      this.emit('line', { key: line.key, lang: line.lang, text: line.text, personal: line.personal, at });
      // a fresh player: the session's own one was stopped when the call ended
      const p = new Player({ stream: this.stream, clock: this.clock, frameMs: this.o.frameMs, leadMs: this.t.leadMs, drainGraceMs: this.t.drainGraceMs, onFrame: (f, at) => this.recorder?.add(f, at) });
      const closed = new Promise<void>((r) => this.stream.onClose(r));
      await Promise.race([p.play(audio, this.stream.format), closed, this.delay(durationMs(audio.length, this.stream.format) + 3_000)]);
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
    let turn: Turn;
    try { turn = fn(); } catch (e) { throw new SessionFailure('script engine', errorText(e)); }
    if (turn.end) this.dialogueEnded = true;
    this.turnEnglish = this.englishOf(turn);
    // the script may switch language itself (the customer chose one of its language replies)
    if (!this.langs.has(this.d.lang)) { this.langs.add(this.d.lang); this.emit('state', { state: 'language', lang: this.d.lang, why: 'asked' }); }
    if (this.closing && this.closing.lang !== this.d.lang) this.prefetchClosing();
    const items = this.d.transcript();
    const now = this.sinceAnswer();
    const agentSlots: number[] = [];
    for (let i = this.seen; i < items.length; i++) {
      const it = items[i];
      if (it.t === 'line' && it.who === 'agent') agentSlots.push(i);
      else this.times.set(i, it.who === 'cust' ? this.lastHeardSec : now);
    }
    this.seen = items.length;
    // the engine's new agent lines are this turn's lines, in order
    this.lastSlots = agentSlots.length === turn.say.length ? agentSlots : turn.say.map(() => undefined);
    if (agentSlots.length !== turn.say.length) for (const i of agentSlots) this.times.set(i, now);
    return turn;
  }

  /** the turn's lines in English: the engine renders them with its English pack when it can */
  private englishOf(turn: Turn): string {
    return this.englishLinesOf(turn).filter(Boolean).join(' ');
  }

  private englishLinesOf(turn: Turn): string[] {
    const render = (this.d as Dialogue & { englishLines?: () => SpokenLine[] }).englishLines;
    if (typeof render === 'function') {
      try {
        const lines = render.call(this.d);
        if (Array.isArray(lines) && lines.length === turn.say.length) return lines.map((l) => l.text);
      } catch (e) {
        this.log.warn({ callId: this.o.callId, err: errorText(e) }, 'the English wording of the turn could not be read');
      }
    }
    // without it, only lines that are English already can be passed as English
    return turn.say.length && turn.say.every((l) => l.lang === 'en') ? turn.say.map((l) => l.text) : turn.say.map(() => '');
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
      const cut = this.cutShort.get(i);
      const ratio = cut ? cut.playedMs / Math.max(1, cut.totalMs) : 1;
      const text = cut && it.t === 'line' && it.who === 'agent' ? heardWordPrefix(it.text, ratio) : it.text;
      if (!cut || text) out.push({ ...it, text, ...(at === undefined ? {} : { at: Math.round(at * 10) / 10 }) });
      if (cut) {
        out.push({
          t: 'note', kind: 'warn', at: Math.round((at ?? 0) * 10) / 10,
          text: cut.source === 'machine' ? 'An answering machine picked up, so Ria stopped this line and left the voicemail message.'
            : 'The customer spoke over Ria; the transcript keeps a word-prefix estimate from playback time because exact word alignment is unavailable.',
        });
      }
    });
    pushNotes(items.length);
    for (const n of this.notes) if (n.after > items.length) out.push(n.item);
    return out;
  }

  private report(): CallReport {
    if (this.limitTimer !== null) this.clock.clearTimeout(this.limitTimer);
    this.listener.close();
    this.countRealtimeAudio(); // audio streamed after the last final is billed too
    this.realtime?.close();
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

  private countRealtimeAudio(): void {
    if (!this.realtime) return;
    const sentSec = this.realtime.audioSecSent;
    this.usage.sttSec += Math.max(0, sentSec - this.countedStreamAudioSec);
    this.countedStreamAudioSec = sentSec;
  }

  private setState(state: string): void {
    if (state === this.stateNow) return;
    this.stateNow = state;
    if (state === 'speaking') this.realtime?.discard?.();
    this.emit('state', { state });
    if (state === 'listening' && this.realtime) {
      void this.realtime.ready.catch((e: unknown) => this.log.warn({ callId: this.o.callId, err: errorText(e) }, 'realtime speech recognition connection is not ready'));
    }
  }

  private emit(type: 'line' | 'heard' | 'partial' | 'speech_start' | 'speech_end' | 'stt_final' | 'barge_in' | 'audio_played' | 'state', data: Record<string, unknown>): void {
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
