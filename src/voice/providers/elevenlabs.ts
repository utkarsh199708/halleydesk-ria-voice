/* ElevenLabs streaming text to speech (RR-274): the default for a cloned or stock voice that
   sounds like a person. Audio is read as it arrives, so the first chunk can be played while the
   rest is still being made; cancelling stops the read and nothing more is yielded.

   Voices come only from the voice catalogue (RR-270): the voice id is checked against its
   consent records on every request, so a withdrawn clone stops being used at once and the
   catalogue's stock fallback is used instead.

   The request shape (path, body fields, output formats) follows the vendor's documentation as
   recalled when this was written; it has not been run against a live account, and the
   first-audio time of 150 ms at p50 has not been measured. Run tools/voice-first-audio.ts
   (needs ELEVENLABS_API_KEY) before relying on either. */
import { z } from 'zod';
import type { LangCode } from '../../core/kernel.js';
import { NotConfiguredError } from '../contracts.js';
import type { AudioFormat, Synthesized, SynthRequest, TextToSpeech } from '../contracts.js';
import { authorise, resolveVoice, type VoiceCatalogue } from '../clone/consent.js';
import { ProviderError, parseErrorBody, redact, type FetchFn, type VoiceLogger } from './http.js';

export const ELEVENLABS_BASE_URL = 'https://api.elevenlabs.io';

export const ElevenLabsSettingsSchema = z.object({
  model: z.string().trim().min(1).default('eleven_flash_v2_5'),
  /** lower is more expressive, higher is steadier */
  stability: z.number().min(0).max(1).default(0.5),
  similarity: z.number().min(0).max(1).default(0.75),
  /** style exaggeration; adds latency when above 0 on some models */
  style: z.number().min(0).max(1).default(0),
  speakerBoost: z.boolean().default(true),
  speed: z.number().min(0.7).max(1.2).default(1),
}).strict();
export type ElevenLabsSettings = z.infer<typeof ElevenLabsSettingsSchema>;

export interface ElevenLabsOptions {
  apiKey?: string;
  baseUrl?: string;
  /** read every time a request is made, so a withdrawal takes effect without a restart */
  catalogue: () => VoiceCatalogue;
  settings?: Partial<ElevenLabsSettings>;
  /** languages the voice is offered for (ISO 639 codes); Hinglish is 'hi' */
  languages?: readonly string[];
  /** per language voice id; each must pass the catalogue. Absent: the catalogue's active voice. */
  perLanguage?: Record<string, string>;
  fetch?: FetchFn;
  /** wait for the response headers */
  timeoutMs?: number;
  logger?: VoiceLogger;
  now?: () => number;
  /** the time from sending the request to the first audio byte, for the latency record */
  onFirstAudio?: (ms: number) => void;
}

export function outputFormatName(f: AudioFormat): string {
  if (f.encoding === 'mulaw') {
    if (f.sampleRate !== 8000) throw new RangeError('ElevenLabs mu-law is 8 kHz only');
    return 'ulaw_8000';
  }
  return 'pcm_' + f.sampleRate;
}

const base = (l: string) => l.toLowerCase().split(/[-_]/)[0];

export class ElevenLabsVoice implements TextToSpeech {
  readonly name = 'elevenlabs';
  private readonly settings: ElevenLabsSettings;
  private readonly languages: readonly string[];

  constructor(private readonly o: ElevenLabsOptions) {
    this.settings = ElevenLabsSettingsSchema.parse(o.settings ?? {});
    this.languages = o.languages ?? ['en', 'hi', 'ta'];
    // refuse to start with a voice that has no consent record or stock entry
    authorise(o.catalogue(), resolveVoice(o.catalogue()).voiceId);
    for (const id of Object.values(o.perLanguage ?? {})) authorise(o.catalogue(), id);
  }

  supports(lang: LangCode): boolean { return this.languages.includes(base(lang)); }

  /** the voice id used for a language now: a withdrawn clone is replaced by the stock fallback */
  vendorVoice(lang: LangCode): string {
    const c = this.o.catalogue();
    const wanted = this.o.perLanguage?.[base(lang)];
    if (wanted) {
      try { authorise(c, wanted); return wanted; } catch { return c.fallback; }
    }
    return resolveVoice(c).voiceId;
  }

  voiceId(lang: LangCode): string {
    const s = this.settings;
    return ['elevenlabs', s.model, this.vendorVoice(lang), 'stab=' + s.stability, 'sim=' + s.similarity, 'style=' + s.style,
      'boost=' + (s.speakerBoost ? 1 : 0), 'speed=' + s.speed, base(lang)].join('|');
  }

  /** audio as it arrives. Aborting the signal ends the stream; nothing is yielded afterwards. */
  async *stream(req: SynthRequest, signal?: AbortSignal): AsyncGenerator<Buffer> {
    const key = (this.o.apiKey ?? '').trim();
    if (!key) throw new NotConfiguredError('ElevenLabs API key (ELEVENLABS_API_KEY) for voice');
    const text = req.text.trim();
    if (!text) throw new RangeError('no text to speak');
    if (signal?.aborted) return;
    const voice = this.vendorVoice(req.lang);
    // checked again here: consent may have been withdrawn since the voice was chosen
    authorise(this.o.catalogue(), voice);
    const s = this.settings;
    const speed = Math.min(1.2, Math.max(0.7, s.speed * (req.pace ?? 1)));
    const url = (this.o.baseUrl ?? ELEVENLABS_BASE_URL).replace(/\/+$/, '') + '/v1/text-to-speech/' + encodeURIComponent(voice) + '/stream?output_format=' + outputFormatName(req.format);
    const body = JSON.stringify({
      text, model_id: s.model, language_code: base(req.lang),
      voice_settings: { stability: s.stability, similarity_boost: s.similarity, style: s.style, use_speaker_boost: s.speakerBoost, speed },
    });
    const now = this.o.now ?? (() => performance.now());
    const ctl = new AbortController();
    const onAbort = (): void => ctl.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => ctl.abort(), this.o.timeoutMs ?? 10_000);
    const t0 = now();
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      let res: Response;
      try {
        res = await (this.o.fetch ?? globalThis.fetch)(url, { method: 'POST', headers: { 'xi-api-key': key, 'content-type': 'application/json' }, body, signal: ctl.signal });
      } catch (err) {
        if (signal?.aborted) return;
        throw new ProviderError('ElevenLabs', 'voice', ctl.signal.aborted ? 'no answer within ' + (this.o.timeoutMs ?? 10_000) + ' ms' : 'could not connect (' + redact(String((err as Error)?.message ?? err), [text]) + ')', undefined, ctl.signal.aborted ? 'timeout' : 'network', true);
      }
      clearTimeout(timer);
      if (!res.ok) {
        const { message, code } = parseErrorBody(await res.text().catch(() => ''));
        const why = res.status === 401 || res.status === 403 ? 'the API key was refused' : res.status === 429 ? 'rate limit reached' : res.status >= 500 ? 'the provider had a server error' : 'the request was refused';
        throw new ProviderError('ElevenLabs', 'voice', why + ', HTTP ' + res.status + (message ? ' (' + redact(message, [text]) + ')' : ''), res.status, code, res.status === 429 || res.status >= 500);
      }
      if (!res.body) throw new ProviderError('ElevenLabs', 'voice', 'the reply had no audio', res.status, 'bad_response');
      reader = res.body.getReader();
      const wide = req.format.encoding === 'pcm16';
      let carry: Buffer | null = null;
      let first = true;
      for (;;) {
        let r: { done: boolean; value?: Uint8Array };
        try { r = await reader.read(); } catch (err) {
          if (signal?.aborted) return;
          throw new ProviderError('ElevenLabs', 'voice', 'the audio stream broke (' + redact(String((err as Error)?.message ?? err), [text]) + ')', undefined, 'network', true);
        }
        if (signal?.aborted) return;
        if (r.done) break;
        let chunk = Buffer.from(r.value ?? new Uint8Array());
        if (!chunk.length) continue;
        if (first) { first = false; this.o.onFirstAudio?.(Math.round(now() - t0)); }
        // a 16-bit sample split across two network chunks would click when joined badly
        if (wide) {
          if (carry) { chunk = Buffer.concat([carry, chunk]); carry = null; }
          if (chunk.length % 2) { carry = chunk.subarray(chunk.length - 1); chunk = chunk.subarray(0, chunk.length - 1); }
          if (!chunk.length) continue;
        }
        yield chunk;
      }
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (reader) await reader.cancel().catch(() => undefined);
    }
  }

  async synthesize(req: SynthRequest): Promise<Synthesized> {
    const t0 = (this.o.now ?? (() => performance.now()))();
    const parts: Buffer[] = [];
    for await (const c of this.stream(req)) parts.push(c);
    const audio = Buffer.concat(parts);
    if (!audio.length) throw new ProviderError('ElevenLabs', 'voice', 'the audio was empty', 200, 'bad_audio');
    return { audio, format: req.format, chars: [...req.text.trim()].length, ms: Math.round((this.o.now ?? (() => performance.now()))() - t0) };
  }
}
