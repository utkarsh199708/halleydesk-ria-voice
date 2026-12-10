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
  /** utterances in a row in another language before Ria follows the customer */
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
  /** time without speech before the script gets its gentle silence prompt */
  silenceRePromptMs: number;
  /** patient wait after a caller asks for a moment */
  holdWaitMs: number;
  /** maximum time spent extending repeated hold requests */
  holdMaxMs: number;
  /** a link that drops for less than this comes back as the same call (RR-225); longer and the call ends */
  reconnectGraceMs: number;
}

export const SESSION_DEFAULTS: SessionTuning = {
  endPauseMs: 600,
  maxUtteranceMs: 15_000,
  minSpeechMs: 250,
  bargeInMs: 300,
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
  langSwitchAfter: 2,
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
  /** the carrier already said a machine answered */
  machineAtAnswer?: boolean;
  onEvent?: (type: SessionEventType, data: Record<string, unknown>) => void;
  tuning?: Partial<SessionTuning>;
  /** set to record the call */
  record?: SaveRecording;
  /** the script's closing line in a language, said when the call must end early (from the language pack) */
  closingLine?: (lang: LangCode) => SpokenLine | undefined;
  /** an approved short bridge line after a false interruption, when the script has one for this language */
  falseInterruptionBridge?: (lang: LangCode) => SpokenLine | undefined;
  log?: VoiceLog;
}

export type { CallReport };
