/* Response shapes recorded from the provider's documentation and from the 22 November 2026
   account checks (BRIEF facts). Used by tests only: no network. */
import { samplesToPcm16 } from '../audio/pcm.js';
import { writeWav } from '../audio/wav.js';
import type { FetchFn } from './http.js';

export function toneWav(rate: number, ms: number, freq = 300): Buffer {
  const n = Math.round((rate * ms) / 1000);
  const s = new Int16Array(n);
  for (let i = 0; i < n; i++) s[i] = Math.round(8000 * Math.sin((2 * Math.PI * freq * i) / rate));
  // the provider writes WAV with a PCM16 header; a rate outside AudioFormat (22050) is valid in a WAV
  return writeWav(samplesToPcm16(s), { encoding: 'pcm16', sampleRate: rate as 8000 });
}

export const ttsOk = (wav: Buffer) => ({ request_id: '20261122_abc', audios: [wav.toString('base64')] });

export const ttsWrongSpeaker = {
  error: {
    message: 'Speaker \'ishita_en_customer\' is not compatible with model bulbul:v3. Valid speakers: shubh, aditya, ritu, priya, neha, rahul, pooja, rohan, simran, kavya, amit, dev, ishita, shreya',
    code: 'invalid_request_error',
    request_id: '20261122_def',
  },
};

export const invalidKey = { error: { message: 'Invalid API key', code: 'invalid_api_key_error', request_id: null } };
export const rateLimited = { error: { message: 'Rate limit exceeded', code: 'rate_limit_exceeded_error' } };
export const seatBudget = { error: { message: 'Seat budget exhausted', code: 'seat_budget_exhausted_error' } };
export const noCredits = { error: { message: 'No credits available.', code: 'insufficient_quota_error' } };
export const overloaded = { error: { message: 'Service overloaded', code: 'internal_server_error' } };

export const sttTranslateTa = { request_id: '20261122_t1', transcript: 'Yes, send the link on WhatsApp.', language_code: 'ta-IN', language_probability: 0.93 };
export const sttTranscribeTa = { request_id: '20261122_t2', transcript: 'சரி, WhatsApp-ல லிங்க் அனுப்புங்க.', language_code: 'ta-IN', language_probability: 0.95 };
export const sttEnglish = { request_id: '20261122_e1', transcript: 'Yes, speaking.', language_code: 'en-IN', language_probability: 0.99 };

export const chatOk = (content: string | null, finish = 'stop') => ({
  id: 'chatcmpl-1', object: 'chat.completion', created: 1795000000, model: 'sarvam-105b-conversations',
  choices: [{ index: 0, finish_reason: finish, message: { role: 'assistant', content } }],
  usage: { prompt_tokens: 210, completion_tokens: 14, total_tokens: 224 },
});

export interface Recorded { url: string; init: RequestInit }

/** a fetch that answers from a list of responses in order and records every request */
export function scriptedFetch(responses: Array<{ status: number; body: unknown; headers?: Record<string, string> } | Error>): { fetch: FetchFn; calls: Recorded[] } {
  const calls: Recorded[] = [];
  let i = 0;
  const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const r = responses[Math.min(i++, responses.length - 1)];
    if (r instanceof Error) throw r;
    const body = typeof r.body === 'string' ? r.body : JSON.stringify(r.body);
    return new Response(body, { status: r.status, headers: { 'content-type': 'application/json', ...(r.headers ?? {}) } });
  }) as FetchFn;
  return { fetch, calls };
}

export const noSleep = async () => {};
