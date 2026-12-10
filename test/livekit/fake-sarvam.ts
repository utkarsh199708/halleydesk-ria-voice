/* A local stand-in for Sarvam's REST API, for tests: the server is pointed at it with SARVAM_BASE_URL (config
   voice.sarvamBaseUrl), so the real Sarvam clients (src/voice/providers/sarvam) run unchanged and nothing leaves
   this machine.

   - POST /text-to-speech (Bulbul): checks the key and the body the client sends, records it, and answers with one
     base64 WAV of synthetic speech at the asked sample rate, about as long as the text takes to say (shortened so
     a test call stays quick).
   - POST /speech-to-text (Saaras): reads the multipart form (file, model, mode, language_code, keyterms), checks the
     WAV, and answers with the transcript the test chose for this utterance. The client sends one "translate" request
     per utterance and, outside an English call, a second one at the same time for the customer's own words
     ("transcribe" or "codemix") with the same audio; both are counted as one utterance. Like Saaras:
       translate  -> English, with the detected language_code ('en-IN', 'hi-IN')
       transcribe -> the customer's own script (Hindi in Devanagari, English words in Devanagari too)
       codemix    -> Hindi words in Devanagari, English words in Roman letters
   - POST /v1/chat/completions (Sarvam's chat model): recorded, answers that it cannot decide.

   Wrong key: 403, as Sarvam answers. Anything else: 404. */
import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AudioFormat } from '../../src/voice/contracts.js';
import { durationMs } from '../../src/voice/audio/frames.js';
import { readWav, writeWav } from '../../src/voice/audio/wav.js';
import { speechClip } from '../../src/voice/telephony/loopback.js';

/** what Saaras "heard" in one utterance */
export interface FakeUtterance {
  /** the language Saaras detects, as it names it: 'en-IN', 'hi-IN', 'ta-IN' */
  lang: string;
  /** the "translate" transcript (English) */
  english: string;
  /** the "transcribe" transcript (the customer's own script); the English when absent */
  native?: string;
  /** the "codemix" transcript (Hindi in Devanagari, English words in Roman); `native` when absent */
  codemix?: string;
  probability?: number;
}

export interface FakeTtsRequest {
  text: string; language_code: string; model: string; speaker: string; pace?: number;
  speech_sample_rate: number; output_audio_codec?: string; enable_preprocessing?: boolean;
}

export interface FakeSttRequest {
  /** which utterance it belongs to (0 based) */
  utterance: number;
  mode: string; model: string; language_code: string; keyterms: string[] | null; seconds: number;
}

export interface FakeSarvam {
  /** the base address to configure (SARVAM_BASE_URL) */
  url: string;
  tts: FakeTtsRequest[];
  stt: FakeSttRequest[];
  chat: number;
  /** requests refused (wrong key, bad body), with why */
  refused: string[];
  /** every request's key header, to check the key reached Sarvam and only Sarvam */
  keysSeen: Set<string>;
  utterances(): number;
  close(): Promise<void>;
}

export interface FakeSarvamOptions {
  /** the key the fake accepts */
  key: string;
  /** what was said in utterance i; past the end, silence (an empty transcript) */
  heard: (i: number) => FakeUtterance | undefined;
  /** speaking rate of the synthetic voice, characters a second (default 40: faster than a person, for quick tests) */
  charsPerSec?: number;
  /** longest line, ms (default 2500) */
  maxLineMs?: number;
}

/* the rates Bulbul offers that this product's audio formats use */
const BULBUL_RATES = [8000, 16000, 24000];

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => parts.push(c));
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });
}

export async function startFakeSarvam(o: FakeSarvamOptions): Promise<FakeSarvam> {
  const cps = o.charsPerSec ?? 40;
  const maxMs = o.maxLineMs ?? 2500;
  const tts: FakeTtsRequest[] = [];
  const stt: FakeSttRequest[] = [];
  const refused: string[] = [];
  const keysSeen = new Set<string>();
  let chat = 0;
  /* the utterance now being transcribed: its audio and the modes already asked for it */
  let current: { hash: string; modes: Set<string>; i: number } | null = null;
  let next = 0;

  const server: Server = createServer((req, res) => {
    const send = (status: number, body: unknown): void => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const refuse = (status: number, why: string): void => { refused.push(why); send(status, { error: { message: why, code: status === 403 ? 'invalid_api_key_error' : 'invalid_request_error' } }); };
    void (async () => {
      const body = await readBody(req);
      const path = new URL(req.url ?? '/', 'http://x').pathname;
      const key = String(req.headers['api-subscription-key'] ?? (req.headers.authorization ?? '').replace(/^Bearer /, ''));
      keysSeen.add(key);
      if (req.method !== 'POST') return refuse(404, 'not found: ' + req.method + ' ' + path);
      if (key !== o.key) return refuse(403, 'wrong key on ' + path);

      if (path === '/text-to-speech') {
        let b: FakeTtsRequest;
        try { b = JSON.parse(body.toString('utf8')) as FakeTtsRequest; } catch { return refuse(400, 'text-to-speech: body is not JSON'); }
        if (typeof b.text !== 'string' || !b.text.trim()) return refuse(400, 'text-to-speech: no text');
        if (!/^[a-z]{2}-IN$/.test(String(b.language_code))) return refuse(400, 'text-to-speech: bad language_code ' + String(b.language_code));
        if (!b.model || !b.speaker) return refuse(400, 'text-to-speech: no model or speaker');
        if (!BULBUL_RATES.includes(b.speech_sample_rate)) return refuse(400, 'text-to-speech: unsupported speech_sample_rate ' + b.speech_sample_rate);
        if (b.output_audio_codec !== undefined && b.output_audio_codec !== 'wav') return refuse(400, 'text-to-speech: this fake answers WAV only');
        tts.push(b);
        const chars = [...b.text].length;
        const ms = Math.min(maxMs, Math.max(500, Math.round((chars / cps) * 1000)));
        const fmt = { encoding: 'pcm16', sampleRate: b.speech_sample_rate } as AudioFormat;
        return send(200, { request_id: 'fake-tts-' + tts.length, audios: [writeWav(speechClip(ms, fmt), fmt).toString('base64')] });
      }

      if (path === '/speech-to-text') {
        let form: FormData;
        try {
          form = await new Request('http://x/', { method: 'POST', headers: { 'content-type': String(req.headers['content-type'] ?? '') }, body }).formData();
        } catch { return refuse(400, 'speech-to-text: not a multipart form'); }
        const file = form.get('file');
        if (!file || typeof file === 'string') return refuse(400, 'speech-to-text: no file');
        const wavBuf = Buffer.from(await file.arrayBuffer());
        let seconds: number;
        try {
          const w = readWav(wavBuf);
          seconds = durationMs(w.data.length, { encoding: w.encoding, sampleRate: w.sampleRate } as AudioFormat) / 1000;
        } catch { return refuse(400, 'speech-to-text: file is not a WAV'); }
        if (seconds > 30) return refuse(400, 'speech-to-text: more than 30 s of audio');
        const mode = String(form.get('mode') ?? 'transcribe');
        if (!['transcribe', 'translate', 'codemix', 'verbatim', 'translit'].includes(mode)) return refuse(400, 'speech-to-text: bad mode ' + mode);
        const hash = createHash('sha256').update(wavBuf).digest('hex');
        if (!current || current.hash !== hash || current.modes.has(mode)) current = { hash, modes: new Set(), i: next++ };
        current.modes.add(mode);
        const i = current.i;
        const kt = form.get('keyterms');
        stt.push({
          utterance: i, mode, model: String(form.get('model') ?? ''), language_code: String(form.get('language_code') ?? ''),
          keyterms: typeof kt === 'string' ? JSON.parse(kt) as string[] : null, seconds,
        });
        const u = o.heard(i);
        const transcript = !u ? '' : mode === 'translate' ? u.english : mode === 'codemix' ? (u.codemix ?? u.native ?? u.english) : (u.native ?? u.english);
        return send(200, { request_id: 'fake-stt-' + stt.length, transcript, language_code: u ? u.lang : null, language_probability: u ? (u.probability ?? 0.95) : null });
      }

      if (path === '/v1/chat/completions') {
        chat++;
        return send(200, { id: 'fake-chat-' + chat, object: 'chat.completion', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'none' } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } });
      }
      return refuse(404, 'not found: ' + path);
    })().catch((e: unknown) => { refused.push('fake failed: ' + String(e)); if (!res.headersSent) send(500, { error: { message: 'fake failed' } }); });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;
  return {
    url: 'http://127.0.0.1:' + port,
    tts, stt, refused, keysSeen,
    get chat() { return chat; },
    utterances: () => next,
    close: () => new Promise<void>((r) => { server.closeAllConnections?.(); server.close(() => r()); }),
  };
}
