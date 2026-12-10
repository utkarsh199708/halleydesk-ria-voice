# Telephony: carriers, the call session and the simulator

This document is for whoever connects the product to a phone carrier. It says what the voice runtime expects, how to set up each supported carrier, what was confirmed from the carrier's own documentation and what was not, and what the Indian rules require. The code is in `src/voice/telephony`, `src/voice/session`, `src/voice/runtime` and `src/voice/sim`.

## 1. Rules in India that the carrier set-up must follow

- **1600-series caller id.** By TRAI's direction of 16 December 2025 (press release No. 151/2025, https://www.trai.gov.in/sites/default/files/2025-12/PR_No.151of2025.pdf, direction https://trai.gov.in/sites/default/files/2025-12/Direction_16122025.pdf), entities regulated by IRDAI, which includes insurance brokers and other insurance intermediaries, must make service and transactional calls to customers from 1600-series numbers. The last date was 15 February 2026. Renewal reminder calls are service calls.
- **The caller id is the broker's own 1600-series number**, provisioned by the broker's telecom operator and routed to the carrier account used here. It is set as `voice.callerId`. The start-up self-check reports a caller id that does not look like a 1600-series number (`1600` followed by six digits, with or without `+91` or `0`).
- Vobiz documents both ways of getting a 1600 number onto its platform: the broker obtains it from an operator who routes it to Vobiz, or Vobiz requests it on the broker's behalf (https://www.vobiz.ai/docs/best-practices/140-160-acquisition). 1600 numbers are outbound only; calls back from customers need a separate number.
- **Calling hours** (the broker's window inside 9 AM to 9 PM India time) are enforced by the scheduler before `start()` is called; the voice runtime does not dial on its own.
- Ria says the call may be recorded in her opening lines whether or not recording is switched on.

## 2. What the runtime needs from a carrier

A two-way audio stream over a WebSocket (customer audio in, Ria's audio out, a way to drop queued audio, a way to know when audio has finished playing), a REST request to place a call, status callbacks for ringing, answered, busy, no answer, failed and ended, and a way to hang up. Transfer and machine detection are used when the carrier offers them.

Every adapter implements `TelephonyProvider` from `src/voice/contracts.ts`. Credentials come in as arguments; nothing reads the environment. Each adapter takes an injectable `fetch`, so tests run without a network.

The customer's full number is passed to `placeCall` and nowhere else. It is not kept on the call, not written to a log or a report, and carrier error texts are stripped of anything that looks like a phone number before they are logged.

## 3. Settings

The server passes `AppConfig.voice` through `createNativeVoice` (`src/voice/runtime/create.ts`). `voice.carrier` picks the adapter; `voice.carrierAccount` holds its account settings:

| Carrier | `carrierAccount` keys (required) | Optional |
|---|---|---|
| `twilio` (and Twilio-compatible) | `accountSid`, `authToken` | `apiKeySid`, `apiKeySecret` (REST calls with an API key; webhooks are still signed with the auth token), `apiBase` (a compatible provider's API), `name` (path segment, default `twilio`) |
| `plivo` | `authId`, `authToken` | `apiBase` |
| `vobiz` | `authId`, `authToken` | `apiBase` |
| `exotel` | `accountSid`, `apiKey`, `apiToken`, `webhookSecret` (a long random string of your choice) | `subdomain` (`api.in.exotel.com`, the default, or `api.exotel.com`), `sampleRate` (8000, 16000 or 24000) |
| `loopback` | none | |

Also needed: `publicUrl` (the public `https://` address of this server; carriers call it back and open the audio socket on `wss://` at the same host), `callerId`, `maxConcurrentCalls`. Optional: `transferTo` (the team's number for transfers), `recordCalls` with a `saveRecording` store (`fileRecordings(dataDir)` writes `recordings/<callId>.wav`), `machineDetection` (default on), `maxCallMin` (default 10; the carrier is also given a time limit one minute longer as a backstop).

`voiceSelfCheck(config, deps)` returns `{ part, ok, detail }` lines for the start-up log and `/readyz`: carrier and its missing account keys, public address, caller id, speech to text, voice, language model, recording, calls at once. A missing key makes `createNativeVoice` throw `NotConfiguredError` naming it.

## 4. What the server owner must do to mount `VoiceHttp`

`createNativeVoice(...)` returns `{ runtime, http, close }`. The server mounts `http` under `/voice/`:

1. **Every method on `/voice/*`** (at least GET and POST): build an `HttpIn` with `method`, `path` (the path only, for example `/voice/plivo/answer/CALL-1`), `query`, `headers` (as received), `body` (parsed) and **`rawBody`** (the body exactly as received, as a string). Signatures are checked against the form fields of the raw body, so keep the raw body for form-encoded and JSON requests on these routes. Return `HttpOut` as is (status, headers, body). These routes are public: each adapter checks its carrier's signature (or, for Exotel, the secret in the path) and answers 403 when it does not match.
2. **WebSocket upgrades on `/voice/*`**: call `http.socket(path, query, socket)` with the `ws` socket (it already satisfies `WebSocketLike`). The runtime reads the carrier's first messages to learn which call the socket belongs to, checks the per-call secret, and closes the socket with code 1008 when it does not match.
3. The public address in `publicUrl` must be exactly what the carrier calls, including scheme and host, with no trailing path: Twilio and Plivo sign the full address they called. Behind a proxy, that is the outside address, not the internal one.
4. Pass `close()` to the shutdown sequence: it stops new calls, ends live ones (saying the closing line when one is configured and cached) and resolves when each has been reported through `onFinished`.
5. Paths used, per carrier `<c>`: `/voice/<c>/status/<callId>` (Twilio), `/voice/<c>/amd/<callId>` (Twilio, Plivo, Vobiz), `/voice/<c>/answer|ring|hangup|transfer/<callId>` (Plivo, Vobiz), `/voice/exotel/status/<callId>/<webhookSecret>`, and the audio socket `/voice/<c>/stream`.

## 5. The carriers

### Twilio and Twilio-compatible (`twilio-compatible.ts`)

Read on 22 November 2026:
- https://www.twilio.com/docs/voice/media-streams/websocket-messages
- https://www.twilio.com/docs/voice/twiml/stream
- https://www.twilio.com/docs/voice/api/call-resource
- https://www.twilio.com/docs/voice/answering-machine-detection
- https://www.twilio.com/docs/usage/security and https://www.twilio.com/docs/usage/webhooks/webhooks-security

Confirmed and implemented:
- Placing a call: `POST {apiBase}/2010-04-01/Accounts/{AccountSid}/Calls.json`, form-encoded, Basic auth. `To`, `From`, `Twiml` (the answer document inline, under 4,000 characters), `StatusCallback` with `StatusCallbackEvent` initiated, ringing, answered, completed, `Timeout` (ring time), `TimeLimit`, and `MachineDetection=Enable` with `AsyncAmd=true` and `AsyncAmdStatusCallback`.
- The answer document: `<Connect><Stream url="wss://…/voice/twilio/stream">` with `<Parameter>` elements for the call id and a per-call secret. The stream URL does not take query strings, so the parameters go in `<Parameter>`; they come back in `start.customParameters`.
- WebSocket messages: `connected`, `start` (`streamSid`, `callSid`, `customParameters`, mu-law 8 kHz), `media` (base64 mu-law, inbound track), `mark`, `stop`; sent back: `media`, `mark`, `clear`. On `clear` Twilio returns the outstanding marks.
- Status callbacks: `CallStatus` ringing, in-progress, completed, busy, no-answer, failed, canceled; `CallDuration`; `SipResponseCode`. Machine detection results in `AnsweredBy` (`machine_start`, `machine_end_*`, `fax` are taken as a machine).
- Signature: `X-Twilio-Signature`, HMAC-SHA1 with the auth token over the full URL followed by the POST fields sorted by name (name and value, no separator), base64. The test reproduces the worked example from Twilio's security documentation (earlier edition: token `12345`).
- Hang-up: update the call with `Status=canceled` while ringing, `Status=completed` once answered. Transfer: update the call with new TwiML `<Dial callerId="…">number</Dial>`, which ends the stream.

Not confirmed:
- Twilio recommends its SDK for signature checks and says new parameters may be added; the check here uses every field received, as the documentation requires, but has not been run against a live callback.
- Webhooks signed with shared keys and HMAC-SHA256 (an optional Twilio setting) are not supported; leave the account on the default.
- Twilio-compatible providers differ in details; only the documented Twilio behaviour is implemented.

### Plivo and Vobiz (`plivo.ts`)

Plivo, read on 22 November 2026:
- https://plivo.com/docs/voice/api/calls
- https://plivo.com/docs/voice-agents/audio-streaming/xml/stream and https://plivo.com/docs/voice/xml/audio-streaming
- https://plivo.com/docs/voice-agents/audio-streaming/concepts/audio-streaming-reference
- https://plivo.com/docs/voice/xml/overview, https://plivo.com/docs/voice/concepts/callbacks, https://plivo.com/docs/voice/troubleshooting/hangup-causes
- https://plivo.com/docs/voice/concepts/signature-validation
- https://plivo.com/docs/voice/concepts/machine-detection, https://plivo.com/docs/voice-agents/audio-streaming/concepts/best-practices
- https://plivo.com/docs/voice/use-cases/transfer-to-human-agent/did-forward

Confirmed and implemented:
- Placing a call: `POST https://api.plivo.com/v1/Account/{auth_id}/Call/`, JSON, Basic auth, with `from`, `to`, `answer_url`, `ring_url`, `hangup_url` (all POST), `ring_timeout`, `time_limit`, `machine_detection=true` and `machine_detection_url`. The response gives a `request_uuid`; the call's `CallUUID` arrives in the callbacks.
- The answer document: `<Stream bidirectional="true" keepCallAlive="true" contentType="audio/x-mulaw;rate=8000" extraHeaders="t=…">wss://…/voice/plivo/stream</Stream>`.
- WebSocket events: `start` (`callId`, `streamId`, `extra_headers`), `media`, `playedStream` (a checkpoint has played), `clearedAudio`; sent back: `playAudio` (contentType and sampleRate matching the stream), `checkpoint`, `clearAudio`.
- Callbacks: `CallStatus` and `HangupCause` (`USER_BUSY`, `NO_ANSWER`, …), `Duration`; `Machine=true` on the machine detection address.
- Hang-up: `DELETE …/Call/{call_uuid}/`. Transfer: `POST …/Call/{call_uuid}/` with `legs=aleg` and `aleg_url`, whose document is `<Dial callerId><Number>`; Plivo says to close the socket when transferring a `keepCallAlive` stream, which the adapter does.
- Signature: `X-Plivo-Signature-V3` (and `-Ma-V3`) with `X-Plivo-Signature-V3-Nonce`, HMAC-SHA256 with the auth token, base64; a comma-separated list when several tokens are active.

Not confirmed:
- **The exact V3 string when the address has no query string.** Plivo's page shows only an example with a query (`…?foo=bar.` + sorted fields + `.` + nonce), and its two examples disagree on one field. The adapter follows that example and, for an address without a query, joins the fields with `?`, which is how I understand Plivo's server SDKs to build it (their source was not checked here). Check this against the first real callback; if it fails, every Plivo webhook will be refused with 403, which shows in the log.
- Phone numbers are sent as digits without `+`, as in Plivo's examples (`14157654321`); the curl example uses `+`. Either may work.
- Hanging up a call that is still ringing: the documented hang-up takes the `call_uuid`, which Plivo gives only in its first callback. The adapter sends the hang-up as soon as the ring or answer callback names the call. A request-level cancel was not found in the current documentation and is not used.
- Whether checkpoints still pending are confirmed after `clearAudio`: the adapter treats `clearAudio` as the end of everything queued.

Vobiz, read on 22 November 2026:
- https://www.vobiz.ai/docs/call/make-call, https://www.vobiz.ai/docs/call/hangup-call, https://www.vobiz.ai/docs/call/transfer-call, https://www.vobiz.ai/docs/call/machine-detection, https://www.vobiz.ai/docs/call/overview
- https://www.vobiz.ai/docs/xml/stream, https://www.vobiz.ai/docs/concepts/streaming-websockets
- https://www.vobiz.ai/docs/concepts/callbacks, https://www.vobiz.ai/docs/concepts/validating-callbacks
- https://www.vobiz.ai/docs/best-practices/140-160-acquisition

What differs from Plivo (all handled by `flavour: 'vobiz'`):

| | Plivo | Vobiz |
|---|---|---|
| API address | `https://api.plivo.com/v1/Account/{auth_id}/…` | `https://api.vobiz.ai/api/v1/Account/{auth_id}/…` |
| Authentication | HTTP Basic (auth id, auth token) | headers `X-Auth-ID` and `X-Auth-Token` |
| Call id | `request_uuid` first, `CallUUID` in callbacks | `request_uuid` is the `call_uuid`, so a ringing call can be hung up at once |
| Webhook signature | `X-Plivo-Signature-V3`: URL, sorted POST fields, `.`, nonce | `X-Vobiz-Signature-V3`: URL without its query, `.`, nonce; the body is not signed |
| Signature present | on every request | only when **auth credentials are configured on the callback URL** in the Vobiz console; otherwise no signature headers are sent |
| `extraHeaders` | example uses `;` between pairs | letters and digits only, example uses `,`; both are parsed |
| Stream events | as Plivo | as Plivo; Vobiz also documents `stop` from the application, not used here |

Because the Vobiz signature does not cover the body and query, the call id is in the path, which it does cover. The adapter fails closed: a Vobiz callback without a valid signature is refused. **Set auth credentials on the callback URLs in the Vobiz console** before the first call, or every callback will be refused.

### Exotel (`exotel.ts`)

Read on 22 November 2026:
- https://developer.exotel.com/docs/agentstream/connect-voice-ai
- https://developer.exotel.com/docs/agentstream/websocket-protocol
- https://developer.exotel.com/docs/agentstream/stream-voicebot-applet
- https://developer.exotel.com/docs/agentstream/programmable-voice (the Legs API, not used)
- https://developer.exotel.com/docs/references/webhooks

Confirmed and implemented:
- Placing a call: `POST https://api.in.exotel.com/v1/Accounts/{AccountSid}/Calls/connect`, form-encoded, Basic auth with the API key and token. `From` (the customer), `CallerId` (the broker's number on Exotel), `StreamUrl`, `StreamType=bidirectional`, `StatusCallback`, `StatusCallbackEvents[]` ringing, answered, terminal, `TimeLimit`, `CustomField`. The response's `Call.Sid` names the call (an XML response is read too).
- WebSocket messages: `connected`, `start` (`stream_sid`, `call_sid`, `custom_parameters`, `media_format`), `media` (base64 raw 16-bit PCM, 8 kHz by default), `mark`, `stop` (`reason` stopped or callended); sent back: `media`, `mark`, `clear`.
- Audio sent to Exotel goes in chunks of at least 3,200 bytes in multiples of 320 bytes, so the session sends 200 ms frames and the end of a line is padded with silence.
- Status callbacks: `Status` completed, failed, busy, no-answer; `EventType` answered or terminal; `Legs[].AnsweredBy` (`Machine` is taken as an answering machine); `ConversationDuration`.

Not confirmed or not available:
- **Webhook signatures**: Exotel documents none. Its advice is to accept callbacks only from Exotel's IP ranges. The adapter puts `webhookSecret` in each status address and refuses requests without it; also allow only Exotel's IP ranges at the firewall.
- **Hang-up**: no hang-up request is documented for calls connected through Connect Voice AI. The adapter ends a call by closing the audio socket (the stream ends and nothing follows it). A call still ringing cannot be cancelled; it is closed as soon as its audio connects, and `TimeLimit` is the backstop.
- **Transfer**: Exotel says Connect Voice AI is for calls with no agent transfer in Exotel. The adapter has no `transfer`; when the script hands over, Ria's handover line plays, the call ends, the transcript says the carrier cannot transfer, and the team works the handover.
- Whether query parameters on `StreamUrl` (call id, secret, `sample-rate`) reach the socket: the documentation says to append `?sample-rate=` and allows custom parameters on the URL, so they are expected. If they are missing, the socket is matched by `call_sid` against the call placed.
- The `ringing` callback's payload is not documented; a `Status` of `ringing` is read as ringing.
- The documented chunk minimum (3.2 KB, "100 ms") does not match 8 kHz 16-bit audio, where 3,200 bytes is 200 ms; the adapter uses the byte figure.

### Loopback (`loopback.ts`)

An in-process carrier for tests and for trying the product without an account. It rings, answers after a delay or reports no answer, busy or failed, and connects a `MediaStream` whose far end follows a script: clips of synthetic speech (or real audio) said after Ria stops talking or in the middle of her line, silence, a hang-up, an answering-machine greeting and beep. Audio moves in real time on the clock it is given; with `VirtualClock` a three-minute call runs in milliseconds. It keeps counts per call (audio heard, clears, who hung up, transfer target) and never keeps the dialled number. Its default script answers and says nothing.

## 6. The call session in short

`CallSession` (`src/voice/session/call-session.ts`) drives one `Dialogue` over one `MediaStream`:

- Lines are fetched from `Voice.lineAudio` with scope `shared` or `policy:<policy number>` as soon as the turn is known, so later lines are ready while the first one plays; nothing is fetched before the answer. If the script engine offers `likelyNext()`, those lines go to `Voice.prewarm`. Audio is paced to real time in the carrier's frame size, a few frames ahead.
- Every frame from the customer goes through the voice-activity detector (`src/voice/audio/vad.ts`); only cut-out utterances go to speech to text. Speech shorter than 250 ms and audio below the detector's threshold are ignored. An utterance ends after a pause that suits the question just asked (`src/voice/session/turn-timing.ts`: 400 ms after a yes/no question, 900 ms after an open one, 2 s after one that asks for a number, which people say in groups, 600 ms otherwise; an agent's longer wait is kept) and is cut at 15 s.
- When a turn allows interruption, speech that lasts 500 ms stops Ria (`stream.clear()`). During the disclosure lines she finishes; what the customer said meanwhile is heard afterwards as one utterance.
- Understanding goes to `Nlu.classify`; a confident intent from `turn.expect` goes to `dialogue.handle`, anything else to `dialogue.unclear`, no speech in `listenMs` to `dialogue.silence`. One clear answer in another language (the speech to text sure of the language, and not only words the call's languages share, such as "okay" or "premium"), or a request for one, switches the language when a pack exists.
- Answering machines: the carrier's detection, or speech that starts within 3 s of the answer and runs 5 s without a pause, or a voicemail beep in the first 30 s. Ria waits for the greeting to end, then says the voicemail turn.
- Backstops: 10 minutes per call, 4 unclear turns in a row, 60 turns. Any failure (provider error or timeout, stream closed, exception) ends the call with a report saying what failed; the closing line is said first when it was configured and its audio was fetched at the answer.
- Usage: connected seconds, seconds sent to speech to text (as the provider reports them), characters synthesized and characters served from the cache, model calls (`NluResult.source === 'model'`).

## 7. The simulator

`SimulatedVoiceRuntime` (`src/voice/sim/simulated.ts`) runs the script engine with no audio and no carrier. Customers: `scripted` (intent ids with optional values, `silence`, `unclear`, `hangup`, a language switch, or a first entry `no_answer`, `busy`, `failed`, `voicemail`), `random` (seeded: the same seed and call ids give the same calls) and `manual` (a person picks each reply through `ManualCall`). `pace: 'instant'` produces the report at once with simulated times; `pace: 'realtime'` plays the call out on the clock for the Live call screen. Usage is zero.
