/* The customer's side of the call: every frame the carrier sends goes through the
   voice-activity detector. Only the utterances it cuts out are kept (and later sent to speech
   to text); noise and short blips are dropped here. */
import type { AudioFormat } from '../contracts.js';
import { createVad, type Vad } from '../audio/index.js';
import { convertAudio } from '../audio/convert.js';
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
}

export interface ListenerEvents {
  /** confirmed speech (lasted bargeInMs) */
  onSpeech(): void;
  onUtterance(u: Utterance): void;
  onMachine(why: 'long_greeting' | 'beep'): void;
  /** speech too short to be an answer was dropped */
  onBlip(): void;
}

export class Listener {
  private static readonly analysisFormat: AudioFormat = { encoding: 'pcm16', sampleRate: 16000 };
  private static readonly analysisFrameMs = 32;
  private vad: Vad;
  private beep: BeepDetector;
  private speechStartedAt: number | null = null;
  private confirmTimer: TimerId | null = null;
  private machineArmed = true;
  private answeredAt: number;
  private vadBaseAt: number;
  private activeEndPauseMs: number;

  constructor(private format: AudioFormat, private clock: Clock, private t: ListenerTuning, private ev: ListenerEvents, frameMs: number) {
    this.vadBaseAt = clock.now();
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
  }

  get speaking(): boolean { return this.vad.speaking; }

  /** update endpointing at the next turn boundary without dropping buffered audio */
  setEndPauseMs(ms: number): void {
    this.vad.setHangMs(ms);
    this.activeEndPauseMs = ms;
  }

  /** the customer has been understood once: from now on a long utterance is just a long answer */
  disarmMachineChecks(): void { this.machineArmed = false; }

  push(frame: Buffer): void {
    const now = this.clock.now();
    if (this.machineArmed && now - this.answeredAt <= this.t.beepWindowMs && this.beep.push(frame)) {
      this.machineArmed = false;
      this.ev.onMachine('beep');
      return;
    }
    const analysisFrame = convertAudio(frame, this.format, Listener.analysisFormat);
    for (const e of this.vad.push(analysisFrame)) {
      if (e.type === 'speech_start') {
        this.speechStartedAt = this.vadBaseAt + e.atMs;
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

  /** drop whatever was heard so far (Ria starts listening afresh) */
  reset(): void {
    this.vad.reset();
    this.vadBaseAt = this.clock.now();
    this.speechStartedAt = null;
    if (this.confirmTimer !== null) { this.clock.clearTimeout(this.confirmTimer); this.confirmTimer = null; }
  }

  close(): void {
    if (this.confirmTimer !== null) { this.clock.clearTimeout(this.confirmTimer); this.confirmTimer = null; }
  }
}
