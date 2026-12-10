# HTTP API

The web app and the server talk through the routes below. All bodies are JSON unless a
route says otherwise. All times are India time with the `+05:30` offset.

## Rules for every request

| Rule | What it means |
|---|---|
| Signed in | Routes marked *signed in* need the session cookie set by `POST /api/login` (`hd_session`, or `__Host-hd_session` when the server's public address is https). It is `HttpOnly` and `SameSite=Lax`. |
| Changes come from this application | Every `POST` except provider webhooks and `/voice/*` must carry `X-Requested-With: fetch`, and, when the browser sends `Origin` or `Sec-Fetch-Site`, come from the server's own address. Otherwise: `403 cross_origin`. |
| New password first | A person whose password was set by someone else (a new account or a reset) gets `403 password_change_required` from everything except `GET /api/me`, `POST /api/password` and `POST /api/logout` until they choose their own. |
| Sizes | Request bodies up to 1 MB; the customer list import up to 5 MB. |
| Compression | JSON, CSV, HTML, JavaScript and CSS replies over 1 KB are sent with brotli (or gzip) when the request accepts it (`Accept-Encoding`), with `Vary: Accept-Encoding`. The built web app is compressed at build time (`*.br`, `*.gz`); `app.js?v=<hash>` and `app.css?v=<hash>` are cached for a year (`immutable`), `index.html` is checked every time (ETag). Live updates are never compressed. |
| No phone numbers | No reply carries a customer's full phone number. Fields named `secrets` are removed from every reply, and any text that looks like an Indian mobile number is masked (`98XXX XX210`) before it is sent (and the server logs that it happened). |
| Request id | Every reply has `X-Request-Id`. A request may send its own (8 to 64 letters, digits, `.`, `_`, `-`). |
| No caching | Replies under `/api/` carry `Cache-Control: no-store`. |

### Replies and errors

Success: `{ "ok": true, ... }`. Failure: `{ "ok": false, "error": { "code": "...", "message": "..." } }`.
The message is written for the person using the screen.

| Status | `code` | When |
|---|---|---|
| 400 | `bad_request` | The body does not match what the action needs; the message names the field. |
| 401 | `signed_out` | No valid session (never signed in, signed out, idle for 4 hours, past 12 hours, account switched off). Also from `POST /api/password` when the current password was wrong 5 times in a row on that session: the session is ended. |
| 401 | `wrong_password` | Sign-in with a wrong email or password (the same answer for both). |
| 403 | `forbidden` | The person's role may not do this. |
| 403 | `cross_origin` | The change did not come from this application's pages, or lacks `X-Requested-With: fetch`. |
| 403 | `password_change_required` | See above. |
| 403 | `disabled` | Sign-in to an account that is switched off (only after a correct password). |
| 404 | `not_found` | No such action, download, import or address. |
| 409 | `conflict`, `blocked` | The action cannot be done in the current state (the message says why and what to do). |
| 413 | `too_large` | The body is over the limit. |
| 429 | `rate_limited`, `locked` | Too many sign-in attempts, or too many live-update streams open for one person; `Retry-After` gives the seconds to wait. |
| 500 | `internal` | A fault of the system. The message contains only the request id; details are in the server log. |
| 503 | `not_configured` | A provider the action needs has no account or key; the message names it. |
| 503 | `restarting` | The server is shutting down. |
| 503 | `busy` | Sign-in while the server is already checking as many passwords as it allows (`Retry-After: 5`), or a live-update stream when 500 are open in all (`Retry-After: 60`). Try again after the wait. |

Sign-in limits: 30 attempts per address and 10 per account in 15 minutes. After 5 wrong
passwords in a row the account is locked for 1 minute, then 2, 4, 8 ... up to 60 minutes
for each further wrong password. A correct sign-in clears the count.

## Sign-in

### `POST /api/login`
Anyone. Body `{ "email": string, "password": string }`. Sets the session cookie.
Reply `{ ok, user }` where `user` is `{ id, name, email, role, mustChangePassword, sessionExpiresAt }`.
Written to the Activity log: sign-ins, failed sign-ins (never the typed password, nor the
typed address when no account has it) and refusals of locked or switched-off accounts.
Password checks are limited to a few at a time; past that the reply is `503 busy` with
`Retry-After: 5`, without checking the password (nothing is counted against the account).

```
POST /api/login
X-Requested-With: fetch
{"email":"asha@broker.in","password":"correct horse battery"}

200 Set-Cookie: hd_session=Jx4...; Max-Age=43200; Path=/; HttpOnly; SameSite=Lax
{"ok":true,"user":{"id":"8bf9...","name":"Asha Rao","email":"asha@broker.in","role":"admin","mustChangePassword":false,"sessionExpiresAt":"2026-11-22T22:10:00.000+05:30"}}
```

### `POST /api/logout`
Anyone. Ends the session and clears the cookie. Reply `{ ok: true }`.

### `GET /api/me`
Signed in. Reply `{ ok, user }` as above.

### Signing in with Halley Desk (off by default)
`GET /auth/hd/login`, `GET /auth/hd/callback`, `POST /auth/hd/backchannel-logout` and
`GET /auth/hd/logout` exist only with `HD_SSO=on`; otherwise they answer `404`. While it is
on, replies under `/api/` carry the header `x-hd-sign-in: on` (or `only`), the `user` of a
session that came through Halley Desk has `"sso": true`, and with `HD_SSO_ONLY=on`
`POST /api/login` answers `403` with the code `shared_sign_in_only`. Everything else is in
`docs/halley-desk-sign-in.md`.

### `POST /api/password`
Signed in. Body `{ "current": string, "next": string }`. The new password needs at least 10
characters, may not be one character repeated or the email address. Other sessions of the
person are signed out. Reply `{ ok, user }`. A wrong current password is `400 bad_request`;
the fifth wrong one in a row on the same session ends that session: `401 signed_out`, and
the person signs in again. Each wrong attempt is written to the Activity log.

```
POST /api/password
{"current":"tc9BZi6gbb5dWPgwa8US","next":"my own long password"}
200 {"ok":true,"user":{...,"mustChangePassword":false}}
```

## The screens

### `GET /api/state`
Signed in. Everything the screens need for this person, built by
`buildClientState(store, rules, actor, now, { demo, status })` on a consistent read-only
snapshot. Reply `{ ok, state, sync }`: `sync` is `{ version, epoch }`, the number of the last change
included (read before the snapshot) and the server process it belongs to.

```
GET /api/state
200 {"ok":true,"state":{ ... },"sync":{"version":41,"epoch":"3f9c2a1b"}}
```

### `GET /api/state/delta?since=<version>&epoch=<epoch>&audit=<newest Activity id held>`
Signed in. What changed since the version the page holds, for this person (`clientDelta` in
`src/server/state`). Reply `{ ok, delta, sync }`. `delta` is either `{ full: true, why }` (fetch
`/api/state` instead: the server restarted, the page is more than 2,000 changes behind, more than 400
policies changed, or the change was to the whole list: the rules, the compliance connections, a script
approval) or:

| Field | What |
|---|---|
| `groups` | One per touched policy the person may see now or could see before the change: `{ policyNo, policy, leads, calls, handovers, inbound, complaints, consentLog }`. The page replaces everything it holds for that policy with these. `policy: null` means it is no longer theirs (or was erased). A policy the person never could see is not named at all. |
| `audit` | Activity entries newer than `audit`, filtered as in the state. |
| `now`, `today`, `user`, `team`, `handoverRule`, `tasks`, `dashboard`, `score`, `compliance`, `imports`, `live`, `rulesInfo` (`callingNow`, `hoursReason`), `status` | The whole-list figures, recomputed. A page whose `today` differs fetches the whole state. |

```
GET /api/state/delta?since=41&epoch=3f9c2a1b&audit=1207
200 {"ok":true,"delta":{"full":false,"groups":[{"policyNo":"HD-MOT-2026-00102","policy":{...},"leads":[...],...}],"audit":[...],"dashboard":{...},...},"sync":{"version":42,"epoch":"3f9c2a1b"}}
```

### `POST /api/cmd/<name>`
Signed in. Runs one command; the body is the command's arguments (validated by its
schema; an empty body counts as `{}`). The person's role must be in the command's allow
list. The change, its Activity entries and the calls or messages it asks for are stored in
one transaction. Reply `{ ok: true, result }`; refusals as in the table above.
`import.load` is not available here: use `POST /api/import`, which stores the phone numbers. After the
change is stored, a `changed` event goes to the live updates.

Words a person types into the free-text fields of a command (`text`, `note`, `detail`,
`reason`, `title`, `callingPausedReason`) are stored with any full mobile number masked; the
core masks the same fields again where it stores them, so commands run by the scheduler or
by tools are held to the same rule.

```
POST /api/cmd/leads.addNote
X-Requested-With: fetch
{"policyNo":"HD-MOT-2026-00102","text":"Customer asked for a call after 6 PM"}
200 {"ok":true,"result":{"id":"N17"}}

POST /api/cmd/leads.addNote
{"policyNo":"HD-MOT-2026-00102"}
400 {"ok":false,"error":{"code":"bad_request","message":"Please check the request. text: is missing."}}
```

#### `POST /api/cmd/records.erase`
Administrator. Body `{ "policyNo": string, "confirm": true }`. A customer asked to be
forgotten. `records.forget` with `{ policyNo }` shows first what would be erased, deleted and
kept, and changes nothing. `records.erase` does the whole job:

1. The core command erases the personal details in the records (name, vehicle,
   registration, transcripts, message texts, notes, replies) and keeps the policy number on
   the do-not-call list, so the customer is never contacted again. This is one transaction.
2. After it has committed, the server deletes what lives outside the records: the full
   phone number in the encrypted store, the cached spoken lines with this customer's
   details (`DATA_DIR/audio`, scope `policy:<number>`), and the recordings of this
   policy's calls (`DATA_DIR/recordings/<call id>.wav`).
3. One Activity entry says what was deleted, without the customer's name.

Reply `{ ok, result: { plan, outside, server } }`. `server` is
`{ complete, deleted: { phone, audioClips, recordings }, failed: [{ what, error }], message }`.
When `complete` is false the records are erased but something outside them was not
deleted; `message` names it. Run the same request again: it deletes what is left (a
recording is found by the call id even after the call record stopped naming it).

```
POST /api/cmd/records.erase
{"policyNo":"HD-MOT-2026-00102","confirm":true}
200 {"ok":true,"result":{"plan":{...},"outside":[...],"server":{"complete":true,"deleted":{"phone":true,"audioClips":3,"recordings":1},"failed":[],"message":"Deleted outside the records after erasing the customer on policy HD-MOT-2026-00102: the full phone number in the encrypted store, 3 cached spoken lines with the customer's details, 1 call recording."}}}
```

### `GET /api/commands`
Signed in. The commands this person's role may run: `{ ok, commands: [{ name, summary, allow }] }`.

## Customer list and downloads

### `POST /api/import`
Administrator. The customer list as CSV, up to 5 MB, either as JSON
`{ "csv": string, "fileName": string }` or as the raw body with `Content-Type: text/csv`
and `?fileName=` in the address. Runs the command `import.load` with `{ csv, fileName }`.
The full numbers it returns under `secrets: [{ policyNo, phoneE164 }]` are stored in the
encrypted phone store in the same transaction; if they cannot be stored, nothing of the
import is kept. The summary and the file of rejected rows (`rejectCsv` in the command's
result, with any phone number in it masked) are kept as an import batch.
Reply `{ ok, result }`: the command's result without `secrets` and `rejectCsv`, plus
`batchId` and, when rows were rejected, `rejectsUrl`.

After the import has committed, every stored number is looked up in the phone store: a
policy whose number is already held by a policy on the do-not-call list at the customer's
request (from an earlier list) is put on the do-not-call list too, by the system, with an
Activity entry naming the other policy. Those policies are listed in `sameNumberDnc`.

```
POST /api/import
{"csv":"policy_no,name,phone\nHD-1,Ravi,9876543210\n,Nobody,9988776655","fileName":"november.csv"}
200 {"ok":true,"result":{"imported":1,"rejected":1,"batchId":"imp-00001","rejectsUrl":"/api/import/imp-00001/rejects"}}
```

### Downloads: the header and who may download what

Every download (`/api/import/<batchId>/rejects` and `/api/export/<name>`) must carry
`X-Requested-With: fetch` and, when the browser sends `Sec-Fetch-Site`, come from this
application's own pages (`same-origin`). Otherwise `403 cross_origin`, before anything is
read. A plain link or a link on another site therefore cannot start a download; the
screens fetch the file and save it.

| Download | Administrator | Renewal desk | POSP |
|---|---|---|---|
| `/api/import/<batchId>/rejects` | Yes | No | No |
| `/api/export/consent` (consent register) | Yes | Yes | Yes, their own customers only |
| `/api/export/outcomes`, `leads`, `renewals`, `calls`, `activity`, `estimates` | Yes | Yes | No (`403 forbidden`) |

### `GET /api/import/<batchId>/rejects`
Administrator. The rejected rows of an import as a CSV attachment
(`rejected-rows-<batchId>.csv`). Written to the Activity log. `404` when the import had no
rejected rows.

### `GET /api/export/<name>`
Signed in, with the role the table above gives; what the file contains for this person is decided by the export itself.
Runs `exportsByName[name](store, rules, actor, now, query)` with the address's query
parameters and sends the file as an attachment. The download is written to the Activity
log before the file is sent. Unknown names: `404`.

```
GET /api/export/leads?month=2026-11
X-Requested-With: fetch
200 Content-Type: text/csv; charset=utf-8
    Content-Disposition: attachment; filename="leads-2026-11.csv"
```

## Live updates

### `GET /api/events`
Signed in. Server-sent events (`text/event-stream`). Each event's `data` is one JSON
object; its `type` is also the event name.

| Event | Data | Who receives it |
|---|---|---|
| `ready` | `{ type, at }` | Sent once when the stream opens. |
| `changed` | `{ type, version, policyNo? }` | Everyone. `version` numbers the change; a page holding an older version asks `/api/state/delta`. `policyNo` is left out for a person who may not see that policy; what was written is never in the event. |
| `call` | `{ type, callId, policyNo, event, data }` | People who may see the policy: the composition's `mayAct(person, policy owner)`. |
| `handover` | `{ type, policyNo, target, text }` | People who may see the policy, and the person named as `target`. |
| `signed_out` | `{ type }` | Sent when the session ends; the stream then closes. |

A comment line `: heartbeat` is sent every 25 seconds; each heartbeat also checks the
session. The stream asks the browser to reconnect after 5 seconds (`retry: 5000`).

Limits, counted per server process: 8 open streams per person (one more is `429
rate_limited` with `Retry-After: 30`: close some tabs) and 500 in all (`503 busy` with
`Retry-After: 60`).

```
GET /api/events

retry: 5000

event: ready
data: {"type":"ready","at":"2026-11-22T04:40:00.000Z"}

event: call
data: {"type":"call","callId":"C42","policyNo":"HD-MOT-2026-00102","event":"line","data":{"who":"agent","text":"..."}}

: heartbeat
```

## Accounts (administrators)

Accounts are returned as `{ id, email, name, role, disabled, mustChangePassword, lockedUntil?, lastLoginAt?, createdAt }`.
Password hashes are never returned. Names must be unique, because records name their owner
by name. At least one active administrator must remain. Every change is written to the
Activity log.

| Route | Body | Reply |
|---|---|---|
| `GET /api/users` | | `{ ok, users }` |
| `POST /api/users` | `{ email, name, role, password? }` | `201 { ok, user, password? }`: without `password`, one is generated and shown in this reply only |
| `POST /api/users/link` | `{ memberId, email, role?, title?, password? }` | `201 { ok, user, password? }`: a person on the team without an account (a renewal owner first named in a list) gets one under their name; their team entry moves to it (`team.linkAccount`) with one Activity entry, and their customers stay with them. An account already made with that email for the same name, not yet on the team, is linked instead (`200 { ok, user, linked: true }`) |
| `POST /api/users/<id>` | `{ name?, role? }` | `{ ok, user }` |
| `POST /api/users/<id>/disable` | | `{ ok, user }`; their sessions end |
| `POST /api/users/<id>/enable` | | `{ ok, user }` |
| `POST /api/users/<id>/password` | `{ password? }` | `{ ok, user, password? }`; sessions end; a new password must be chosen at the next sign-in |

`role` is `admin`, `desk` or `posp`.

```
POST /api/users
{"email":"priya@broker.in","name":"Priya","role":"posp"}
201 {"ok":true,"user":{"id":"3f0c...","email":"priya@broker.in","name":"Priya","role":"posp","disabled":false,"mustChangePassword":true,"createdAt":"2026-11-22T10:05:00.000+05:30"},"password":"tc9BZi6gbb5dWPgwa8US"}
```

## Provider routes, live calls and payment confirmations

Routes contributed by the calling and messaging part of the server are mounted as they
declare them. Routes declared `public` (provider webhooks) need no session and are not
held to the same-origin rule; they check the provider's signature themselves and receive
the raw body. Others need a session and follow every rule above. A contributed route may
not set cookies or replace the security headers. Details of each: docs/OPERATIONS.md
section 6 and section 7.

| Route | Who | What |
|---|---|---|
| `GET /hooks/whatsapp` | Meta (public) | Webhook verification: `hub.mode=subscribe` and `hub.verify_token` equal to `META_VERIFY_TOKEN`; the reply is `hub.challenge`, otherwise `403`. Only when `WHATSAPP_PROVIDER=meta`; otherwise `404`. |
| `POST /hooks/whatsapp` | Meta (public) | `X-Hub-Signature-256` over the raw body under `META_APP_SECRET`, else `401`. Customer replies become `replies.record` for every policy stored with that number (STOP puts them on the do-not-call list); delivery statuses update the delivery record. Each message is applied once. `500` when it could not be applied, so Meta sends it again. |
| `POST /hooks/razorpay` | Razorpay (public) | `X-Razorpay-Signature` over the raw body under `RAZORPAY_WEBHOOK_SECRET`, else `401`. `payment_link.paid` confirms the payment; each event id is applied once. Only when `PAYMENT_PROVIDER=razorpay`. |
| `POST /api/payments/confirmations` | Administrator | The insurer's confirmations file: CSV body (`Content-Type: text/csv`) or `{ "csv": "..." }`, up to 5,000 rows. Reply `{ ok, result: { rows, confirmed, already, rejected, rejectsCsv } }`. |
| `POST /api/live/mute` | Signed in, customers they may see | `{ "callId": "...", "muted": true }`: mutes or unmutes what the customer says on a call that has live audio; nothing said while muted is heard, transcribed or recorded. A simulated call has no live audio: `409 no_live_audio`. The Live call screen shows the change from the call's `state` event `{ state: 'mute', muted }`. |
| `POST /api/live/stop` | Signed in, customers they may see | `{ "callId": "..." }`: `calls.stop` as the person, then the voice runtime ends the call. The call is recorded as `stopped_by_team` ("Stopped by your team", policy status "Call stopped"), with the person's name in its summary and its own Activity entry; it is never counted as the customer hanging up. An outcome the call reached before the stop stands. |
| `GET /api/live/<callId>` | Signed in, customers they may see; simulated calls only | The call a person plays: `{ ok, view }` with Ria's last lines (`say`), the answers to choose from (`expect`), `ended`, `outcome` and the transcript. |
| `POST /api/live/reply` | Signed in, customers they may see; simulated calls only | `{ callId, reply }` with an id from `expect` (and `slotIndex`, `quoteIndex`, `time` or `text` when it carries one; `time` is `18:30`, a full time, or the customer's own words such as `tomorrow after six`, read by the same understanding layer as a real call), or `{ callId, action: "silence" \| "unclear" \| "hangup" \| "voicemail" }` (with `text` for what the customer said, typed instead of spoken), or `{ callId, lang }`. Answers with the new view. |
| `GET /api/calls/<callId>/recording` | Signed in, customers they may see | The mixed WAV the server kept for the call (`audio/wav`, downloaded as `call-<callId>.wav`), for replay and download on the Live call screen. `404` when the call has no recording (recording off, or the file aged out); every download is written to the Activity log. |
| `/voice/<carrier>/...` | The carrier (public) | Every method, and WebSocket upgrades for the call audio, passed to the voice runtime when `VOICE_MODE=native`; otherwise `404`. Status callbacks are checked by the carrier's signature, or, for Exotel (which does not sign), by a secret in the address. See docs/TELEPHONY.md. |

## Health

| Route | Who | Reply |
|---|---|---|
| `GET /healthz` | Anyone | `200 {"ok":true}` while the process runs. |
| `GET /readyz` | Anyone | `200` when the database is reachable and its schema is up to date, else `503`. `parts` lists each part with `ok`. Only a signed-in administrator who has chosen their own password also gets each part's plain `detail` (providers, hosts, missing settings, the scheduler's last error, a pause of all calling); everyone else, a health checker included, gets `{ part, ok }` only. The details are also in the start-up log. |

```
GET /readyz                      (no session)
200 {"ok":true,"parts":[{"part":"Database","ok":true},{"part":"Database schema","ok":true},{"part":"Voice and carrier","ok":true},{"part":"Script approval","ok":true}]}

GET /readyz                      (administrator's session cookie)
200 {"ok":true,"parts":[{"part":"Database","ok":true,"detail":"PostgreSQL reachable"},{"part":"Database schema","ok":true,"detail":"up to date"},{"part":"Script approval","ok":true,"detail":"Required. Ria dials nobody and sends no message in a language until an administrator approves its script on the Script and consent screen."},...]}
```

Status parts the calling part adds include `Calling` (present, with `ok: false`, only while
all calling is paused) and `Script approval` (whether a script must be approved before a
language is used).

## The web app

When `src/web/dist/index.html` exists, the files in `src/web/dist` are served at `/`
(`index.html` for `/`). Every reply carries a Content-Security-Policy that allows scripts,
styles, fonts and connections only from this server (`script-src 'self'`, no inline
script, no `<style>` elements; inline `style` attributes are allowed), and refuses framing.
