/* Hinglish ('hg') with Sarvam: spoken and transcribed as hi-IN, Roman text sent as written, the codemix mode for
   the customer's own words, and Hindi told from Hinglish by the transcript. Scripted fetch: no network. */
import { describe, expect, it } from 'vitest';
import { PHONE_AUDIO } from '../../contracts.js';
import { silence } from '../../audio/index.js';
import { noSleep, scriptedFetch, toneWav, ttsOk } from '../fixtures.js';
import { SarvamSpeechToText, SarvamVoice } from '../index.js';
import { MemoryAudioCache } from '../../cache/memory-cache.js';
import { createVoice } from '../../voice.js';
import { defaultRules } from '../../../core/types.js';
import { istMoment } from '../../../core/time.js';
import { hindiSamplePolicies } from '../../../core/sample/index.js';
import { getPack, renderOffer2 } from '../../../core/langs/index.js';
import { fromSarvamCode, SARVAM_STT_LANGS, SARVAM_TTS_LANGS, toSarvamCode } from './languages.js';

const KEY = 'sk_test_hg';
const utterance = silence(1500, PHONE_AUDIO);
const fields = (init: RequestInit): Record<string, unknown> => Object.fromEntries((init.body as FormData).entries());
const stt = (text: string, code = 'hi-IN') => ({ request_id: 'r', transcript: text, language_code: code, language_probability: 0.9 });

describe('Sarvam language codes for Hinglish', () => {
  it('names Hinglish hi-IN for speech and for speech to text', () => {
    expect(toSarvamCode('hg')).toBe('hi-IN');
    expect(toSarvamCode('hi')).toBe('hi-IN');
    expect(toSarvamCode('or')).toBe('od-IN');
    expect(SARVAM_TTS_LANGS).toContain('hg');
    expect(SARVAM_STT_LANGS).toContain('hg');
    // what Sarvam reports back is Hindi; the transcript decides Hinglish
    expect(fromSarvamCode('hi-IN')).toBe('hi');
  });
});

describe('SarvamVoice speaking Hinglish', () => {
  it('sends a Hinglish line as it is given, as hi-IN (script lines come with their Devanagari spoken form; a prompted agent\'s Roman words go as written)', async () => {
    const line = 'Namaste, main Ria bol rahi hoon, SSG Insurance Brokers ki taraf se ek AI assistant.';
    const { fetch, calls } = scriptedFetch([{ status: 200, body: ttsOk(toneWav(8000, 300)) }]);
    const v = new SarvamVoice({ apiKey: KEY, fetch, sleep: noSleep });
    expect(v.supports('hg')).toBe(true);
    await v.synthesize({ text: line, lang: 'hg', format: PHONE_AUDIO });
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({ text: line, language_code: 'hi-IN' });
    expect(v.voiceId('hg')).toMatch(/\|hi-IN(\||$)/);
  });
});

describe('a Hinglish script line through the voice facade to Sarvam', () => {
  it('sends the Devanagari spoken form (not the Roman caption) as hi-IN, with Ishita at pace 1.0', async () => {
    const now = istMoment('2026-11-22', 14 * 60);
    const neha = hindiSamplePolicies(now).find(p => p.name === 'Neha Gupta')!;
    const line = renderOffer2(getPack('hg'), { policy: neha, rules: defaultRules(), now });
    expect(line.text).toContain('₹9,870');
    const { fetch, calls } = scriptedFetch([{ status: 200, body: ttsOk(toneWav(8000, 300)) }]);
    const voice = createVoice({ tts: new SarvamVoice({ apiKey: KEY, fetch, sleep: noSleep }), cache: new MemoryAudioCache() });
    await voice.lineAudio(line, 'policy:' + neha.no);
    const body = JSON.parse(String(calls[0].init.body)) as Record<string, unknown>;
    expect(body).toMatchObject({ language_code: 'hi-IN', speaker: 'ishita', pace: 1, model: 'bulbul:v3', enable_preprocessing: true });
    expect(body.text).toBe('रिन्यूअल प्रीमियम 9,870 रुपये है। और आपका 25 परसेंट नो-क्लेम बोनस इस प्रीमियम में बना रहेगा। तो क्या रिन्यू कर दें?');
  });
});

describe('SarvamSpeechToText on a call with Hinglish', () => {
  it('asks for codemix on a Hinglish call and reports Hinglish for a mixed transcript', async () => {
    const { fetch, calls } = scriptedFetch([{ status: 200, body: stt('Yes, renew it.') }, { status: 200, body: stt('हाँ, policy renew कर दो') }]);
    const h = await new SarvamSpeechToText({ apiKey: KEY, fetch, language: 'hint' }).transcribe(utterance, PHONE_AUDIO, { langHint: 'hg', langs: ['en', 'hi', 'hg'] });
    expect(fields(calls[0].init)).toMatchObject({ mode: 'translate', language_code: 'hi-IN' });
    expect(fields(calls[1].init)).toMatchObject({ mode: 'codemix', language_code: 'hi-IN' });
    expect(h).toMatchObject({ lang: 'hg', english: 'Yes, renew it.', text: 'हाँ, policy renew कर दो' });
  });

  it('keeps a Hinglish call in Hinglish on a short pure-Hindi reply and moves to Hindi on a long one', async () => {
    const short = scriptedFetch([{ status: 200, body: stt('Yes.') }, { status: 200, body: stt('हाँ जी') }]);
    expect((await new SarvamSpeechToText({ apiKey: KEY, fetch: short.fetch }).transcribe(utterance, PHONE_AUDIO, { langHint: 'hg', langs: ['en', 'hi', 'hg'] })).lang).toBe('hg');
    const long = scriptedFetch([{ status: 200, body: stt('I do not want to talk now.') }, { status: 200, body: stt('मुझे अभी बात नहीं करनी है') }]);
    expect((await new SarvamSpeechToText({ apiKey: KEY, fetch: long.fetch }).transcribe(utterance, PHONE_AUDIO, { langHint: 'hg', langs: ['en', 'hi', 'hg'] })).lang).toBe('hi');
  });

  it('tells Hindi from Hinglish on a Hindi call by the English words in it', async () => {
    const pure = scriptedFetch([{ status: 200, body: stt('Call me later.') }, { status: 200, body: stt('मुझे बाद में कॉल करो') }]);
    const h = await new SarvamSpeechToText({ apiKey: KEY, fetch: pure.fetch }).transcribe(utterance, PHONE_AUDIO, { langHint: 'hi', langs: ['en', 'hi', 'hg'] });
    expect(fields(pure.calls[1].init)).toMatchObject({ mode: 'codemix' });
    expect(h.lang).toBe('hi');
    const mixed = scriptedFetch([{ status: 200, body: stt('Yes, send the link.') }, { status: 200, body: stt('हाँ please link send करो') }]);
    expect((await new SarvamSpeechToText({ apiKey: KEY, fetch: mixed.fetch }).transcribe(utterance, PHONE_AUDIO, { langHint: 'hi', langs: ['en', 'hi', 'hg'] })).lang).toBe('hg');
  });

  it('on an English call (one request, no transcript in the customer\'s script) a switch to Hindi speech goes to Hinglish', async () => {
    const { fetch, calls } = scriptedFetch([{ status: 200, body: stt('Yes, I am speaking.') }]);
    const h = await new SarvamSpeechToText({ apiKey: KEY, fetch }).transcribe(utterance, PHONE_AUDIO, { langHint: 'en', langs: ['en', 'hi', 'hg'] });
    expect(calls).toHaveLength(1);
    expect(h.lang).toBe('hg');
    // a call without Hinglish keeps Hindi
    const plain = scriptedFetch([{ status: 200, body: stt('Yes, I am speaking.') }]);
    expect((await new SarvamSpeechToText({ apiKey: KEY, fetch: plain.fetch }).transcribe(utterance, PHONE_AUDIO, { langHint: 'en', langs: ['en', 'hi'] })).lang).toBe('hi');
  });

  it('asks for Roman letters (translit), and keeps Hindi, on a Hindi call without Hinglish', async () => {
    const { fetch, calls } = scriptedFetch([{ status: 200, body: stt('Yes.') }, { status: 200, body: stt('haan policy renew kar do') }]);
    const h = await new SarvamSpeechToText({ apiKey: KEY, fetch }).transcribe(utterance, PHONE_AUDIO, { langHint: 'hi', langs: ['en', 'hi', 'ta'] });
    expect(fields(calls[1].init)).toMatchObject({ mode: 'translit' });
    expect(h.lang).toBe('hi');
    // another language keeps its own script
    const ta = scriptedFetch([{ status: 200, body: stt('Yes.', 'ta-IN') }, { status: 200, body: stt('ஆமாம்', 'ta-IN') }]);
    await new SarvamSpeechToText({ apiKey: KEY, fetch: ta.fetch }).transcribe(utterance, PHONE_AUDIO, { langHint: 'ta', langs: ['en', 'hi', 'ta'] });
    expect(fields(ta.calls[1].init)).toMatchObject({ mode: 'transcribe' });
    // the agent may ask for codemix itself
    const cm = scriptedFetch([{ status: 200, body: stt('Yes.') }, { status: 200, body: stt('हाँ') }]);
    await new SarvamSpeechToText({ apiKey: KEY, fetch: cm.fetch, mode: 'codemix' }).transcribe(utterance, PHONE_AUDIO, { langHint: 'hi' });
    expect(fields(cm.calls[1].init)).toMatchObject({ mode: 'codemix' });
  });

  it('reports Hinglish on a Hinglish call even when the runtime gives no language list', async () => {
    const { fetch } = scriptedFetch([{ status: 200, body: stt('Okay.') }, { status: 200, body: stt('हाँ') }]);
    expect((await new SarvamSpeechToText({ apiKey: KEY, fetch }).transcribe(utterance, PHONE_AUDIO, { langHint: 'hg' })).lang).toBe('hg');
  });
});
