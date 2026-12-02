# LiveKit: browser calls on this computer, and the LiveKit tests

With `CARRIER=livekit`, one call is one LiveKit room. Ria joins the room from the server process; the customer
joins from a browser (`LIVEKIT_MODE=browser`, nobody is dialled) or from a phone line through a LiveKit SIP trunk
(`LIVEKIT_MODE=sip`). This page covers the browser mode on one computer: a LiveKit server in development mode,
the product in demo mode, and you taking the call in your own browser.

The shared contract is `src/voice/livekit/contracts.ts`; the carrier is `src/voice/livekit/carrier.ts`.

## 1. Get the LiveKit server

```
npm run livekit:fetch
```

This downloads LiveKit server 1.11.0 for your computer from the LiveKit releases on GitHub, checks it against the
published checksum, and puts it in `tools/livekit/bin/` (not committed). It then runs `livekit-server --version`
to make sure it works here.

If the checksum list (`checksums.txt` of the release) cannot be downloaded, or does not list the archive, nothing
is installed and the command ends with an error. To install anyway, unchecked, run
`node tools/livekit/server.mjs fetch --no-verify` (or `npm run livekit:fetch -- --no-verify`); it then says that
the download was not checked. A download whose listed checksum differs is never installed.

- Linux (x64, arm64) and Windows (x64, arm64): downloaded as above.
- macOS: LiveKit publishes no macOS build on GitHub. Install it with Homebrew instead: `brew install livekit`.
  The tools then find `livekit-server` on the PATH. Homebrew installs its current version, which may not be 1.11.0.
- Your own copy: set `LIVEKIT_SERVER_BIN` to its full path. It is used before anything else.

`node tools/livekit/server.mjs which` prints the binary the tools will use.

## 2. Start it

```
npm run livekit:dev
```

This runs the server in development mode on this computer only (it listens on 127.0.0.1), on port 7880, with
the fixed development key `devkey` and secret `secret`. It also uses TCP port 7881 and UDP port 7882 for the
audio. Another port: `node tools/livekit/server.mjs start --port 7890` (it then uses the two ports after it).
Leave it running in its own terminal; Ctrl+C stops it. If the port is already taken, it says so: if that is
another LiveKit server you started, use that one.

Development mode is for a laptop demo and for tests. Never use it for a server other people can reach: the key
and secret are public.

## 3. Settings for the product

Browser calls run only in demo mode (`DEMO=true`): in a browser call you answer as the customer, and outside
demo mode your answers would be saved as a real customer's outcome and real messages would be sent. The server
refuses to start with `LIVEKIT_MODE=browser` (the default with `CARRIER=livekit`) without `DEMO=true`. In demo
mode the scheduler does not start browser calls by itself either: a call starts only when a person presses the
button, and that person's browser takes it.

Put these lines in a file named `.env` in the repository folder:

```
VOICE_MODE=native
CARRIER=livekit
LIVEKIT_URL=ws://127.0.0.1:7880
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=secret
SPEECH=offline
DEMO=true
```

`SPEECH=offline` needs no speech provider key: Ria speaks from the recorded voice pack, and your words are
recognised by the browser (Chrome) or typed. To use the Sarvam speech provider instead, replace that line with
`SARVAM_API_KEY=...` (your key); docs/RUN-DEMO-WINDOWS.md, "Ria's real voice with Sarvam", has the steps. `LIVEKIT_MODE` is `browser` when not set.

Start the product in demo mode with that file:

```
npx tsx --env-file=.env deploy/demo.ts
```

(`npm run demo` does not read `.env`; Node reads it here because of `--env-file`.) The server prints the
address, by default http://localhost:8080, and the sample accounts. Sign in, open the call stage and press
**Start AI call in this browser**. Allow the microphone when the browser asks. Use `localhost`, not the
computer's network address: browsers allow the microphone only on `https://` addresses and on `localhost`.

## 4. The LiveKit tests

```
npm run test:livekit
```

(the same as `npx vitest run test/livekit`). They run against a real LiveKit server and take about two minutes.

- They skip, and do not fail, when no server binary is found (step 1). `npm test` is therefore safe on a
  computer without one. The tests of the server tool itself (`server-tool.test.ts`) always run; they need no
  network.
- Each test file starts its own server: it asks the operating system for a free HTTP port, a free TCP port and
  a free UDP port for the audio, writes them into a config file of its own with a random API secret, and
  starts again with new ports if another program took one meanwhile. They never use the server on 7880, so
  they can run while you have `npm run livekit:dev` open, and several runs can share one computer.
- The server is started through a small guard process (`test/livekit/server-guard.mjs`) that stops it as soon
  as the test process ends, however it ends (finished, failed, Ctrl+C, or killed). No server is left running.

What they cover:

| File | What |
|---|---|
| `harness.test.ts` | the server starts and stops on free ports, two at once; a token signed with another secret is refused; two bots hear each other's audio at about its true length; typed and spoken messages arrive on the `ria.heard` topic; a bot without a microphone sends no audio; a bot that leaves is gone for the others |
| `call.test.ts` | a whole renewal call through the native runtime and the LiveKit carrier: a bot customer joins with the token the carrier hands out and answers each question by voice (outcome: renewal agreed, every guardrail flag set; the bot hears every line and gets each line's words as a caption); the customer hangs up while Ria talks (the report says the customer hung up, and the room is deleted); nobody joins (not answered after the ring time); barge-in (Ria's audio stops when the customer talks over an interruptible line) |
| `typed.test.ts` | the same call with speech to text reading the browser's words (as offline speech does): typed answers with a silent microphone; typed answers with no microphone track; answers spoken and recognised by the browser |

In these tests, speech to text and Ria's voice are fakes (nothing is sent to a provider); Ria's fake voice
speaks faster than a person, so one call takes about half a minute. The script engine, understanding, call
session, carrier, SDK and LiveKit server are the real ones.

A browser call is answered as soon as the customer's browser joins the room, with or without a microphone track,
so a person who refuses the microphone can still take the call by typing (the test with no microphone track
covers this).

The bot customer (`test/livekit/harness.ts`, `BotCustomer`) can be used for more tests: `say(ms)` (synthetic
speech), `type(text)`, `sayText(text)` (speech plus the recognised words, as Chrome sends them),
`waitUntilRiaTalks()`, `waitUntilRiaQuiet(ms)`, `waitForRiaTurn()`, `heardVoicedMs`, `spurts` (when Ria talked,
as the customer heard it), `leave()`.

## 5. Windows

- `npm run livekit:fetch` downloads with `curl.exe` (part of Windows 10 and later; Node's own download is used
  when it is missing) and unpacks the zip with PowerShell `Expand-Archive`. The binary is
  `tools\livekit\bin\livekit-server.exe`.
- The first time the server starts, Windows Defender Firewall may ask whether to allow it. It listens on
  127.0.0.1 only, so the browser on the same computer reaches it either way.
- To use your own copy in PowerShell: `$env:LIVEKIT_SERVER_BIN = "C:\path\to\livekit-server.exe"`.
- Windows cannot pass a stop signal to a program the way Linux and macOS do; the test guard therefore stops the
  server itself when the test process ends, which works the same on all three.
- The tools and tests were run on Linux only so far. The Windows and macOS paths (download name, unpacking,
  `.exe` name, PATH lookup) follow LiveKit's published file names but have not been run on those systems.
