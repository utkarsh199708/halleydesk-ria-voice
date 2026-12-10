# Voice providers: speech to text, voice, language model

Owner: Voice IO. Code: `src/voice/providers`, `src/voice/text`, `src/voice/nlu`, `src/voice/cache`, `src/voice/voice.ts`, tools `tools/voice-smoke.ts` and `tools/voice-verify.ts`.

The provider is Sarvam AI. This page says what the code relies on, where each fact comes from, and what is still unconfirmed. Pages were read on 22 November 2026 (append `.md` to any docs.sarvam.ai URL for the plain text).

## 1. What the code sends

| Call | Request | Reply used |
|---|---|---|
| Voice | `POST https://api.sarvam.ai/text-to-speech`, header `api-subscription-key`, JSON `{ text, language_code: "ta-IN", model: "bulbul:v3", speaker: "ishita", pace: 1, speech_sample_rate: 8000, output_audio_codec: "wav", enable_preprocessing: true }` | `audios[0]`, base64 WAV. Read, resampled if the rate differs, encoded as mu-law locally |
| Speech to text | `POST https://api.sarvam.ai/speech-to-text`, multipart `file` (WAV, 16-bit PCM, 8 kHz), `model=saaras:v4`, `mode=translate`, `language_code=unknown` (and `keyterms` if configured). For a non-English call a second request with `mode=transcribe` runs in parallel | `transcript`, `language_code`, `language_probability` |
| Language model | `POST https://api.sarvam.ai/v1/chat/completions`, header `api-subscription-key`, OpenAI-compatible body, `model: "sarvam-105b-conversations"`, `max_tokens: 80`, `temperature: 0` | `choices[0].message.content`, one line of JSON |

`OpenAiCompatibleChat` takes any base URL, key, model and auth style (bearer or `api-subscription-key`), so the language model can be pointed elsewhere without code changes.

All three: the key is passed in by the server (nothing in `src/voice` reads the environment); without a key the first use throws `NotConfiguredError`; each attempt has a timeout (15 s by default); 429 and 5xx are retried at most twice with exponential backoff (300 ms, 600 ms, capped at 3 s; `Retry-After` honoured up to the cap); 400, 401, 402, 403, 404 and 422 are never retried, nor a 429 that says `seat_budget_exhausted_error`; a dropped connection is retried, a timeout is not (on a live call a second wait is worse than "sorry, could you say that again"). Replies are validated; error messages carry the status and Sarvam's error code and message with the spoken or heard text removed; logs carry only metadata. Every client takes an injectable `fetch`. The address is https://api.sarvam.ai unless the server sets `SARVAM_BASE_URL` (http:// only for localhost): `test/livekit/sarvam-path.test.ts` points it at a local stand-in (`test/livekit/fake-sarvam.ts`) and runs a whole LiveKit browser call in English, Hindi and Hinglish through the server's own wiring.

## 2. Confirmed

| Fact | Source |
|---|---|
| Voice request and reply shape above; wrong speaker returns 400 listing the valid speakers; bad key returns 403 `invalid_api_key_error`; `ishita` on `bulbul:v3`; v4-flash personas such as `ishita_en_customer` | Measured on a real account, 22 Nov 2026 (brief) |
| Speech to text multipart shape with `file`, `model=saaras:v4`, `mode=transcribe`, `language_code` returns `{ transcript, language_code }` | Measured, 22 Nov 2026 (brief) |
| Voice Rs 3 per 1,000 characters on v3, Rs 2 on v4-flash; speech to text Rs 0.49 a minute, billed per second | Measured (brief); same figures on `/api/getting-started/pricing` |
| `speech_sample_rate` accepts 8000, 16000, 22050, 24000, 32000, 44100, 48000 on REST; default 22050 | `/api-reference/text-to-speech/convert`, `/api/api-guides-tutorials/models/bulbul` |
| `output_audio_codec` accepts `wav`, `mulaw`, `alaw`, `linear16`, `mp3`, `opus`, `flac`, `aac` | same |
| 2,500 characters per REST voice request (longer text is split at sentence ends here) | same |
| Voice languages (both models): bn, en, gu, hi, kn, ml, mr, od (Odia), pa, ta, te. v4-flash has dedicated personas for 9 of them; Malayalam and Odia use any persona | `/api/api-guides-tutorials/models/bulbul` |
| v4-flash has no Ishita persona for Tamil (only `gokul_ta_narration`, `aravind_ta_*`, `vijay_ta_narration`), so Ishita in every language means `bulbul:v3` | `/api/api-guides-tutorials/text-to-speech/voices` |
| No SSML; romanised Indic input degrades quality (write Indic words in native script) | Bulbul page, "Known limitations" |
| `mode=translate` returns English from any supported language; `transcribe`, `verbatim`, `translit`, `codemix` are the other modes; one mode per request | `/api/api-guides-tutorials/models/saaras` |
| `language_code=unknown` makes Saaras detect the language and return `language_probability`; with a fixed code detection is skipped | Saaras page and `/api-reference/speech-to-text/transcribe` |
| Speech to text REST takes up to 30 s of audio; WAV is auto-detected; raw PCM only at 16 kHz; "optimised for 8 kHz telephony audio" | same |
| `keyterms`: up to 50 terms of up to 64 characters, one JSON-encoded form field, saaras:v4 only | `/api-reference/speech-to-text/transcribe` |
| Speech to text languages: 22 Indian languages and English | Saaras page |
| Chat: `/v1/chat/completions` serves `sarvam-105b` and `sarvam-105b-conversations`; the conversations variant always runs with reasoning off; `sarvam-105b` thinks by default, and a small `max_tokens` can come back empty | `/api/token-factory/chat-completions` |
| Chat price for both Sarvam 105B models: Rs 10 per million input tokens, Rs 25 per million output tokens (introductory to the end of 2026) | pricing page |
| Rate limits, pay as you go: speech to text REST 60 requests a minute; voice REST 60 a minute; Sarvam-105B 60 a minute; per account, not per key; token bucket | pricing page, "Rate limits" |
| Retry only 429, 500, 502, 503 with exponential backoff; 402 means no credits, never retry; 429 `seat_budget_exhausted_error` needs a top-up | `/api/getting-started/errors-troubleshooting` |
| Streaming exists: speech to text WebSocket (8 or 16 kHz, server-side VAD events) and voice HTTP stream and WebSocket (up to 24 kHz) | `/api-reference/speech-to-text/transcribe/realtime/ws`, Bulbul page |
| Text language detection exists (`/text-lid`, Rs 0.35 per 1,000 characters); not used, because Saaras detects the language from the audio | `/api-reference/text/identify-language`, pricing page |

## 3. Not confirmed (check with `tools/voice-smoke.ts` before the first live call)

- Whether `mode=translate` returns the detected source language in `language_code` (the docs describe the field for every mode; no example shows it for translate). If it returns null, `Heard.lang` falls back to the call's language and Ria follows a switch only when the customer asks for it by name.
- That `speech_sample_rate: 8000` with `output_audio_codec: "wav"` returns 8 kHz 16-bit PCM WAV. The code reads whatever WAV comes back (any rate, PCM or mu-law, unknown data length) and converts, so a different rate costs a resample, not a failure.
- What `output_audio_codec: "mulaw"` returns (raw bytes or a WAV container). Not used for that reason; WAV is the measured shape. Sarvam's IVR guide recommends mu-law at 8 kHz for phone legs, so switching later would save one local conversion.
- How characters are counted for billing (code points or UTF-16 units; they differ for some scripts). `Synthesized.chars` counts code points.
- Streaming STT latency at phone quality. First partial within 300 ms and final p50 under 250 ms are targets only; no representative phone clips or live credentials were available to measure them. The earlier demo recording run (193 English lines, Bulbul v3, 24 kHz, one at a time with a 0.25 s pause) took 661 s, about 3.2 s a line including the pause; this is not a phone-call measurement. `tools/voice-smoke.ts` prints per-request time but does not calculate streaming percentiles.
- How well Saaras detects the language of very short replies ("aama", "haan") with `language_code=unknown`. If detection is poor, set `language: 'hint'` on `SarvamSpeechToText` (sends the call's language; Ria then follows a switch only when asked by name).
- Whether Hindi and the other languages read `[[d:2291]]` (sent as "2 2 9 1"), `₹16,600` and clock times correctly with `enable_preprocessing`. English and Tamil are spelled out here (section 4); every other language needs a `tools/voice-verify.ts` pass first.

## 4. Speech text per language

`src/voice/text` turns `SpokenLine.speak` into what the provider receives.

| Language | Numbers, amounts, times | Why |
|---|---|---|
| English | Spelled out here: `₹1,44,170` becomes "one lakh forty-four thousand one hundred and seventy rupees", `[[d:2291]]` "two two nine one", `4:05 PM` "four oh five PM" | Ported from the demo's `normalize_en.py`, whose output was checked by listening back with speech to text; the port matches it on all 201 English lines of the demo |
| Tamil | Spelled out here in Tamil words (Indian grouping, adjectival forms, -அரை for half hours, locative after a digit string); English words such as WhatsApp stay as written | Ported from the demo's tested `tamil_text.py` (`keep_english=True`); matches it on all 200 Tamil lines |
| Others | Only `[[d:...]]` is resolved, to digits separated by spaces; amounts, times and percentages go to the provider with `enable_preprocessing: true` | No tested number module exists for them yet |

Every language: phoneme links (`[Priya](/pɹˈijə/)`, read aloud as words on 22 November), tags, other `[[x:...]]` markers and stray symbols are removed, and `findMarkup` reports anything left.

## 5. Choices made and why

- Native calls use Sarvam's realtime WebSocket, `stream_type=fast`, 100 ms audio chunks and server VAD. Customer audio is sent only while Ria is listening. Each phrase final is joined from an English translation stream and a transcript stream when `output: 'both'`; English calls use one stream. The transcript stream's mode follows `nativeMode` (`languages.ts`), as on REST: on a call in or with Hinglish, Hindi is asked for in `mode=codemix` (Hindi words in Devanagari, English words in Roman letters), which is what tells Hinglish from Hindi; other Hindi in `mode=translit` (Roman letters), whose interim text is mechanically romanized for display, then replaced by Sarvam's final transliteration; other languages in `mode=transcribe`.
- A disconnected or late realtime stream is logged per call. The current utterance is sent through the REST path, then realtime STT reconnects for the next phrase. No late partial or final is reused across that gap.
- Each call passes a bounded keyterm list of fixed domain words only: the broker's name, Ria's names and the insurers the broker works with (capped at 50 terms of 64 characters). No customer data is included, because the realtime endpoint takes keyterms in its WebSocket query string. The lead's name is therefore not boosted.
- REST fallback audio is sent as 8 kHz WAV (Saaras is tuned for 8 kHz; 16 kHz is an option, `uploadRate`). `Heard.audioSec` reports the seconds billed, including each active recognition stream.
- Voice audio is asked for at the rate the caller needs (8 kHz for a phone line) as WAV and converted to mu-law locally.
- One voice for every language: Ishita on `bulbul:v3`, pace 1.0, provider default temperature. Per-language overrides are configuration; `voiceId(lang)` includes model, speaker, pace, preprocessing and language, so a change re-synthesizes instead of serving old audio.
- Language model: `sarvam-105b-conversations`, temperature 0, 80 tokens, used only when the rules are unsure (section 6).

## 6. Understanding (`createNlu`)

Rules first, on the English rendering (and a few native-script words): yes and no in many forms (including "haan", "theek hai", "sari", "aama", "illa", "venda", "nahi"), similarity to each option's label and examples, and the values an option carries (callback time or slot, quote position or "the cheaper one", clock time, language). Requests that override the script (a person; do not call; who is calling or is this a machine; say that again) are detected first and returned only when the matching option is offered, found by id (`human`, `dnc`, `robot`, `repeat` and similar; configurable) or by the option's own examples.

The rules decide when the best option scores at least `accept` (0.55) and leads the next by `margin` (0.1). Otherwise the model, if configured, is asked to choose among the same options or "unclear", with a fixed prompt; its reply is parsed strictly and anything that is not an offered id is unclear. Nothing but fillers ("hmm") is unclear without asking the model. `NluResult.source` is `model` whenever the model was asked (also when it failed), so the session's model-call count is right.

Values returned in `IntentData`: `slotIndex` and `quoteIndex` are 0-based; `lang` is an ISO 639 code; `time` is in the form the script engine's `slotFromTime` reads: `HH:MM` (24-hour, the next such time) when no later day was named, or an India-time moment such as `2026-11-23T17:00:00+05:30` when one was ("tomorrow at 5", "Saturday morning"). "After six" becomes 18:30 and "before five" 16:30; a part of the day alone becomes the demo's own choices (morning 10:30, afternoon 14:00, evening 18:30, night 20:00), which Ria repeats back for confirmation. A day with no time ("tomorrow") carries no time, so Ria asks again. The date comes from the `clock` passed to `createNlu` (the system clock by default).

The script offers one option per callback slot (`slot0`, `slot1`, ... each labelled with its time) and `time` for any other time; a heard time that fits an offered slot chooses that slot. Each language the call may switch to is its own option (`lang:ta`); a request for a language that is not offered is unclear.

## 7. Costs per call (list prices, pay as you go)

| Part | Price | Typical use per connected minute |
|---|---|---|
| Voice | Rs 3 per 1,000 characters (v3) | Personal lines only after the first call; fixed lines come from the cache |
| Speech to text | Rs 0.49 a minute per request | Only the customer's utterances; twice for non-English calls with `output: 'both'` |
| Language model | Rs 10 / Rs 25 per million tokens in / out | About 300 tokens in and 20 out when asked: about Rs 0.0035 a call |

Run `npx tsx tools/voice-smoke.ts --dry-run` to see what a smoke run would spend; it always prints the estimate before sending anything.

## Measured on a real account (lead's run of `tools/voice-smoke.ts`, 23 November 2026)

| Step | Result |
|---|---|
| Voice, English, 130 characters, phone quality (8 kHz) | 8.3 s of audio returned in 3.6 s |
| Voice, Tamil, 143 characters, phone quality | 9.5 s of audio returned in 2.4 s |
| Speech to text, English, 8.3 s of audio | 1.9 s; language detected as English; amount and digits correct |
| Speech to text, Tamil, 9.5 s of audio (two requests: own words and English) | 1.8 s; language detected as Tamil; English rendering returned; amount and digits correct |
| Rules on "Haan theek hai, link bhej do." | renew, 17 ms |
| Model on an ambiguous sentence | "unclear" in 375 ms |
| Cost of the whole run | about Rs 1.04 |

What this confirms: 8 kHz output works, translate mode returns English, and the language is detected.

What it means for a call: after the customer stops speaking, Ria's reply starts after the end-of-speech pause (about 0.7 s) plus speech to text (about 1.8 s), so roughly 2.5 seconds when her line is already cached. That is acceptable for a first pilot and slower than a person. The next step to shorten it is streaming speech to text. Voice takes 2.4 to 3.6 s for a personal line, which is why personal lines are synthesized one step ahead while the previous line plays.

Not yet measured: real phone audio (noise, 8 kHz microphones), languages other than English and Tamil, and behaviour under several calls at once.

## One complete call through the real provider, no phone (lead's run of `tools/voice-loopback-call.ts`, 23 November 2026)

A full English renewal call ran through the real code: loopback carrier, real speech to text, real voice, rules, the real script engine. The customer's side was four spoken replies synthesized in a different voice.

| Measure | Result |
|---|---|
| Outcome | Renewal agreed; all six guardrail checks met |
| Call length | 72 s connected |
| Understanding | All four replies understood by rules; the model was not needed |
| Voice | 748 characters synthesized (empty cache), Rs 2.24 |
| Speech to text | 7.1 s sent (only the customer's utterances), Rs 0.06 |
| Total | Rs 2.50 for the call, with nothing cached |
| Reply delay | 3.4 to 4.3 s from the end of the customer's speech to Ria's reply, on an empty cache |

The reply delay on an empty cache is too long. Work to prepare the next line while the customer is speaking followed this measurement; see the report of that change for the figures after it.

## The same call after preparing the next line ahead (lead's second real run, 23 November 2026)

| Measure | Before | After |
|---|---|---|
| Reply delay, per turn | 3.4 to 4.3 s | 1.3 to 1.9 s (average 1.7 s) |
| Reply audio ready before the answer was understood | no | yes, on all four turns (5 to 19 s early) |
| Characters synthesized, empty cache | 748 | 975 (227 prepared and not said, almost all fixed lines that are then cached for every call) |
| Outcome and checks | Renewal agreed, all met | Renewal agreed, all met |
| Cost of the call, nothing cached | Rs 2.50 | Rs 3.18 |

What is left in the delay is the end-of-speech pause and speech to text. Streaming speech to text is the next step if a pilot shows this is still too slow.
