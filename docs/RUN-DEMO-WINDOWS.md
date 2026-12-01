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
4. **For her real voice, connect Sarvam** (next section). Every line, in every language, is then spoken by Sarvam's
   Ishita, the same voice as the recorded English and Tamil lines.

## Real voice instead of recordings (optional, needs a key)

In `.env`, delete the line `SPEECH=offline` and add `SARVAM_API_KEY=` followed by your Sarvam key. Restart window 2.
Ria then speaks with Sarvam's voice and your speech is recognised by Sarvam.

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
