import { describe, expect, it } from 'vitest';
import { NotConfiguredError, PHONE_AUDIO } from '../contracts.js';
import { durationMs, mulawToPcm16, peak, readWav, rmsDb, silence } from '../audio/index.js';
import {
  chatOk, invalidKey, noCredits, noSleep, overloaded, rateLimited, scriptedFetch, seatBudget, sttEnglish,
  sttTranscribeTa, sttTranslateTa, toneWav, ttsOk, ttsWrongSpeaker,
} from './fixtures.js';
import { OpenAiCompatibleChat, ProviderError, SarvamChat, SarvamSpeechToText, SarvamVoice, splitForRequest } from './index.js';

const KEY = 'sk_test_key';
const LINE = 'Your renewal premium is sixteen thousand six hundred rupees.';

describe('SarvamVoice', () => {
  it('sends the measured request shape and returns phone audio', async () => {
    const { fetch, calls } = scriptedFetch([{ status: 200, body: ttsOk(toneWav(8000, 500)) }]);
    const v = new SarvamVoice({ apiKey: KEY, fetch, sleep: noSleep });
    const out = await v.synthesize({ text: LINE, lang: 'en', format: PHONE_AUDIO });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.sarvam.ai/text-to-speech');
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers['api-subscription-key']).toBe(KEY);
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      text: LINE, language_code: 'en-IN', model: 'bulbul:v3', speaker: 'ishita', pace: 1, loudness: 1,
      speech_sample_rate: 8000, output_audio_codec: 'wav', enable_preprocessing: true,
    });
    expect(out.format).toEqual(PHONE_AUDIO);
    expect(out.audio.length).toBe(4000); // 500 ms of 8 kHz mu-law
    expect(out.chars).toBe([...LINE].length);
    expect(rmsDb(out.audio, PHONE_AUDIO)).toBeGreaterThan(-20);
  });

  it('peak-normalises a quiet provider clip so every line plays at the same level (RR-232)', async () => {
    // toneWav peaks at 8000/32768; the synthesised phone audio must come back near the target peak
    const { fetch } = scriptedFetch([{ status: 200, body: ttsOk(toneWav(8000, 500)) }]);
    const out = await new SarvamVoice({ apiKey: KEY, fetch, sleep: noSleep }).synthesize({ text: 'Hello', lang: 'en', format: PHONE_AUDIO });
    expect(out.audio.length).toBe(4000);
    expect(peak(out.audio, PHONE_AUDIO)).toBeGreaterThan(0.8);
    expect(peak(out.audio, PHONE_AUDIO)).toBeLessThanOrEqual(1);
  });

  it('converts a different provider rate to the one asked for', async () => {
    const { fetch } = scriptedFetch([{ status: 200, body: ttsOk(toneWav(22050, 1000)) }]);
    const v = new SarvamVoice({ apiKey: KEY, fetch });
    const out = await v.synthesize({ text: 'Hello', lang: 'en', format: PHONE_AUDIO });
    expect(durationMs(out.audio.length, PHONE_AUDIO)).toBeCloseTo(1000, -1);
    const pcm = await v.synthesize({ text: 'Hello', lang: 'en', format: { encoding: 'pcm16', sampleRate: 16000 } });
    expect(pcm.audio.length).toBe(32000);
  });

  it('uses per-language settings, maps Odia and keeps voice ids stable', () => {
    const v = new SarvamVoice({ apiKey: KEY, perLanguage: { en: { model: 'bulbul:v4-flash', speaker: 'ishita_en_customer', pace: 1.1 } } });
    expect(v.voiceId('ta')).toBe('sarvam|bulbul:v3|ishita|pace=1|pre=1|ta-IN|loud=1');
    expect(v.voiceId('en')).toBe('sarvam|bulbul:v4-flash|ishita_en_customer|pace=1.1|pre=1|en-IN|loud=1');
    expect(v.voiceId('or')).toContain('od-IN');
    expect(v.voiceId('ta')).toBe(new SarvamVoice({ apiKey: 'other' }).voiceId('ta'));
    expect(v.supports('ta')).toBe(true);
    expect(v.supports('or')).toBe(true);
    expect(v.supports('ur')).toBe(false);
    expect(() => v.voiceId('ur')).toThrow(/does not speak/);
  });

  it('refuses a speaker that does not belong to the model before sending anything', () => {
    expect(() => new SarvamVoice({ voice: { model: 'bulbul:v3', speaker: 'ishita_en_customer' } })).toThrow(/v4-flash persona/);
    expect(() => new SarvamVoice({ voice: { model: 'bulbul:v4-flash', speaker: 'ishita' } })).toThrow(/needs a persona/);
    expect(() => new SarvamVoice({ voice: { pace: 3 } })).toThrow(/pace/);
    expect(() => new SarvamVoice({ perLanguage: { ur: { pace: 1 } } })).toThrow(/does not speak ur/);
  });

  it('throws NotConfiguredError without a key and sends nothing', async () => {
    const { fetch, calls } = scriptedFetch([{ status: 200, body: {} }]);
    const v = new SarvamVoice({ fetch });
    expect(v.configured).toBe(false);
    await expect(v.synthesize({ text: 'Hi', lang: 'en', format: PHONE_AUDIO })).rejects.toBeInstanceOf(NotConfiguredError);
    expect(calls).toHaveLength(0);
  });

  it('does not retry a 400 and says what the provider said, without the line text', async () => {
    const { fetch, calls } = scriptedFetch([{ status: 400, body: ttsWrongSpeaker }]);
    const v = new SarvamVoice({ apiKey: KEY, fetch, sleep: noSleep });
    const err = await v.synthesize({ text: LINE, lang: 'en', format: PHONE_AUDIO }).catch(e => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect(calls).toHaveLength(1);
    expect(err.status).toBe(400);
    expect(err.message).toMatch(/Valid speakers/);
    expect(err.message).not.toContain('sixteen thousand');
  });

  it('removes the spoken text from an error message that echoes it', async () => {
    const { fetch } = scriptedFetch([{ status: 422, body: { error: { message: 'Could not process: ' + LINE, code: 'unprocessable_entity_error' } } }]);
    const err = await new SarvamVoice({ apiKey: KEY, fetch }).synthesize({ text: LINE, lang: 'en', format: PHONE_AUDIO }).catch(e => e);
    expect(err.message).toContain('[text]');
    expect(err.message).not.toContain('sixteen');
  });

  it('retries 429 and 5xx with backoff, honouring Retry-After, then succeeds', async () => {
    const waits: number[] = [];
    const { fetch, calls } = scriptedFetch([
      { status: 429, body: rateLimited, headers: { 'retry-after': '1' } },
      { status: 503, body: overloaded },
      { status: 200, body: ttsOk(toneWav(8000, 100)) },
    ]);
    const v = new SarvamVoice({ apiKey: KEY, fetch, retries: 2, backoffMs: 200, sleep: async ms => { waits.push(ms); } });
    const out = await v.synthesize({ text: 'Hello', lang: 'en', format: PHONE_AUDIO });
    expect(out.audio.length).toBe(800);
    expect(calls).toHaveLength(3);
    expect(waits).toEqual([1000, 400]);
  });

  it('gives up after the bounded number of retries', async () => {
    const { fetch, calls } = scriptedFetch([{ status: 500, body: overloaded }]);
    const err = await new SarvamVoice({ apiKey: KEY, fetch, retries: 2, sleep: noSleep }).synthesize({ text: 'Hi', lang: 'en', format: PHONE_AUDIO }).catch(e => e);
    expect(calls).toHaveLength(3);
    expect(err).toBeInstanceOf(ProviderError);
    expect(err.attempts).toBe(3);
  });

  it('does not retry a bad key, an empty wallet or a used-up seat budget', async () => {
    for (const [status, body, words] of [[403, invalidKey, /key was refused/], [402, noCredits, /no credits/], [429, seatBudget, /spend budget/]] as const) {
      const { fetch, calls } = scriptedFetch([{ status, body }]);
      const err = await new SarvamVoice({ apiKey: KEY, fetch, sleep: noSleep }).synthesize({ text: 'Hi', lang: 'en', format: PHONE_AUDIO }).catch(e => e);
      expect(calls).toHaveLength(1);
      expect(err.message).toMatch(words);
      expect(err.message).not.toContain(KEY);
    }
  });

  it('retries a dropped connection but not a timeout', async () => {
    const dropped = scriptedFetch([new TypeError('fetch failed'), { status: 200, body: ttsOk(toneWav(8000, 100)) }]);
    await new SarvamVoice({ apiKey: KEY, fetch: dropped.fetch, sleep: noSleep }).synthesize({ text: 'Hi', lang: 'en', format: PHONE_AUDIO });
    expect(dropped.calls).toHaveLength(2);
    let n = 0;
    const hang = (async (_u: unknown, init?: RequestInit) => {
      n++;
      return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
    }) as typeof fetch;
    const err = await new SarvamVoice({ apiKey: KEY, fetch: hang, timeoutMs: 20, sleep: noSleep }).synthesize({ text: 'Hi', lang: 'en', format: PHONE_AUDIO }).catch(e => e);
    expect(n).toBe(1);
    expect(err.code).toBe('timeout');
  });

  it('rejects replies without audio or with audio that is not WAV', async () => {
    for (const body of [{ audios: [] }, { foo: 1 }, 'not json', { audios: [Buffer.from('mp3?').toString('base64')] }]) {
      const { fetch } = scriptedFetch([{ status: 200, body }]);
      await expect(new SarvamVoice({ apiKey: KEY, fetch }).synthesize({ text: 'Hi', lang: 'en', format: PHONE_AUDIO })).rejects.toBeInstanceOf(ProviderError);
    }
  });

  it('splits text over the 2,500 character limit into several requests', async () => {
    const long = Array.from({ length: 60 }, (_, i) => 'This is sentence number ' + i + ' of a long notice.').join(' ');
    expect([...long].length).toBeGreaterThan(2500);
    const parts = splitForRequest(long);
    expect(parts.length).toBe(2);
    expect(parts.every(p => [...p].length <= 2500)).toBe(true);
    expect(parts.join(' ')).toBe(long);
    const { fetch, calls } = scriptedFetch([{ status: 200, body: ttsOk(toneWav(8000, 100)) }]);
    const out = await new SarvamVoice({ apiKey: KEY, fetch }).synthesize({ text: long, lang: 'en', format: PHONE_AUDIO });
    expect(calls).toHaveLength(2);
    expect(out.audio.length).toBe(1600);
  });
});

describe('SarvamSpeechToText', () => {
  const utterance = silence(1500, PHONE_AUDIO);

  function fields(init: RequestInit): Record<string, unknown> {
    const f = init.body as FormData;
    const o: Record<string, unknown> = {};
    for (const [k, v] of f.entries()) o[k] = v;
    return o;
  }

  it('sends translate and transcribe in parallel for a Tamil call and returns both', async () => {
    const { fetch, calls } = scriptedFetch([{ status: 200, body: sttTranslateTa }, { status: 200, body: sttTranscribeTa }]);
    const stt = new SarvamSpeechToText({ apiKey: KEY, fetch });
    const heard = await stt.transcribe(utterance, PHONE_AUDIO, { langHint: 'ta' });
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe('https://api.sarvam.ai/speech-to-text');
    const a = fields(calls[0].init), b = fields(calls[1].init);
    expect(a).toMatchObject({ model: 'saaras:v4', mode: 'translate', language_code: 'unknown' });
    expect(b).toMatchObject({ mode: 'transcribe' });
    expect((calls[0].init.headers as Record<string, string>)['api-subscription-key']).toBe(KEY);
    const file = a.file as Blob;
    const wav = readWav(Buffer.from(await file.arrayBuffer()));
    expect(wav).toMatchObject({ encoding: 'pcm16', sampleRate: 8000 });
    expect(wav.data.length).toBe(utterance.length * 2);
    expect(heard.english).toBe('Yes, send the link on WhatsApp.');
    expect(heard.text).toBe('சரி, WhatsApp-ல லிங்க் அனுப்புங்க.');
    expect(heard.lang).toBe('ta');
    expect(heard.confidence).toBe(0.93);
    expect(heard.audioSec).toBeCloseTo(3, 5); // the same 1.5 s billed twice
  });

  it('uses one request on an English call and when only English is wanted', async () => {
    const en = scriptedFetch([{ status: 200, body: sttEnglish }]);
    const heard = await new SarvamSpeechToText({ apiKey: KEY, fetch: en.fetch }).transcribe(utterance, PHONE_AUDIO, { langHint: 'en' });
    expect(en.calls).toHaveLength(1);
    expect(heard).toMatchObject({ text: 'Yes, speaking.', english: 'Yes, speaking.', lang: 'en' });
    expect(heard.audioSec).toBeCloseTo(1.5, 5);
    const one = scriptedFetch([{ status: 200, body: sttTranslateTa }]);
    const h2 = await new SarvamSpeechToText({ apiKey: KEY, fetch: one.fetch, output: 'english', language: 'hint', uploadRate: 16000 }).transcribe(utterance, PHONE_AUDIO, { langHint: 'ta' });
    expect(one.calls).toHaveLength(1);
    expect(fields(one.calls[0].init)).toMatchObject({ mode: 'translate', language_code: 'ta-IN' });
    expect(h2.text).toBe(h2.english);
    const wav = readWav(Buffer.from(await (fields(one.calls[0].init).file as Blob).arrayBuffer()));
    expect(wav.sampleRate).toBe(16000);
  });

  it('keeps wideband audio at 16 kHz and telephone audio at 8 kHz unless a rate is asked (RR-231)', async () => {
    const wideband: { encoding: 'pcm16'; sampleRate: 16000 } = { encoding: 'pcm16', sampleRate: 16000 };
    const wide = silence(1500, wideband);
    const one = scriptedFetch([{ status: 200, body: sttEnglish }]);
    await new SarvamSpeechToText({ apiKey: KEY, fetch: one.fetch }).transcribe(wide, wideband, { langHint: 'en' });
    const wavWide = readWav(Buffer.from(await (fields(one.calls[0].init).file as Blob).arrayBuffer()));
    expect(wavWide.sampleRate).toBe(16000);
    const two = scriptedFetch([{ status: 200, body: sttEnglish }]);
    await new SarvamSpeechToText({ apiKey: KEY, fetch: two.fetch }).transcribe(utterance, PHONE_AUDIO, { langHint: 'en' });
    const wavTel = readWav(Buffer.from(await (fields(two.calls[0].init).file as Blob).arrayBuffer()));
    expect(wavTel.sampleRate).toBe(8000);
    // an explicitly asked rate still wins both ways
    const three = scriptedFetch([{ status: 200, body: sttEnglish }]);
    await new SarvamSpeechToText({ apiKey: KEY, fetch: three.fetch, uploadRate: 8000 }).transcribe(wide, wideband, { langHint: 'en' });
    const wavPinned = readWav(Buffer.from(await (fields(three.calls[0].init).file as Blob).arrayBuffer()));
    expect(wavPinned.sampleRate).toBe(8000);
  });

  it('passes keyterms as one JSON field and refuses too many', async () => {
    const { fetch, calls } = scriptedFetch([{ status: 200, body: sttEnglish }]);
    await new SarvamSpeechToText({ apiKey: KEY, fetch, keyterms: ['Insurer A', 'WhatsApp'] }).transcribe(utterance, PHONE_AUDIO, { langHint: 'en' });
    expect(fields(calls[0].init).keyterms).toBe('["Insurer A","WhatsApp"]');
    expect(() => new SarvamSpeechToText({ keyterms: Array.from({ length: 51 }, (_, i) => 'k' + i) })).toThrow(/at most 50/);
  });

  it('refuses audio longer than the 30 second request limit and empty audio', async () => {
    const stt = new SarvamSpeechToText({ apiKey: KEY, fetch: scriptedFetch([{ status: 200, body: sttEnglish }]).fetch });
    await expect(stt.transcribe(silence(31000, PHONE_AUDIO), PHONE_AUDIO, {})).rejects.toThrow(/at most 30 s/);
    await expect(stt.transcribe(Buffer.alloc(0), PHONE_AUDIO, {})).rejects.toThrow(/no audio/);
  });

  it('throws NotConfiguredError without a key', async () => {
    await expect(new SarvamSpeechToText({}).transcribe(utterance, PHONE_AUDIO, {})).rejects.toBeInstanceOf(NotConfiguredError);
  });

  it('rejects a reply without a transcript and reports a refused key without retrying', async () => {
    const bad = scriptedFetch([{ status: 200, body: { language_code: 'ta-IN' } }]);
    await expect(new SarvamSpeechToText({ apiKey: KEY, fetch: bad.fetch, output: 'english' }).transcribe(utterance, PHONE_AUDIO, {})).rejects.toThrow(/no transcript/);
    const denied = scriptedFetch([{ status: 403, body: invalidKey }]);
    await expect(new SarvamSpeechToText({ apiKey: KEY, fetch: denied.fetch, output: 'english', sleep: noSleep }).transcribe(utterance, PHONE_AUDIO, {})).rejects.toThrow(/key was refused/);
    expect(denied.calls).toHaveLength(1);
  });

  it('accepts a null detected language and keeps the hint', async () => {
    const { fetch } = scriptedFetch([{ status: 200, body: { transcript: 'Hmm', language_code: null } }]);
    const h = await new SarvamSpeechToText({ apiKey: KEY, fetch, output: 'english' }).transcribe(utterance, PHONE_AUDIO, { langHint: 'ta' });
    expect(h.lang).toBe('ta');
    expect(h.confidence).toBeUndefined();
  });

  it('decodes the phone audio before sending it', async () => {
    const { fetch, calls } = scriptedFetch([{ status: 200, body: sttEnglish }]);
    const mu = Buffer.alloc(800, 0x80); // loud constant mu-law
    await new SarvamSpeechToText({ apiKey: KEY, fetch }).transcribe(mu, PHONE_AUDIO, { langHint: 'en' });
    const wav = readWav(Buffer.from(await (fields(calls[0].init).file as Blob).arrayBuffer()));
    expect(wav.data.equals(mulawToPcm16(mu))).toBe(true);
  });
});

describe('chat models', () => {
  it('SarvamChat posts an OpenAI-compatible body to the v1 endpoint with the subscription key', async () => {
    const { fetch, calls } = scriptedFetch([{ status: 200, body: chatOk('{"intent":"yes"}') }]);
    const chat = new SarvamChat({ apiKey: KEY, fetch });
    const r = await chat.complete({ system: 'classify', user: 'Customer said: yes', maxTokens: 60 });
    expect(r.text).toBe('{"intent":"yes"}');
    expect(calls[0].url).toBe('https://api.sarvam.ai/v1/chat/completions');
    const h = calls[0].init.headers as Record<string, string>;
    expect(h['api-subscription-key']).toBe(KEY);
    expect(h.authorization).toBeUndefined();
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      model: 'sarvam-105b-conversations',
      messages: [{ role: 'system', content: 'classify' }, { role: 'user', content: 'Customer said: yes' }],
      max_tokens: 60, temperature: 0, stream: false,
    });
    expect(chat.name).toBe('Sarvam:sarvam-105b-conversations');
  });

  it('OpenAiCompatibleChat takes any base URL, key and model, with a bearer token', async () => {
    const { fetch, calls } = scriptedFetch([{ status: 200, body: chatOk('ok') }]);
    const chat = new OpenAiCompatibleChat({ baseUrl: 'https://llm.example.in/v1/', apiKey: 'k2', model: 'small-1', fetch, extraBody: { reasoning_effort: 'none' } });
    await chat.complete({ system: 's', user: 'u', maxTokens: 10 });
    expect(calls[0].url).toBe('https://llm.example.in/v1/chat/completions');
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe('Bearer k2');
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({ model: 'small-1', reasoning_effort: 'none' });
  });

  it('treats an empty reply as an error and does not retry 404', async () => {
    const empty = scriptedFetch([{ status: 200, body: chatOk(null, 'length') }]);
    await expect(new SarvamChat({ apiKey: KEY, fetch: empty.fetch }).complete({ system: 's', user: 'u', maxTokens: 5 })).rejects.toThrow(/empty \(finish reason length\)/);
    const nf = scriptedFetch([{ status: 404, body: { error: { message: 'model not found', code: 'not_found_error' } } }]);
    await expect(new SarvamChat({ apiKey: KEY, fetch: nf.fetch, sleep: noSleep }).complete({ system: 's', user: 'u', maxTokens: 5 })).rejects.toBeInstanceOf(ProviderError);
    expect(nf.calls).toHaveLength(1);
  });

  it('keeps what the customer said out of error messages', async () => {
    const said = 'my card number is 4111 1111 1111 1111';
    const { fetch } = scriptedFetch([{ status: 400, body: { error: { message: 'bad input: ' + said, code: 'invalid_request_error' } } }]);
    const err = await new SarvamChat({ apiKey: KEY, fetch }).complete({ system: 's', user: said, maxTokens: 5 }).catch(e => e);
    expect(err.message).not.toContain('4111');
  });

  it('throws NotConfiguredError without a key', async () => {
    await expect(new SarvamChat({}).complete({ system: 's', user: 'u', maxTokens: 5 })).rejects.toBeInstanceOf(NotConfiguredError);
  });
});
