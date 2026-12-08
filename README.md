# Halley Desk Renewal Voice

An AI renewal-calling service for insurance brokers in India. Ria, an AI assistant, phones each motor-insurance customer before the policy expires, in the customer's language. She says she is an AI assistant, agrees the renewal, sends the payment link by WhatsApp or SMS, and hands the broker's team a short list of people to act on. She says only lines the broker has approved, and every call, message and change is on record.

It is one server (Node.js 22, TypeScript, PostgreSQL) with a live voice runtime and a web app on top. The offline demo in `../premium` is the specification of how it behaves; this repository is the working product.

Not included: a carrier account, a 1600-series number, WhatsApp and SMS registrations, a payment page, and a speech provider key. Each broker brings these (`docs/GO-LIVE.md`). Without them the product runs in demo mode and dials nobody.

## Try it on a laptop (demo mode)

You need Node.js 22 or later.

```
npm ci
npm run build:web
npm run demo
```

`npm run demo` starts the server in demo mode with sample data, simulated calls, and messages written to the log only. Nothing is dialled or sent. It listens on port 8080 (`PORT=9000 npm run demo` to change it) and keeps its data in `./data/demo`.

1. Open `http://localhost:8080/healthz`: it answers `{"ok":true}`.
2. Look at the start-up log. It prints the first administrator once: the email `admin@demo.invalid` and a generated password.
3. Open `http://localhost:8080`, sign in with them, and choose your own password when asked (at least 10 characters).

`npm run build:web` makes the screens in `src/web/dist`. Without it the server still starts and answers the API, and says in its log that the web app is not built.

## Run the tests

```
npm run typecheck     # types, whole repository
npm test              # all unit tests (no network, no accounts needed)
```

The tests use an in-memory database (PGlite), fixed clocks and fake providers. Nothing in them calls a carrier, a speech provider or a messaging service.

## Build and run for real

```
npm run build         # server into dist/, migrations copied beside it
npm run build:admin   # the admin tool into dist-admin/
npm run build:web     # the screens into src/web/dist/
npm start             # node dist/server/main.js
```

On a server, use Docker: `deploy/Dockerfile` and `deploy/docker-compose.yml` (the app and PostgreSQL 16). Step by step in `docs/RUNBOOK.md`.

## Folder map

| Path | What is in it |
|---|---|
| `src/core/` | The pure rules of the product, with no input or output: record shapes, language packs (`langs/`), the script engine (`script/`), what happens around a call (`calls/`), people, roles and handover (`people/`), consent and compliance records (`compliance/`), list import and export (`data/`), renewal likelihood (`scoring/`), the dashboard (`dashboard/`), and the command registry (`commands.ts`) |
| `src/voice/` | The live call: speech and voice providers (`providers/`), understanding (`nlu/`), spoken text (`text/`), audio cache (`cache/`), the call session, carrier adapters (`telephony/`), the runtime and a simulator (`runtime/`, `sim/`) |
| `src/server/` | The HTTP API, database and migrations (`db/`), sign-in (`auth/`), the encrypted phone store (`vault.ts`), configuration (`config.ts`), start-up (`main.ts`), and the parts that carry out calls, messages and webhooks |
| `web-src/` | Source of the screens; built into `src/web/dist` |
| `tools/` | Command-line tools: `admin.ts` (accounts, Activity log check), speech provider smoke tests, the web build |
| `test/` | Tests that cross areas (server, assembly). Unit tests sit next to the code as `*.test.ts`. |
| `deploy/` | Dockerfile, Compose file, Caddy and nginx examples, backup and restore scripts, build helpers |
| `docs/` | The documents below |
| `.github/workflows/ci.yml` | Type check, tests, build, and an image build |

## Documents

| Document | Read it for |
|---|---|
| `BRIEF.md` | The rules of the domain every part must respect |
| `PROGRAM.md` | The running state of the build: decisions, open items |
| `docs/ARCHITECTURE.md` | How the product is put together and why |
| `docs/API.md` | Every HTTP route, error code and rule |
| `docs/TELEPHONY.md` | Carriers, what was confirmed from their documents and what was not, Indian calling rules |
| `docs/VOICE-PROVIDERS.md` | Speech, voice and language model providers |
| `docs/COSTS-AND-PRICING.md` | Market prices, cost per connected minute, proposed price |
| `docs/RUNBOOK.md` | First deployment, daily operation, backups, upgrades, what to do when something goes wrong, known gaps |
| `docs/SECURITY.md` | What personal data is held, who sees what, sign-in, the Activity log, third parties, threats, Indian rules to check |
| `docs/halley-desk-sign-in.md` | Signing in with Halley Desk (off by default): how to switch it on, settings, roles, what happens to existing accounts, limits, what was not checked |
| `docs/GO-LIVE.md` | The checklist before the first real call |
| `docs/outcome-events.md` | The outcome events sent to the Halley Desk collector when `HD_EVENTS=on` (off by default): each event, when it is sent, where each field comes from, what was not checked |
| `docs/langs/` | Review sheet for each translated script |
| `.env.example` | Every setting, in plain words |

## Settings in short

Settings come from environment variables; `.env.example` explains each one. In production the server refuses to start without `DATA_KEY` (it locks customers' phone numbers), an https `PUBLIC_URL` and a database. It prints every wrong or missing setting at once.

## Put the demo on Google Cloud

`deploy/gcp/` puts the product, in demo mode, on one small Google Cloud VM with https in front (Caddy, a certificate from Let's Encrypt, and an address of the form `https://<ip-with-dashes>.sslip.io`).

1. Make the kit: `bash deploy/gcp/make-kit.sh` writes `kit/` (the application, the recorded voice pack in pieces, and the two scripts).
2. Upload everything in `kit/` to one folder in Cloud Shell.
3. Run `bash deploy-demo.sh <project-id>`. It creates a bucket, a firewall rule for ports 80 and 443, a fixed address and an e2-small VM in Mumbai, waits for the server, and saves the address and the sign-in details to `~/halleydesk-demo-login.txt`.

Run it again with a newer kit to update the server; the address and the passwords stay. To remove everything it made: `bash deploy-demo.sh <project-id> --delete`.

The demo server makes its sample data fresh every night at 3 AM India time (the accounts and passwords stay). Calls made the day before are gone, and the sample customers are again the same number of days from expiry.

Demo mode only: sample data, simulated calls, nobody is dialled. A real deployment follows `docs/GO-LIVE.md`.

## Ria's recorded voice on the Live call screen

In the simulator, the Live call screen plays Ria's lines from recordings when the web app holds a voice pack (`web-src/voice`, made by `node tools/voice-pack.mjs` from the demo's recordings and copied in by `npm run build:web`). A recording is played only for the exact line it was made from. The pack covers the twelve sample customers in English and Tamil on the day the sample data is made; a line without a recording is shown as text. The customer's side is not voiced. On a real call the voice is on the phone line and comes from the speech provider, not from this pack.
