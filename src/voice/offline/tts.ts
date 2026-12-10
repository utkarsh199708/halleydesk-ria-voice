/* Ria's voice from the recorded voice pack, for a demo without a speech-provider key.

   Only lines that were recorded can be heard. A line the pack does not have (a personal line with a name or
   amount that was never recorded, or new wording) is not an error: it plays as a short silence, the
   transcript and captions still show its words, and the line is listed by missingLines() and onMissing. */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { LangCode } from '../../core/kernel.js';
import type { AudioFormat, Synthesized, SynthRequest, TextToSpeech } from '../contracts.js';
import { fromSamples, resampleSamples, silence } from '../audio/index.js';
import { ClipMemory, isOpusRate, OpusClipDecoder } from './decode.js';
import { loadPack, packLang, PackIndex, type PackClip, type VoicePack } from './pack.js';

export type MissingReason = 'not_in_pack' | 'language_not_in_pack' | 'unreadable_recording';

export interface MissingLine {
  lang: LangCode;
  text: string;
  reason: MissingReason;
}

/** Synthesized, plus whether a recording was played (false: silence stood in for the line) */
export interface PackSynthesized extends Synthesized {
  recorded: boolean;
}

export interface RecordedPackVoiceOptions {
  /** the folder holding index.json and <lang>/<clip>.ogg */
  packDir: string;
  /** called once for each line served as silence */
  onMissing?: (m: MissingLine) => void;
  /** decoded audio held in memory, bytes (default 48 MB: about 25 minutes of 16 kHz speech) */
  memoryBytes?: number;
  /** length of the silence that stands in for a line the pack does not have, ms (default 400) */
  silenceMs?: number;
  /** the length of that silence for this line instead, ms: with browser calls the browser speaks such a line
      itself, and the silence keeps the call's turn taking in step with it */
  silenceFor?: (text: string, lang: LangCode) => number;
}

const KEEP_MISSING = 50;

export class RecordedPackVoice implements TextToSpeech {
  readonly name = 'offline-pack';
  private readonly pack: VoicePack | null;
  private readonly index: PackIndex | null;
  private readonly reason: string | undefined;
  private readonly decoder = new OpusClipDecoder();
  private readonly memory: ClipMemory;
  private readonly inflight = new Map<string, Promise<Buffer>>();
  private readonly missing: MissingLine[] = [];
  private missCount = 0;

  constructor(private readonly o: RecordedPackVoiceOptions) {
    const loaded = loadPack(o.packDir);
    this.pack = loaded.ok ? loaded.pack : null;
    this.index = loaded.ok ? new PackIndex(loaded.pack) : null;
    this.reason = loaded.ok ? undefined : loaded.reason;
    this.memory = new ClipMemory(o.memoryBytes ?? 48 * 1024 * 1024);
  }

  /** false when the pack could not be read; unavailableReason says why */
  get available(): boolean { return this.pack !== null; }
  get unavailableReason(): string | undefined { return this.reason; }

  /** Every language while the pack can be read: a language it has no recordings of (Hindi, Hinglish ...) plays as
      silence line by line, marked not voiced, and the customer's browser speaks those lines. */
  supports(lang: LangCode): boolean {
    return !!this.pack && /^[a-z]{2,3}$/.test(String(lang).toLowerCase().split(/[-_]/)[0] ?? '');
  }

  voiceId(lang: LangCode): string {
    if (!this.pack || !this.supports(lang)) throw new RangeError('the recorded voice pack cannot be read, or "' + lang + '" is not a language code');
    const pl = packLang(this.pack, lang);
    if (!pl) return 'offline-pack:' + String(lang).toLowerCase() + ':none:' + this.pack.hash;
    return 'offline-pack:' + pl.lang + ':' + (pl.voice || 'unnamed') + ':' + this.pack.hash;
  }

  /** the recording for a line, when the pack has one */
  find(lang: LangCode, text: string): PackClip | undefined {
    return this.index?.find(lang, text);
  }

  /** the most recent lines that were served as silence (at most 50), oldest first */
  missingLines(): MissingLine[] { return this.missing.map((m) => ({ ...m })); }
  /** how many times a line was served as silence */
  get misses(): number { return this.missCount; }

  async synthesize(req: SynthRequest): Promise<PackSynthesized> {
    const t0 = performance.now();
    const text = req.text.trim();
    const done = (audio: Buffer, recorded: boolean): PackSynthesized => ({
      audio, format: req.format, recorded,
      // characters of the line that was voiced; a line served as silence voiced none
      chars: recorded ? [...text].length : 0,
      ms: Math.round(performance.now() - t0),
    });
    if (!this.pack || !packLang(this.pack, req.lang)) return done(this.silent(req, 'language_not_in_pack'), false);
    const clip = text ? this.find(req.lang, text) : undefined;
    if (!clip) return done(this.silent(req, 'not_in_pack'), false);
    try {
      return done(await this.clipAudio(clip, req.format), true);
    } catch {
      return done(this.silent(req, 'unreadable_recording'), false);
    }
  }

  /** release the decoders (WebAssembly memory) */
  close(): void { this.decoder.free(); }

  private silent(req: SynthRequest, reason: MissingReason): Buffer {
    const m: MissingLine = { lang: req.lang, text: req.text, reason };
    this.missCount++;
    this.missing.push(m);
    if (this.missing.length > KEEP_MISSING) this.missing.shift();
    try { this.o.onMissing?.({ ...m }); } catch { /* a listener's failure must not stop the call */ }
    const ms = this.o.silenceFor ? this.o.silenceFor(req.text, req.lang) : this.o.silenceMs ?? 400;
    return silence(Number.isFinite(ms) ? Math.max(100, Math.min(30_000, Math.round(ms))) : 400, req.format);
  }

  private clipAudio(clip: PackClip, format: AudioFormat): Promise<Buffer> {
    const key = clip.file + '|' + format.encoding + '|' + format.sampleRate;
    const have = this.memory.get(key);
    if (have) return Promise.resolve(have);
    const pending = this.inflight.get(key);
    if (pending) return pending;
    const p = this.decodeClip(clip, format).then((audio) => { this.memory.set(key, audio); return audio; });
    this.inflight.set(key, p);
    const forget = (): void => { this.inflight.delete(key); };
    p.then(forget, forget);
    return p;
  }

  private async decodeClip(clip: PackClip, format: AudioFormat): Promise<Buffer> {
    const ogg = await readFile(join(this.pack!.dir, clip.file));
    const rate = isOpusRate(format.sampleRate) ? format.sampleRate : 48000;
    const decoded = await this.decoder.decode(new Uint8Array(ogg.buffer, ogg.byteOffset, ogg.byteLength), rate);
    const samples = decoded.sampleRate === format.sampleRate
      ? decoded.samples
      : resampleSamples(decoded.samples, decoded.sampleRate, format.sampleRate);
    const audio = fromSamples(samples, format.encoding);
    if (!audio.length) throw new Error('the recording held no audio');
    return audio;
  }
}
