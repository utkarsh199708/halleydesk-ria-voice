# Program state (the lead's running notes; read this first after any break)

## The request (22 Nov 2026)
Utkarsh: build the complete product behind the Renewal Voice demo, not only the demo. Support all Indian languages. Work autonomously, do not ask him for prompts. Use best practices so cost is efficient. Research competitors' prices and land in the lowest price segment with the best quality.

## Decisions taken
- Voice: our own scripted engine (approved lines only), Sarvam speech to text (translate to English) + rules-first understanding + small model fallback, Sarvam Bulbul voice `ishita` (v3) with audio cache. Not Samvaad (Rs 3.50/min + telephony makes the lowest segment unreachable).
- Price proposal: Rs 2.50 per connected minute all in; expected cost Rs 1.0 to 1.7. See docs/COSTS-AND-PRICING.md.
- Stack: Node 22, TypeScript, Fastify, PostgreSQL (PGlite for tests and zero-setup), documents in jsonb, outbox jobs.
- Screens: the demo's UI in live mode (state from GET /api/state, changes through POST /api/cmd/<name>, live updates by server-sent events).
- Carriers: adapters for Twilio-compatible, Plivo/Vobiz, Exotel; loopback for tests. Broker's 1600-series caller id.
- Languages: one pack per language in src/core/langs. en and ta ported verbatim from the demo; the rest translated as drafts needing native review and compliance approval.

## Contracts written by the lead
`BRIEF.md`, `docs/ARCHITECTURE.md`, `src/core/kernel.ts`, `src/voice/contracts.ts`, `src/server/contracts.ts`, stubs: `src/core/people/handover.ts`, `src/core/people/routing.ts`, `src/server/state/index.ts`, `src/core/commands.ts`, `src/server/compose.ts`.

## Wave 1 (launched, running in parallel)
| Owner | Paths | Status |
|---|---|---|
| Script | src/core/types.ts, time.ts, format.ts, langs/, script/, testing/, sample/ | running |
| Outcomes | src/core/calls/, types.calls.ts | running |
| People | src/core/people/, compliance/, types.people.ts | running |
| Data | src/core/data/, scoring/, dashboard/, types.data.ts | running |
| Voice IO | src/voice/providers, nlu, audio, cache, text, voice.ts, tools/voice-*.ts | running |
| Voice call | src/voice/session, telephony, runtime, sim, index.ts | running |
| Platform | src/server/config.ts, db/, auth/, http/, runner.ts, bus.ts, vault.ts, main.ts, tools/admin.ts, .env.example, test/server, docs/API.md | running |

## Languages (launched early, running)
Three translators: (hi, mr, gu, pa), (bn, or, as), (te, kn, ml). Each writes src/core/langs/<code>.ts and docs/langs/<code>-review.md. They do NOT edit langs/index.ts: the lead registers the packs there after they report (add import + entry). Assamese has no Bulbul v3 voice: needs a v4-flash persona override or stays text-only; decide at assembly.

## After wave 1: the lead assembles
- Fill `src/core/commands.ts` (all areas' `commands` arrays) and `src/server/compose.ts` (exports map, `mayAct` from people permissions).
- Type-check the whole repo, run all tests, fix seams between areas (handover, seesPolicy stand-ins, calls.start `interactive`).

## Wave 2 (to launch after assembly)
| Owner | Paths | Notes |
|---|---|---|
| Operations | src/server/scheduler/, providers/ (messaging: WhatsApp Cloud API, SMS http, log; payments: manual, Razorpay), webhooks/, wiring/, demo/ | implements CreateOperations; planner loop; outbox effects; voice finish -> calls.applyReport; inbound replies -> replies.record; payment webhook -> payments.confirm; demo seeding; simulated/manual calls routes |
| Web | web-src/ (copy of premium/src adapted), src/server/state/, tools/build-web.*, test/e2e | live mode: sign-in, state hydration, commands, events; separate js/css files (strict CSP); Playwright e2e against demo mode |
| Languages | src/core/langs/<code>.ts for hi, bn, te, kn, ml, mr, gu, pa, or (+ as, ur if the voice supports them) | drafts; checkPack must pass; back-translation check |
| Ops and docs | deploy/ (Dockerfile, compose), docs/RUNBOOK.md, SECURITY.md, GO-LIVE.md, CI | after Platform reports env names |

## Wave 3
- Whole-system test: demo mode server + simulated calls + screens (Playwright); real PostgreSQL run; live voice smoke with the Sarvam key (credit left about Rs 12: keep under Rs 5).
- Independent reviews: security review of server, code review of core and voice, QA of the screens. Fix round.
- Deliver: zip of the repository, docs, updated demo run-sheet; tell Utkarsh exactly what is verified and what needs his accounts (carrier, 1600-series number, WhatsApp, payment link, Sarvam credit).

## Things only Utkarsh can do (do not attempt)
Carrier account and 1600-series number, WhatsApp Business account and templates, DLT registration for SMS, payment gateway, hosting account, adding Sarvam credit, native-speaker review of translations.

## Sarvam key
Created in his account as `ria-voice-recording`; pass only through the environment at run time, never write it to a file. Credit left on 22 Nov: Rs 12.53.

## Status at assembly (23 Nov, 02:30 UTC)
Wave 1 and the three translators are finished. Assembled by the lead: `src/core/commands.ts` (37 commands), `src/server/compose.ts` (exports, mayAct, defaultRules), 12 language packs registered (en, ta reviewed; hi, bn, te, kn, ml, mr, gu, pa, or, as drafts; default enabled stays en + ta), do-not-call seams fixed (a list's fail-closed mark is replaced by a later clear answer; a customer's own request always wins), owners first named in a list become team members (away, no account). Whole repo: tsc clean, 660 tests pass.
Open items for later: language approval gate before live calls; no closing line for failed calls; transfer number (`transferTo`) not in config; payment-reminder template missing in packs; key rotation; session/job clean-up; cycle rollover when a policy number repeats next year; Assamese has no Bulbul v3 voice.
Wave 2 launched: Operations (scheduler, providers, webhooks, wiring, demo), Web (live screens, state, e2e), Ops and docs.

## Status (23 Nov, about 03:50 UTC)
Wave 2 finished: Operations (scheduler, providers, webhooks, wiring, demo: 37 tests), Web (all 11 screens on the live server, e2e 9 scripts / 182 checks), Ops and docs (deploy/, README, RUNBOOK, SECURITY, GO-LIVE, CI), reply-delay work (peek/likely, prepare ahead). Whole repo: tsc clean, 739 tests, e2e all pass (run by the lead).
Real-provider proof (lead ran, key in env only): voice-smoke OK; full loopback call English: renewal agreed, all checks met, reply delay 3.4-4.3 s before prepare-ahead, 1.3-1.9 s after. Sarvam credit left roughly Rs 5.
Wave 3 running: three independent reviewers who also fix: security (src/server), domain rules (src/core; also adds callingPaused, languages.requireApproval, closing line, reminder template, forget plan), product QA through the browser (web-src, state).
After wave 3: lead re-runs tsc, vitest, e2e; real PostgreSQL run; package the repository (zip without node_modules), update demo run-sheet, final report to Utkarsh with what is verified and what needs his accounts.

## Status (23 Nov, later)
Wave 3 finished: security review (14 findings fixed, none critical), core rules review (14 fixed; added callingPaused, languages.requireApproval, endEarly line, reminder message, records.erase), product QA (web fixes, paging, pause banner), seam closing (send-time checks, erasure carried out, same-number do-not-call, masking in core, static upgrade). 835 unit tests, 10 e2e scripts.
Last builder running: incremental state updates (speed at 2,000 policies), staff-stop wording, give-account command, better comparison-group hash, no-call reasons, free-text times, likelihood wording + tools/ml + docs/MODEL.md, typed text kept across sign-in.
Then the lead: re-run tsc, vitest, e2e; look at screenshots; zip the repository to /home/claude/ssg/out; send zip + COSTS-AND-PRICING + GO-LIVE + a few screenshots; final report (what is verified, what needs Utkarsh's accounts, Sarvam credit about Rs 5 left, key still active).
