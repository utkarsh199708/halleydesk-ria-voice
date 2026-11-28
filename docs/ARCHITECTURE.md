# Halley Desk Renewal Voice: product architecture

Status: version 1 (pilot-ready). The demo in `../premium` shows how the product behaves; this repository is the product.

## 1. What the product does

Ria phones each customer before a motor policy expires, in the customer's language, agrees the renewal, sends the payment link by WhatsApp or SMS, and hands the broker's team a short list of people to act on. Everything she may say is an approved script. Every call, message and change is on record.

## 2. Decisions and why

| Decision | Choice | Why |
|---|---|---|
| Voice design | Scripted engine: speech in, intent out, approved line back | Ria can never say an unapproved sentence, which is what a regulated buyer needs, and most of the audio can be cached, which is what keeps the price low |
| Understanding | Speech to text with translation to English, then rules first and a small language model only when the rules are unsure | One understanding layer works for every Indian language; most turns cost nothing extra |
| Voice | Sarvam Bulbul, one persona in every language; fixed lines synthesized once and cached; personal lines synthesized one step ahead while the previous line plays | Natural Indian voices; no wait on the call; nothing is paid for calls that are not answered |
| Languages | One language pack per language (script, messages, number and date wording). The call starts in the customer's preferred language and follows the customer if they switch | Adding a language is adding a file |
| Telephony | Any carrier with a two-way audio stream, behind one adapter interface (Exotel, Plivo/Vobiz style, Twilio style) | The broker's 1600-series number sits with their own operator; we must not depend on one carrier |
| Server | Node.js 22, TypeScript, Fastify, one process that can be split by role later | One language across the script engine, the server and the browser; small to host |
| Database | PostgreSQL. Records are JSON documents with indexed fields; security tables (users, sessions, audit, jobs) are relational | The record shapes are the ones the screens already use; the audit trail and the job queue get real constraints |
| Zero-setup mode | The same SQL runs on PGlite (PostgreSQL in process) for tests and for trying the product on a laptop | No database to install to run or test it |
| Screens | The demo's screens, connected to the server through one command endpoint and one state endpoint | The screens were already reviewed; the demo and the product stay one design |
| Side effects | Commands record effects (send message, schedule call, create link); a scheduler carries them out from an outbox with retries | Nothing is lost if a provider is down; the core stays testable |

## 3. Shape

```
 Browser (same screens as the demo)
        |  GET /api/state (once)  POST /api/cmd/<name>  GET /api/events (numbered changes)  GET /api/state/delta
        v
 +------------------------------ one Node process --------------------------------+
 |  HTTP API        sign-in, roles, commands, import/export, webhooks              |
 |  Core            script engine, outcomes, cadence, eligibility, scoring,        |
 |                  compliance records, tasks, dashboard  (pure, no IO)            |
 |  Scheduler       due calls, retries, follow-up messages, handover timeouts      |
 |  Voice runtime   phone audio <-> speech to text -> intent -> line -> voice      |
 +---------------------------------------------------------------------------------+
        |                 |                    |                     |
   PostgreSQL        Telephony carrier     Sarvam (speech,       WhatsApp / SMS,
   (or PGlite)       (audio stream)        voice, model)         payment link
```

## 4. A call, step by step

1. The scheduler finds a policy that is due and allowed: not on the do-not-call list, consent on file, inside calling hours, under the call limit, not paused, not in the comparison group, no open payment link.
2. The voice runtime dials through the carrier. If nobody answers, the outcome is recorded and the follow-up message goes out.
3. On answer the greeting (cached audio) plays while the first personal line is synthesized.
4. The customer speaks. Audio goes to speech to text only while Ria is listening. The words come back in English with the language detected.
5. Rules match the words to one of the intents the script expects at this point. If the rules are unsure, a small language model chooses among the same intents. If it is still unclear, Ria asks once more and then offers a person.
6. The script engine returns the next approved line. Its audio comes from the cache or is synthesized.
7. At the end the outcome is applied: policy status, lead, next action, messages, payment link, audit entry, usage and cost.

## 5. Cost design (per connected minute, pay-as-you-go list prices, November 2026)

| Part | List price | How the design lowers it | Expected |
|---|---|---|---|
| Telephony | Rs 0.45 to 0.65 a minute | Billed only when connected | Rs 0.45 to 0.65 |
| Speech to text | Rs 0.49 a minute | Audio is streamed only while Ria listens | Rs 0.20 to 0.35 |
| Voice | Rs 2 to 3 per 1,000 characters | Fixed lines cached for ever; personal lines cached per policy | Rs 0.25 to 0.50 |
| Language model | Fractions of a paisa per turn | Used only when rules are unsure | under Rs 0.05 |
| Hosting | One small server | Shared across all calls | under Rs 0.10 |
| Total | | | about Rs 1.0 to 1.7 |

Every call records its own usage (telephony seconds, speech-to-text seconds, characters synthesized and served from cache, model calls), so the dashboard shows the real cost, not this estimate. See docs/COSTS-AND-PRICING.md.

## 6. Repository map and owners

| Path | What | Owner |
|---|---|---|
| `src/core/kernel.ts`, `src/voice/contracts.ts`, `src/core/commands.ts` | Shared contracts and the command registry | Lead |
| `src/core/types.ts`, `time.ts`, `format.ts`, `langs/`, `script/`, `testing/`, `sample/` | Record shapes, language packs, the script engine | Script owner |
| `src/core/calls/`, `src/core/types.calls.ts` | What happens around a call: eligibility, cadence, outcomes, links, messages, comparison group | Outcomes owner |
| `src/core/people/`, `src/core/compliance/`, `src/core/types.people.ts` | Roles, handover, lead actions, tasks, consent, script approval, checks, complaints | People owner |
| `src/core/data/`, `src/core/scoring/`, `src/core/dashboard/`, `src/core/types.data.ts` | Import, export, rules, phone numbers, queue order, dashboard, renewal estimate | Data owner |
| `src/voice/providers/`, `nlu/`, `audio/`, `cache/`, `text/`, `voice.ts`, `tools/voice-*.ts` | Speech, voice, model, understanding, audio cache | Voice IO owner |
| `src/voice/session/`, `telephony/`, `runtime/`, `sim/`, `index.ts` | Call session, carriers, runtime, simulator | Voice call owner |
| `src/server/` | HTTP API, database, sign-in, scheduler, messaging and payment providers | Server owners (wave 2) |
| `src/web/`, `web-src/` | Screens in live mode | Web owner (wave 2) |
| `deploy/`, `docs/` | Deployment and documents | Lead and ops owner |

## 7. Limits of version 1

- One broker per deployment (no shared multi-tenant database).
- The screens load the whole cycle into the browser once (about 1 s at 2,000 policies, 4 s at 10,000); after that every change arrives as a delta of the touched records (0.2 to 0.3 s at 2,000). See docs/WEB.md, Limits.
- Carriers, WhatsApp, SMS and payment links are built to the providers' published interfaces and tested against simulators here. The first real call needs the broker's carrier account and a tuning pass on real phone audio.
- Translations of the script are drafts until a native speaker and the broker's compliance lead approve them; the product shows that state.
