/* The customer's side of the call: every frame the carrier sends goes through the
   voice-activity detector. Only the utterances it cuts out are kept (and later sent to speech
   to text); noise and short blips are dropped here. */
import type { AudioFormat } from '../contracts.js';
import { createVad, type Vad } from '../audio/index.js';
import { convertAudio } from '../audio/convert.js';
import { createLocalVad, type VadBackend } from '../audio/local-vad.js';
import type { Clock, TimerId } from '../runtime/clock.js';
import { BeepDetector } from './machine.js';

export interface Utterance {
  audio: Buffer;
  format: AudioFormat;
  /** length of the speech itself, without pre-roll and tail */
  speechMs: number;
  /** when the customer started speaking (clock ms) */
  startedAt: number;
  /** cut at the maximum length rather than at a pause */
  cut: boolean;
  /** not sound but the customer's words, which arrived from their browser (see call-session.ts: words drive the turn) */
  words?: boolean;
}

export interface ListenerTuning {
  /** silence that ends an utterance */
  endPauseMs: number;
  /** an utterance is cut here */
  maxUtteranceMs: number;
  /** speech shorter than this is a blip and is ignored */
  minSpeechMs: number;
  /** speech must last this long before Ria stops for an interruption */
  bargeInMs: number;
  /** speech that starts within this time of the answer and runs on for machineGreetingMs
      without a pause is an answering-machine greeting (a person waits to hear who is calling) */
  machineStartMs: number;
  machineGreetingMs: number;
  /** listen for a voicemail beep during the first part of the call */
  beepWindowMs: number;
  /** passed to the detector */
  vadThresholdDb?: number;
  /** minimum time a candidate must stay active; defaults to 200 ms */
  vadStartMs?: number;
  /** audio retained before confirmed speech; defaults to 250 ms */
  vadPreRollMs?: number;
  /** Silero entry probability; defaults to 0.5 */
  vadStartThreshold?: number;
  /** Silero exit probability; defaults to 0.35 */
  vadEndThreshold?: number;
  /** 'auto' (default) uses Silero, then WebRTC; 'energy' needs no model (synthetic test audio) */
  vadBackend?: 'auto' | 'energy';
  /** WebRTC VAD aggressiveness used only when Silero cannot load */
  webRtcVadMode?: 0 | 1 | 2 | 3;
}

export interface ListenerEvents {
  /** confirmed speech (lasted bargeInMs) */
  onSpeech(): void;
  onUtterance(u: Utterance): void;
  onMachine(why: 'long_greeting' | 'beep'): void;
  /** speech too short to be an answer was dropped */
  onBlip(): void;
  /** The selected local detector, and the reason for any fallback. */
  onVadBackend?(backend: VadBackend, fallbackReason?: string): void;
}

export class Listener {
  private static readonly analysisFormat: AudioFormat = { encoding: 'pcm16', sampleRate: 16000 };
  private static readonly analysisFrameMs = 32;
  private vad: Vad;
  private vadReady = false;
  private backendLocked = false;
  private closed = false;
  private pendingAudio: { audio: Buffer; at: number }[] = [];
  private pendingAudioBytes = 0;
  private beep: BeepDetector;
  private speechStartedAt: number | null = null;
  private confirmTimer: TimerId | null = null;
  private machineArmed = true;
  private answeredAt: number;
  /** audio given to the detector since it was last reset; detector event times count from there */
  private analysedMs = 0;
  private activeEndPauseMs: number;
  private pendingProviderEnd = false;

  constructor(private format: AudioFormat, private clock: Clock, private t: ListenerTuning, private ev: ListenerEvents, frameMs: number) {
    this.activeEndPauseMs = t.endPauseMs;
    this.vad = createVad({
      format: Listener.analysisFormat,
      frameMs: Listener.analysisFrameMs,
      hangMs: t.endPauseMs,
      maxUtteranceMs: t.maxUtteranceMs,
      startMs: t.vadStartMs ?? 200,
      preRollMs: t.vadPreRollMs ?? 250,
      ...(t.vadThresholdDb !== undefined ? { thresholdDb: t.vadThresholdDb } : {}),
    });
    this.beep = new BeepDetector({ format });
    this.answeredAt = clock.now();
    void frameMs;

    if (t.vadBackend === 'energy') { this.vadReady = true; return; }

    void createLocalVad({
      format: Listener.analysisFormat,
      frameMs: Listener.analysisFrameMs,
      hangMs: t.endPauseMs,
      maxUtteranceMs: t.maxUtteranceMs,
      startMs: t.vadStartMs ?? 200,
      preRollMs: t.vadPreRollMs ?? 250,
      startThreshold: t.vadStartThreshold ?? 0.5,
      endThreshold: t.vadEndThreshold ?? 0.35,
      ...(t.vadThresholdDb !== undefined ? { thresholdDb: t.vadThresholdDb } : {}),
      ...(t.webRtcVadMode !== undefined ? { webRtcMode: t.webRtcVadMode } : {}),
    }).then((runtime) => {
      if (this.closed || this.backendLocked) { runtime.vad.close?.(); return; }
      this.vad.close?.();
      this.vad = runtime.vad;
      this.vad.setHangMs(this.activeEndPauseMs);
      this.vadReady = true;
      this.ev.onVadBackend?.(runtime.backend, runtime.fallbackReason);
      const queued = this.pendingAudio;
      this.pendingAudio = [];
      this.pendingAudioBytes = 0;
      for (const item of queued) this.processAnalysisAudio(item.audio, item.at);
      if (this.pendingProviderEnd) this.endSpeech();
    }).catch((error: unknown) => {
      // The selector already handles both model failures. This last guard is
      // for unexpected module/runtime errors and preserves the energy fallback.
      if (this.closed || this.backendLocked) return;
      this.vadReady = true;
      this.ev.onVadBackend?.('energy', error instanceof Error ? error.message : String(error));
      const queued = this.pendingAudio;
      this.pendingAudio = [];
      this.pendingAudioBytes = 0;
      for (const item of queued) this.processAnalysisAudio(item.audio, item.at);
      if (this.pendingProviderEnd) this.endSpeech();
    });
  }

  get speaking(): boolean { return this.vad.speaking; }

  /** update endpointing at the next turn boundary without dropping buffered audio */
  setEndPauseMs(ms: number): void {
    if (this.closed) return;
    this.vad.setHangMs(ms);
    this.activeEndPauseMs = ms;
  }

  /** Honor the speech-end boundary reported by the streaming recognizer when available. */
  endSpeech(): void {
    if (this.closed) return;
    // Prompt-specific 900 ms / 2 s boundaries are intentionally longer than the
    // provider's generic EOU and must remain authoritative.
    if (this.activeEndPauseMs > this.t.endPauseMs) { this.pendingProviderEnd = false; return; }
    if (!this.vadReady) { this.pendingProviderEnd = true; return; }
    this.pendingProviderEnd = false;
    if (!this.vad.speaking) return;
    this.processVadEvents(this.vad.flush(), this.clock.now());
  }

  /** the customer has been understood once: from now on a long utterance is just a long answer */
  disarmMachineChecks(): void { this.machineArmed = false; }

  push(frame: Buffer): void {
    if (this.closed) return;
    const now = this.clock.now();
    if (this.machineArmed && now - this.answeredAt <= this.t.beepWindowMs && this.beep.push(frame)) {
      this.machineArmed = false;
      this.ev.onMachine('beep');
      return;
    }
    const analysisFrame = convertAudio(frame, this.format, Listener.analysisFormat);
    if (!this.vadReady) {
      this.pendingAudio.push({ audio: analysisFrame, at: now });
      this.pendingAudioBytes += analysisFrame.length;
      // A model initializer should finish while the opening prompt is playing.
      // Cap queued PCM to avoid unbounded memory if the local WASM runtime fails
      // to settle; use the known energy detector for this call if that happens.
      const queueLimit = Math.max(5_000, this.t.maxUtteranceMs) * 32;
      if (this.pendingAudioBytes >= queueLimit) this.useEnergyFallback('Local VAD initialization exceeded the audio queue limit');
      return;
    }
    this.processAnalysisAudio(analysisFrame, now);
  }

  private processAnalysisAudio(analysisFrame: Buffer, now: number): void {
    this.analysedMs += analysisFrame.length / 32; // 16 kHz PCM16
    this.processVadEvents(this.vad.push(analysisFrame), now);
  }

  private processVadEvents(events: ReturnType<Vad['push']>, now: number): void {
    for (const e of events) {
      if (e.type === 'speech_start') {
        this.speechStartedAt = now - Math.max(0, this.analysedMs - e.atMs);
        if (this.confirmTimer !== null) this.clock.clearTimeout(this.confirmTimer);
        const remaining = Math.max(0, this.t.bargeInMs - (now - this.speechStartedAt));
        this.confirmTimer = this.clock.setTimeout(() => {
          this.confirmTimer = null;
          if (this.vad.speaking) this.ev.onSpeech();
        }, remaining);
      } else {
        const started = this.speechStartedAt ?? now;
        this.speechStartedAt = null;
        if (this.confirmTimer !== null) { this.clock.clearTimeout(this.confirmTimer); this.confirmTimer = null; }
        // speech runs from the confirmed start to the last loud frame
        const speechMs = Math.max(0, now - started - (e.reason === 'silence' ? this.activeEndPauseMs : 0));
        if (speechMs < this.t.minSpeechMs) { this.ev.onBlip(); continue; }
        this.ev.onUtterance({ audio: e.audio, format: Listener.analysisFormat, speechMs, startedAt: started, cut: e.reason === 'max_length' });
      }
    }
    if (this.machineArmed && this.speechStartedAt !== null && this.speechStartedAt - this.answeredAt <= this.t.machineStartMs
      && now - this.speechStartedAt >= this.t.machineGreetingMs) {
      this.machineArmed = false;
      this.ev.onMachine('long_greeting');
    }
  }

  private useEnergyFallback(reason: string): void {
    if (this.closed || this.vadReady) return;
    this.backendLocked = true;
    this.vadReady = true;
    this.vad.reset();
    this.ev.onVadBackend?.('energy', reason);
    const queued = this.pendingAudio;
    this.pendingAudio = [];
    this.pendingAudioBytes = 0;
    for (const item of queued) this.processAnalysisAudio(item.audio, item.at);
    if (this.pendingProviderEnd) this.endSpeech();
  }

  /** drop whatever was heard so far (Ria starts listening afresh) */
  reset(): void {
    this.vad.reset();
    this.pendingAudio = [];
    this.pendingAudioBytes = 0;
    this.pendingProviderEnd = false;
    this.analysedMs = 0;
    this.speechStartedAt = null;
    if (this.confirmTimer !== null) { this.clock.clearTimeout(this.confirmTimer); this.confirmTimer = null; }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.pendingAudio = [];
    this.pendingAudioBytes = 0;
    if (this.confirmTimer !== null) { this.clock.clearTimeout(this.confirmTimer); this.confirmTimer = null; }
    this.vad.close?.();
  }
}
