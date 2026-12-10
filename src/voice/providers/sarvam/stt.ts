/* Sarvam Saaras speech to text, one utterance per request (REST, up to 30 s of audio).

   Saaras returns either the customer's own words (mode "transcribe") or English (mode
   "translate"), not both from one request. Understanding needs English, so "translate" is
   always sent. With output "both" a "transcribe" request goes out at the same time for the
   transcript in the customer's own script; it bills the same audio a second time and adds no
   wait, because the two run in parallel. With output "english" the transcript shows the
   English rendering. */
import { z } from 'zod';
import type { LangCode } from '../../../core/kernel.js';
import type { AudioFormat, Heard, SpeechRecognitionStream, StreamingSpeechToText } from '../../contracts.js';
import { convertAudio } from '../../audio/convert.js';
import { durationMs } from '../../audio/frames.js';
import { writeWav } from '../../audio/wav.js';
import { ProviderError, requestWithRetry } from '../http.js';
import { warmHttp } from '../warm.js';
import { baseUrl, requireKey, type SarvamCommon } from './config.js';
import { base, fromSarvamCode, SARVAM_STT_LANGS, toSarvamCode } from './languages.js';
import { SarvamRealtimeSpeechStream } from './realtime-stt.js';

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
    this.o = { model: 'saaras:v4', output: 'both', language: 'detect', uploadRate: 8000, ...options };
    if (this.o.keyterms && (this.o.keyterms.length > 50 || this.o.keyterms.some(k => !k || k.length > 64))) {
      throw new RangeError('Sarvam keyterms: at most 50 terms of at most 64 characters each');
    }
  }

  get configured(): boolean { return !!(this.o.apiKey ?? '').trim(); }

  /** open the connection before the first utterance (RR-287) */
  warm(): Promise<void> { return warmHttp(baseUrl(this.o), this.o.fetch); }

  supports(lang: LangCode): boolean { return SARVAM_STT_LANGS.includes(base(lang)); }

  async transcribe(audio: Buffer, format: AudioFormat, opts: { langHint?: LangCode; keyterms?: string[] }): Promise<Heard> {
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

    const translate = this.request(key, wav, 'translate', detectCode, keyterms);
    const native = this.o.output === 'both' && !englishCall
      ? this.request(key, wav, hint && base(hint) === 'hi' ? 'translit' : 'transcribe', this.o.language === 'hint' && hint ? toSarvamCode(hint) : 'unknown', keyterms)
      : undefined;
    const [en, nat] = await Promise.all([translate, native ?? Promise.resolve(undefined)]);
    const lang = fromSarvamCode(en.language_code) ?? fromSarvamCode(nat?.language_code) ?? hint;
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

  openStream(format: AudioFormat, opts: { langHint?: LangCode; keyterms?: string[] }): SpeechRecognitionStream {
    const key = requireKey(this.o, 'realtime speech to text');
    const langHint = opts.langHint && this.supports(opts.langHint) ? opts.langHint : undefined;
    return new SarvamRealtimeSpeechStream({
      apiKey: key, baseUrl: baseUrl(this.o), format, langHint, keyterms: mergeKeyterms(this.o.keyterms, opts.keyterms), output: this.o.output,
      detectLanguage: this.o.language === 'detect', logger: this.o.logger,
    });
  }

  private async request(key: string, wav: Buffer, mode: 'translate' | 'transcribe' | 'translit', languageCode: string, keyterms?: string[]): Promise<SttResponse> {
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
