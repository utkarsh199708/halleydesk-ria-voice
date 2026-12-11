/* Sarvam Saaras speech to text: one utterance per request (REST, up to 30 s of audio), and openStream, the realtime
   WebSocket (realtime-stt.ts) a call listens through, with this request as its fallback.

   Saaras returns either the customer's own words or English (mode "translate"), not both from one
   request. Understanding needs English, so "translate" is always sent. With output "both" a request
   for the customer's own words goes out at the same time; it bills the same audio a second time and
   adds no wait, because the two run in parallel. With output "english" the transcript shows the
   English rendering.

   Hindi and Hinglish: Saaras reports both as hi-IN. On a call that has Hinglish (or is in it) the request for the
   customer's own words uses the "codemix" mode (English words stay in Roman letters), and the share of Roman words
   in it decides between the two (hindiOrHinglish in ../../nlu/detect-lang.ts). A Hindi call without Hinglish uses
   "translit" (Roman letters, as the live partials are shown); other languages "transcribe" (their own script).
   Without a native transcript (an English call, whose native request is skipped, or output "english") a switch
   from English goes to Hinglish when the call has it: a customer on an English call who answers in Hindi most often
   mixes English in; a Hinglish call that hears long replies in pure Hindi then moves on to Hindi. */
import { z } from 'zod';
import type { LangCode } from '../../../core/kernel.js';
import type { AudioFormat, Heard, SpeechRecognitionStream, StreamingSpeechToText } from '../../contracts.js';
import { convertAudio } from '../../audio/convert.js';
import { durationMs } from '../../audio/frames.js';
import { writeWav } from '../../audio/wav.js';
import { ProviderError, requestWithRetry } from '../http.js';
import { warmHttp } from '../warm.js';
import { baseUrl, requireKey, type SarvamCommon } from './config.js';
import { hindiOrHinglish } from '../../nlu/detect-lang.js';
import { base, fromSarvamCode, nativeMode, SARVAM_STT_LANGS, toSarvamCode, type NativeMode } from './languages.js';
import { SarvamRealtimeSpeechStream } from './realtime-stt.js';

/** the model the server's speech to text uses when nothing else is chosen */
export const SARVAM_STT_DEFAULT_MODEL = 'saaras:v4';

export interface SarvamSttOptions extends SarvamCommon {
  model?: string;
  /** 'english' = one request; 'both' = also the customer's own script, billed twice */
  output?: 'english' | 'both';
  /** 'detect' asks Saaras to identify the language each time (lets Ria follow a switch); 'hint' sends the call's language */
  language?: 'detect' | 'hint';
  /** rate of the WAV sent; Saaras is tuned for 8 kHz telephone audio and also takes 16 kHz.
      When unset the call's own audio decides: wideband (16/24 kHz) is sent at 16 kHz so
      nothing is silently downsampled, telephone audio stays at 8 kHz. */
  uploadRate?: 8000 | 16000;
  /** up to 50 names to bias recognition (insurer names, the broker's name, WhatsApp) */
  keyterms?: string[];
  /** 'codemix' asks for the customer's own words with English words in Roman letters on every call; 'transcribe'
      (or unset) lets the call's languages choose (nativeMode in languages.ts) */
  mode?: 'transcribe' | 'codemix';
}

const MAX_SEC = 30;

const SttResponse = z.object({
  transcript: z.string(),
  language_code: z.string().nullable().optional(),
  language_probability: z.number().nullable().optional(),
  request_id: z.string().nullable().optional(),
});
type SttResponse = z.infer<typeof SttResponse>;

export class SarvamSpeechToText implements StreamingSpeechToText {
  readonly name = 'sarvam-saaras';
  private readonly o: Required<Pick<SarvamSttOptions, 'model' | 'output' | 'language' | 'uploadRate'>> & SarvamSttOptions;
  /** the rate asked for, when the caller named one; otherwise the call's own audio decides */
  private readonly explicitRate: 8000 | 16000 | undefined;

  constructor(options: SarvamSttOptions) {
    this.explicitRate = options.uploadRate;
    this.o = { model: SARVAM_STT_DEFAULT_MODEL, output: 'both', language: 'detect', uploadRate: 8000, ...options };
    if (this.o.keyterms && (this.o.keyterms.length > 50 || this.o.keyterms.some(k => !k || k.length > 64))) {
      throw new RangeError('Sarvam keyterms: at most 50 terms of at most 64 characters each');
    }
  }

  get configured(): boolean { return !!(this.o.apiKey ?? '').trim(); }

  /** open the connection before the first utterance (RR-287) */
  warm(): Promise<void> { return warmHttp(baseUrl(this.o), this.o.fetch); }

  supports(lang: LangCode): boolean { return SARVAM_STT_LANGS.includes(base(lang)); }

  async transcribe(audio: Buffer, format: AudioFormat, opts: { langHint?: LangCode; keyterms?: string[]; langs?: LangCode[] }): Promise<Heard> {
    const key = requireKey(this.o, 'speech to text');
    if (audio.length === 0) throw new RangeError('no audio to transcribe');
    const sec = durationMs(audio.length, format) / 1000;
    if (sec > MAX_SEC) throw new RangeError('utterance is ' + sec.toFixed(1) + ' s; the speech to text request takes at most ' + MAX_SEC + ' s');
    // an explicitly asked rate always wins (tests pin this); otherwise wideband audio is
    // kept at 16 kHz and telephone audio at 8 kHz, so neither is silently resampled away
    const rate = this.explicitRate ?? (format.sampleRate >= 16000 ? 16000 : 8000);
    const up: AudioFormat = { encoding: 'pcm16', sampleRate: rate };
    const wav = writeWav(convertAudio(audio, format, up), up);
    const hint = opts.langHint && this.supports(opts.langHint) ? opts.langHint : undefined;
    const keyterms = mergeKeyterms(this.o.keyterms, opts.keyterms);
    const englishCall = hint !== undefined && base(hint) === 'en';
    const detectCode = this.o.language === 'detect' || !hint ? 'unknown' : toSarvamCode(hint);
    const t0 = performance.now();

    const langs = (opts.langs ?? []).map(base);
    const translate = this.request(key, wav, 'translate', detectCode, keyterms);
    const native = this.o.output === 'both' && !englishCall
      ? this.request(key, wav, nativeMode(hint, langs, this.o.mode), this.o.language === 'hint' && hint ? toSarvamCode(hint) : 'unknown', keyterms)
      : undefined;
    const [en, nat] = await Promise.all([translate, native ?? Promise.resolve(undefined)]);
    const said = fromSarvamCode(en.language_code) ?? fromSarvamCode(nat?.language_code) ?? (hint && base(hint) === 'hg' ? 'hi' : hint);
    // without the call's languages, the language it is in now stands for them (a Hinglish call stays Hinglish)
    const enabled = langs.length ? langs : hint ? [base(hint)] : [];
    const lang = hindiOrHinglish(said, nat?.transcript ?? '', enabled, hint ? base(hint) : undefined);
    const english = en.transcript.trim();
    // when the customer spoke English the native transcript is the same words; prefer the translate output
    const text = nat && lang && base(lang) !== 'en' ? nat.transcript.trim() : english;
    const confidence = en.language_probability ?? nat?.language_probability ?? undefined;
    return {
      text,
      english,
      lang,
      ...(confidence != null ? { languageConfidence: confidence } : {}),
      // Backward-compatible alias: this is language confidence, never transcript confidence.
      ...(confidence != null ? { confidence } : {}),
      audioSec: sec * (native ? 2 : 1),
      ms: Math.round(performance.now() - t0),
    };
  }

  openStream(format: AudioFormat, opts: { langHint?: LangCode; keyterms?: string[]; langs?: LangCode[] }): SpeechRecognitionStream {
    const key = requireKey(this.o, 'realtime speech to text');
    const langHint = opts.langHint && this.supports(opts.langHint) ? opts.langHint : undefined;
    return new SarvamRealtimeSpeechStream({
      apiKey: key, baseUrl: baseUrl(this.o), format, langHint, keyterms: mergeKeyterms(this.o.keyterms, opts.keyterms), output: this.o.output,
      detectLanguage: this.o.language === 'detect', logger: this.o.logger, model: this.o.model,
      ...(opts.langs ? { langs: opts.langs } : {}), ...(this.o.mode ? { mode: this.o.mode } : {}),
    });
  }

  private async request(key: string, wav: Buffer, mode: 'translate' | NativeMode, languageCode: string, keyterms?: string[]): Promise<SttResponse> {
    const url = baseUrl(this.o) + '/speech-to-text';
    const res = await requestWithRetry('Sarvam', 'speech to text', url, () => {
      const form = new FormData();
      form.append('file', new Blob([wav], { type: 'audio/wav' }), 'utterance.wav');
      form.append('model', this.o.model);
      form.append('mode', mode);
      form.append('language_code', languageCode);
      if (keyterms?.length) form.append('keyterms', JSON.stringify(keyterms));
      return { method: 'POST', headers: { 'api-subscription-key': key }, body: form };
    }, this.o);
    let json: unknown;
    try { json = JSON.parse(res.body); } catch { throw new ProviderError('Sarvam', 'speech to text', 'the reply was not JSON', res.status, 'bad_response'); }
    const parsed = SttResponse.safeParse(json);
    if (!parsed.success) throw new ProviderError('Sarvam', 'speech to text', 'the reply had no transcript', res.status, 'bad_response');
    return parsed.data;
  }
}

function mergeKeyterms(...lists: Array<string[] | undefined>): string[] {
  const unique = new Map<string, string>();
  for (const list of lists) for (const raw of list ?? []) {
    const term = raw.replace(/[\u0000-\u001f,]/g, ' ').replace(/\s+/g, ' ').trim();
    if (term.length < 2 || term.length > 64) continue;
    const key = term.toLocaleLowerCase('en-IN');
    if (!unique.has(key)) unique.set(key, term);
    if (unique.size >= 50) return [...unique.values()];
  }
  return [...unique.values()];
}
