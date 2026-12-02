# Run the Ria Voice browser demo on Windows

You take an AI renewal call from Ria in your own Chrome browser: you speak (or type) as the customer, Ria answers
with her recorded voice, and the outcome is saved. Nothing is dialled and no message is sent (demo mode).
No speech-provider key is needed. Allow about 15 minutes the first time.

Demo calls taken in your browser can be started at any time of day: nobody is dialled, so the calling hours do not
apply to them (the call record notes when a call was outside the hours). Real phone calls keep the calling hours.

## Once: install the tools

1. Install **Node.js 22 LTS**: open https://nodejs.org, download "Windows Installer (.msi)" for 22.x, run it, keep
   the defaults.
2. Install **Git**: open https://git-scm.com/download/win, run the installer, keep the defaults.
3. Install **Google Chrome** if it is not there (speech recognition in the demo works in Chrome).

## Once: prepare the repository

Open **PowerShell** (Start menu, type `PowerShell`, Enter) and paste these lines one at a time:

```powershell
cd $HOME\Documents\halleydesk\halleydesk-ria-voice
git status
npm ci
npm run build:web
npm run livekit:fetch
```

- `git status` should say `On branch livekit-demo`.
- `npm ci` installs the packages (a few minutes).
- `npm run build:web` builds the screens.
- `npm run livekit:fetch` downloads the LiveKit server for Windows into `tools\livekit\bin\`. If Windows Firewall
  asks about it later, choose Allow (it listens on this computer only).

Then create the settings file. Paste this whole block into the same PowerShell window:

```powershell
@"
DEMO=true
DEMO_TEAM_PASSWORD=DemoPass12345
VOICE_MODE=native
CARRIER=livekit
LIVEKIT_URL=ws://127.0.0.1:7880
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=secret
SPEECH=offline
"@ | Set-Content -Encoding ascii .env
```

## Every time: start it (two PowerShell windows)

**Window 1, the LiveKit server.** Leave it open:

```powershell
cd $HOME\Documents\halleydesk\halleydesk-ria-voice
npm run livekit:dev
```

**Window 2, the product.** Leave it open too:

```powershell
cd $HOME\Documents\halleydesk\halleydesk-ria-voice
npx tsx --env-file=.env deploy/demo.ts
```

Wait for `Server listening at http://0.0.0.0:8080` (or similar).

## Take a call

1. Open Chrome at **http://localhost:8080** (use `localhost`, not an IP address, or the microphone is blocked).
2. Sign in as `deepa@demo.invalid`, password `DemoPass12345`.
3. Open **Renewals due**, click a customer whose language is English, and open the call stage.
4. Press **Start AI call in this browser**. Click **Allow** when Chrome asks for the microphone.
5. Ria says she is an AI assistant, that the call may be recorded, and asks for the customer by name. Answer as
   the customer: speak ("Yes, speaking", "Yes, I have a minute", "Yes, please renew it", "WhatsApp is fine"), or
   type in the box and press Send, or click a quick reply.
6. Watch the transcript on the call stage. At the end the outcome (for example **Renewal agreed**) is saved and
   shows in the customer's record and in Activity.
7. **Hang up** ends the call at any time; it is recorded as the customer hanging up.

Notes:
- With speakers, Chrome may hear Ria's own voice; the page ignores words that sound like Ria's last line, but a
  headset works best.
- English and Tamil lines play from the recorded voice pack. Lines that are not in it, and every Hindi and Hinglish
  line, are spoken by your browser's own voice (see the next section).
- Chrome's speech recognition sends your voice to Google to turn it into text; the page says so. Typing avoids it.

## Making Ria sound natural

With `SPEECH=offline`, lines without a recording (all Hindi and Hinglish lines, and any English or Tamil line outside
the recorded pack) are spoken by a voice built into your browser. The page picks the most natural woman's voice
the browser has, speaks a sentence at a time with short pauses, says amounts the way people do ("16,600 rupees",
"16,600 rupaye"), reads registration numbers digit by digit and says "AI" as the letters. Under the call controls a
line says which voice is speaking, with a list to choose another one (kept in this browser).

How good that voice sounds depends on the browser:

1. **Microsoft Edge (best, already on Windows 11).** Edge has natural Indian voices: Neerja (English, India), Swara
   (Hindi) and Pallavi (Tamil). Open **http://localhost:8080** in Edge instead of Chrome, sign in, and take the call
   as before. Edge recognises speech with Microsoft's online service; if it does not hear you, type your answers.
   Hinglish lines use Neerja, so Ria keeps the same voice when
   the customer moves between English and Hinglish; to try Swara for Hinglish instead, choose it in the voice list
   under the call controls.
2. **Chrome.** Chrome uses Google's voices (Google UK English Female for English, Google हिन्दी for Hindi and
   Hinglish). They need the internet and sound more synthetic than Edge's. Chrome has no Tamil voice of its own, so
   a Tamil line outside the recorded pack may be silent there; the line under the call controls says so.
3. **Use a headset.** With laptop speakers the microphone hears Ria, and the page has to ignore what it hears while
   she speaks. A headset lets you answer the moment she stops, which makes the call feel like a conversation.
4. **For her real voice, connect Sarvam** (next section, "Ria's real voice with Sarvam"). Every line, in every language, is then spoken by Sarvam's
   Ishita, the same voice as the recorded English and Tamil lines.

## Ria's real voice with Sarvam

With a Sarvam key, every line Ria says, in every language, is spoken by Sarvam's voice (Bulbul), and your answers are
recognised by Sarvam's speech to text (Saaras), which detects the language of each answer. You can switch between
English, Hindi and Hinglish at any point of the call, as often as you like: Ria answers in the language you moved to.
Hindi answers come back from Sarvam in Devanagari, Hinglish with the English words kept in Roman letters ("codemix").
This uses the internet and costs money from your Sarvam account (see "What it costs" below).

**1. Get a key (once).**

1. Open **https://indus.sarvam.ai/key-management** in your browser. This is the address Sarvam's own quickstart
   (docs.sarvam.ai, "Developer Quickstart") links to for creating a key, as checked on 2 December 2026. If it has moved,
   open Sarvam's website (sarvam.ai), sign in, and look for **API keys** in the dashboard.
2. Sign up or sign in.
3. Create a new API key and click the copy button next to it. Keep it private: anyone with it spends your credits.
4. Check that the account has credits (the dashboard shows the balance). With no credits, Sarvam refuses every request.

**2. Change the settings file.** In PowerShell, in the repository folder:

```powershell
cd $HOME\Documents\halleydesk\halleydesk-ria-voice
notepad .env
```

In Notepad:
1. Delete the whole line `SPEECH=offline`.
2. Add a new line at the end: `SARVAM_API_KEY=` followed by your key, with no spaces and no quotes, for example
   `SARVAM_API_KEY=sk_abc123...`.
3. Press `Ctrl+S` to save, then close Notepad.

The file then looks like this (your key in place of the dots):

```
DEMO=true
DEMO_TEAM_PASSWORD=DemoPass12345
VOICE_MODE=native
CARRIER=livekit
LIVEKIT_URL=ws://127.0.0.1:7880
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=secret
SARVAM_API_KEY=...
```

**3. Restart window 2** (window 1, the LiveKit server, keeps running): click in window 2, press `Ctrl+C`, then run
again:

```powershell
npx tsx --env-file=.env deploy/demo.ts
```

**4. Check the start-up lines.** Among the lines window 2 prints before `Server listening`, you should see:

| Line | Means |
|---|---|
| `sarvam-saaras is set.` (Speech to text) | your answers go to Sarvam Saaras |
| `sarvam-bulbul is set.` (Voice) | Ria's lines are made by Sarvam Bulbul |
| `Sarvam:sarvam-105b-conversations is set; it is asked only when the rules cannot decide.` (Language model) | an answer the rules do not understand is passed to Sarvam's chat model |
| `Calls go to a browser over LiveKit: nobody is dialled` | still the browser demo |

There must be **no** line starting `Speech is offline` and no `Voice pack` line. If window 2 stops with
`SARVAM_API_KEY is required`, the key line is missing or empty in `.env`.

**5. Take a call** exactly as in "Take a call" above. The first line of each kind takes a moment longer while Sarvam
makes it; after that it is kept on disk (in `data\demo\audio`) and plays at once on later calls. Try answering
"Yes, speaking", then "हाँ, बताइए" (Hindi), then "Yes, I want to renew it", then "Haan, WhatsApp pe bhej dijiye":
Ria follows each switch.

The voice is the agent's: Ishita unless you choose another one for the "Motor renewals" agent on the **Agents**
screen (section **Voice and models**: Voice model, Voice, Speaking pace; then publish the agent). The same section has
**Speech to text: transcript**: "Mixed, as spoken" (codemix) always asks Sarvam for Hindi words in Devanagari and
English words in Roman letters; with "Their own words" Ria asks for that anyway whenever the call can be in
Hinglish, as demo calls can.

**What it costs** (Sarvam's list prices before GST, from the repository's price table measured on 22 November 2026,
`src/voice/providers/sarvam/prices.ts`; re-check on Sarvam's pricing page):

| Part | Price | On a demo call |
|---|---|---|
| Speech to text (Saaras) | Rs 0.49 per minute of your speech | Only your answers are sent. While the call is in Hindi or Hinglish each answer is sent twice (once for the English, once for your own words), so Rs 0.98 a minute of speech |
| Voice (Bulbul v3) | Rs 3 per 1,000 characters | Each line is made once and then reused from `data\demo\audio`. Ria also prepares the lines she is likely to need next, which adds some characters |
| Chat model | Rs 10 per million tokens in, Rs 25 out | Only when the rules do not understand an answer; a fraction of a paisa |

In practice a 3-minute demo call costs a few rupees the first time (mostly the voice: about 1,000 to 2,000
characters, Rs 3 to 6) and well under Rs 1 when the same lines are used again. LiveKit in the browser demo costs
nothing (it runs on your computer).

**To go back to the free offline voice**, put `SPEECH=offline` back into `.env` (the key line can stay) and restart
window 2.

**If something goes wrong with Sarvam**

| What you see | What to do |
|---|---|
| Window 2 stops: `SARVAM_API_KEY is required` | The key line is missing, empty or misspelt in `.env`. It must read `SARVAM_API_KEY=` and the key on one line |
| Window 2 stops: `SPEECH is only used with VOICE_MODE=native` | Keep the line `VOICE_MODE=native` in `.env` |
| Ria says nothing and the call ends; window 2 shows `Sarvam voice: the API key was refused, HTTP 403` | The key is wrong or was deleted. Copy it again from the dashboard, paste it into `.env`, restart window 2 |
| Window 2 shows `the account has no credits left` or `the spend budget for this key is used up` | Add credits (or raise the key's budget) in the Sarvam dashboard |
| Window 2 shows `could not connect` | This computer cannot reach Sarvam: check the internet connection, VPN or company firewall |
| Window 2 shows `rate limit reached` | Too many requests at once; wait a minute and call again |
| Ria still sounds like before (recordings and the browser's voice) | `SPEECH=offline` is still in `.env`, or window 2 was not restarted; the start-up lines say `Speech is offline` |
| Ria answers in the wrong language | Answer with a whole sentence; one word ("ok", "haan") is not enough to switch. Saying "Hindi mein baat kariye" or "Can we speak English?" always switches |

## Stop

Press `Ctrl+C` in both windows.

## If something goes wrong

| What you see | What to do |
|---|---|
| `npm` is not recognised | Close and reopen PowerShell after installing Node.js |
| Window 2 lists problems and stops | It names each wrong or missing setting; check `.env` |
| Call stage says "Call not made" | The reason is shown: the customer is on do-not-call, or (test calls) the agent needs a language model |
| "Not connected" after 15 s | Window 1 is not running; start `npm run livekit:dev` |
| Chrome says the microphone is blocked | Click the camera/microphone icon in the address bar, Allow, reload |
| Port 7880 or 8080 already in use | Close the other window that uses it, or restart the computer |
