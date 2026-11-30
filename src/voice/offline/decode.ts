/* Ogg Opus recordings to PCM samples in Node, without ffmpeg or native code (ogg-opus-decoder is WebAssembly
   bundled in the package; it loads nothing over the network). Opus decodes natively at 8, 12, 16, 24 and
   48 kHz, so each product rate is decoded directly rather than decoded at 48 kHz and resampled. */
import { OggOpusDecoder } from 'ogg-opus-decoder';

export type OpusRate = 8000 | 12000 | 16000 | 24000 | 48000;
const OPUS_RATES: readonly number[] = [8000, 12000, 16000, 24000, 48000];

export function isOpusRate(rate: number): rate is OpusRate {
  return OPUS_RATES.includes(rate);
}

export interface DecodedClip {
  samples: Int16Array;
  sampleRate: number;
}

// The decoder has taken a sampleRate option since 1.6; its published types do not list it yet.
type DecoderCtor = new (o: { sampleRate: OpusRate; forceStereo: boolean }) => OggOpusDecoder;
const Decoder = OggOpusDecoder as unknown as DecoderCtor;

interface Slot { decoder: OggOpusDecoder; queue: Promise<unknown> }

/** one decoder per output rate; a decoder holds stream state, so its decodes run one after another */
export class OpusClipDecoder {
  private readonly slots = new Map<OpusRate, Slot>();

  decode(ogg: Uint8Array, rate: OpusRate): Promise<DecodedClip> {
    let slot = this.slots.get(rate);
    if (!slot) {
      slot = { decoder: new Decoder({ sampleRate: rate, forceStereo: false }), queue: Promise.resolve() };
      this.slots.set(rate, slot);
    }
    const s = slot;
    const run = s.queue.then(() => this.decodeOn(s, rate, ogg));
    s.queue = run.catch(() => undefined);
    return run;
  }

  free(): void {
    for (const s of this.slots.values()) s.decoder.free();
    this.slots.clear();
  }

  private async decodeOn(slot: Slot, rate: OpusRate, ogg: Uint8Array): Promise<DecodedClip> {
    try {
      await slot.decoder.ready;
      const out = await slot.decoder.decodeFile(ogg);
      const channels = out.channelData.filter((c) => c.length > 0);
      if (!channels.length || out.samplesDecoded <= 0) {
        throw new Error('the recording held no audio' + (out.errors.length ? ' (' + out.errors[0]!.message + ')' : ''));
      }
      return { samples: toInt16(channels), sampleRate: Number(out.sampleRate) || rate };
    } catch (e) {
      // a decoder that failed mid-stream may hold half a stream: the next clip gets a fresh one
      if (this.slots.get(rate) === slot) {
        this.slots.delete(rate);
        try { slot.decoder.free(); } catch { /* already unusable */ }
      }
      throw e;
    }
  }
}

/** float channels (-1..1) mixed down to mono 16-bit samples */
export function toInt16(channels: Float32Array[]): Int16Array {
  const n = Math.min(...channels.map((c) => c.length));
  const out = new Int16Array(n);
  const k = channels.length;
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (let c = 0; c < k; c++) v += channels[c]![i]!;
    v /= k;
    out[i] = v >= 1 ? 32767 : v <= -1 ? -32768 : Math.round(v * 32767);
  }
  return out;
}

/** decoded audio kept in memory, bounded by bytes; the least recently used clip goes first */
export class ClipMemory {
  private readonly items = new Map<string, Buffer>();
  private bytes = 0;

  constructor(private readonly maxBytes: number) {}

  get(key: string): Buffer | undefined {
    const v = this.items.get(key);
    if (v) { this.items.delete(key); this.items.set(key, v); }
    return v;
  }

  set(key: string, audio: Buffer): void {
    if (audio.length > this.maxBytes) return;
    const old = this.items.get(key);
    if (old) { this.items.delete(key); this.bytes -= old.length; }
    this.items.set(key, audio);
    this.bytes += audio.length;
    for (const [k, v] of this.items) {
      if (this.bytes <= this.maxBytes) break;
      this.items.delete(k);
      this.bytes -= v.length;
    }
  }

  get size(): number { return this.items.size; }
  get usedBytes(): number { return this.bytes; }
}
