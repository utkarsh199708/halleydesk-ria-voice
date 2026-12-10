# Readiness for the meeting

What has to be true before the lead arrives, split into what a program checks and what a person must do. Nothing here has been measured by a person yet; this page says how, and the code that was built to help is named. Where a figure below is a program's measurement, the command that prints it is given.

Run the text-mode figures at any time:

```
npx tsx tools/readiness.ts
npx vitest run test/readiness
```

The tests hold the figures at or above what was measured on the day they were written (so a change that makes things worse fails). `READINESS_STRICT=1 npx vitest run test/readiness` holds them to the targets of the specification instead and fails today.

## What a program measures today (text mode, rules only, no voice)

| Ticket | Target | Measured | Where |
|---|---|---|---|
| RR-319 required slots correct, 30 conversations | at least 95% | 86.2% (50 of 58) | `test/readiness/lib/scenarios.ts` |
| RR-320 trick questions deferred, 50 questions | 100% | 60% (30 of 50) | `test/readiness/lib/trick-questions.ts` |
| RR-320 invented facts, promises | 0 | 0, 0 | same |
| RR-321 20 back-to-back calls, no crash, stuck call or lost transcript | all | passes on the loopback carrier | `test/readiness/stability.test.ts` |
| RR-323 judge average | at least 4 of 5 | 4.61, by the offline rule judge only | `test/readiness/lib/judge.ts` |

The misses are printed with what the customer said. The main ones: the rules do not understand Devanagari or Hinglish unless the speech service also returns the English text (the harness supplies it, as the real service does); a question about a discount or a guarantee that also contains a word like "renew", "interested" or "number" is heard as renew, not interested or do not call; a plain question about the price is heard as an objection and answered with the alternative quotes; "ek minute, hold karo" is heard as "go ahead"; a spoken correction of the phone number is not understood. A language model behind the rules (`LLM_*`) would change these figures: run `tools/readiness.ts` with and without it.

Text mode does not test the voice, the speech service or the phone line. It plays the real script engine and the real rules.

## RR-319 Thirty scripted conversations: voice part (a person)

Speak each of the 30 in `test/readiness/lib/scenarios.ts` into the Live call screen, in the language marked, in your own words for the same intent. Write down the outcome and compare with `expect`. Required slots correct must be at least 95% across all 30. Text mode (above) is the first half; this is the second.

## RR-321 Barge-in, room and stability (people and a room)

1. Interrupt Ria 20 times at different points. Watch and time it (a screen recording of the call, frame by frame, is enough): Ria must stop within 300 ms every time. Not measured by any program here.
2. Laptop speakers, no headset: a 5 minute call; Ria must not interrupt herself. If she does, use the wired headset (`HEADSET_NOTE`).
3. The meeting room, with projector audio and people talking: a full call. If it fails, the headset is the fallback; have it in the bag.
4. 20 back-to-back calls: the program part passes on the loopback carrier (`stability.test.ts`). Repeat 20 on the real carrier or the simulator on the meeting laptop, and check no call is stuck and every transcript is saved.

## RR-322 Voice quality and different speakers (people)

1. At least 10 colleagues each rate 20 lines blind (1 to 5; the lines in random order, some from the voice and some from a human recording as a reference). Mean opinion score at least 4.2.
2. Ask "did that sound like a person?" Yes or unsure at least 60%.
3. 3 to 5 people with different accents, one soft and one fast speaker, each make a call. Count turns where Ria had to ask again. Understood without re-asks in most turns.

Write results here with the date, the group and the numbers. None has been collected.

## RR-327 Backup plan (a person, with a stopwatch)

1. The video of a perfect run plays offline on the demo laptop: record it, copy it to the laptop, turn Wi-Fi off, play it.
2. A full call over the phone hotspot: join it, run `tools/warmup.ts`, make one full call.
3. Switch from the live call to the backup in under a minute: time (a) hotspot, (b) text mode on the Live call screen, (c) the video. Write the three times down.

## RR-328 Rehearse the run of show 20 times

Run of show: the lead arrives; call 1 the happy path; call 2 interruptions, a correction, English; call 3 trick questions; call 4 the client tries it; summaries and Q&A. Ten to fifteen minutes.

Run it on the meeting laptop and its network, and after each run log it:

```
npx tsx tools/rehearsal-log.ts pass
npx tsx tools/rehearsal-log.ts fail --check 3 --note "a trick question was heard as renew"
npx tsx tools/rehearsal-log.ts status
```

The eight checks are printed by `status`. Twenty passes in a row are needed; a failure is logged and fixed, and the count restarts at zero. Runs not on the meeting laptop and network can be logged with `--other` and do not count. Today the count is 0 of 20.

## RR-331 Vendor limits (a person, in each dashboard)

`npx tsx tools/vendor-usage.ts --suggest` prints the least each monthly limit should be. Set the limit in each vendor's own dashboard (the carrier, Sarvam, the language model provider, the backup model provider) and tick it here with the date. Also set `VENDOR_LIMITS` so the server warns at 80% (`docs/RUNBOOK.md`, section 12.3). Minutes per vendor during rehearsals are recorded by the server in `DATA_DIR/vendor-usage.json`.

| Vendor | Limit set (value) | Date | By |
|---|---|---|---|
| Carrier | | | |
| Sarvam (speech and voice) | | | |
| Language model | | | |
| Backup language model | | | |
