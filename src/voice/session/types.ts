/* Settings and inputs of one call session. */
import type { CallReport, Dialogue, LangCode, SpokenLine } from '../../core/kernel.js';
import type { MediaStream, Nlu, SpeechToText, Voice } from '../contracts.js';
import type { Clock } from '../runtime/clock.js';
import type { VoiceLog } from '../runtime/log.js';
import type { ListenerTuning } from './listener.js';
import type { SaveRecording } from './recorder.js';

export interface SessionTuning extends ListenerTuning {
  /** endpoint pause after a yes/no question; default 400 ms */
  yesNoEndPauseMs: number;
  /** endpoint pause after an open question; default 900 ms */
  openQuestionEndPauseMs: number;
  /** maximum pause between groups while collecting a number/address; default 2 s */
  numberGroupPauseMs: number;
  /** audio queued at the carrier ahead of what is being heard */
  leadMs: number;
  /** longest wait for the carrier to confirm that a line has finished playing */
  drainGraceMs: number;
  /** the call is ended after this long whatever is happening */
  maxCallMs: number;
  /** consecutive turns the customer was not understood (the script hands over before this; this is the backstop) */
  maxUnclearTurns: number;
  /** turns in one call (backstop against a loop) */
  maxTurns: number;
  /** an intent below this confidence is treated as unclear */
  minConfidence: number;
  /** a transcript below this confidence is re-asked as unclear; omitted provider scores do not block an answer */
  transcriptConfidenceMin: number;
  /** utterances in a row in another of the call's languages before Ria follows the customer (the agent's "Follow
      the customer's language": 1 or 2); 0: she never follows by herself, only when the customer asks for a language */
  langSwitchAfter: number;
  /** longest wait for each provider */
  sttTimeoutMs: number;
  voiceTimeoutMs: number;
  nluTimeoutMs: number;
  transferTimeoutMs: number;
  /** while the customer listens, speaks and is transcribed, get the audio of the lines Ria will most
      likely say next (the script engine's likely() and peek()), so her reply can start as soon as the
      answer is understood. Off: each turn's audio is requested only once the answer is known. */
  prepareAhead: boolean;
  /** how many of the likely answers are prepared for: 1 or 2 */
  prepareAnswers: number;
  /** the second answer's personal lines are prepared only when they come to no more than this many
      characters (each is paid for even if never said); its fixed lines are always prepared */
  prepareSecondMaxChars: number;
  /** line keys that finish before a queued customer answer is handled */
  nonInterruptibleLineKeys: string[];
  /** the longest wait for an answer before the script gets its gentle silence prompt, on a turn with the usual wait; a
      turn that waits longer (a time to think of, a hold) and the agent's own silence setting (silenceMs) keep theirs */
  silenceRePromptMs: number;
  /** patient wait after a caller asks for a moment */
  holdWaitMs: number;
  /** maximum time spent extending repeated hold requests */
  holdMaxMs: number;
  /** a link that drops for less than this comes back as the same call (RR-225); longer and the call ends */
  reconnectGraceMs: number;
  /** false: the customer never interrupts Ria (an agent with "allow interruptions" off); the turn's own
      bargeIn still applies when true */
  allowBargeIn: boolean;
  /** prompted agents: longest wait for the dialogue's answer (language model and tools) before Ria says
      the dialogue's fixed "say it again" line and listens again */
  respondTimeoutMs: number;
  /** the agent's silence before Ria checks the customer is there, ms; replaces the usual wait (a turn that waits
      longer, such as asking for a time, keeps its own). Unset: the script and silenceRePromptMs decide. */
  silenceMs?: number;
  /** a line the far end speaks itself (FarEndVoice): after the estimated silence, how long to wait for the far end
      to start speaking it before going on, ms */
  farEndStartMs: number;
  /** and how long to wait, after the estimate, for the far end to finish a line it has started, ms */
  farEndMaxMs: number;
  /** words drive the turn (a far end that sends the customer's words, read by the browser's speech to text): when the
      time to answer is up just as the customer stopped making sound, how long to wait for their words before Ria
      takes it as silence, ms */
  wordsGraceMs: number;
  /** the least speech that stops Ria on a line she plays herself (a recording over the call audio), ms, whatever
      bargeInMs says: LiveKit agents' interruption minDuration. A recognised word from the customer's browser stops her
      at once. bargeInMs above this is kept. */
  minBargeInMs: number;
  /** a line Ria plays herself, stopped by sound alone (no words yet): when no words come within this, ms, the stop
      was a false interruption (a cough, a door, a fan) and she goes on with the cut line from where she stopped
      (LiveKit agents' falseInterruptionTimeout with resumeFalseInterruption). An utterance with no words or a
      backchannel that ends sooner resumes her too. 0: she never resumes a cut line */
  falseInterruptionMs: number;
}

/** where the last line the far end was asked to speak itself is; 'stopped': the customer spoke over a line of the
    queue and the far end stopped speaking (barge-in), so this line was cut or never said */
export type FarEndLine = 'none' | 'queued' | 'speaking' | 'done' | 'stopped';
/** one line the far end was asked to speak: 'cut' is the line it stopped when the customer spoke over it, 'dropped' a
    line queued behind that one, never said */
export type FarEndLineState = 'queued' | 'speaking' | 'done' | 'cut' | 'dropped';

/** A far end that speaks some of Ria's lines itself, found on the call's MediaStream as `farEnd`: a browser call with
    offline speech, where the customer's browser says a line the voice pack has no recording of while the session
    plays a silence of estimated length (the LiveKit carrier, browser mode; see livekit/browser-voice.ts). Its
    presence also says the far end is a person's browser, never an answering machine. */
export interface FarEndVoice {
  /** the far end has said at least once in this call when it speaks (a page of an older build never does) */
  readonly reports: boolean;
  /** the last line sent to be spoken there: none yet, sent but not started, being spoken, or done */
  lastLine(): FarEndLine;
  /** cb is called on every change; the function returned stops the calls */
  onChange(cb: () => void): () => void;
  /** the states of the last n lines sent to be spoken there, oldest first (which line of a turn was cut) */
  recent?(n: number): FarEndLineState[];
  /** cb is called when the customer's final words arrive from the far end (they are on the bus the speech to text
      reads already); while anyone listens, the far end sends no sound in place of typed words */
  onWords?(cb: (w: { source: 'speech' | 'typed' }) => void): () => void;
}

export const SESSION_DEFAULTS: SessionTuning = {
  endPauseMs: 600,
  maxUtteranceMs: 15_000,
  minSpeechMs: 250,
  bargeInMs: 500,
  vadStartMs: 200,
  vadPreRollMs: 250,
  yesNoEndPauseMs: 400,
  openQuestionEndPauseMs: 900,
  numberGroupPauseMs: 2_000,
  machineStartMs: 3_000,
  machineGreetingMs: 5_000,
  beepWindowMs: 30_000,
  leadMs: 60,
  drainGraceMs: 1_500,
  maxCallMs: 10 * 60_000,
  maxUnclearTurns: 4,
  maxTurns: 60,
  minConfidence: 0.6,
  transcriptConfidenceMin: 0.6,
  langSwitchAfter: 1,
  sttTimeoutMs: 15_000,
  voiceTimeoutMs: 15_000,
  nluTimeoutMs: 10_000,
  transferTimeoutMs: 15_000,
  prepareAhead: true,
  prepareAnswers: 2,
  prepareSecondMaxChars: 80,
  nonInterruptibleLineKeys: ['open1', 'open2', 'quoteChosen'],
  silenceRePromptMs: 5_000,
  holdWaitMs: 45_000,
  holdMaxMs: 60_000,
  reconnectGraceMs: 5_000,
  allowBargeIn: true,
  respondTimeoutMs: 12_000,
  farEndStartMs: 3_000,
  farEndMaxMs: 15_000,
  wordsGraceMs: 1_500,
  minBargeInMs: 500,
  falseInterruptionMs: 2_000,
};

export type SessionEventType = 'line' | 'heard' | 'partial' | 'speech_start' | 'speech_end' | 'stt_final' | 'barge_in' | 'audio_played' | 'state';

export interface CallSessionOptions {
  callId: string;
  policyNo: string;
  stream: MediaStream;
  dialogue: Dialogue;
  voice: Voice;
  stt: SpeechToText;
  /** scoped to this call; never added to the provider's shared configuration */
  sttKeyterms?: string[];
  nlu: Nlu;
  clock: Clock;
  /** when dialling started and when the call was answered (clock ms) */
  startedAt: number;
  answeredAt: number;
  /** the carrier's frame length */
  frameMs: number;
  hangup(): Promise<void>;
  /** blind transfer through the carrier; absent when the carrier cannot transfer */
  transfer?: (to: string) => Promise<void>;
  /** the number a transfer goes to (the broker's team) */
  transferTo?: string;
  /** the agent has transfers switched off: a handover ends the call and the team gets it, with no transfer tried */
  transferOff?: boolean;
  /** the carrier already said a machine answered */
  machineAtAnswer?: boolean;
  onEvent?: (type: SessionEventType, data: Record<string, unknown>) => void;
  tuning?: Partial<SessionTuning>;
  /** the languages Ria may speak on this call (DialogueInput.langs): she switches only among these. Absent: any
      language the script engine accepts */
  langs?: LangCode[];
  /** set to record the call */
  record?: SaveRecording;
  /** the script's closing line in a language, said when the call must end early (from the language pack) */
  closingLine?: (lang: LangCode) => SpokenLine | undefined;
  /** an approved short bridge line after a false interruption, when the script has one for this language */
  falseInterruptionBridge?: (lang: LangCode) => SpokenLine | undefined;
  log?: VoiceLog;
}

export type { CallReport };
