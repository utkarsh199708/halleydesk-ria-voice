# Security and personal data

This document says what the product does with personal data and what protections the code has. It was written from the code (`src/server/vault.ts`, `src/server/auth/`, `src/server/http/security.ts`, `src/server/db/audit.ts`, the voice and core folders) and states only what the code does. It is not a certification, an audit report or a statement that any law is met. Section 9 lists the Indian rules the operator must check with their own compliance lead, and what in the product helps with each.

Words used: the **operator** is whoever runs the server for the broker; the **broker** is the insurance intermediary whose customers are called. Tests and checks named here exist in the repository. The server part (`src/server`) was reviewed on 22 November 2026 by a reviewer who did not write it, by reading the code and by attacking a running demo server; that review is not an outside audit or a certification.

## 1. What personal data is held, and where

| Data | Where it is held | Form |
|---|---|---|
| Customer's full phone number | Table `phone_vault` in the database. Nowhere else. | Locked with AES-256-GCM under a key derived from `DATA_KEY`; a fresh nonce per number; the policy number is bound in, so a row copied onto another policy does not unlock. Lookups use a keyed hash, not the number. |
| Customer's phone number in records, logs, exports, API replies, job errors | Everywhere else | Masked form only (`98XXX XX417`). The log filter, the API reply filter and job error handling mask anything that looks like an Indian mobile number. Words people type or say are masked before they are stored, in two layers: the HTTP layer masks the free-text fields of commands sent to `/api/cmd` (`text`, `note`, `detail`, `reason`, `title`, `callingPausedReason`), and the core masks again where it stores them (notes, complaints and their updates, lost details, do-not-call notes and reasons, customer replies, the file name of an imported list, call transcripts, the reason for a pause of all calling), so a command run by the scheduler or a tool is held to the same rule. Every Activity entry is masked as it is written. Numbers in other fields are not rewritten (references and ids stay as typed). |
| Name, policy number, vehicle, registration, premium, quotes, expiry, preferred language, owner, consent answers, do-not-call state | Table `docs` (JSON records) in the database | Plain text. Only the phone number has its own encrypted store. |
| Call records: time, length, outcome, checks, the lines Ria said and what the customer said (transcript), messages sent, notes | Table `docs` | Plain text. Retention: section 8. |
| Call recordings | `DATA_DIR/recordings/<call id>.wav`, only when `RECORD_CALLS=true` | Audio file, not locked by the application |
| Cached spoken lines | `DATA_DIR`, audio cache; lines that contain a customer's details (name, amount, last digits of the registration) are kept under that policy's scope; fixed lines are shared | Audio files named by a hash, with an index of which policy each belongs to |
| Activity log | Table `audit_log` | Plain text sentences: who did what, when, to which policy. These sentences can contain customer names. Never a password, token or phone number. |
| Accounts | Table `users`: email, name, role, password hash, failed attempts, last sign-in | Passwords as scrypt hashes |
| Sessions | Table `sessions`: SHA-256 of the session token, user, times, the IP address and browser string at sign-in | The token itself is never stored |
| Customer list files | The uploaded file is not kept. A summary and the rejected rows (numbers masked) are kept as an import batch. | |
| Jobs waiting or recently done | Table `jobs` | Messages to send (name, vehicle, last digits of the registration, amounts), and a call report that could not be applied at once (with its transcript). Done jobs are deleted after a week, failed ones after 90 days. |
| A call report that could not be stored at all | `DATA_DIR/unapplied-reports/<call id>.json` | Plain JSON with the transcript (numbers masked). Applied again when the server stops; delete the file once the call shows on the Calls screen. |
| Messages while WhatsApp or SMS is not connected | The server log | With `WHATSAPP_PROVIDER=log` or `SMS_PROVIDER=log` the whole message text (name, vehicle, amounts, payment link address) is written to the log, number masked. |
| Backups | Files made by `deploy/backup.sh` | Everything above in the form it has in the database and data directory. Not locked as a whole. |

The database and the data directory are not encrypted by the application, apart from phone numbers. Use an encrypted disk or volume on the server and for backups.

## 2. Who can see what

Three roles. The rules are in `src/core/people/permissions.ts`; the HTTP layer checks the role before a command runs.

| | Administrator | Renewal desk | POSP |
|---|---|---|---|
| Customers visible | All | All | Only their own: customers whose owner is that person, or who took a handover |
| Change Rules, load the customer list, approve scripts, manage the team, do-not-call undo, allow outside hours | Yes | No | No |
| Export files, record payments, change a customer's owner, update complaints | Yes | Yes | No (only the consent register of their own customers) |
| Notes, pause, mark lost, raise a complaint, tasks, accept a handover, add to do-not-call | Yes | Yes | Yes, on customers they can see |
| Forget a customer | Yes | No | No |
| Create and manage accounts, see rejected import rows | Yes | No | No |

A POSP is matched to customers by name: the account's name must equal the owner name in the customer list. Live updates follow the same rule: a person receives call and handover events only for customers they can see.

Nobody is shown a full phone number on any screen or in any download. The number can be read from the database only by code that holds the key: the dialler and the message sender.

## 3. Sign-in and sessions

| Topic | What the code does |
|---|---|
| Passwords | At least 10 characters, at most 256; not one character repeated; not the email address. Stored as scrypt hashes (N 32768, r 8, p 3) with a random salt per person. A hash with older settings is replaced at the next sign-in. Generated passwords are 20 characters. |
| First sign-in | A password set by someone else (new account, reset, the first administrator) must be changed before anything else is allowed. |
| Wrong passwords | The answer for a wrong email and a wrong password is the same, and takes about the same time (a password hash is computed in both cases, also while an account is locked). After 5 wrong passwords in a row the account is locked for 1 minute, then 2, 4, 8 and so on up to 60 minutes. A correct sign-in clears the count. An address that has no account is locked in the same way (kept in memory), so the lock does not show whether an account exists. A switched-off account is reported as such only after the right password. |
| Rate limits | 30 sign-in attempts per address and 10 per account in 15 minutes; an IPv6 address counts by its /64. These counters are in the memory of the process: a restart clears them, and two processes would not share them. Anyone who knows a person's email address can use the per-account limit and the lock to keep that person out for a while; the Activity log shows the failed attempts. |
| Hashing load | At most 2 password hashes run at once and 32 wait; beyond that sign-in answers `503 busy` at once instead of queueing without end. A flood from many addresses therefore slows sign-in for everyone but does not exhaust memory. |
| Sessions | A random 256-bit token in a cookie (`__Host-hd_session` over https; `HttpOnly`; `Secure`; `SameSite=Lax`). Only its hash is stored. A session ends after 4 hours idle, 12 hours in all, at sign-out, when the account is switched off, or when the password is reset or changed (other sessions of that person end; the session used to change it continues with the same token). 5 wrong current passwords in a row while changing the password end that session. A new token is made at every sign-in. Role changes take effect on the next request. |
| Live updates | At most 8 open live-update streams per person and 500 in all; each checks its session every 25 seconds. |
| Second factor | None. |
| Signing in with Halley Desk | Off by default (`HD_SSO`). When on, a person can also sign in through the Halley Desk identity service (OpenID Connect, code flow with PKCE). Such a session ends after 60 minutes idle or 12 hours in all, is checked with the identity service every 5 minutes, and ends when the person signs out of Halley Desk. Its refresh token and id token are stored locked with AES-256-GCM under keys made from the client secret. What is checked, what is stored and what was not checked: `docs/halley-desk-sign-in.md`. |
| Roles on the server | Every route and command checks the signed-in person's role; the screens hide what a role may not do, but hiding is not the protection. |
| Changes from other sites | Every change (POST) must carry `X-Requested-With: fetch` and, when the browser sends `Origin` or `Sec-Fetch-Site`, come from the server's own address. Downloads (`/api/export/*`, rejected rows), which write an Activity entry, need the same header and are refused when the browser says the request came from another site. The server never approves a cross-site request (no CORS preflight approval). |
| Browser protections | Content-Security-Policy that allows scripts and styles only from the server itself (no inline script), no framing, `nosniff`, `no-referrer`, a restrictive permissions policy, and `Strict-Transport-Security` over https. Replies under `/api/` are `no-store`. |
| Account rules | Names must be unique; the last active administrator cannot be switched off or demoted; you cannot switch off your own account. Every account change, sign-in and failed sign-in is written to the Activity log, never with the password and, for an unknown email, without the typed address. |

## 4. How secrets are supplied

Secrets come from environment variables at start (the env file in Docker Compose). No secret has a default, and none is in the image or the repository (`.dockerignore` and `.gitignore` exclude `.env`). The server prints what is missing or wrong in plain words and stops; it never prints a secret, except that a generated first-administrator password is shown once in the start-up log. Anyone who can read that log before the administrator's first sign-in can sign in as the administrator (they must then choose a new password, which locks the real administrator out). Either give `BOOTSTRAP_ADMIN_PASSWORD` from a secret store, or create the first administrator with `tools/admin.ts create-admin --password-stdin`, or sign in and change the password before the log leaves the machine. Production (`APP_ENV=production`) refuses to start with `DEMO=true`, whose sample accounts share one printed password.

The log filter replaces cookies, authorization headers, passwords, tokens and keys with `[hidden]`. The request log keeps each address without its query string (which can hold the WhatsApp verify token or a file name), and of a `/voice/` address only the carrier and the kind of callback (the rest can hold the Exotel webhook secret). When a carrier callback fails inside the voice runtime, its error line names the carrier and the kind of callback only (`src/voice/runtime/native.ts`).

| Secret | Used for |
|---|---|
| `DATA_KEY` | Locking phone numbers. The server stores only a fingerprint of it, and refuses to start with a different key. |
| `POSTGRES_PASSWORD` / `DATABASE_URL` | Database access |
| `SARVAM_API_KEY`, `LLM_API_KEY` | Speech, voice and understanding providers |
| `CARRIER_ACCOUNT_*` | Carrier account tokens |
| `META_TOKEN`, `META_APP_SECRET`, `META_VERIFY_TOKEN` | WhatsApp |
| `SMS_HTTP_API_KEY` | SMS gateway |
| `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Payments, if that provider is used |
| `HD_EVENTS_KEY`, `HD_EVENTS_HASH_SECRET` | Outcome events, only with `HD_EVENTS=on`: the collector's credential, and the secret that hides policy numbers and call ids |
| `BOOTSTRAP_ADMIN_PASSWORD` | Optional first password |

Anyone who can read the environment of the running container, the env file, or a backup of the server's configuration can read these. Restrict that (file mode 600, few administrators on the server). Rotation steps: `docs/RUNBOOK.md`, section 6.

## 5. The Activity log and its hash chain

Every action a person takes, and every call and message the system makes, is written as one plain-language entry, with any full phone number masked first. Each entry's hash covers its own content and the previous entry's hash (SHA-256 over the canonical JSON of the number, time, who, role, action, text, policy and the previous hash). The last hash and entry count are also kept in a separate row, which every writer locks, so two writers at the same time cannot fork the chain. The database refuses `UPDATE`, `DELETE` and `TRUNCATE` on the log; no code in the product updates or deletes it. `tools/admin.ts verify-audit` walks the whole chain.

What the check shows:

- An entry that was changed after it was written, an entry removed from the middle, an entry inserted, entries cut off the end, an end-of-log row moved back or forward, and entries added without updating the end-of-log row, are all reported with the entry number.
- With an `entries:hash` line you saved earlier and passed with `--check`, it also shows that everything up to that entry is the same as when you saved it.

What it does not show:

- That an entry is true. Entries are written by the server on behalf of whoever was signed in; the check does not prove who really sat at the keyboard.
- That nothing was left out. An action that never reached the log leaves no gap.
- Anything about when. Times come from the server's clock.
- That nobody with write access to the database added or rewrote entries. The hash has no secret key: anyone who can insert rows can append made-up entries at the end with correct hashes and move the end-of-log row forward, without switching anything off; someone who can switch off the trigger can also rewrite or cut the log and recompute every hash. An `entries:hash` line stored outside the server shows that nothing up to that entry changed; nothing in the product shows that entries after it were written by the product. Save one every week (`docs/RUNBOOK.md`, section 2), and keep database write access to the application's own account.
- Anything about the other tables (records, Rules, scripts). Only the Activity log is chained.
- That a customer's name is absent from it: entries can contain names, and they cannot be edited (section 11, and "Activity entries keep names" in the runbook).

It is an aid to showing that the trail was not altered quietly. It is not a legal guarantee that the trail would be accepted as evidence.

## 6. Network exposure

| Port or path | Who reaches it | Notes |
|---|---|---|
| 443 (and 80 for the redirect and certificate) | The internet | Through Caddy or nginx. Carriers must reach `/voice/*` and the messaging webhooks; people reach the screens and `/api/*`. |
| App port 8080 | This machine only (`127.0.0.1` in the compose file) | Not reachable from outside |
| PostgreSQL 5432 | The app container only | Not published to the host |
| `/healthz`, `/readyz` | Anyone | `/readyz` answers 200 or 503 and lists each part's name and whether it is ready. The plain detail of each part (providers, hosts, missing settings, the scheduler's last error) is shown only to a signed-in administrator; it is also in the start-up log. |
| `/voice/*` | Anyone can reach it; each carrier adapter checks the carrier's signature (Twilio-style: `X-Twilio-Signature`; Plivo and Vobiz: their V3 signatures; Exotel, which does not sign: a secret in the address) and refuses with 403 otherwise. An adapter whose account settings are missing is not built at all, so nothing is accepted unsigned. The audio WebSocket checks a per-call secret and closes with code 1008 if it is wrong. These signatures carry no time, so a captured callback could be sent again for the same call. | Raw webhook bodies are used for the signature; bodies up to 1 MB |
| `/hooks/whatsapp`, `/hooks/razorpay` | Anyone can reach them | Mounted only when that provider is configured (404 otherwise, and always in demo mode); the server refuses to start with the provider selected but its secret missing. Each checks an HMAC-SHA-256 of the raw body with the provider's secret, compared in constant time, and answers 401 when the header is missing or wrong. A WhatsApp message is applied once per message id; a Razorpay payment once per link and payment named inside the signed body, whatever event id header comes with it. A payment is confirmed only for the open link's exact amount. |

Outbound, the server connects to: the carrier's API, `api.sarvam.ai` (and the language model address if one is set), the WhatsApp (Meta) API, the SMS gateway's address, and the payment provider's API if one is used. With `HD_EVENTS=on` it also connects to the address in `HD_EVENTS_URL`. Nothing else is needed. Restrict the server's outbound traffic to these if your firewall allows.

The container runs as a non-root user, with a read-only root filesystem, no added privileges and all Linux capabilities dropped, as written in `deploy/docker-compose.yml`. That file and the image have not been run under Docker yet.

## 7. Third parties that receive data

| Third party | What it receives | What it does not receive |
|---|---|---|
| Phone carrier (Twilio, Plivo, Vobiz or Exotel) | The customer's full number (to dial), the broker's caller id, the call's audio in both directions (it carries the call), call timing and status | Names, policy details, the transcript |
| Speech provider (Sarvam): speech to text | The customer's replies as short audio clips, sent only while Ria is listening. For a call not in English each reply is sent twice (translated and as spoken). | The phone number; audio before Ria asks a question |
| Speech provider: voice | The text of lines Ria will say. Fixed lines contain no personal data. Personal lines contain the customer's name, amounts, dates, and the last digits of the registration, so these do go to the provider (once per policy, then cached). | The phone number |
| Language model (Sarvam's by default, or the address in `LLM_BASE_URL`) | Only when the rules cannot decide: the customer's reply as English text (and as heard), Ria's last line, and a short list of options, with a fixed instruction. The model never writes anything for the customer; its answer must be one of the listed options, otherwise it counts as unclear. | The phone number, the policy record |
| WhatsApp (Meta) | The customer's number, the message text: name, vehicle, last digits of the registration, insurer, premium, expiry date, the payment link, callback time | The transcript |
| SMS gateway | The customer's number and the same message text | The transcript |
| Payment page (the insurer's or the broker's own, or Razorpay) | The payment link id the customer opens, and with Razorpay the amount and what that module sends to create the link. The customer types card or bank details only on that page. | Ria never asks for, hears or stores card numbers, one-time passwords or passwords: she has no approved line for them and hands over to a person. |
| Halley Desk collector, only with `HD_EVENTS=on` (off by default; `docs/outcome-events.md`) | What happened to each renewal: placed in a group, first call connected, paid (with the amount), closed and why; how each call that reached the owner ended; that a person took a handover. A policy and a call appear only as a keyed hash (`HMAC-SHA256` with `HD_EVENTS_HASH_SECRET`). | Names, phone numbers, emails, registrations, policy numbers, call text, recordings, notes |

Each of these is a processor of the broker's customers' data. The operator needs agreements with them (see section 9). Where a provider stores or processes data, and for how long, is that provider's own policy and is not controlled by this product.

Vendor training (RR-219): the product cannot switch training off through any vendor API, so the opt-out is an operator step. Before making real calls, confirm the training and data-retention opt-out in the Sarvam dashboard (and the language-model provider's, when one is set). Starting the server in native mode prints this reminder (`src/server/config.ts`), and CI refuses tracked secrets files, secret values and private keys (`deploy/secret-scan.mjs`, run by `.github/workflows/ci.yml`).

## 8. Retention settings

| Setting | Default | Covers |
|---|---|---|
| `TRANSCRIPT_RETENTION_DAYS` | 365 | Call transcripts |
| `RECORDING_RETENTION_DAYS` | 180 | Call recordings |
| `PERSONAL_AUDIO_RETENTION_DAYS` | 30 | Cached spoken lines with a customer's details |

These defaults are a starting point, not advice: set them from the broker's own record-keeping duties and the compliance lead's view. The settings are read and validated at start. The scheduler applies them once a day (`docs/OPERATIONS.md`, section 4): cached personal audio, recordings, transcript text, finished jobs and old sessions. That has been tested, not yet watched on a real deployment; check after the first weeks that old recordings and audio are gone, and delete them by hand otherwise (`docs/RUNBOOK.md`, section 8). The Activity log, consent changes and complaints are never deleted by any setting. Deleting one customer's data on request is the erasure (`records.erase`, `docs/API.md`): the records, then the full number in the encrypted store, the cached personal audio and the call recordings, with the limits stated in the runbook.

## 9. Indian rules the operator must check

The operator and the broker's compliance lead decide what these require. The product's features below help with them; none of them makes anyone compliant.

| Rule | Check with the compliance lead | What in the product helps |
|---|---|---|
| TRAI commercial-communication rules, including the direction of 16 December 2025 that insurance-sector entities make service and transactional calls from 1600-series numbers (`docs/TELEPHONY.md`) | That the broker's number is a 1600-series number provisioned with their operator; whether each call and message type is registered and categorised as required; consent and preference registers; DLT registration of the sender, content templates and the entity id for SMS | `CALLER_ID` for the broker's number; calls only inside the broker's calling window within 9 AM to 9 PM India time; do not call applies to every channel and fails closed (a customer with no clear answer is not called); consent columns and a consent register export; SMS settings carry the sender id and DLT entity id; WhatsApp and SMS go only where there is consent |
| IRDAI rules for insurance intermediaries (conduct, grievance handling, record keeping, outsourcing and use of automated calling, as they apply to this broker) | What records must be kept and for how long; how a complaint is handled and answered; whether the use of a voice agent needs disclosure to the regulator or the insurer; who is accountable for what Ria says | Ria says she is an AI assistant in her first sentence and that the call may be recorded before any personal detail; she says only approved lines (scripts are approved per language by an administrator, with the version shown); every call has a transcript and the checks done before it; complaints are recorded and kept; a person can always take over; the Activity log |
| Digital Personal Data Protection Act, 2023 and its rules | The lawful basis and notice for each purpose; consent and withdrawal; the broker's role as the party deciding the purposes, and the processors' contracts; data held outside India; breach notification; retention and erasure; the rights to access and correction; what applies to children's data | Masked numbers and an encrypted store for full numbers; role-limited access; consent records with source and date; the data export for one customer; the forget action; retention settings; the Activity log; the provider list in section 7 |

What the product does not do: it does not decide whether a customer's consent in the broker's list is valid, check numbers against the national do-not-disturb register, register with DLT, or file anything with any authority. It trusts the do-not-call and consent columns of the broker's list and the changes made in the product, and does not call when they are missing.

## 10. Threats

| Threat | What the product does | What the operator must do |
|---|---|---|
| Guessed or stolen password | Hashing with scrypt, lockout, rate limits, forced first change, long generated passwords. No second factor. | Give everyone their own account; switch off leavers the same day; require long unique passwords; keep the number of administrators small. |
| Stolen session cookie | `HttpOnly`, `Secure`, `__Host-` prefix, idle and absolute limits; sessions end on reset or switch-off | Use https only; end all sessions after an incident (runbook) |
| Attack from another website (CSRF), script injection | Same-origin and header rule on every change; strict Content-Security-Policy; no inline script | Serve only over the intended host name; do not add third-party scripts |
| Staff seeing or taking customers they should not | Role rules; POSP limited to their own customers; downloads written to the Activity log; no full numbers anywhere in the product | Assign owners correctly in the customer list; review Activity; limit the desk and administrator roles |
| Database or backup copied | Full numbers are encrypted and the key is not in the database or backup. Names, policies and transcripts are not encrypted by the application. | Encrypt disks and backups; keep `DATA_KEY` apart from the data; restrict and log access to the server and backups; copy backups only to places with the same care |
| Server taken over | Non-root container, read-only filesystem, no extra privileges (as written, not yet run) | Patch the host; no other services on it; firewall: only 80, 443 and administration from known addresses; keep secrets out of shell history |
| Quiet changes to the audit trail | Database refuses edits and deletes; hash chain; end-of-log row | Run `verify-audit` weekly and file the `entries:hash` line off the server; limit who has database access |
| Forged carrier or payment webhooks | Signature checks (Exotel: secret in the address); the audio socket needs a per-call secret; failures are refused | Keep `PUBLIC_URL` exact; set carrier-side credentials as in the runbook; for Exotel, allow only its address ranges at the firewall |
| Ria says something unapproved | She speaks only approved lines from the language scripts. The language model only labels what the customer said and cannot write her words. Customers' words are treated as data, and anything but a listed option counts as unclear. | Approve each language's script (with a native speaker) before enabling it; review transcripts in the first days |
| Calling someone who must not be called | Do not call covers every channel and fails closed; calling hours; call limits; the checks made before dialling are recorded with each call | Keep the do-not-call and consent columns accurate; reconcile with the broker's own and any national registers outside the product |
| A customer reads out card details, OTP or a password | No approved line asks for them; Ria hands over to a person; the script is not a setting | Tell the team never to ask for them; handle any such disclosure as an incident |
| Secrets in logs or error messages | Log filter hides cookies, passwords, tokens and keys, and masks numbers; job and provider errors are masked; no reply contains a full number | Do not turn on debugging output from other tools; protect the log store |
| Brute force and abuse of sign-in | Limits per address and per account; lockout that looks the same for unknown addresses; at most 2 hashes at once | Put the server behind a proxy that also limits request rates; keep one server process (the limits are per process); set `TRUST_PROXY` to exactly the proxies in front (with `true`, anyone reaching the app port directly can choose their own address and step around the per-address limit) |
| Loss of the data key | The server refuses to start with the wrong key instead of failing on every call | Two copies of the key in separate safe places; test that a restored backup starts with it |
| Provider outage or running out of credit | Failures end the call and are recorded; messages and similar work are tried again from a queue | Watch credit and status pages; the runbook says what to do |
| Weak parts in dependencies | `package-lock.json` pins versions and the image installs with `npm ci --omit=dev`. `@fastify/static` is 10.1.12 (the fixed line for its path traversal and route-guard advisories); a test checks the version and that no file outside the web root is served. `npm audit --omit=dev` on 22 November 2026 after that: one high advisory, `zod` below 4.6.6 (memory use with very large collections; the fix is zod 4, a new major version with a different interface, not adopted yet; bodies are limited to 1 MB, the list import to 5 MB). `vitest`, `vite`, `esbuild` and `tinypool` advisories are in test tools only, not in the image | Move to `zod` 4 when it can be tested; rebuild and update regularly; run `npm audit`; do not add packages without review |
| Data kept longer than needed | Retention settings; the forget action for one customer | Set the periods; confirm the clean-up runs or do it by hand; delete old backups |

## 11. Known gaps

What is still missing on the security and personal-data side, as of 22 November 2026. The operational gaps are in `docs/RUNBOOK.md`, section 9.

| Gap | What it means |
|---|---|
| No second factor at sign-in | A stolen password is enough to sign in. |
| No data-key rotation | `docs/RUNBOOK.md`, section 6 gives the manual way. |
| Names stay in Activity entries | Entries cannot be edited (section 5), so an erasure leaves the customer's name in entries written before it. The erasure's own entry does not name them. |
| Recordings and the data directory are not locked by the application | Only phone numbers are encrypted by the application. Use an encrypted disk and encrypted backups. |
| Per-process limits | Sign-in limits, live-update stream limits and the hang-up of a ringing call when its customer says stop work within one server process. |
| Webhook replay | Carrier signatures carry no time: a captured callback could be sent again for the same call (section 6). |
| `zod` advisory | See "Weak parts in dependencies" above. |
| Erasure and backups | Backups made before an erasure still hold the data until they are deleted on schedule. |

