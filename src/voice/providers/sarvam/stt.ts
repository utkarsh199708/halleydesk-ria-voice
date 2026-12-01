/* Sarvam Saaras speech to text, one utterance per request (REST, up to 30 s of audio).

   Saaras returns either the customer's own words (mode "transcribe") or English (mode
   "translate"), not both from one request. Understanding needs English, so "translate" is
   always sent. With output "both" a "transcribe" request goes out at the same time for the
   transcript in the customer's own script; it bills the same audio a second time and adds no
   wait, because the two run in parallel. With output "english" the transcript shows the
   English rendering.

   Hindi and Hinglish: Saaras reports both as hi-IN. On a call that has Hinglish (or is in it) the native request
   uses the "codemix" mode (English words stay in Roman letters), and the share of Roman words in it decides
   between the two (hindiOrHinglish in ../../nlu/detect-lang.ts). Without a native transcript (an English call,
   whose native request is skipped, or output "english") a switch from English goes to Hinglish when the call has
   it: a customer on an English call who answers in Hindi most often mixes English in; a Hinglish call that hears
   long replies in pure Hindi then moves on to Hindi. */
import { z } from 'zod';
import type { LangCode } from '../../../core/kernel.js';
import type { AudioFormat, Heard, SpeechToText } from '../../contracts.js';
import { convertAudio } from '../../audio/convert.js';
import { durationMs } from '../../audio/frames.js';
import { writeWav } from '../../audio/wav.js';
import { ProviderError, requestWithRetry } from '../http.js';
import { baseUrl, requireKey, type SarvamCommon } from './config.js';
import { hindiOrHinglish } from '../../nlu/detect-lang.js';
import { base, fromSarvamCode, SARVAM_STT_LANGS, toSarvamCode } from './languages.js';

/** the model the server's speech to text uses when nothing else is chosen */
export const SARVAM_STT_DEFAULT_MODEL = 'saaras:v4';

export interface SarvamSttOptions extends SarvamCommon {
  model?: string;
  /** 'english' = one request; 'both' = also the customer's own script, billed twice */
  output?: 'english' | 'both';
  /** 'detect' asks Saaras to identify the language each time (lets Ria follow a switch); 'hint' sends the call's language */
  language?: 'detect' | 'hint';
  /** rate of the WAV sent; Saaras is tuned for 8 kHz telephone audio and also takes 16 kHz */
  uploadRate?: 8000 | 16000;
  /** up to 50 names to bias recognition (insurer names, the broker's name, WhatsApp) */
  keyterms?: string[];
  /** the mode of the request for the customer's own words: 'transcribe' (their script) or 'codemix' (English words
      in Roman letters); a call in or with Hinglish always uses 'codemix' */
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

export class SarvamSpeechToText implements SpeechToText {
  readonly name = 'sarvam-saaras';
  private readonly o: Required<Pick<SarvamSttOptions, 'model' | 'output' | 'language' | 'uploadRate'>> & SarvamSttOptions;

  constructor(options: SarvamSttOptions) {
    this.o = { model: SARVAM_STT_DEFAULT_MODEL, output: 'both', language: 'detect', uploadRate: 8000, ...options };
    if (this.o.keyterms && (this.o.keyterms.length > 50 || this.o.keyterms.some(k => !k || k.length > 64))) {
      throw new RangeError('Sarvam keyterms: at most 50 terms of at most 64 characters each');
    }
  }

  get configured(): boolean { return !!(this.o.apiKey ?? '').trim(); }

  supports(lang: LangCode): boolean { return SARVAM_STT_LANGS.includes(base(lang)); }

  async transcribe(audio: Buffer, format: AudioFormat, opts: { langHint?: LangCode; langs?: LangCode[] }): Promise<Heard> {
    const key = requireKey(this.o, 'speech to text');
    if (audio.length === 0) throw new RangeError('no audio to transcribe');
    const sec = durationMs(audio.length, format) / 1000;
    if (sec > MAX_SEC) throw new RangeError('utterance is ' + sec.toFixed(1) + ' s; the speech to text request takes at most ' + MAX_SEC + ' s');
    const up: AudioFormat = { encoding: 'pcm16', sampleRate: this.o.uploadRate };
    const wav = writeWav(convertAudio(audio, format, up), up);
    const hint = opts.langHint && this.supports(opts.langHint) ? opts.langHint : undefined;
    const englishCall = hint !== undefined && base(hint) === 'en';
    const detectCode = this.o.language === 'detect' || !hint ? 'unknown' : toSarvamCode(hint);
    const t0 = performance.now();

    const langs = (opts.langs ?? []).map(base);
    const nativeMode = this.o.mode === 'codemix' || (hint && base(hint) === 'hg') || langs.includes('hg') ? 'codemix' : 'transcribe';

    const translate = this.request(key, wav, 'translate', detectCode);
    const native = this.o.output === 'both' && !englishCall
      ? this.request(key, wav, nativeMode, this.o.language === 'hint' && hint ? toSarvamCode(hint) : 'unknown')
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
      ...(confidence != null ? { confidence } : {}),
      audioSec: sec * (native ? 2 : 1),
      ms: Math.round(performance.now() - t0),
    };
  }

  private async request(key: string, wav: Buffer, mode: 'translate' | 'transcribe' | 'codemix', languageCode: string): Promise<SttResponse> {
    const url = baseUrl(this.o) + '/speech-to-text';
    const res = await requestWithRetry('Sarvam', 'speech to text', url, () => {
      const form = new FormData();
      form.append('file', new Blob([wav], { type: 'audio/wav' }), 'utterance.wav');
      form.append('model', this.o.model);
      form.append('mode', mode);
      form.append('language_code', languageCode);
      if (this.o.keyterms?.length) form.append('keyterms', JSON.stringify(this.o.keyterms));
      return { method: 'POST', headers: { 'api-subscription-key': key }, body: form };
    }, this.o);
    let json: unknown;
    try { json = JSON.parse(res.body); } catch { throw new ProviderError('Sarvam', 'speech to text', 'the reply was not JSON', res.status, 'bad_response'); }
    const parsed = SttResponse.safeParse(json);
    if (!parsed.success) throw new ProviderError('Sarvam', 'speech to text', 'the reply had no transcript', res.status, 'bad_response');
    return parsed.data;
  }
}
