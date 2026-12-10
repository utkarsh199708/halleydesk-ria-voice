# LiveKit Agents: what it can do for a human-sounding Ria, and what we should adopt

Date: 3 December 2026. Branch `human-lk` (copy of `agent-builder` at 8ef5928). Versions checked on npm today:
`@livekit/agents` 1.11.1, `@livekit/agents-plugin-silero` 1.11.1, `@livekit/agents-plugin-livekit` 1.11.1,
`@livekit/agents-plugin-sarvam` 1.11.1, `@livekit/agents-plugin-krisp` 1.11.1 (all Apache-2.0),
`@livekit/local-inference` 0.3.2 (Apache-2.0 + LiveKit Model License), `@livekit/noise-cancellation-node` 0.3.1 and
`@livekit/krisp-noise-filter` 0.4.6 (LiveKit terms of service), `livekit-client` 2.26.2 (we use 2.25.0),
`@livekit/rtc-node` 1.2.3 (we use 1.2.3).

## 1. The answer in plain words

The product owner is right that LiveKit has these features, but they live in **LiveKit Agents** (the
`AgentSession` framework), not in the LiveKit server or SDKs we use today. Today LiveKit is only our "phone line"
(a carrier inside our own `CallSession`, see `docs/LIVEKIT.md` and pack `WHATS-NEW-LIVEKIT.md` section 2). And in
the demo the PO uses (`SPEECH=offline`), the two things that went wrong are not on the server at all: Ria's Hindi
lines are spoken by the **browser's** speech synthesis, and the customer's words are heard by the **browser's**
speech recognizer. No server-side LiveKit feature can stop the browser recognizer from hearing the browser's own
voice. So:

1. **Adopt now (small, safe, no new licence):** the browser and tuning items in section 4 (WebRTC voice
   isolation flag, LiveKit's interruption rules copied as settings in our `CallSession`, "resume after a false
   interruption", Silero VAD as an optional replacement for our energy VAD) plus one 15-minute measurement on the
   PO's laptop that decides how barge-in works in the browser demo. The H2/H3/H4/H5 work in `HUMAN-BRIEF.md`
   remains necessary: LiveKit does not do echo removal of browser speech, repair dialogue, language stickiness or
   confirmations.
2. **Next phase (the real gain):** move the **Sarvam path** (server speech to text and Ria's voice over LiveKit
   audio) to a **LiveKit `AgentSession` worker** in Node, keeping our script, understanding, prompted dialogue and
   guardrails as they are. That gives the audio turn detector (English and Hindi; not Tamil), interruption with
   false-interruption recovery, streaming Sarvam speech to text, and later on LiveKit Cloud the backchannel-aware
   "adaptive interruption" model and Krisp/ai-coustics noise cancellation. Effort: about 2 to 3 weeks for one
   developer, including tests.
3. **Do not adopt:** LiveKit's turn-detector model inside our own `CallSession` (its licence allows use only
   together with LiveKit Agents); Krisp/BVC in the browser on the self-hosted dev server (tied to LiveKit's terms of
   service and Cloud); the deprecated text turn detector; "preemptive TTS".

## 2. What the PO complained about, and which LiveKit feature touches it

| PO complaint | Where it really comes from (today) | LiveKit feature that helps | Helps the offline browser demo? | Helps the Sarvam / phone path? |
|---|---|---|---|---|
| Cannot interrupt her ("she kept talking when I said listen") | Browser demo: mic and recognition paused while the browser speaks her line (last round's echo fix) | AgentSession interruption (VAD-based, `minDuration` 500 ms, `minWords`), false-interruption resume, adaptive interruption (Cloud) | No: the page decides (H2). LiveKit WebRTC echo cancellation may let us keep the mic open; to be measured (section 4, A0) | Yes, strongly |
| Echo of her own words in his answer | Chrome's recognizer hears the laptop speakers; the browser's speech synthesis is not routed through WebRTC | WebRTC echo cancellation (already on), `voiceIsolation` (experimental), Krisp NC/BVC (Cloud) | Partly at most: these clean the **LiveKit mic track**, not the browser recognizer's own capture | Yes: Ria's audio comes over the LiveKit track, which WebRTC echo cancellation references |
| Unnatural turn-taking, cut off mid-thought or waits too long | Fixed 0.7 s silence decides the end of a turn | Audio turn detector (v1-mini local, v1 Cloud), endpointing `minDelay`/`maxDelay` | No (browser recognizer decides "final") | Yes for English and Hindi; Tamil falls back to silence-based endpointing |
| "Haan", "hmm" while she talks stop her | Any 300 ms of sound is a barge-in | Adaptive interruption (Cloud inference, language-agnostic acoustic model); without Cloud: `minWords` with streaming STT | No | Yes |
| Latency (about 0.9 s bot, 1.6 to 1.9 s typed in Chrome) | 0.7 s fixed end-of-turn pause + batch STT | Turn detector (`minDelay` 0.3 s when confident), streaming STT, preemptive generation (LLM path only) | No | Yes: expected about 0.4 to 0.6 s quicker on clear turn ends (estimate, to be measured) |
| No emotion and tone, abrupt ending | Script and voice | None (TTS and script; H5/H6) | No | No |

## 3. Each feature: what it does, fit, cost, effort, impact

Sources are listed in section 8. "Fit" is judged against: self-hosted LiveKit dev server today, LiveKit Cloud later,
browser demo with offline speech, Sarvam path, Node/TypeScript, Windows laptop.

### 3.1 Turn detector (end-of-turn model)

- **What it does:** a model that looks at the end of the customer's speech and says how likely it is that the
  person has finished. If likely, Ria replies after `minDelay`; if not ("main soch raha hoon ki..."), she waits up
  to `maxDelay`. Layman: it hears the difference between a full stop and a comma.
- **Versions (current docs):** the **multimodal (audio) detector** is now the default: `v1` runs on LiveKit
  Inference (Cloud), `v1-mini` runs locally on CPU, "free to use in any context". The older **text** detector
  (`MultilingualModel`, reads the transcript) is deprecated and "slated for removal in version 2.0". Node:
  `inference.TurnDetector` in `@livekit/agents` 1.10.0 or later.
- **Languages:** multimodal: English, Arabic, German, Spanish, French, **Hindi**, Indonesian, Italian, Japanese,
  Korean, Dutch, Portuguese, Turkish, Chinese. **Tamil: not supported** (neither detector). **Hinglish: not
  mentioned**; it is Hindi prosody, so likely acceptable, but untested. The installed model ships calibrated
  thresholds for 14 languages including `hi` (0.246) and no `ta` (seen in `EOT_THRESHOLDS`, section 6).
  A LiveKit community answer (January 2026) confirms: Hindi supported, Tamil and Punjabi need VAD, switch at runtime
  with `session.updateOptions` per language.
- **Defaults with the multimodal detector:** endpointing `minDelay` 0.3 s, `maxDelay` 2.5 s; if no prediction
  arrives within about a second the turn is committed anyway.
- **Fit:** v1-mini runs on our self-hosted setup and on Windows (prebuilt `win32-x64` binary in
  `@livekit/local-inference`). It needs audio on the server, so it does **not** apply to the offline browser demo,
  where the browser recognizer decides when a turn is final. v1 (better) needs LiveKit Cloud inference; self-hosted
  use beyond a monthly development allowance is billed per request (Ship/Scale plans); on Build it falls back to
  v1-mini.
- **Licence (important):** the model weights are under the **LiveKit Model License**: "not to use any LiveKit
  Models on a standalone basis or with any frameworks other than LiveKit Agents" (`MODEL_LICENSE` in the npm
  package, section 3.b). So we cannot drop it into our own `CallSession`; it comes with an `AgentSession` worker.
- **Cost:** v1-mini free; about 310 to 340 MB RAM per loaded copy (measured 425 MB RSS growth, section 6); prefer
  compute-optimised CPUs (docs warn against burstable t3/t4g).
- **Effort:** part of the worker migration (section 5).
- **Impact:** high on "unnatural turn-taking" and on latency for English and Hindi phone calls; none for Tamil;
  none for the offline browser demo.

### 3.2 Interruption handling (barge-in), false interruptions, backchannels

- **What it does (`turnHandling.interruption`, Node names):** `enabled` (true), `mode` `'adaptive' | 'vad'`,
  `minDuration` 500 ms (speech must last this long to stop Ria), `minWords` 0 (needs STT words; e.g. 2 means
  "haan" alone does not stop her), `falseInterruptionTimeout` 2000 ms and `resumeFalseInterruption` true (if she
  stopped for a noise and no words came within 2 s, she resumes the line), `discardAudioIfUninterruptible` true
  (what the customer says during a non-interruptible line such as the recording notice is dropped).
  Per line: `session.say(text, { allowInterruptions })`.
- **Adaptive interruption:** an acoustic model that tells "uh-huh / okay / right" (backchannels) from real
  barge-ins; meant for any language ("might perform better with English in some cases"). Runs only on LiveKit
  Cloud inference (self-hosted agents can call it with Cloud credentials; counts toward the development
  allowance); falls back to VAD mode when unavailable. Node 1.2.0+. "haan / hmm" are not named in the docs.
  The backchannel cooldown (`backchannel_boundary`) is Python only.
- **Fit:** VAD mode works fully self-hosted. Adaptive mode needs a LiveKit Cloud project (our dev key `devkey`
  cannot authenticate to it).
- **Cost:** free; adaptive free for Cloud-deployed agents.
- **Effort:** settings in the worker; the same rules can be copied into our `CallSession` now (section 4, A2).
- **Impact:** high on "cannot interrupt her" for the server-audio path; "resume after false interruption" also
  stops the opposite annoyance (she stops for a cough and never finishes).

### 3.3 Preemptive generation

- Starts the LLM reply as soon as a final transcript arrives, before the turn is confirmed ended; on by default;
  `preemptiveTts` off by default. Docs: "Preemptive generation in particular doesn't always reduce latency."
- **Fit:** only useful for the **prompted (LLM) dialogue**. Our scripted lines are already prepared ahead
  (`prepare-ahead`), so it adds nothing there. Keep the default (LLM only), keep `preemptiveTts` off (guardrails
  must see the whole reply before it is spoken).

### 3.4 VAD (Silero)

- **What it does:** a small neural speech detector (Silero v5, 2.3 MB ONNX, MIT licence upstream) that tells
  speech from noise much better than our energy VAD (`src/voice/audio/vad.ts`, threshold -45 dBFS, 10 dB margin).
  In agents 1.11 it is built in (`inference.VAD`, via `@livekit/local-inference`) and also available as
  `@livekit/agents-plugin-silero` (options `minSpeechDuration`, `minSilenceDuration`, `prefixPaddingDuration`,
  `activationThreshold`, 8/16 kHz).
- **Fit:** the Silero **weights** are MIT, so unlike the turn detector they may be used in our own `CallSession`
  with `onnxruntime-node` (measured: section 6). Windows binaries exist for `onnxruntime-node`.
- **Cost:** free; dependency weight: `onnxruntime-node` is about 211 MB installed (its Linux postinstall tries to
  download CUDA files; set `ONNXRUNTIME_NODE_INSTALL_CUDA=skip`).
- **Impact:** medium: fewer false barge-ins from fans, traffic, TV hum, and a cleaner end-of-speech; it does not
  tell the customer's voice from Ria's echo (that is echo cancellation's job) nor a backchannel from a barge-in.

### 3.5 Noise cancellation and echo cancellation

- **WebRTC echo cancellation, noise suppression, auto gain:** run in the browser, "in any deployment"; LiveKit
  "strongly recommended" to leave on. We already request all three (`web-src/js/live/livekit.js` line 262).
  `voiceIsolation` (experimental, Chromium) is a stronger noise suppression; ignored where unsupported.
- **What echo cancellation can and cannot do here:** it removes from the **LiveKit microphone track** the sound the
  browser plays as call audio (Ria's recorded English/Tamil lines arrive over the LiveKit track). Whether it also
  removes the **browser speech synthesis** voice (Ria's Hindi/Hinglish lines in offline mode) is not documented;
  Chrome's own page on its echo cancellers does not mention speech synthesis. And the **Web Speech recognizer
  captures the microphone itself**, outside the LiveKit track, so it hears the speakers whatever the LiveKit track
  does: that is exactly the echo in the PO's call at 13.1 s. Hence H2's text-level echo subtraction stays needed.
- **Krisp NC / BVC in the browser** (`@livekit/krisp-noise-filter`): LiveKit terms-of-service licence, models
  downloaded at runtime, "Enhanced noise cancellation is available when you use LiveKit Cloud". Not for our
  self-hosted dev server; reconsider on Cloud. Not both in browser and agent at once.
- **Agent-side (worker) noise cancellation on Cloud:** ai-coustics Quail and Krisp NC included with LiveKit Cloud;
  voice isolation models (ai-coustics Voice Focus, Krisp VIVA) cost extra; for SIP use `Krisp VIVA (telephony)`
  (`krisp.voiceIsolationTelephony()` in Node). With a non-Cloud SFU, ai-coustics can be licensed directly. Fully
  self-hosted alternatives suggested by LiveKit staff: RNNoise, DeepFilterNet 3.
- **Impact:** noise cancellation helps noisy phone callers (traffic, shops) a lot, mainly on the phone path; it does
  not fix the browser demo echo.

### 3.6 Sarvam plugin (`@livekit/agents-plugin-sarvam`, Node 1.11.1)

- **STT (Node):** `STT` class only, model `saaras:v3` (default; `saaras:v4` and the realtime `saaras:v3-realtime`
  class are Python only), streaming; languages `hi-IN`, `ta-IN`, `en-IN`, `unknown`; `mode` `transcribe |
  translate | verbatim | translit | codemix` (`codemix` is interesting for Hinglish); `highVadSensitivity`,
  `flushSignal`.
- **TTS:** `bulbul:v3` (recommended; **Node default is still `bulbul:v2`, set v3 explicitly**), speakers incl.
  `ishita` (our English pack voice), `kavya`, `priya`; `pace` 0.3 to 3.0; `pitch` only on v2; streaming over
  WebSocket.
- **Fit:** good, it is the path we already planned (`SARVAM_API_KEY`); not yet run end to end in our product
  either. Cost: Sarvam's own prices (`src/voice/providers/sarvam/prices.ts`); the plugin is free.

### 3.7 Telephony (SIP)

- Our `LIVEKIT_MODE=sip` already uses LiveKit SIP (`CreateSIPParticipant`); LiveKit SIP is also usable from an
  agent worker unchanged. On Cloud, trunk-level Krisp (`krisp_enabled`) is the only SIP-side model; with an agent,
  agent-side cancellation is recommended. The 8 kHz phone audio suits Silero (8 kHz supported) and the turn
  detector. Fit: same as today; no change needed for the first phase.

### 3.8 Browser side (`livekit-client`)

- `AudioCaptureOptions`: `echoCancellation`, `noiseSuppression`, `autoGainControl`, `voiceIsolation`
  (experimental), `processor` (Krisp filter), `restrictOwnAudio` (screen share only, not relevant).
- Upgrade 2.25.0 to 2.26.2 is optional (nothing needed for this work).

## 4. Adopt now (small and safe, inside our current runtime)

| # | Change | Owner area | Effort | Expected effect |
|---|---|---|---|---|
| A0 | **Measure on the PO's laptop (Edge and Chrome, speakers):** while the browser speaks a Hinglish line, keep the LiveKit mic unmuted for 10 s and log the server-side level/VAD of the customer track with nobody talking. If echo cancellation removes the browser voice (VAD stays quiet), barge-in in the browser demo can come from the **server** (VAD on the clean LiveKit track), not from the echo-prone recognizer. If not, H2's recognizer-based barge-in with echo subtraction is the only way. | H2 + H7 | 0.5 day | Decides the barge-in design for the demo on evidence |
| A1 | Add `voiceIsolation: true` to `createLocalAudioTrack` (keep the other three). | `web-src/js/live/livekit.js` | 15 min | Less fan/traffic noise on supported Chromium; harmless elsewhere |
| A2 | Copy LiveKit's interruption rules into `CallSession`: barge-in needs 500 ms of speech (today `bargeInMs` 300) **or** a recognised word; per-line `allowInterruptions` (the recording notice and consent lines are not interruptible, everything else is); what is said during a non-interruptible line is kept as the answer only if it continues after the line. | `src/voice/session/**` (H3) | 1 day | Fewer stops for a cough; compliance lines finish |
| A3 | "Resume after a false interruption": if Ria stopped and no words came within 2 s, she resumes with a short bridge ("as I was saying...") or re-says the cut sentence, instead of going silent or restarting the whole line. | H3 + H5 (new pack key) | 1 day | Natural recovery, matches the brief's "continue or rephrase" rule |
| A4 | Optional: Silero VAD (MIT weights, `onnxruntime-node`) behind a setting (`VAD=silero`), energy VAD stays default; used on the server audio path (Sarvam/SIP), not the offline browser demo. | `src/voice/audio/vad.ts` | 1 to 2 days with tests | Fewer false barge-ins/turn ends in noise. Adds about 211 MB dependency; skip if the worker phase is approved soon, since the worker brings Silero itself |

None of these needs LiveKit Cloud or a new licence. A1 to A3 are independent of the worker decision and survive it
(they become `AgentSession` settings later).

## 5. Next phase: the Sarvam path as a LiveKit `AgentSession` worker

### 5.1 Shape

```
LiveKit server (self-hosted dev now, Cloud later)
  room ria-<callId>  <- customer (browser via livekit-client, or phone via LiveKit SIP)
                     <- agent worker "ria" (Node, @livekit/agents 1.11.x), dispatched per call by our server
AgentSession({
  vad:  inference.VAD (Silero, local),
  stt:  sarvam.STT({ model: 'saaras:v3', languageCode: 'hi-IN' | 'en-IN' | 'ta-IN', mode: 'codemix' for hg? }),
  tts:  sarvam.TTS({ model: 'bulbul:v3', speaker, pace from tone map (H6) }),
  turnHandling: {
    turnDetection: new inference.TurnDetector({ version: 'v1-mini' }) for en/hi/hg, 'vad' for ta,
    endpointing: { minDelay: 300, maxDelay: 2500 },
    interruption: { mode: 'vad' (self-hosted) | 'adaptive' (Cloud), minDuration: 500, minWords: 1,
                    falseInterruptionTimeout: 2000, resumeFalseInterruption: true },
    preemptiveGeneration: { enabled: true (LLM path only), preemptiveTts: false } },
})
agent: RiaAgent extends voice.Agent   (our call logic, below)
```

### 5.2 Our components mapped onto LiveKit Agents

| Our component (today) | In the worker | Notes |
|---|---|---|
| `LiveKitCarrier` (`src/voice/livekit/carrier.ts`): room, join, audio bridge, SIP, hang-up | Agent dispatch + `AgentSession` room I/O; SIP stays `CreateSIPParticipant` from our server | The server keeps creating rooms and tokens; the worker joins instead of the in-process carrier |
| `CallSession` (VAD, listener, player, barge-in, ender, no-words, silence prompts) | `AgentSession` (VAD, STT, turn detection, interruption, audio out); `user_state_changed` / `userAwayTimeout` for silence prompts; our ender logic in `RiaAgent` | Most of `src/voice/session/**` is replaced on this path; it stays for Plivo/Twilio/Exotel and the offline browser demo |
| Script dialogue (kernel, script engine) | `RiaAgent.onUserTurnCompleted(ctx, chatCtx, msg)`: run understanding + script on `msg` text, `session.say(line, { allowInterruptions, audio? })` for each approved line, then `throw new voice.StopResponse()` so no LLM reply is generated | Keeps approved lines verbatim; `say` accepts pre-recorded audio frames (voice pack) or TTS |
| Understanding (rules-first NLU, `src/voice/nlu/**`, `detect-lang.ts`) | Called unchanged inside `onUserTurnCompleted`; language change -> `stt.updateOptions` + `session.updateOptions({ turnDetection })` (Tamil -> 'vad') | Language stickiness rules (H3) unchanged |
| Prompted dialogue (`src/voice/prompted/**`, LLM) | `RiaAgent.llmNode` override that calls our prompted dialogue and yields its text, or the same `onUserTurnCompleted` + `say` pattern after the full reply is ready | Preemptive generation helps only here |
| Guardrails (`src/voice/prompted/guardrails.ts`) | Run on the complete reply before `say()`; `transcriptionNode` for captions | No token streaming to TTS for prompted replies, so guardrails always see the whole text |
| Prepare-ahead audio, recordings, usage | `say({ audio })` with prepared frames; session metrics events; LiveKit Egress or our recorder | |
| Barge-in `ria.voice` stopped, captions `ria.line`, words `ria.heard` | `SpeechHandle.interrupted`; transcription output; for the offline demo, a small custom `stt.STT` that reads `ria.heard` (equivalent of `BrowserHeardStt`) if we ever move that path too | The offline browser demo does not need the worker |
| Tests (`test/livekit/**`, bot customer) | Same bot customer against the worker; LiveKit Agents' own testing helpers for the agent logic | |

### 5.3 Effort and risks

- About 2 to 3 weeks for one developer: worker skeleton and dispatch (2 to 3 days), `RiaAgent` wrapping script/NLU/
  guardrails (4 to 5 days), Sarvam STT/TTS and language switching (2 days), tests with the bot customer and real
  Hindi/Hinglish/Tamil recordings (3 to 4 days).
- Risks: install weight (the agents stack installed at about 770 MB of `node_modules`, incl. `sharp`,
  `@huggingface/transformers`, `onnxruntime-*`; put the worker in its own package or process); Node lags Python on
  some features (Sarvam realtime STT, `saaras:v4`, dynamic endpointing, backchannel cooldown are Python only);
  Hinglish turn detection untested; Tamil has no turn detector; adaptive interruption and the full v1 detector need
  LiveKit Cloud; CPU: the local model took 267 ms p50 per prediction on a 2-vCPU Xeon (section 6), so give the
  worker a compute-optimised CPU.

### 5.4 Later, on LiveKit Cloud

Adaptive interruption (backchannel-aware, free for Cloud-deployed agents), turn detector v1, agent-side noise
cancellation (Quail/Krisp NC included; voice isolation paid), Krisp VIVA telephony for SIP, Krisp/BVC in the
browser. Re-run the PoC and the bot-customer tests with Cloud credentials before switching each on.

## 6. Proof of concept (run today)

Scratch folder: `/tmp/claude-0/-home-claude/1da53866-e499-57b7-bf40-427dcdc4fc0b/scratchpad/lk-poc/` (own
`package.json`; nothing installed into the repo). Files: `poc.mjs` (turn detector v1-mini + LiveKit VAD through
`@livekit/local-inference`, exactly the calls `@livekit/agents` 1.11.1 makes in its `EotRunner`), `silero-standalone.mjs`
(Silero v5 weights with `onnxruntime-node`, no LiveKit Agents), `results.json` (per-clip numbers).
Machine: Linux x64, 2 vCPU Intel Xeon 2.1 GHz, Node 22.23.5. Audio: Ria's own recorded voice pack in this repo
(40 English and 40 Tamil clips, decoded to 16 kHz mono). No Hindi recordings exist in the pack (Hindi lines are
browser-spoken), so Hindi was not measured. The text turn detector could not be tried: its model download from
huggingface.co is blocked here (and it is deprecated anyway).

**Runs locally: yes.** Model weights are embedded in the npm package; no network, no LiveKit Cloud.

| Measure | Result |
|---|---|
| Turn detector load (`initEot`) | 285 ms; RSS 42 MB -> 467 MB (about 425 MB for the model) |
| Turn detector per prediction (2 s of audio) | p50 267 ms, p95 354 ms, max 410 ms (239 predictions) |
| LiveKit local VAD per 32 ms window | p50 0.045 ms (0.2 % of real time) |
| Silero standalone (`onnxruntime-node`, 1 thread) | load 84 ms, p50 0.17 ms / p95 0.29 ms per 32 ms window (0.6 % of real time), RSS 123 MB; speech fraction: clean 0.795, with -30 dBFS steady noise 0.801, noise alone 0.000 |

Turn detector on three cuts of each clip: **complete** (whole line + 200 ms silence), **internal pause** (up to the
first pause inside the line, when the line goes on), **mid cut** (cut at 55 % of the speech + 200 ms silence).
Probability that the turn has ended; "says done" = above the model's calibrated threshold (en 0.25; Tamil has none,
the English one was used).

| Language | Complete: mean / says done | Internal pause: mean / says done | Mid cut: mean / says done | Separation (AUC complete vs mid cut) |
|---|---|---|---|---|
| English (40) | 0.892 / 100 % | 0.654 / 97 % | 0.598 / 90 % | 0.85 |
| Tamil (40) | 0.299 / 60 % | 0.463 / 70 % | 0.402 / 63 % | 0.42 (worse than chance) |

How to read this:
- English: the model clearly ranks finished lines above broken-off ones (AUC 0.85). Its default threshold is
  eager (it says "done" for most cuts too); in the framework that is fine because `minDelay`/`maxDelay`, the VAD
  and STT words also decide. At a stricter 0.8, 87.5 % of complete lines vs 27.5 % of mid cuts pass. Many
  "internal pauses" in these lines are real sentence ends ("Good afternoon, this is Ria. | I'm an AI..."), so a high
  score there is not wrong.
- Tamil: no useful signal, confirming the docs: use silence-based endpointing for Tamil calls.
- Caveats: this is Ria's synthetic voice, not customers; cuts are synthetic; Hindi/Hinglish not measured. Before
  relying on it, record 30 to 50 real Hinglish customer answers (complete and trailing off) and re-run `poc.mjs`.
- Speed: 267 ms per prediction on 2 slow vCPUs is acceptable because the framework runs it during the
  `minDelay`/endpointing wait, but it argues for a compute-optimised CPU for the worker.

To re-run: `cd` to the scratch folder, `node poc.mjs /home/claude/work/wt/lk 40` and
`node silero-standalone.mjs /home/claude/work/wt/lk` (needs `ffmpeg` on PATH). Install was
`ONNXRUNTIME_NODE_INSTALL_CUDA=skip npm install @livekit/agents@1.11.1 @livekit/agents-plugin-silero@1.11.1
@livekit/agents-plugin-livekit@1.11.1 @livekit/rtc-node@1.2.3`. The PoC calls the model outside an
`AgentSession` for measurement only; production use must go through LiveKit Agents (licence, section 3.1).

## 7. Not adopted, and why

| Item | Why not |
|---|---|
| Turn detector inside our own `CallSession` | LiveKit Model License forbids use outside LiveKit Agents |
| Text turn detector (`MultilingualModel`) | Deprecated, removal planned in Agents 2.0; model download needed |
| Krisp/BVC browser filter now | LiveKit terms of service, Cloud feature; we run a self-hosted dev server; revisit on Cloud |
| `preemptiveTts` | Speaks before guardrails see the whole reply; wastes TTS; scripted lines are prepared ahead anyway |
| Moving the offline browser demo to a worker | The browser does recognition and (for Hindi) speech; a worker cannot hear or stop either; the H2 page work is the fix there |
| Replacing our script with an LLM agent | Approved lines and guardrails are a compliance requirement; LiveKit hooks let us keep them |

## 8. Sources (official docs and packages, read 3 December 2026)

- Turn detector: https://docs.livekit.io/agents/build/turns/turn-detector.md
- Turn handling options (defaults, Node names): https://docs.livekit.io/reference/agents/turn-handling-options.md
- Turn-taking tuning: https://docs.livekit.io/agents/logic/turns/tuning.md
- Adaptive interruption handling: https://docs.livekit.io/agents/logic/turns/adaptive-interruption-handling.md
- Hindi/Punjabi/Tamil turn detection (LiveKit community, Jan 2026): https://community.livekit.io/t/turn-detection-support-for-local-languages-hindi-punjabi-tamil/193
- Noise and echo cancellation: https://docs.livekit.io/transport/media/noise-cancellation.md and https://docs.livekit.io/transport/media/enhanced-noise-cancellation/
- Noise cancellation with self-hosted agents (community, May 2026): https://community.livekit.io/t/noise-cancelling-features-with-self-hosted-agents/1227
- Agent speech, `say()`, `SpeechHandle`: https://docs.livekit.io/agents/build/speech/
- Pipeline nodes and hooks (`llmNode`, `onUserTurnCompleted`, `StopResponse`): https://docs.livekit.io/agents/logic/nodes.md
- Sarvam STT: https://docs.livekit.io/agents/models/stt/sarvam.md ; Sarvam TTS: https://docs.livekit.io/agents/models/tts/sarvam.md
- `livekit-client` `AudioCaptureOptions`: https://docs.livekit.io/reference/client-sdk-js/interfaces/AudioCaptureOptions.html
- Chrome echo cancellers: https://developer.chrome.com/blog/more-native-echo-cancellation/
- Silero VAD (MIT): https://pypi.org/project/silero-vad/
- npm registry (`npm view`, 3 Dec 2026) for versions and licences; `MODEL_LICENSE` and `index.d.ts` inside
  `@livekit/local-inference` 0.3.2.
