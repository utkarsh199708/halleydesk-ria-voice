# Operations: the scheduler, the providers and the webhooks

This is the part that makes the product run by itself: it starts the calls the plan says are due, applies each call's result, sends the messages, makes the payment links, takes in customers' replies and payment confirmations, and keeps the records tidy. Code: `src/server/wiring`, `src/server/scheduler`, `src/server/providers`, `src/server/webhooks`, `src/server/demo`. Tests: `test/ops`.

## 1. How it fits

`src/server/main.ts` calls `createOperations(deps)` (`src/server/wiring/index.ts`). It builds, from the configuration:

| Part | Demo mode or `VOICE_MODE=simulated` | `VOICE_MODE=native` |
|---|---|---|
| Voice | The simulator. Calls the scheduler starts get a seeded random customer; a call a person starts with `interactive: true` is played by that person on the Live call screen. Nobody is dialled. | The live runtime: Sarvam speech to text, the Sarvam voice over the audio cache in `DATA_DIR/audio`, understanding by rules and then the model (the `LLM_*` endpoint when set, otherwise Sarvam's chat model), the configured carrier, recordings in `DATA_DIR/recordings` when `RECORD_CALLS=true`. |
| WhatsApp, SMS | Demo: always written to the log. Otherwise as configured (`log`, `meta`, `http`). | As configured. |
| Payment links | Demo: manual links to an address that reaches nobody unless `PAYMENT_LINK_BASE` is set. | As configured (`manual` or `razorpay`). |

**Closing line.** The native runtime is given the core's `closingLine(lang)`: a call that must end early (a speech or voice service failed) says that language's approved closing line.

**Transfer number.** The team's number for live transfers is not in `AppConfig`. It is read from the carrier account settings: set `CARRIER_ACCOUNT_TRANSFER_TO=+91...` and it arrives as `carrierAccount.transferTo`. Without it, a customer who asks for a person hears the handover line, the call ends, and the team gets the handover as usual.

**Script approval before real calls.** On real calls (native voice) Ria speaks only languages whose script an administrator approved on the Script screen. A call whose starting language is not approved is not dialled; the Activity log says why. Languages the customer could switch to are limited to approved ones. Simulated calls are not held back.

When a call ends, its report is applied with the command `calls.applyReport` as Ria. A report with `status: 'failed'` is a failed call whatever its result says (the result is dropped before it is applied). If the report cannot be applied, the error is logged with the call id and the report is kept as a job (`apply_report`, tried again after 30 seconds and on the usual retry rules). If even that cannot be stored, it is kept in memory and written to `DATA_DIR/unapplied-reports/<call id>.json`, and tried again when the server stops.

Live call progress (`ringing`, `answered`, `line`, `heard`, `state`, `ended`) goes to the screens as `call` events with the policy number.

## 2. The loop

`src/server/scheduler/loop.ts`. One loop per server process:

- Every 15 seconds (`intervalMs`), and about 0.2 seconds after any command changed something (so a call a person starts begins at once), it claims due jobs from the job queue, 20 at a time, and carries them out one after another. Jobs a pass creates (the messages a call result asks for) are taken in the same pass.
- Every 5 seconds it expires handovers nobody accepted (`dueHandovers()` and `handover.expire`).
- It keeps two jobs of its own waiting, each with a key so there is only ever one: `tick:plan` (every minute) and `tick:retention` (once a day, the first ten minutes after start).

Safe to run twice, and safe with two server processes on one database:

| Risk | What prevents it |
|---|---|
| Two workers take the same job | The queue claims with `FOR UPDATE SKIP LOCKED`. |
| A call is dialled twice (a lock timed out, or a worker stopped after dialling) | Before dialling, a dial marker for the call id is written and committed; a worker that finds one does not dial. A crash between the marker and the dial loses that one call instead of calling twice; the call is then closed with a reason after 20 minutes. |
| Two workers plan the same policy at once | `calls.runPlanned` runs inside a transaction holding a lock on the policy number. |
| A handover expires twice | `handover.expire` runs under a lock on the handover id, and does nothing to one already expired. |
| A message is sent twice | The delivery record is set to "sending" before the provider is called. A job taken again that finds "sending" is not sent again: it is given up with an Activity entry asking a person to check with the provider. |
| A webhook applied twice | Each WhatsApp message id and each Razorpay event id is recorded in the same transaction as its effect; a repeat is acknowledged and ignored. |
| Two payment links for one link id | Manual addresses are the same for the same id; Razorpay refuses a second link with the same `reference_id`, and the existing one is fetched instead. |

The concurrency limit (`MAX_CONCURRENT_CALLS`) is counted per server process.

## 3. The jobs

| Job | What happens |
|---|---|
| `start_call` | Checked again now, with the core's own checks (`noCallReason`, `callingWindowReason`) on a fresh snapshot: all calling paused, do not call, renewed, paused, payment link open, comparison group, with the team, call limit, calling hours. When the core refuses to build the call (`buildDialogueInput`: no language with an approved script), the call is closed with that sentence, once, and not tried again. If any says no, the call is not dialled and is closed with the reason (Activity: "The AI call to ... was not made: ..."). A call that was stopped before it was dialled is closed the same way. If all lines are busy, the job waits 20 seconds without using an attempt. On real calls the number comes from the phone vault; a policy with no number ends as a failed call with the reason "No phone number is stored for ...". The call input is built with `buildDialogueInput`. The job is marked done as soon as the voice runtime says dialling has started. |
| `send_message` | Everything the core checked when it recorded the message is checked again with the core's `sendBlock`, on a fresh snapshot: all calling paused, do not call, the comparison group, the channel's consent, and that the message's language is one Ria may use now (switched on and, while approval is required, approved). If any says no, it is not sent, the delivery record is `skipped` with the reason, and the Activity log says so. The wording is rendered from the language pack (`renderMessage`); when the effect carries a payment link id, the link's address comes from the payment provider. The number comes from the vault (the log provider needs none). The result is kept on a delivery record of its own (`messageDelivery`, one per message, statuses `sending`, `retrying`, `sent`, `delivered`, `read`, `failed`, `skipped`), because the core has no command to record delivery on the call's message record. |
| `create_payment_link` | Asks the payment provider for the link and keeps its address against the link id (`paymentLinkAddress`). |
| `schedule_call` | At its time, `calls.runPlanned` for the policy. The core plans again from stored data, so a stale job does nothing. |
| `notify` | A `handover` event, or a `changed` event, on the live updates. |
| `transfer_call` | Logged; the voice runtime transfers at the end of the call itself. |
| `apply_report` | A call report kept because it could not be applied when the call ended (see section 1). This job type is not in the shared `Effect` type yet; it travels through the same queue. |

### Retry rules (`src/server/scheduler/retry.ts`)

| Failure | What happens |
|---|---|
| A provider that is not configured (`NotConfiguredError`) | Given up at once. Activity entry names the missing setting. |
| A refusal the provider says is final (HTTP 4xx other than 429), or a command that refuses the request (bad request, not found, forbidden) | Given up at once. |
| Anything else (network, timeout, 429, 5xx, database) | Tried again after 30 seconds, 2 minutes, 10 minutes, 30 minutes and 2 hours; given up after the sixth attempt. |

A job that is given up stays in the job table as `failed` (with its last error, numbers masked) and writes an Activity entry a person can act on, for example: *The WhatsApp message "Payment link" to Priya Devi could not be sent: WhatsApp: the service is busy (status 503). It was tried 6 times over about 3 hours. Send it by hand if it is still needed.* A `start_call` that is given up also closes the call that was asked for.

## 4. The ticks

| Tick | When | What |
|---|---|---|
| Plan | Every minute, inside or outside calling hours | Nothing while all calling is paused (the status then has a `Calling` line). Otherwise, for every policy the planner (`planNext`) has something due for now, `calls.runPlanned`. Policies for which the planner can do nothing (renewed, do not call, paused, a call in progress) are skipped without asking it. Calls are started only for as many free lines as there are, soonest expiry first; up to 100 messages and hand-overs per pass. |
| Calls left open | With each plan tick | A call asked for whose job was cancelled (do not call, paid, no more calls planned) is closed at once with that reason; one that never reported within 20 minutes is closed with the reason (and, when it was dialled, a request to check with the customer before calling again). |
| Team records | With each plan tick, and at start | Every account without a team member record gets one through `team.add`, under the account's id: the first administrator, and anyone added on the Accounts screen (the platform's account routes do not do it). An account whose name is already a team member without an account (an owner first named in a renewal list) is left apart and logged once. |
| Script versions | At the first plan tick after start, then every 5 minutes | `script.checkVersions`; the languages line of the status is refreshed then. |
| Handovers | Every 5 seconds | `handover.expire` for each waiting handover past its time. |
| After each change | When a command has committed, and with each plan tick | A call of this process still ringing (not answered) whose customer is now on the do-not-call list, on the national registry, or paused, is hung up (`voice.stop`) with an Activity entry; an answered call finishes. A do-not-call request on one policy is applied, through `dnc.add` as the system, to every other policy the phone vault holds with the same number (lists loaded at different times), one Activity entry each; the import route does the same for the numbers it has just stored. |
| Retention | Once a day | Personal audio in the cache for policies closed (or past their end date) longer than `PERSONAL_AUDIO_RETENTION_DAYS`; recordings older than `RECORDING_RETENTION_DAYS`; finished and cancelled jobs older than a week (failed ones after 90 days); sessions that expired or were ended more than a week ago; dial and webhook markers older than 30 days; and the transcript text of calls older than `TRANSCRIPT_RETENTION_DAYS` (the system command `ops.trimTranscripts`: the transcript is replaced by one note, the outcome, summary and checks stay). |

Two small system commands exist for the scheduler and are not offered over HTTP: `ops.closeStart` (close a call asked for and never made, with the reason) and `ops.trimTranscripts`. They run through a runner of their own on the same database and Activity log.

## 5. Providers

Every provider takes an injectable `fetch`, has a 15-second limit per request, and never puts a phone number in an error or a log line.

### Messaging

| Setting | Provider | What it does |
|---|---|---|
| `WHATSAPP_PROVIDER=log`, `SMS_PROVIDER=log` (default, and always in demo mode) | `log` | Writes the message, with the number masked, to the server log, and returns an id. Nothing is sent: WhatsApp and SMS are "not connected". |
| `WHATSAPP_PROVIDER=meta` | Meta WhatsApp Cloud API | `POST https://graph.facebook.com/v23.0/<META_PHONE_NUMBER_ID>/messages` with `Authorization: Bearer <META_TOKEN>`: a template message (`type: template`), the template's registered name, the language code, and the variables as positional body parameters in the order they appear in that language's wording. The reply's `messages[0].id` is kept as the provider id. |
| `SMS_PROVIDER=http` | A generic HTTPS SMS gateway | `POST <SMS_HTTP_URL>`, JSON. See below. |

**WhatsApp templates.** The broker must register every template in `docs/whatsapp-templates.md` with Meta, in each language used, with the wording exactly as listed. That file is made from the language packs by `npx tsx src/server/providers/messaging/write-templates-doc.ts`; a test fails when it is out of date. Template names: `renewal_payment_link`, `renewal_missed_call`, `renewal_callback_confirmation`, `renewal_confirmation`, `renewal_quote_details`. Meta's list of template languages has no Odia and no Assamese, so messages in those languages cannot go by WhatsApp; the job fails at once saying so. Some wordings end with a variable (the broker's name); Meta may refuse such a template. That is not confirmed here; if it happens, the language pack's wording must change (Script owner) and the file be made again.

**SMS gateway.** Indian gateways need the same facts under different names, so the field names are settings in a file `DATA_DIR/sms-gateway.json` (optional; defaults shown):

```json
{
  "fields": { "to": "to", "text": "text", "sender": "sender", "entityId": "dlt_entity_id", "templateId": "dlt_template_id", "unicode": "unicode" },
  "numberFormat": "digits",
  "authHeader": "authorization",
  "authScheme": "Bearer",
  "idPath": "message_id",
  "templates": { "payment:en": "1107160000000000001", "payment:ta": "1107160000000000002", "missed": "1107160000000000003" }
}
```

The request sent is `{ "<to>": "919876543210", "<text>": "<the message>", "<sender>": "<SMS_SENDER_ID>", "<entityId>": "<SMS_DLT_ENTITY_ID>", "<templateId>": "<DLT template id>" }` (plus `"<unicode>": "1"` for text in an Indian script when that field is named), with the header `<authHeader>: <authScheme> <SMS_HTTP_API_KEY>`. `numberFormat` is `digits` (919876543210), `e164` (+919876543210) or `national` (9876543210). The DLT template id is looked up as `"<template>:<language>"`, then `"<template>"`. A missing entity id or template id is a clear "not configured" failure naming it. The gateway's message id is read from the reply at `idPath` (a dotted path such as `data.0.id`). Inbound SMS is not connected.

### Payment links

| Setting | Provider | What it does |
|---|---|---|
| `PAYMENT_PROVIDER=manual` | Manual | The address is `PAYMENT_LINK_BASE` followed by a 22-character token: an HMAC-SHA-256 of the link id under a key derived from `DATA_KEY`. The core's link ids run in sequence (`PL-000001` ...), and the token does not show them, so nobody can guess another customer's address. The page at that address is the broker's or the insurer's; the payment is then recorded by staff (Lead card) or confirmed by the confirmations file (section 7). Without `PAYMENT_LINK_BASE`, payment link messages fail at once with "not configured". |
| `PAYMENT_PROVIDER=razorpay` | Razorpay Payment Links | `POST https://api.razorpay.com/v1/payment_links` (Basic auth with the key id and secret), amount in paise, `currency: INR`, `accept_partial: false`, `reference_id` = the core's link id, the customer's name only (no number), and `notify: { sms: false, email: false }` so the customer hears about the link only from Ria's message. The reply's `short_url` is the address. A second request for the same link id (after a crash) is refused by Razorpay; the existing link is then fetched by `reference_id`. |

Leave the payment link address in Rules empty: when it is set, the core writes `<address><link id>` into its own records. The address customers receive is always the provider's.

**Who receives the premium.** For insurance the premium is normally paid to the insurer, not to the broker. Which page the customer pays on (the insurer's own payment page or link, or a gateway account the broker holds) is the broker's decision with their insurer and their compliance lead, and must follow what the insurer and IRDAI allow. Nothing here decides it.

## 6. Webhooks and routes

| Route | Who | What |
|---|---|---|
| `GET /hooks/whatsapp` | Meta | Verification: `hub.mode=subscribe` and `hub.verify_token` equal to `META_VERIFY_TOKEN`; the reply is `hub.challenge`. Otherwise 403. |
| `POST /hooks/whatsapp` | Meta | `X-Hub-Signature-256: sha256=<hex>` must be the HMAC-SHA-256 of the raw body under `META_APP_SECRET`, else 401. Inbound messages (text, button and list replies) become `replies.record` (system) for each policy whose stored number it is; a reply the core reads as stop (STOP, "do not call" and the like, in the languages the core knows) puts the customer on the do-not-call list, and their pending calls and messages are then cancelled. Delivery statuses update the delivery record; a failed delivery writes an Activity entry. A number not on the list is counted and ignored, never logged. A message is applied once however often Meta sends it. 500 when it could not be applied, so Meta sends it again. |
| `POST /hooks/razorpay` | Razorpay | `X-Razorpay-Signature` must be the hex HMAC-SHA-256 of the raw body under `RAZORPAY_WEBHOOK_SECRET`, else 401. `payment_link.paid` becomes `payments.confirm` (source gateway) for the link whose `reference_id` is the core's link id, with the payment id as the reference. Other events are acknowledged. Each `x-razorpay-event-id` is applied once. |
| `POST /api/payments/confirmations` | Administrator | The confirmations file, section 7. |
| `POST /api/live/stop` | Signed in | `{ "callId": "..." }`: runs `calls.stop` as the person, then asks the voice runtime to end the call. |
| `GET /api/live/<callId>` | Signed in, simulated calls only | The call a person plays: `{ ok, view }` with what Ria just said (`say`), the replies to choose from (`expect: [{ id, label, takes? }]`), `ended`, `outcome` and the transcript. |
| `POST /api/live/reply` | Signed in, simulated calls only | `{ "callId": "...", "reply": "<id from expect>" }`, or `{ "callId", "action": "silence" \| "unclear" \| "hangup" \| "voicemail" }`, or `{ "callId", "lang": "ta" }`. Values a reply carries: `slotIndex`, `quoteIndex`, `time`, `text`. Answers with the new view. A played call nobody answers for ten minutes is hung up. |

A person may play or see only calls of customers they may see (a POSP: their own). Errors are `{ ok: false, error: { code, message } }` as elsewhere in the API; every reply of these routes is masked for phone numbers.

## 7. The confirmations file

`POST /api/payments/confirmations`, administrator, body the CSV itself (`Content-Type: text/csv`) or `{ "csv": "..." }`, up to 5,000 rows (and the platform's 1 MB body limit).

| Column | Required | What |
|---|---|---|
| `policy_no` | yes | The policy number as on the renewal list. |
| `amount` | yes | The amount paid in whole rupees: `16600`, `16,600`, `Rs. 16,600.00`. Paise other than `.00` are refused. |
| `reference` | yes | Receipt, UTR or transaction number, at least 4 letters or digits. |
| `paid_on` | no | `2026-11-21`, `21/11/2026` or `21-11-2026`; recorded as noon India time that day. |

Headings may be in any order and case (`Policy No`, `UTR`, `Payment date` are also read). Each valid row becomes `payments.confirm` (source insurer) against the policy's current payment link. A row is returned in the reject file when the policy is not on the list, no payment link was sent, the amount is not the link's amount, the link was replaced or withdrawn, or the core sent the payment to the owner to check. Reply: `{ ok, result: { rows, confirmed, already, rejected, rejectsCsv } }`; `rejectsCsv` has the four columns and `reason`. A payment already confirmed counts as `already`; a payment recorded by staff is confirmed by the file. The load is written to the Activity log.

## 8. Demo mode

With `DEMO=true` and no policies yet, `seedDemo` loads the twelve sample policies (made-up names, vehicles, numbers), the default rules, accounts for the sample team (Deepa Rani and Kowsalya Ravi on the renewal desk, Vasanth Raj and Arun Kumar Pandian as POSPs, all `@demo.invalid`) with one password printed once in the start-up log and no forced change, and team member records for them and the first administrator. The platform creates the administrator (`admin@demo.invalid`) and prints its password; it must be changed at first sign-in. Calls are simulated and play out in real time for the Live call screen; messages are only written to the log. The sample policies have no full phone numbers; none is needed. Demo mode leaves out the demo page's seeded call history, its fake clock and its 132-policy illustrative book.

## 9. Status lines

`status()` gives one line per part for `/readyz` and the start-up log: voice and carrier (and, with native voice, the carrier, public address, caller id with a warning when it is not a 1600-series number, speech to text, voice, language model, recording, calls at once, transfer number), speech provider key, understanding model, WhatsApp, SMS (with the DLT ids), payment links, languages (enabled, which are draft translations and which are not approved), and the scheduler (running, last pass in India time, jobs waiting, the last error).

## 10. What the broker must register or provide

| What | Where it goes |
|---|---|
| A carrier account with a two-way audio stream (Exotel, Plivo, Vobiz, Twilio or compatible) | `CARRIER`, `CARRIER_ACCOUNT_*`; see docs/TELEPHONY.md |
| The broker's own 1600-series number routed to that carrier (TRAI direction of 16 December 2025 for IRDAI-regulated entities) | `CALLER_ID` |
| The team's number for transfers | `CARRIER_ACCOUNT_TRANSFER_TO` |
| WhatsApp Business account, a phone number on the Cloud API, a permanent access token, the app secret, and the templates in `docs/whatsapp-templates.md` approved by Meta; the webhook `PUBLIC_URL/hooks/whatsapp` subscribed to `messages` | `META_*` |
| DLT registration: principal entity id, a header (sender id), a content template per message and language (the `{#var#}` forms in `docs/whatsapp-templates.md`), the payment page address whitelisted for SMS; an SMS gateway account | `SMS_*`, `DATA_DIR/sms-gateway.json` |
| The payment page (insurer's or broker's) or a Razorpay account with the webhook `PUBLIC_URL/hooks/razorpay` for `payment_link.paid` | `PAYMENT_*`, `RAZORPAY_*` |
| Sarvam API key with credit | `SARVAM_API_KEY` |
| Script approval of each language on the Script screen before real calls | the Script screen |

## 11. What is not connected or not done

- Inbound SMS replies: no gateway webhook is connected. Only WhatsApp replies arrive.
- Delivery statuses from the SMS gateway: not read (gateways report them in their own ways).
- Missed calls back to the calling number: not connected (1600-series numbers are outbound only; a separate number would be needed).
- The concurrency limit and the handover check are per server process; several processes each use their own limit.
- The delivery records are not yet shown on the screens (the screens' state is the Web owner's).
- Recordings removed by retention leave the call record's `recordingRef` pointing at the removed file.
- Not run against live accounts: Meta, the SMS gateway and Razorpay are built from their documentation and tested against fakes. The Razorpay fetch by `reference_id` after a crash, and Meta's rule on variables at the end of a template, are not confirmed.

## 12. Sources (read 22 November 2026)

- Meta, WhatsApp Cloud API messages reference: https://developers.facebook.com/docs/whatsapp/cloud-api/reference/messages
- Meta, template fundamentals (parameter formats, positional parameters): https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/overview
- Meta, template components (body up to 1,024 characters; sample values needed): https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/components
- Meta, supported template languages (no Odia, no Assamese): https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/supported-languages.md
- Meta, webhook endpoint (verification, `X-Hub-Signature-256`, retries for 7 days): https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint
- Meta, text message and status webhooks: https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/text and https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/status
- Razorpay, create a standard Payment Link: https://razorpay.com/docs/api/payments/payment-links/create-standard/
- Razorpay, validate webhooks (`X-Razorpay-Signature`, `x-razorpay-event-id`): https://razorpay.com/docs/webhooks/validate-test.md
- Razorpay, Payment Link webhook payloads (`payment_link.paid`): https://razorpay.com/docs/webhooks/payment-links.md
- TRAI, advice to senders (principal entity, headers, content templates on DLT): https://trai.gov.in/advice-to-senders
- TRAI, direction of 20 August 2024 (URLs in messages must be whitelisted; one content template per header): https://trai.gov.in/sites/default/files/Direction_20082024.pdf
