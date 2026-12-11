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
   she waits for an answer runs on as if nothing had been said; it never counts as not understood. So does a
   backchannel ("haan", "okay") said over one of her lines.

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

   Speaking over a line Ria plays herself: sound stops her only after bargeInMs of speech, and never less than
   minBargeInMs (500 ms, LiveKit agents' interruption minDuration), while the sound is still going on; a recognised word
   from the customer's browser stops her at once. A turn said in full (the opening disclosure, a closing) and the lines
   in nonInterruptibleLineKeys are not stopped: what the customer says during them is handled once the line is over.
   A queued answer (words, or speech long enough to have stopped her) ends an interruptible turn before its next line,
   and Ria does not start a line while the customer is talking. The transcript keeps the part of a cut line that was played (an estimate from the playback time).
   A false interruption, which is a stop followed by no words, a backchannel said over the line, or a short unclear
   sound, or a stop by sound after which no words come within falseInterruptionMs: Ria goes on with the cut line from
   where she stopped, after a short bridge ("Sorry, as I was saying…") where there is one for the language, once per
   line. A line the browser speaks and the page stopped (it stops her only for real words) is never resumed.

   Prompt-aware endpointing: the pause that ends the customer's utterance follows Ria's question (a yes/no answer is
   short, a number is said in groups). Where words drive the turn the browser's speech to text ends it instead.

   Whatever goes wrong, run() resolves with a report that says what happened; it never throws. */
import type { CallReport, CallUsage, Dialogue, IntentData, LangCode, SpokenLine, Turn } from '../../core/kernel.js';
import type { CallFlags, CallResult, TranscriptItem } from '../../core/types.js';
import { istIso } from '../../core/time.js';
import type { AudioFormat, Heard, LineAudio, MediaStream, NluResult, SpeechRecognitionStream, SpeechToText, StreamingSpeechToText } from '../contracts.js';
import { bytesForMs, convertAudio, durationMs, rmsDb, sameFormat, VAD_DEFAULTS } from '../audio/index.js';
import type { Clock, TimerId } from '../runtime/clock.js';
import { errorText, silentLog, type VoiceLog } from '../runtime/log.js';
import { CallEnded, Ender, type EndReason } from './ender.js';
import { Listener, type Utterance } from './listener.js';
import { Player, type PlayResult } from './player.js';
import { noWords } from './no-words.js';
import { Recorder } from './recorder.js';
import { endpointPauseForPrompt } from './turn-timing.js';
import { SESSION_DEFAULTS, type CallSessionOptions, type FarEndVoice, type SessionTuning } from './types.js';
import { heardWordPrefix, isBackchannel, isHoldRequest, realWordCount } from './caller-cues.js';
import { BROWSER_STT_NAME } from '../offline/stt.js';
import { LISTEN_MS } from '../../core/script/dialogue.js';
import { clearSwitch, detectSpokenLang, HINDI_FAMILY, sameSpokenLanguage, type LangExpectation } from '../nlu/detect-lang.js';

/** answers after the customer asked for a language during which Ria stays in it whatever language the words are in */
const REQUEST_HOLD_ANSWERS = 2;
/** after that, clear answers in a row in another language before she leaves the language the customer asked for */
const REQUEST_LEAVE_AFTER = 2;

/** words most languages spoken in India borrow ("okay", "hello", "premium") or that say little ("haan", "ji"): on their
    own they do not show that the customer changed language */
const BORROWED = new Set(['hello', 'hi', 'hey', 'yes', 'no', 'ok', 'okay', 'thanks', 'thank', 'you', 'sorry', 'please', 'good', 'morning', 'afternoon', 'evening', 'night', 'right', 'the', 'and', 'is', 'are', 'my', 'for', 'to', 'with', 'call', 'insurance', 'renewal', 'policy', 'premium', 'how', 'what', 'where', 'when', 'why', 'this', 'that', 'have', 'would', 'will', 'can', 'haan', 'han', 'nahi', 'nahin', 'nai', 'theek', 'thik', 'accha', 'acha', 'ji', 'arre', 'yaar', 'chalo', 'bas', 'sahi', 'kya', 'matlab', 'hai', 'hain', 'ka', 'ke', 'ko', 'mein', 'me', 'aur', 'toh', 'abhi']);
/** a language identification score below this is no evidence of a change of language */
const MIN_LANGUAGE_CONFIDENCE = 0.6;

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

type Waiter = { resolve: (u: Utterance | null) => void; deadline: TimerId | null; expired: boolean };

/** a line Ria played herself and the customer cut, to go on with if it was a false interruption */
interface InterruptedPlayback {
  turn: Turn;
  lineIndex: number;
  line: SpokenLine;
  slot?: number;
  /** the whole line in the stream's format, and where the cut came */
  audio: Buffer;
  byteOffset: number;
  totalMs: number;
  /** the turn's lines as fetched when it first played: nothing is asked of the voice again */
  fetched: Fetched[];
  /** lines of the turn Ria already went on with after a false interruption (once per line) */
  resumed: Set<number>;
  /** stopped by sound alone: when no words have come by then (clock ms), the stop was false; null: no time limit */
  deadline: number | null;
}

/** how a line in the transcript was cut: by the customer or a machine (with the part played when the session played
    it), or said again in full after the customer spoke over it (a turn said in full) */
interface CutLine { source: 'customer' | 'machine' | 'again'; playedMs?: number; totalMs?: number }

const ENGLISH_FALSE_INTERRUPTION_BRIDGE: SpokenLine = {
  key: 'falseInterruptionBridge', lang: 'en', text: 'Sorry, as I was saying…', speak: 'Sorry, as I was saying…', personal: false,
};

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
  private currentNonInterruptible = false;
  private interruptAfterCurrentLine = false;
  /** what stopped the line being played: sound (the voice activity detector) or the customer's words */
  private stopCause: 'sound' | 'words' | null = null;
  /** the speech that stops a line Ria plays herself (bargeInMs, at least minBargeInMs) */
  private bargeMs: number;
  /** when the customer's side was last loud (only tracked while Ria may be stopped), and a stop by sound waiting for
      the sound to go on: the detector holds "speaking" through its end pause, so a 300 ms cough still counts as
      speaking 500 ms after it began; the stop needs sound that is still going on */
  private lastLoudAt = -Infinity;
  private bargePending = false;
  private pendingResume: InterruptedPlayback | null = null;
  private bridgePending = false;
  private interruptibleLinesPlayed = 0;
  private falseBargeIns = 0;
  private queue: Utterance[] = [];
  private overlappedAgent = new WeakSet<Utterance>();
  private waiter: Waiter | null = null;
  private otherLang: { lang: LangCode; count: number } | null = null;
  /** the Hindi-family language (Hindi or Hinglish) the call last spoke, to go back to it from English */
  private hindiUsed: LangCode | null = null;
  /** the language the customer asked for, and the answers with words since (see spokenSwitch) */
  private requested: { lang: LangCode; answers: number } | null = null;
  private unclearRun = 0;
  private turns = 0;
  /** the lines of the turn being answered, in English, for understanding (only what was played of a cut line) */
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
    this.bargeMs = Math.max(this.t.bargeInMs, this.t.minBargeInMs);
    this.clock = o.clock;
    this.log = o.log ?? silentLog;
    this.d = o.dialogue;
    this.stream = o.stream;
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
      onVadBackend: (backend, fallbackReason) => {
        if (fallbackReason) this.log.warn({ callId: o.callId, backend, reason: fallbackReason }, 'Silero VAD is unavailable; using a fallback detector');
        else this.log.info({ callId: o.callId, backend }, 'voice-activity detector ready');
      },
    }, o.frameMs);
    this.langs.add(this.d.lang);
    if (HINDI_FAMILY.has(this.d.lang)) this.hindiUsed = this.d.lang;
    const streamStt = o.stt as SpeechToText & Partial<Pick<StreamingSpeechToText, 'openStream'>>;
    if (typeof streamStt.openStream === 'function') {
      try {
        this.realtime = streamStt.openStream(o.stream.format, { langHint: this.d.lang, keyterms: o.sttKeyterms, ...(o.langs ? { langs: o.langs } : {}) });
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
        void this.realtime.ready.catch((e: unknown) => {
          this.log.warn({ callId: this.o.callId, err: errorText(e) }, 'realtime speech recognition is unavailable; utterances will use REST');
        });
      } catch (e) {
        this.log.warn({ callId: this.o.callId, err: errorText(e) }, 'realtime speech recognition could not start; utterances will use REST');
      }
    }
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
        // A false interruption resumes the same prompt. It is not a new script turn and must not consume the
        // session's turn limit.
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

  /** an answer is waiting that ends an interruptible turn before its next line: words, or speech long enough to have
      stopped Ria (a shorter sound, most often a cough, is looked at only when she listens) */
  private answerWaiting(): boolean {
    return this.queue.some((u) => u.words || u.speechMs >= this.bargeMs);
  }

  /** an answer is waiting: the rest of the turn is not said (a cut line keeps what was played of it) */
  private stopBeforeLine(slots: (number | undefined)[], i: number, resume: InterruptedPlayback | null, playedEnglish: string[]): void {
    this.markUnplayed(slots, i + (resume && i === resume.lineIndex ? 1 : 0));
    this.turnEnglish = playedEnglish.filter(Boolean).join(' ');
    this.dropResume();
  }

  /** the pause that ends the customer's answer to this turn: the question's own (a yes/no answer is short, a number is
      said in groups), and never less than a longer wait an agent asks for after the customer stops (slow speakers) */
  private endPauseFor(prompt: string): number {
    const asked = this.t.endPauseMs > SESSION_DEFAULTS.endPauseMs ? this.t.endPauseMs : 0;
    return Math.max(endpointPauseForPrompt(prompt, this.t), asked);
  }

  /** A turn is played from its first line, or, after a false interruption, from where its cut line stopped (the
      pending resume: the audio is the one fetched then). */
  private async playTurn(turn: Turn): Promise<void> {
    if (this.pendingResume && this.pendingResume.turn !== turn) this.dropResume();
    // the pause that ends the customer's answer follows the question; where words drive the turn the browser ends it
    if (!this.wordsDrive) this.listener.setEndPauseMs(this.endPauseFor(this.turnEnglish));
    const resume = this.pendingResume?.turn === turn ? this.pendingResume : null;
    this.interrupted = false;
    this.stopCause = null;
    this.interruptAfterCurrentLine = false;
    const fmt = this.o.stream.format;
    const fetched = resume ? resume.fetched : turn.say.map((line) => this.fetch(line));
    if (!resume) this.prepareNext(turn, fetched.map((f) => f.promise));
    const slots = this.lastSlots;
    const english = this.englishLinesOf(turn);
    const playedEnglish = resume ? english.slice(0, resume.lineIndex) : [];
    const resumed = resume ? resume.resumed : new Set<number>();
    /** lines of this turn the far end said again after the customer spoke over them (a turn said in full) */
    const again = new Set<number>();
    // closing lines, the opening and an agent with interruptions off are always said in full
    const yields = this.t.allowBargeIn && turn.bargeIn && !turn.end;
    const audioOf = (i: number): Promise<LineAudio> => this.ender.race(this.within(fetched[i].promise, this.t.voiceTimeoutMs, 'voice'));
    if (resume) {
      resumed.add(resume.lineIndex);
      // the lines after the cut one were marked unsaid when it was cut; they are said now
      for (let j = resume.lineIndex + 1; j < slots.length; j++) { const s = slots[j]; if (s !== undefined) this.unplayed.delete(s); }
      if (this.bridgePending) {
        this.bridgePending = false;
        await this.speakFalseInterruptionBridge(resume.slot !== undefined ? resume.slot + 1 : this.seen);
      }
    }
    for (let i = resume?.lineIndex ?? 0; i < fetched.length;) {
      if (this.interrupted || (this.machinePending && !this.voicemail)) {
        this.markUnplayed(slots, i);
        break;
      }
      // a ready answer takes priority over a new, interruptible line
      if (yields && this.answerWaiting()) { this.stopBeforeLine(slots, i, resume, playedEnglish); break; }
      if (!this.wordsDrive && this.listener.speaking) {
        await this.waitForCallerToFinish();
        if (yields && this.answerWaiting()) { this.stopBeforeLine(slots, i, resume, playedEnglish); break; }
      }
      const resumingThisLine = !!resume && i === resume.lineIndex;
      const first: LineAudio = resumingThisLine
        ? { audio: resume.audio.subarray(Math.min(resume.byteOffset, resume.audio.length)), format: fmt, cached: true, chars: 0 }
        : await audioOf(i);
      /* lines the far end speaks: this one and those right after it go together (see the top of the file); the
         next line's audio is in hand by now on an offline voice, so asking for it here costs nothing */
      const run: { i: number; la: LineAudio }[] = [{ i, la: first }];
      const spokenThere = !resumingThisLine && this.farEnd && voicedOf(first).voiced === false ? this.farEnd : null;
      if (spokenThere) {
        for (let j = i + 1; j < fetched.length; j++) {
          const la = await audioOf(j);
          if (voicedOf(la).voiced !== false) break;
          run.push({ i: j, la });
        }
      }
      const { line } = fetched[i];
      // the far end's voice cannot be stopped from here: the page stops it (see stoppedThere)
      this.currentNonInterruptible = !spokenThere && (!yields || this.t.nonInterruptibleLineKeys.includes(line.key));
      this.bargeInNow = !spokenThere && yields && !this.currentNonInterruptible;
      // speech can begin while a clip or a synthesis request is in flight: checked again before the first frame
      if (!this.wordsDrive && this.listener.speaking) {
        await this.waitForCallerToFinish();
        if (yields && this.answerWaiting()) { this.stopBeforeLine(slots, i, resume, playedEnglish); break; }
      }
      if (this.bargeInNow) this.interruptibleLinesPlayed++;
      this.setState('speaking');
      const at = this.sinceAnswer();
      const parts: Buffer[] = [];
      let offsetMs = 0;
      for (const { i: k, la } of run) {
        if (la.cached) this.usage.ttsCachedChars += la.chars;
        const audio = resumingThisLine ? la.audio : this.toStream(la.audio, la.format);
        parts.push(audio);
        // a line queued at the far end is timed from when its estimated turn comes
        const lineAt = at + offsetMs / 1000;
        offsetMs += durationMs(audio.length, fmt);
        // a line Ria goes on with keeps the time it started at, and was shown then
        if (resumingThisLine) continue;
        const slot = slots[k];
        if (slot !== undefined) this.times.set(slot, lineAt);
        const l = fetched[k].line;
        this.emit('line', { key: l.key, lang: l.lang, text: l.text, speak: l.speak, personal: l.personal, at: lineAt, prepared: fetched[k].prepared, ...voicedOf(la) });
      }
      const audio = parts.length === 1 ? parts[0] : Buffer.concat(parts);
      const r = await this.ender.race(spokenThere ? this.playSpokenThere(audio, spokenThere) : this.player.play(audio, fmt));
      const next = run[run.length - 1].i + 1;
      if (r.kind === 'interrupted' && spokenThere) {
        const stop = this.stoppedThere(turn, spokenThere, run.map((x) => x.i), slots, again);
        for (const x of run) if (x.i < (stop.goOn ?? stop.cut)) playedEnglish.push(english[x.i] ?? fetched[x.i].line.text);
        if (stop.goOn === null) {
          this.turnEnglish = playedEnglish.concat(english[stop.cut] ?? fetched[stop.cut].line.text).filter(Boolean).join(' ');
          this.markUnplayed(slots, next);
          break;
        }
        i = stop.goOn;
        continue;
      }
      if (r.kind === 'interrupted') {
        // a line Ria plays herself: a run holds only that line
        const slot = slots[i];
        const full = resumingThisLine ? resume.audio : audio;
        const base = resumingThisLine ? resume.byteOffset : 0;
        const frameBytes = Math.max(1, bytesForMs(this.o.frameMs, fmt));
        const byteOffset = Math.min(full.length, Math.floor((base + bytesForMs(r.playedMs, fmt)) / frameBytes) * frameBytes);
        if (byteOffset >= full.length) {
          // all of it was played: it counts as said
          if (slot !== undefined) this.cutShort.delete(slot);
          this.dropResume();
          playedEnglish.push(english[i] ?? line.text);
          this.turnEnglish = playedEnglish.filter(Boolean).join(' ');
          this.markUnplayed(slots, next);
          break;
        }
        const totalMs = durationMs(full.length, fmt);
        if (slot !== undefined) this.cutShort.set(slot, { source: this.machinePending ? 'machine' : 'customer', playedMs: durationMs(byteOffset, fmt), totalMs });
        // a stop that turns out to be false goes on from here, once per line (see the top of the file)
        const mayResume = !this.machinePending && this.t.falseInterruptionMs > 0 && !resumed.has(i) && !this.ender.reason;
        this.pendingResume = mayResume ? {
          turn, lineIndex: i, line, ...(slot !== undefined ? { slot } : {}), audio: full, byteOffset, totalMs, fetched, resumed,
          deadline: this.stopCause === 'sound' ? this.clock.now() + this.t.falseInterruptionMs : null,
        } : null;
        this.bridgePending = false;
        this.turnEnglish = playedEnglish.concat(heardWordPrefix(english[i] ?? line.text, byteOffset / Math.max(1, full.length))).filter(Boolean).join(' ');
        this.markUnplayed(slots, next);
        break;
      }
      for (const { i: k } of run) playedEnglish.push(english[k] ?? fetched[k].line.text);
      if (resumingThisLine) {
        const slot = slots[i];
        if (slot !== undefined) this.cutShort.delete(slot);
        this.pendingResume = null;
      }
      // the customer spoke during a line that is always finished: their answer is taken now
      if (this.interruptAfterCurrentLine && yields) {
        this.markUnplayed(slots, next);
        this.turnEnglish = playedEnglish.filter(Boolean).join(' ');
        break;
      }
      i = next;
    }
    if (!this.pendingResume && playedEnglish.length === fetched.length) this.turnEnglish = playedEnglish.filter(Boolean).join(' ');
    this.currentNonInterruptible = false;
    this.bargeInNow = false;
  }

  /** The far end stopped Ria's voice because the customer spoke over her (see the top of the file). `run` holds the
      turn's indexes of the lines handed over together. `goOn` is null when the turn stops here (barge-in), or the index
      of the line to go on from in a turn said in full; `cut` is the line that was cut. */
  private stoppedThere(turn: Turn, far: FarEndVoice, run: number[], slots: (number | undefined)[], again: Set<number>): { goOn: number | null; cut: number } {
    const states = far.recent?.(run.length) ?? [];
    let c = states.findIndex((st) => st === 'cut');
    if (c < 0) c = Math.max(0, states.findIndex((st) => st !== 'done'));
    const k = run[c];
    const slot = slots[k];
    const full = turn.end || !turn.bargeIn || !this.t.allowBargeIn;
    this.log.info({ callId: this.o.callId, line: c + 1, of: run.length, fullTurn: !!full }, 'the customer spoke over a line the browser was saying');
    if (!full) {
      if (slot !== undefined) this.cutShort.set(slot, { source: 'customer' });
      for (const x of run.slice(c + 1)) { const s = slots[x]; if (s !== undefined) this.unplayed.add(s); }
      this.interrupted = true;
      return { goOn: null, cut: k };
    }
    /* a turn said in full: the lines after the cut one are handed over again (the far end dropped them); a cut line of
       the opening carries the AI and recording disclosure, so it is said again, once */
    if (!turn.end && !again.has(k)) {
      again.add(k);
      if (slot !== undefined) this.cutShort.set(slot, { source: 'again' });
      return { goOn: k, cut: k };
    }
    if (slot !== undefined && this.cutShort.get(slot)?.source !== 'again') this.cutShort.set(slot, { source: 'customer' });
    return { goOn: k + 1, cut: k };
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

  private async waitForCallerToFinish(): Promise<void> {
    while (this.listener.speaking) {
      const quiet = new Promise<void>((resolve) => { this.quietWaiter = resolve; });
      await this.ender.race(Promise.race([quiet, this.delay(this.t.maxUtteranceMs + this.t.endPauseMs + 250)]));
      this.quietWaiter = null;
    }
  }

  /** after: where the bridge goes in the transcript, right after the line it leads back into */
  private async speakFalseInterruptionBridge(after: number): Promise<void> {
    const line = this.o.falseInterruptionBridge?.(this.d.lang)
      ?? (this.d.lang === 'en' ? ENGLISH_FALSE_INTERRUPTION_BRIDGE : undefined);
    if (!line) return;
    try {
      const fetched = this.fetch(line);
      const la = await this.ender.race(this.within(fetched.promise, this.t.voiceTimeoutMs, 'voice'));
      const audio = this.toStream(la.audio, la.format);
      if (!this.wordsDrive && this.listener.speaking) await this.waitForCallerToFinish();
      if ((!this.wordsDrive && this.listener.speaking) || this.answerWaiting()) return;
      if (la.cached) this.usage.ttsCachedChars += la.chars;
      const at = this.sinceAnswer();
      this.emit('line', { key: line.key, lang: line.lang, text: line.text, speak: line.speak, personal: false, at, prepared: fetched.prepared, ...voicedOf(la) });
      this.notes.push({ after, item: { t: 'line', who: 'agent', text: line.text, key: line.key, lang: line.lang, at } });
      this.setState('speaking');
      this.currentNonInterruptible = true;
      this.bargeInNow = false;
      this.interruptAfterCurrentLine = false;
      const far = this.farEnd && voicedOf(la).voiced === false ? this.farEnd : null;
      await this.ender.race(far ? this.playSpokenThere(audio, far) : this.player.play(audio, this.o.stream.format));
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

  /** the script's next turn, or null to go on with this one (a false interruption: nothing was answered) */
  private async listenAndUnderstand(turn: Turn): Promise<Turn | null> {
    // utterances that are not answers do not stop this clock (see the top of the file)
    const until = this.clock.now() + this.listenFor(turn);
    let u: Utterance;
    let heard: Heard;
    let words: string;
    for (;;) {
      this.setState('listening');
      // after a stop by sound, words are waited for only until the false interruption's deadline
      const pr = this.pendingResume;
      const waitUntil = pr?.deadline != null ? Math.min(until, pr.deadline) : until;
      const next = await this.ender.race(this.nextUtterance(Math.max(0, waitUntil - this.clock.now())));
      if (this.machinePending) { this.dropResume(); await this.untilGreetingEnds(); return this.toVoicemail(); }
      if (!next && pr?.deadline != null && this.pendingResume === pr) return this.resumeAfterFalseInterruption(turn, 'no words came');
      if (!next) {
        this.dropResume();
        this.lastHeardSec = this.sinceAnswer();
        return this.step(() => this.d.silence());
      }
      u = next;
      this.setState('thinking');
      heard = await this.transcribe(u);
      // a provider may return only one of the two renderings: either is enough to understand
      words = heard.text.trim() ? heard.text : heard.english.trim() ? heard.english : '';
      const overlapped = this.overlappedAgent.has(u);
      if (noWords(words)) {
        // the sound that stopped her had no words: a false interruption
        if (this.pendingResume && overlapped) return this.resumeAfterFalseInterruption(turn, 'the sound had no words');
        this.log.info({ callId: this.o.callId, speechMs: u.speechMs, filler: words ? true : false, fromWords: u.words === true }, 'an utterance with no words was not taken as an answer; listening on');
        continue;
      }
      this.lastHeardSec = Math.max(0, (u.startedAt - this.o.answeredAt) / 1000);
      if (overlapped && (isBackchannel(words) || isBackchannel(heard.english))) {
        this.emitHeard(heard, words, null, null);
        if (this.pendingResume) return this.resumeAfterFalseInterruption(turn, 'a backchannel');
        // acknowledgements while Ria is speaking do not answer the script prompt
        this.note('A caller backchannel during Ria’s line was ignored.');
        continue;
      }
      if (isHoldRequest(words) || isHoldRequest(heard.english) || isHoldRequest(heard.text)) {
        this.dropResume();
        const resumed = await this.waitThroughHold();
        if (this.machinePending) continue;
        if (!resumed) {
          this.lastHeardSec = this.sinceAnswer();
          return this.step(() => this.d.silence());
        }
        this.queue.unshift(resumed);
        continue;
      }
      break;
    }
    if (this.requested) this.requested.answers++;
    heard = this.inContext(heard, words);
    const tc = heard.transcriptConfidence;
    const transcriptClear = tc == null || (Number.isFinite(tc) && tc >= this.t.transcriptConfidenceMin);
    if (typeof this.d.respond === 'function') {
      this.dropResume();
      this.followLanguage(heard);
      return this.respondTo(heard, words, transcriptClear);
    }
    /* the language the words are in is decided first, so the answer is understood in the language Ria will reply in
       (the call's language after the switch, not before it) */
    const spoken = this.spokenSwitch(heard);
    const nlu: NluResult = await this.ender.race(this.within(this.o.nlu.classify({
      heard, options: turn.expect, lang: spoken[0] ?? this.d.lang, lastLineEnglish: this.turnEnglish,
    }), this.t.nluTimeoutMs, 'understanding'));
    if (nlu.source === 'model') this.usage.llmCalls++;
    const option = nlu.intent ? turn.expect.find((x) => x.id === nlu.intent) : undefined;
    const confident = !!option && nlu.confidence >= this.t.minConfidence && transcriptClear;
    // a short, unclear sound that stopped Ria is not an answer either (a request for a language is)
    const realWords = Math.max(realWordCount(words), realWordCount(heard.english));
    if (this.pendingResume && this.overlappedAgent.has(u) && !nlu.data?.lang && realWords < 2 && nlu.confidence < this.t.minConfidence) {
      this.emitHeard(heard, words, nlu, null);
      return this.resumeAfterFalseInterruption(turn, 'a short unclear sound');
    }
    this.dropResume();
    /* a language the customer asked for ("Hindi mein baat karo") wins over the language the words are in (that
       request is in Hinglish); either way the switch comes before the answer is handled, so the reply is in it */
    const langBefore = this.d.lang;
    if (nlu.data?.lang) this.switchLanguage(nlu.data.lang, 'asked');
    else for (const l of spoken) if (this.switchLanguage(l, 'spoke')) break;
    // an answer that moved the call into another language is not a miss, even if it is still not understood
    const switched = this.d.lang !== langBefore;
    this.emitHeard(heard, words, nlu, confident ? option! : null);
    if (confident) {
      this.unclearRun = 0;
      this.understood = true;
      this.listener.disarmMachineChecks();
      const data: IntentData = { ...nlu.data, text: nlu.data?.text ?? words, confidence: nlu.data?.confidence ?? nlu.confidence };
      return this.step(() => this.d.handle(option!.id, data));
    }
    if (!switched) this.unclearRun++;
    return this.step(() => this.d.unclear(words));
  }

  /** The customer asked for a moment. Wait up to holdWaitMs, and no longer than holdMaxMs across repeated
      requests, then return the next real answer. Null: the wait ran out (or a machine answered). */
  private async waitThroughHold(): Promise<Utterance | null> {
    this.log.info({ callId: this.o.callId }, 'caller asked for a moment');
    const heldAt = this.clock.now();
    let remaining = Math.min(this.t.holdWaitMs, this.t.holdMaxMs);
    while (remaining > 0 && !this.machinePending) {
      this.setState('listening');
      const started = this.clock.now();
      const next = await this.ender.race(this.nextUtterance(remaining));
      if (this.machinePending || !next) return null;
      const nextHeard = await this.transcribe(next);
      const nextWords = nextHeard.text.trim() ? nextHeard.text : nextHeard.english.trim() ? nextHeard.english : '';
      if (noWords(nextWords)) {
        remaining = Math.max(0, remaining - (this.clock.now() - started));
        continue;
      }
      if (isHoldRequest(nextWords) || isHoldRequest(nextHeard.english) || isHoldRequest(nextHeard.text)) {
        remaining = Math.min(this.t.holdWaitMs, Math.max(0, this.t.holdMaxMs - (this.clock.now() - heldAt)));
        continue;
      }
      return next;
    }
    return null;
  }

  private emitHeard(heard: Heard, words: string, nlu: NluResult | null, option: { id: string; label: string } | null): void {
    this.emit('heard', {
      text: heard.text.trim() ? heard.text : words, english: heard.english, lang: heard.lang ?? null, at: this.lastHeardSec,
      intent: option?.id ?? null, label: option?.label ?? null,
      confidence: nlu?.confidence ?? 0, source: nlu?.source ?? null,
      transcriptConfidence: heard.transcriptConfidence ?? null,
      languageConfidence: heard.languageConfidence ?? heard.confidence ?? null,
      ...(heard.wordConfidence ? { wordConfidence: heard.wordConfidence } : {}),
    });
  }

  /** A false interruption (see the top of the file): the same turn goes on from where its cut line stopped, after the
      bridge line. The script engine is not asked: nothing was answered. */
  private resumeAfterFalseInterruption(turn: Turn, why: string): null {
    const pr = this.pendingResume!;
    pr.deadline = null;
    this.falseBargeIns++;
    this.note('A short backchannel or unclear sound was ignored while Ria resumed her line.', pr.slot !== undefined ? pr.slot + 1 : this.seen);
    this.warnOnFalseBargeInRate();
    this.bridgePending = true;
    this.turnEnglish = this.englishOf(turn);
    this.log.info({ callId: this.o.callId, line: pr.lineIndex + 1, of: turn.say.length, why }, 'Ria stopped for a sound that was not an answer; she goes on with her line');
    return null;
  }

  /** prompted agents: the dialogue answers the words itself (see the top of the file) */
  private async respondTo(heard: Heard, words: string, transcriptClear: boolean): Promise<Turn> {
    this.emit('heard', {
      text: heard.text.trim() ? heard.text : words, english: heard.english, lang: heard.lang ?? null, at: this.lastHeardSec,
      intent: 'free', label: null, confidence: 1, source: 'model',
      transcriptConfidence: heard.transcriptConfidence ?? null,
      languageConfidence: heard.languageConfidence ?? heard.confidence ?? null,
    });
    // words too unsure to act on are asked for again, as on a scripted call
    if (!transcriptClear) {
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

  /** How long to wait for an answer: on a turn with the usual wait, at most silenceRePromptMs, or the agent's own
      silence setting; a turn that waits longer than usual (the customer has to think of a time, or asked Ria to wait)
      keeps its longer wait. */
  private listenFor(turn: Turn): number {
    const agent = this.t.silenceMs;
    const usual = agent !== undefined && agent > 0 ? agent : Math.min(turn.listenMs || this.t.silenceRePromptMs, this.t.silenceRePromptMs);
    return Math.max(1, turn.listenMs > LISTEN_MS ? Math.max(turn.listenMs, usual) : usual);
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
      // words that took the turn are on the bus already: speech to text waits for nothing (BrowserHeardStt's `ready`)
      const opts: Parameters<SpeechToText['transcribe']>[2] & { ready?: boolean } = {
        langHint: this.d.lang, keyterms: this.o.sttKeyterms, callId: this.o.callId, spokenAt: u.startedAt,
        ...(this.o.langs ? { langs: this.o.langs } : {}), ...(u.words ? { ready: true } : {}),
      };
      heard = await this.ender.race(this.within(this.o.stt.transcribe(u.audio, u.format, opts), this.t.sttTimeoutMs, 'speech to text'));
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
        if (!this.listener.speaking) this.expire(w);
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
      ...(all.some((u) => u.words) ? { words: true } : {}),
    };
    if (all.some((u) => this.overlappedAgent.has(u))) this.overlappedAgent.add(merged);
    return merged;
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
    if (this.muted || this.userMuted || this.ender.reason || this.voicemail) return;
    // words while Ria plays a line herself: the customer spoke over her
    if (this.bargeInNow && !this.interrupted) {
      this.interrupted = true;
      this.stopCause = 'words';
      this.bargePending = false;
      this.player.interrupt();
    } else if (this.currentNonInterruptible) this.interruptAfterCurrentLine = true;
    // words already waiting are read with these (speech to text takes everything on the bus)
    if (this.queue.some((u) => u.words)) return;
    const now = this.clock.now();
    // spoken words are timed from the start of the sound they came from, when the detector heard it a moment ago
    const recent = source === 'speech' && (this.listener.speaking || now - this.soundEndedAt <= 5_000);
    const startedAt = recent ? Math.min(now, Math.max(this.soundStartedAt, now - 15_000)) : now;
    const u: Utterance = { audio: Buffer.alloc(0), format: this.o.stream.format, speechMs: 0, startedAt, cut: false, words: true };
    // over a line Ria plays herself (not one the far end speaks: the page lets only real words through)
    if (this.currentNonInterruptible || this.bargeInNow || (this.interrupted && this.stopCause !== null)) this.overlappedAgent.add(u);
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
    if (this.muted || this.userMuted || this.ender.reason) return;
    const watch = this.bargeInNow || this.bargePending;
    if (watch && rmsDb(frame, this.o.stream.format) > (this.t.vadThresholdDb ?? VAD_DEFAULTS.thresholdDb) - 3) this.lastLoudAt = this.clock.now();
    const wasSpeaking = this.listener.speaking;
    this.listener.push(frame);
    if (this.stateNow === 'listening') this.realtime?.sendAudio(frame);
    if (wasSpeaking && !this.listener.speaking) this.realtime?.flushAudio();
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
    this.currentStreamMeta = { eligible: this.stateNow === 'listening', gap: this.streamGap };
    if (this.wordsDrive) this.soundStartedAt = this.clock.now() - this.bargeMs;
    // where words drive the turn a sound is not an answer (it may be Ria's own voice from the speakers)
    if (this.currentNonInterruptible) { if (!this.wordsDrive) this.interruptAfterCurrentLine = true; return; }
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
      this.currentStreamMeta = null;
      this.soundStartedAt = u.startedAt;
      this.soundEnded();
      return;
    }
    if (this.player.playing || this.currentNonInterruptible || this.bargeInNow || this.interrupted) this.overlappedAgent.add(u);
    if (this.currentStreamMeta) this.utteranceStreamMeta.set(u, this.currentStreamMeta);
    this.currentStreamMeta = null; // never carried to a later utterance too short to confirm
    if (this.waiter) this.wake(u);
    else this.queue.push(u);
  }

  private onBlip(): void {
    this.bargePending = false;
    if (this.wordsDrive) { this.soundEnded(); return; }
    // Local VAD discarded this too-short sound. Drop any corresponding server-side final so it
    // cannot be paired with the next accepted utterance.
    if (this.stateNow !== 'listening') { if (this.waiter?.expired) this.wake(null); return; } // nothing was streamed
    this.currentStreamMeta = null;
    this.countRealtimeAudio();
    this.realtime?.restart();
    if (this.realtime) void this.realtime.ready.catch((e: unknown) => this.log.warn({ callId: this.o.callId, err: errorText(e) }, 'realtime speech recognition reconnect failed after a discarded blip'));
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
    // a language the provider is unsure of, or only words the call's languages borrow from each other ("okay",
    // "premium", "haan"): no step towards a switch, and the count starts again
    if (!this.showsLanguage(heard)) { this.otherLang = null; return []; }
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

  /** the words are evidence of the language the provider names: it is sure enough of it, and they are not only words
      any of the call's languages uses */
  private showsLanguage(heard: Heard): boolean {
    const confidence = heard.languageConfidence ?? heard.confidence;
    if (confidence !== undefined && (!Number.isFinite(confidence) || confidence < MIN_LANGUAGE_CONFIDENCE)) return false;
    const sample = (heard.text || heard.english).normalize('NFC').toLowerCase();
    return (sample.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).some((w) => !BORROWED.has(w));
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
    this.realtime?.setLanguage?.(lang);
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
    this.setState('ending');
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
  private note(text: string, after = this.seen): void {
    this.notes.push({ after, item: { t: 'note', text, kind: 'warn', at: this.sinceAnswer() } });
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
      // the part played is known for a line the session played; a line the far end said is kept whole
      const played = cut && cut.source !== 'again' && cut.playedMs !== undefined && cut.totalMs !== undefined ? cut.playedMs / Math.max(1, cut.totalMs) : null;
      const text = played !== null && it.t === 'line' && it.who === 'agent' ? heardWordPrefix(it.text, played) : it.text;
      if (played === null || text) out.push({ ...it, text, ...(at === undefined ? {} : { at: Math.round(at * 10) / 10 }) });
      if (cut) {
        out.push({
          t: 'note', kind: 'warn', at: Math.round((at ?? 0) * 10) / 10,
          text: cut.source === 'machine' ? 'An answering machine picked up, so Ria stopped this line and left the voicemail message.'
            : cut.source === 'again' ? 'The customer spoke over Ria during this line, so she said it again.'
              : played !== null ? 'The customer spoke over Ria; the transcript keeps a word-prefix estimate from playback time because exact word alignment is unavailable.'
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

  private emit(type: 'line' | 'heard' | 'partial' | 'speech_start' | 'speech_end' | 'stt_final' | 'state', data: Record<string, unknown>): void {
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
