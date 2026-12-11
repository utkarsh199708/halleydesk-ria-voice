/* Sarvam Bulbul text to speech (REST). Audio is asked for at the sample rate the caller wants
   (8 kHz for a phone line, which Bulbul offers) as WAV; the encoding (mu-law for the phone) is
   converted here, so the provider's container format is the one measured on 22 November. */
import { z } from 'zod';
import type { LangCode } from '../../../core/kernel.js';
import type { AudioFormat, Synthesized, SynthRequest, TextToSpeech } from '../../contracts.js';
import { convertPcm16FromRate } from '../../audio/convert.js';
import { normalizePcm16 } from '../../audio/pcm.js';
import { mulawToPcm16 } from '../../audio/mulaw.js';
import { readWav, WavError } from '../../audio/wav.js';
import { ProviderError, requestWithRetry } from '../http.js';
import { warmHttp } from '../warm.js';
import { baseUrl, requireKey, type SarvamCommon } from './config.js';
import { base, SARVAM_TTS_LANGS, toSarvamCode } from './languages.js';
import { isTone, type LineTone } from '../../../core/langs/tone.js';

declare module '../../contracts.js' {
  interface SynthRequest {
    /** how the line is said (src/core/langs/tone.ts): a voice that can, changes its pace for it; absent is neutral */
    tone?: LineTone;
  }
  interface TextToSpeech {
    /** a voice that says tones differently names the tone's audio apart; one that does not ignores `tone` */
    voiceId(lang: LangCode, tone?: LineTone): string;
  }
}

export type BulbulModel = 'bulbul:v3' | 'bulbul:v4-flash';

export interface SarvamVoiceSettings {
  model: BulbulModel;
  /** v3: a name such as 'ishita'; v4-flash: a persona such as 'ishita_en_customer' */
  speaker: string;
  pace: number;
  /** provider default 0.6 when absent */
  temperature?: number;
  loudness?: number;
  pitch?: number;
  /** Sarvam's own number and English-word normalisation before synthesis */
  preprocessing: boolean;
}

export interface SarvamVoiceOptions extends SarvamCommon {
  /** applies to every language */
  voice?: Partial<SarvamVoiceSettings>;
  /** per language overrides, keyed by ISO 639 code ('ta') */
  perLanguage?: Record<LangCode, Partial<SarvamVoiceSettings>>;
}

/** the product's voice: Ishita on Bulbul v3 speaks all 11 of Sarvam's languages.
    loudness 1.0 keeps every line at the same provider-side level (RR-232); local peak
    normalisation in `one` below then evens out what the provider actually returns. */
export const DEFAULT_SARVAM_VOICE: SarvamVoiceSettings = { model: 'bulbul:v3', speaker: 'ishita', pace: 1.0, loudness: 1.0, preprocessing: true };

/* Bulbul's pace per tone, as a factor on the configured pace. Only `pace` changes with the tone: it is the one
   prosody setting whose effect Sarvam documents (0.8 to 0.9 relaxed, 1.0 default, 1.1 to 1.2 brisk, as for IVR);
   pitch and loudness are accepted by bulbul:v3 too, but their scale is not described, and a louder or shifted voice
   on a phone line risks clipping or sounding processed. Loudness stays at the voice's own level for every tone. The factors match the browser's rates (web-src/js/live/voice-human.js):
   apology and figures slower, greetings a little quicker. */
export const SARVAM_TONE_PACE: Readonly<Record<LineTone, number>> = {
  neutral: 1, warm: 0.95, apology: 0.92, important: 0.9, question: 1, bright: 1.05,
};

/** the pace Bulbul is asked for: the voice's own pace times the tone's factor, inside Sarvam's 0.5 to 2.0 */
export function paceFor(pace: number, tone?: LineTone): number {
  const f = isTone(tone) ? SARVAM_TONE_PACE[tone] : 1;
  return Math.round(Math.min(2, Math.max(0.5, pace * f)) * 100) / 100;
}

const MAX_CHARS = 2500;
const TtsResponse = z.object({ audios: z.array(z.string().min(1)).min(1), request_id: z.string().nullable().optional() });

function checkSettings(lang: string, s: SarvamVoiceSettings): void {
  const persona = s.speaker.includes('_');
  if (!/^[a-z][a-z0-9_]*$/.test(s.speaker)) throw new RangeError('Sarvam voice for ' + lang + ': speaker names are lower case');
  if (s.model === 'bulbul:v3' && persona) throw new RangeError('Sarvam voice for ' + lang + ': ' + s.speaker + ' is a bulbul:v4-flash persona, not a bulbul:v3 speaker');
  if (s.model === 'bulbul:v4-flash' && !persona) throw new RangeError('Sarvam voice for ' + lang + ': bulbul:v4-flash needs a persona such as ishita_en_customer, not ' + s.speaker);
  if (!(s.pace >= 0.5 && s.pace <= 2)) throw new RangeError('Sarvam voice for ' + lang + ': pace must be 0.5 to 2.0');
  if (s.temperature !== undefined && !(s.temperature >= 0.01 && s.temperature <= 1)) throw new RangeError('Sarvam voice for ' + lang + ': temperature must be 0.01 to 1.0');
  if (s.loudness !== undefined && !(s.loudness >= 0.1 && s.loudness <= 2.5)) throw new RangeError('Sarvam voice for ' + lang + ': loudness must be 0.1 to 2.5');
  if (s.pitch !== undefined && !(s.pitch >= -0.5 && s.pitch <= 0.5)) throw new RangeError('Sarvam voice for ' + lang + ': pitch must be -0.5 to 0.5');
}

/** split text longer than the request limit at sentence ends, then at spaces */
export function splitForRequest(text: string, max = MAX_CHARS): string[] {
  const chars = [...text];
  if (chars.length <= max) return [text];
  const parts: string[] = [];
  let rest = text;
  while ([...rest].length > max) {
    const head = [...rest].slice(0, max).join('');
    let cut = Math.max(head.lastIndexOf('. '), head.lastIndexOf('? '), head.lastIndexOf('! '), head.lastIndexOf('। '));
    if (cut > 0) cut += 1;
    else cut = head.lastIndexOf(' ');
    if (cut <= 0) cut = head.length;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

export class SarvamVoice implements TextToSpeech {
  readonly name = 'sarvam-bulbul';
  private readonly settings = new Map<string, SarvamVoiceSettings>();

  /** open the connection before the first line is asked for (RR-287) */
  warm(): Promise<void> { return warmHttp(baseUrl(this.o), this.o.fetch); }

  constructor(private readonly o: SarvamVoiceOptions = {}) {
    for (const lang of SARVAM_TTS_LANGS) {
      const s: SarvamVoiceSettings = { ...DEFAULT_SARVAM_VOICE, ...o.voice, ...(o.perLanguage?.[lang] ?? {}) };
      checkSettings(lang, s);
      this.settings.set(lang, s);
    }
    for (const lang of Object.keys(o.perLanguage ?? {})) {
      if (!SARVAM_TTS_LANGS.includes(base(lang))) throw new RangeError('Sarvam voice does not speak ' + lang);
    }
  }

  get configured(): boolean { return !!(this.o.apiKey ?? '').trim(); }

  supports(lang: LangCode): boolean { return SARVAM_TTS_LANGS.includes(base(lang)); }

  settingsFor(lang: LangCode): SarvamVoiceSettings {
    const s = this.settings.get(base(lang));
    if (!s) throw new RangeError('Sarvam voice does not speak ' + lang);
    return s;
  }

  /** with a tone, the id of the audio said in that tone: a different pace is different audio (a neutral line keeps
      the id it always had, so audio already cached stays valid) */
  voiceId(lang: LangCode, tone?: LineTone): string {
    const s = this.settingsFor(lang);
    const parts = ['sarvam', s.model, s.speaker, 'pace=' + paceFor(s.pace, tone), 'pre=' + (s.preprocessing ? 1 : 0), toSarvamCode(lang)];
    if (s.temperature !== undefined) parts.push('temp=' + s.temperature);
    if (s.loudness !== undefined) parts.push('loud=' + s.loudness);
    if (s.pitch !== undefined) parts.push('pitch=' + s.pitch);
    return parts.join('|');
  }

  async synthesize(req: SynthRequest): Promise<Synthesized> {
    const key = requireKey(this.o, 'voice');
    const s = this.settingsFor(req.lang);
    const text = req.text.trim();
    if (!text) throw new RangeError('no text to speak');
    const t0 = performance.now();
    const pieces: Buffer[] = [];
    // tone adjusts the configured pace (main); a per-request pace (RR-277) multiplies that and stays in range
    const toned = paceFor(s.pace, req.tone);
    const pace = req.pace === undefined ? toned : Math.min(2, Math.max(0.5, toned * req.pace));
    const said = pace === s.pace ? s : { ...s, pace };
    for (const part of splitForRequest(text)) pieces.push(await this.one(key, part, req.lang, said, req.format));
    return { audio: Buffer.concat(pieces), format: req.format, chars: [...text].length, ms: Math.round(performance.now() - t0) };
  }

  private async one(key: string, text: string, lang: LangCode, s: SarvamVoiceSettings, format: AudioFormat): Promise<Buffer> {
    const body: Record<string, unknown> = {
      text,
      language_code: toSarvamCode(lang),
      model: s.model,
      speaker: s.speaker,
      pace: s.pace,
      speech_sample_rate: format.sampleRate,
      output_audio_codec: 'wav',
      enable_preprocessing: s.preprocessing,
    };
    if (s.temperature !== undefined) body.temperature = s.temperature;
    if (s.loudness !== undefined) body.loudness = s.loudness;
    if (s.pitch !== undefined) body.pitch = s.pitch;
    const json = JSON.stringify(body);
    const res = await requestWithRetry('Sarvam', 'voice', baseUrl(this.o) + '/text-to-speech', () => ({
      method: 'POST',
      headers: { 'api-subscription-key': key, 'content-type': 'application/json' },
      body: json,
    }), this.o, [text]);
    let parsedJson: unknown;
    try { parsedJson = JSON.parse(res.body); } catch { throw new ProviderError('Sarvam', 'voice', 'the reply was not JSON', res.status, 'bad_response'); }
    const parsed = TtsResponse.safeParse(parsedJson);
    if (!parsed.success) throw new ProviderError('Sarvam', 'voice', 'the reply had no audio', res.status, 'bad_response');
    const wavs = parsed.data.audios.map(a => Buffer.from(a, 'base64'));
    const out: Buffer[] = [];
    for (const w of wavs) {
      let wav;
      try { wav = readWav(w); } catch (e) {
        throw new ProviderError('Sarvam', 'voice', e instanceof WavError ? 'the audio was not a readable WAV (' + e.message + ')' : 'the audio could not be read', res.status, 'bad_audio');
      }
      const pcm = wav.encoding === 'mulaw' ? mulawToPcm16(wav.data) : wav.data;
      if (pcm.length === 0) throw new ProviderError('Sarvam', 'voice', 'the audio was empty', res.status, 'bad_audio');
      // peak-normalise each clip so every line plays at the same level (RR-232)
      out.push(convertPcm16FromRate(normalizePcm16(pcm), wav.sampleRate, format));
    }
    return Buffer.concat(out);
  }
}
