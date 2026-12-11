/* Sarvam Saaras realtime WebSocket client. The wire format follows the documented realtime
   endpoint; call audio is sent in 100 ms chunks and never logged. */
import WebSocket from 'ws';
import type { LangCode } from '../../../core/kernel.js';
import type { AudioFormat, Heard, SpeechRecognitionStream, SpeechStreamProgress } from '../../contracts.js';
import { convertAudio } from '../../audio/convert.js';
import { hindiOrHinglish } from '../../nlu/detect-lang.js';
import { base, fromSarvamCode, nativeMode, toSarvamCode, type NativeMode } from './languages.js';
import { romanizeHindiPartial } from './romanize-hi.js';
import type { VoiceLogger } from '../http.js';

type Lane = 'text' | 'english';
interface LaneResult { text: string; lang?: LangCode; confidence?: number }
interface PendingFinal { text?: LaneResult; english?: LaneResult }

export interface SarvamRealtimeOptions {
  apiKey: string;
  baseUrl: string;
  format: AudioFormat;
  langHint?: LangCode;
  keyterms?: string[];
  output?: 'english' | 'both';
  /** let the provider detect the spoken language instead of sending the call's language */
  detectLanguage?: boolean;
  logger?: VoiceLogger;
  /** the Saaras model; saaras:v4 when unset */
  model?: string;
  /** the call's languages: with Hinglish among them Hindi is asked for in codemix and told from Hinglish */
  langs?: LangCode[];
  /** 'codemix' on every call, as an agent may ask */
  mode?: 'transcribe' | 'codemix';
}

const CONNECT_TIMEOUT_MS = 5_000;
const CHUNK_MS = 100;
const MAX_BUFFER_BYTES = 32_000;

export class SarvamRealtimeSpeechStream implements SpeechRecognitionStream {
  private readonly wireFormat: AudioFormat;
  private lanes: Lane[];
  private urls: Record<Lane, string>;
  private langHint?: LangCode;
  private textMode: NativeMode;
  private sockets = new Map<Lane, WebSocket>();
  private callbacks: Array<(p: { text: string; lang?: LangCode; atMs: number; speechStartedAtMs: number }) => void> = [];
  private progressCallbacks: Array<(event: SpeechStreamProgress) => void> = [];
  private gapCallbacks: Array<(gapMs: number) => void> = [];
  private pending = new Map<number, PendingFinal>();
  private finals: Heard[] = [];
  private waiter: { resolve: (h: Heard | null) => void; timer: ReturnType<typeof setTimeout> } | null = null;
  private connectPromise: Promise<void>;
  private audioBuffer: Buffer[] = [];
  private bufferedBytes = 0;
  private audioBytesSinceFinal = 0;
  private billedAudioSec = 0;
  private flushRequested = false;
  private gapStartedAt: number | null = null;
  private generation = 0;
  private intentionalClose = false;
  private closed = false;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private phraseStartedAt = performance.now();
  /** phrases the provider's VAD has opened and not yet finished */
  private openPhrases = 0;

  constructor(private readonly o: SarvamRealtimeOptions) {
    const rate: 8000 | 16000 = o.format.sampleRate === 8000 ? 8000 : 16000;
    this.wireFormat = o.format.sampleRate === rate && (o.format.encoding === 'mulaw' || rate === 16000)
      ? o.format
      : { encoding: 'pcm16', sampleRate: rate };
    this.langHint = o.langHint;
    this.lanes = o.output === 'english' || (!!o.langHint && base(o.langHint) === 'en') ? ['english'] : ['text', 'english'];
    this.textMode = nativeMode(o.langHint, (o.langs ?? []).map(base), o.mode);
    this.urls = {
      text: this.url(this.textMode, o.langHint),
      english: this.url('translate', o.langHint),
    };
    this.connectPromise = this.connect();
    // Callers also observe ready, but attach a handler here so a refused socket never becomes an
    // unhandled promise rejection if the media stream ends before the first phrase.
    void this.connectPromise.catch(() => undefined);
  }

  get ready(): Promise<void> { return this.connectPromise; }
  get audioSecSent(): number { return this.billedAudioSec; }

  sendAudio(frame: Buffer): void {
    // With no sockets (after a gap) the phrase is recovered from local audio by the REST path.
    if (this.closed || !frame.length || !this.sockets.size) return;
    this.flushRequested = false;
    let chunk = frame;
    if (this.wireFormat !== this.o.format) chunk = convertAudio(frame, this.o.format, this.wireFormat);
    this.audioBuffer.push(chunk);
    this.bufferedBytes += chunk.length;
    if (this.bufferedBytes > MAX_BUFFER_BYTES) {
      this.audioBuffer = [];
      this.bufferedBytes = 0;
      this.markGap();
      return;
    }
    const chunkBytes = Math.floor(this.wireFormat.sampleRate * (this.wireFormat.encoding === 'pcm16' ? 2 : 1) * CHUNK_MS / 1000);
    if (this.allOpen()) {
      while (this.bufferedBytes >= chunkBytes) this.sendBuffered(chunkBytes);
    }
  }

  flushAudio(): void {
    if (this.closed || !this.bufferedBytes) return;
    this.flushRequested = true;
    if (this.allOpen()) this.sendBuffered(this.bufferedBytes);
  }

  nextFinal(timeoutMs: number): Promise<Heard | null> {
    if (this.finals.length && !this.openPhrases) return Promise.resolve(this.takeFinals());
    if (this.closed) return Promise.resolve(null);
    if (this.waiter) return Promise.reject(new Error('only one realtime STT final can be awaited at a time'));
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.waiter = null;
        // a phrase still open would cut the answer short: the caller uses its own full audio instead
        this.discard();
        resolve(null);
      }, timeoutMs);
      this.waiter = { resolve, timer };
    });
  }

  onPartial(cb: (partial: { text: string; lang?: LangCode; atMs: number; speechStartedAtMs: number }) => void): void { this.callbacks.push(cb); }
  onProgress(cb: (event: SpeechStreamProgress) => void): void { this.progressCallbacks.push(cb); }
  onGap(cb: (gapMs: number) => void): void { this.gapCallbacks.push(cb); }

  setLanguage(lang: LangCode): void {
    if (this.closed || this.langHint === lang) return;
    this.langHint = lang;
    this.lanes = this.o.output === 'english' || base(lang) === 'en' ? ['english'] : ['text', 'english'];
    this.textMode = nativeMode(lang, (this.o.langs ?? []).map(base), this.o.mode);
    this.urls = { text: this.url(this.textMode, lang), english: this.url('translate', lang) };
    this.restart();
  }

  discard(): void {
    this.pending.clear();
    this.finals = [];
    this.openPhrases = 0;
  }

  restart(): void {
    if (this.closed) return;
    this.intentionalClose = true;
    this.closeSockets();
    this.discard();
    this.audioBuffer = [];
    this.bufferedBytes = 0;
    this.audioBytesSinceFinal = 0;
    this.flushRequested = false;
    this.generation++;
    this.intentionalClose = false;
    this.connectPromise = this.connect();
    void this.connectPromise.catch(() => undefined);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.intentionalClose = true;
    this.closeSockets();
    this.audioBuffer = [];
    this.bufferedBytes = 0;
    this.finals = [];
    this.pending.clear();
    if (this.waiter) {
      clearTimeout(this.waiter.timer);
      this.waiter.resolve(null);
      this.waiter = null;
    }
  }

  private url(mode: 'translate' | NativeMode, hint?: LangCode): string {
    const root = new URL(this.o.baseUrl);
    root.protocol = root.protocol === 'https:' ? 'wss:' : root.protocol === 'http:' ? 'ws:' : root.protocol;
    root.pathname = '/speech-to-text-realtime/ws';
    root.search = '';
    root.searchParams.set('model', this.o.model ?? 'saaras:v4');
    root.searchParams.set('stream_type', 'fast');
    root.searchParams.set('mode', mode);
    root.searchParams.set('endpointing', 'vad');
    root.searchParams.set('sample_rate', String(this.wireFormat.sampleRate));
    root.searchParams.set('encoding', this.wireFormat.encoding === 'mulaw' ? 'mulaw' : 'linear16');
    root.searchParams.set('language_code', !this.o.detectLanguage && hint ? toSarvamCode(hint) : 'auto');
    root.searchParams.set('silence_duration_ms', '700');
    root.searchParams.set('prefix_padding_ms', '300');
    root.searchParams.set('min_speech_duration_ms', '250');
    const keyterms = [...new Set((this.o.keyterms ?? []).map(t => t.trim()).filter(t => t.length >= 2 && t.length <= 64))].slice(0, 50);
    if (keyterms.length) root.searchParams.set('keyterms', keyterms.join(','));
    return root.toString();
  }

  private connect(): Promise<void> {
    const generation = ++this.generation;
    this.intentionalClose = false;
    const opens = this.lanes.map((lane) => this.openLane(lane, generation));
    const allOpen = Promise.all(opens).then(() => {
      if (generation !== this.generation || this.closed) throw new Error('realtime speech session was replaced');
      this.pingTimer = setInterval(() => {
        for (const socket of this.sockets.values()) if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ event: 'ping' }));
        }
      }, 20_000);
      this.pingTimer.unref?.();
      this.recovered();
      this.sendBufferedIfReady();
    });
    return allOpen;
  }

  private openLane(lane: Lane, generation: number): Promise<void> {
    const socket = new WebSocket(this.urls[lane], { headers: { 'API-SUBSCRIPTION-KEY': this.o.apiKey } });
    this.sockets.set(lane, socket);
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        if (generation === this.generation) this.markGap();
        try { socket.terminate(); } catch { /* already closed */ }
        reject(new Error('Sarvam realtime speech connection timed out'));
      }, CONNECT_TIMEOUT_MS);
      socket.on('open', () => {
        if (settled || generation !== this.generation) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      });
      socket.on('message', (data) => this.onMessage(lane, data.toString(), generation));
      socket.on('error', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          if (generation === this.generation) this.markGap();
          reject(new Error('Sarvam realtime speech connection failed'));
        } else if (generation === this.generation) this.markGap();
      });
      socket.on('close', () => {
        if (!this.intentionalClose && generation === this.generation && !this.closed) this.markGap();
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error('Sarvam realtime speech connection closed before opening'));
        }
      });
    });
  }

  private onMessage(lane: Lane, raw: string, generation: number): void {
    if (generation !== this.generation) return;
    let event: Record<string, unknown>;
    try { event = JSON.parse(raw) as Record<string, unknown>; } catch { return; }
    const primaryLane = this.lanes.includes('text') ? 'text' : 'english';
    if (lane === primaryLane && event.event === 'vad.speech_start') {
      this.phraseStartedAt = performance.now();
      this.openPhrases++;
      this.progress({ type: 'speech_start', atMs: this.phraseStartedAt, speechStartedAtMs: this.phraseStartedAt });
    }
    if (lane === primaryLane && event.event === 'vad.speech_end') {
      this.progress({ type: 'speech_end', atMs: performance.now(), speechStartedAtMs: this.phraseStartedAt });
    }
    if (event.event === 'transcript.partial' && lane === primaryLane) {
      const rawText = typeof event.text === 'string' ? event.text : '';
      const lang = this.lang(event.language ?? event.language_code) ?? this.langHint;
      // only a translit final is in Roman letters; codemix and transcribe finals keep the script they come in
      const text = this.textMode === 'translit' && lang && base(lang) === 'hi' ? romanizeHindiPartial(rawText) : rawText;
      if (text.trim()) {
        const partial = { text, atMs: performance.now(), speechStartedAtMs: this.phraseStartedAt,
          ...(lang ? { lang } : {}) };
        for (const cb of this.callbacks) { try { cb(partial); } catch { /* consumer callback is isolated */ } }
        this.progress({ type: 'partial', ...partial });
      }
      return;
    }
    if (event.event === 'transcript.final') {
      const idx = typeof event.utterance_idx === 'number' ? event.utterance_idx : 0;
      const result: LaneResult = {
        text: typeof event.text === 'string' ? event.text.trim() : '',
        ...(this.lang(event.language ?? event.language_code) ? { lang: this.lang(event.language ?? event.language_code) } : {}),
        ...(typeof event.language_confidence === 'number' ? { confidence: event.language_confidence } : {}),
      };
      const pending = this.pending.get(idx) ?? {};
      pending[lane] = result;
      this.pending.set(idx, pending);
      this.completeIfReady(idx, pending);
      return;
    }
    if (event.event === 'error' && event.fatal === true) this.markGap();
  }

  private completeIfReady(idx: number, p: PendingFinal): void {
    if ((this.lanes.includes('text') && !p.text) || (this.lanes.includes('english') && !p.english)) return;
    this.pending.delete(idx);
    this.openPhrases = Math.max(0, this.openPhrases - 1);
    const textResult = p.text;
    const englishResult = p.english;
    const hint = this.langHint ? base(this.langHint) : undefined;
    const said = textResult?.lang ?? englishResult?.lang ?? (hint === 'hg' ? 'hi' : this.langHint);
    // as the REST request decides it: without the call's languages, the language it is in now stands for them
    const langs = (this.o.langs ?? []).map(base);
    const lang = hindiOrHinglish(said, textResult?.text ?? '', langs.length ? langs : hint ? [hint] : [], hint);
    const english = englishResult?.text ?? textResult?.text ?? '';
    const text = lang && base(lang) !== 'en' ? textResult?.text ?? english : english;
    const duration = this.audioBytesSinceFinal / (this.wireFormat.sampleRate * (this.wireFormat.encoding === 'pcm16' ? 2 : 1));
    this.audioBytesSinceFinal = 0;
    const heard: Heard = {
      text,
      english,
      lang,
      ...(textResult?.confidence !== undefined || englishResult?.confidence !== undefined
        ? { confidence: textResult?.confidence ?? englishResult?.confidence } : {}),
      audioSec: duration * this.lanes.length,
      ms: Math.round(performance.now() - this.phraseStartedAt),
    };
    this.progress({ type: 'final', atMs: performance.now(), speechStartedAtMs: this.phraseStartedAt, heard });
    this.resolveFinal(heard);
  }

  private progress(event: SpeechStreamProgress): void {
    for (const cb of this.progressCallbacks) { try { cb(event); } catch { /* consumer callback is isolated */ } }
  }

  private resolveFinal(heard: Heard): void {
    this.finals.push(heard);
    if (this.waiter && !this.openPhrases) {
      clearTimeout(this.waiter.timer);
      this.waiter.resolve(this.takeFinals());
      this.waiter = null;
    }
  }

  /** The provider splits at shorter pauses than the call does, so one answer may be several phrases. */
  private takeFinals(): Heard {
    const all = this.finals.splice(0);
    if (all.length === 1) return all[0];
    const join = (key: 'text' | 'english') => all.map((h) => h[key]).filter(Boolean).join(' ');
    return { ...all[all.length - 1], text: join('text'), english: join('english'), audioSec: all.reduce((n, h) => n + h.audioSec, 0) };
  }

  private allOpen(): boolean {
    return this.sockets.size > 0 && [...this.sockets.values()].every(s => s.readyState === WebSocket.OPEN);
  }

  private sendBuffered(minBytes: number): void {
    if (!this.sockets.size || [...this.sockets.values()].some(s => s.readyState !== WebSocket.OPEN)) {
      // During the initial handshake, hold only a small bounded window; after a disconnection the
      // current phrase is recovered from local audio by the REST path instead of replayed late.
      if (this.sockets.size && [...this.sockets.values()].some(s => s.readyState === WebSocket.CLOSED || s.readyState === WebSocket.CLOSING)) {
        this.audioBuffer = [];
        this.bufferedBytes = 0;
        this.markGap();
      }
      return;
    }
    const all = Buffer.concat(this.audioBuffer, this.bufferedBytes);
    const send = all.subarray(0, minBytes);
    const rest = all.subarray(minBytes);
    this.audioBuffer = rest.length ? [rest] : [];
    this.bufferedBytes = rest.length;
    const message = JSON.stringify({ event: 'audio_input', audio: send.toString('base64') });
    for (const socket of this.sockets.values()) socket.send(message);
    this.audioBytesSinceFinal += send.length;
    this.billedAudioSec += (send.length / (this.wireFormat.sampleRate * (this.wireFormat.encoding === 'pcm16' ? 2 : 1))) * this.lanes.length;
  }

  private sendBufferedIfReady(): void {
    const chunkBytes = Math.floor(this.wireFormat.sampleRate * (this.wireFormat.encoding === 'pcm16' ? 2 : 1) * CHUNK_MS / 1000);
    if (this.allOpen()) {
      while (this.bufferedBytes >= chunkBytes) this.sendBuffered(chunkBytes);
      if (this.flushRequested && this.bufferedBytes) this.sendBuffered(this.bufferedBytes);
    }
  }

  private markGap(): void {
    if (this.closed || this.intentionalClose) return;
    if (this.gapStartedAt !== null) return;
    this.gapStartedAt = performance.now();
    for (const cb of this.gapCallbacks) { try { cb(0); } catch { /* consumer callback is isolated */ } }
    this.o.logger?.warn?.({ provider: 'Sarvam', stream: 'realtime' }, 'speech recognition stream gap');
    this.clearPing();
    this.intentionalClose = true;
    this.closeSockets();
    this.intentionalClose = false;
    this.audioBuffer = [];
    this.bufferedBytes = 0;
    this.audioBytesSinceFinal = 0;
    this.discard();
    if (this.waiter) {
      clearTimeout(this.waiter.timer);
      this.waiter.resolve(null);
      this.waiter = null;
    }
  }

  private recovered(): void {
    if (this.gapStartedAt === null) return;
    // onGap(0) means "disconnected", so a recovery is never reported as 0 ms
    const ms = Math.max(1, Math.round(performance.now() - this.gapStartedAt));
    this.gapStartedAt = null;
    for (const cb of this.gapCallbacks) { try { cb(ms); } catch { /* consumer callback is isolated */ } }
    this.o.logger?.warn?.({ provider: 'Sarvam', stream: 'realtime', gapMs: ms }, 'speech recognition stream reconnected');
  }

  private closeSockets(): void {
    this.clearPing();
    for (const socket of this.sockets.values()) {
      try { if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) socket.close(); } catch { /* already closed */ }
    }
    this.sockets.clear();
  }

  private clearPing(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  private lang(value: unknown): LangCode | undefined {
    if (typeof value !== 'string') return undefined;
    return fromSarvamCode(value);
  }
}
