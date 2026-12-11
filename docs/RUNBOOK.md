# Runbook: running Halley Desk Renewal Voice

For the person who looks after the server. Commands assume Docker and the Compose plugin on a Linux machine, and that you are in the `deploy` directory of the repository. Where a step needs something only the broker can give (a carrier account, keys), the step says so.

What was and was not tried: the Docker image and `docker-compose.yml` were written against the real project files and the compose file was parsed with `docker compose config`, but the image has not been built and nothing here has been run under Docker. The server itself, the build, the admin tool and the backup script's file handling were run without Docker. Treat the first deployment as the first real test, and do it before the broker's first call is due, not on the day.

## 1. First deployment

### 1.1 What you need

| Item | Notes |
|---|---|
| A Linux server | 2 CPUs and 4 GB memory are enough for the pilot's two live calls. Ports 80 and 443 open to the internet (carriers must reach it), nothing else. Where the server sits (which country, which provider) is the broker's decision; take it with their compliance lead (see `docs/SECURITY.md`, section 9). |
| A host name | For example `renewals.example.in`, with a DNS record pointing at the server. |
| Docker with the Compose plugin | `docker compose version` must work. |
| This repository | Copied to the server. |
| A safe place for secrets | A password manager or secrets store that is not this server. |

### 1.2 Environment file

```
cd deploy
cp ../.env.example .env
cat compose.env.example >> .env
chmod 600 .env
```

Edit `deploy/.env`. Every line in it is a setting; the ones you must fill in or check:

| Setting | In plain words | What to put |
|---|---|---|
| `APP_ENV` | Whether this is a real server. Compose forces `production`, so this line is only a reminder. | `production` |
| `PUBLIC_URL` | The address people and carriers use to reach the server. Carriers sign what they send to this exact address. | `https://renewals.example.in` (no path, no trailing slash, must be https) |
| `SITE_ADDRESS` | The same host name without `https://`, for the Caddy service. | `renewals.example.in` |
| `POSTGRES_PASSWORD` | Password of the database user. Letters and digits only. | `openssl rand -hex 24` |
| `DATA_KEY` | The key that locks every customer's phone number. Section 1.3. | 32 random bytes in base64 |
| `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_NAME` | The first administrator, made when the server starts and no administrator exists. | The person's own email and name |
| `BOOTSTRAP_ADMIN_PASSWORD` | Leave empty: a password is generated and shown once in the start-up log. A new one must be chosen at first sign-in either way. | (empty) |
| `TRUST_PROXY` | How many proxies are in front. Compose sets 1 when this is empty. If you use no proxy at all, set `false`. | (empty) |
| `VOICE_MODE` | `simulated` dials nobody and plays calls in the browser. `native` makes real calls. Keep `simulated` until `docs/GO-LIVE.md` says otherwise. | `simulated` at first |
| `CARRIER`, `CALLER_ID`, `CARRIER_ACCOUNT_*` | Which phone carrier, the number customers see (the broker's 1600-series number, written like `+911600123456`), and the carrier's account values. Needed when `VOICE_MODE=native`. The names after `CARRIER_ACCOUNT_` depend on the carrier: `docs/TELEPHONY.md`, section 3. | From the broker's carrier account |
| `SARVAM_API_KEY` | Key for speech and voice. Needed when `VOICE_MODE=native`. Never put it in a repository or a chat message. | From the Sarvam account |
| `MAX_CONCURRENT_CALLS` | How many calls may be live together. | `3` for the pilot |
| `RECORD_CALLS` | `true` saves call audio on this server. Ria already says the call may be recorded. | `false` unless the broker has decided otherwise |
| `WHATSAPP_PROVIDER`, `META_*` | `log` writes messages to the log only and sends nothing. `meta` sends through WhatsApp Business. | `log` until templates are approved |
| `SMS_PROVIDER`, `SMS_HTTP_*`, `SMS_DLT_ENTITY_ID` | Same idea for SMS. | `log` until DLT is done |
| `PAYMENT_PROVIDER`, `PAYMENT_LINK_BASE`, `RAZORPAY_*` | Where the customer pays. `manual` appends a link id to the page you give. | Per `docs/GO-LIVE.md` |
| `LLM_*` | Optional language model for answers the rules cannot decide. All three or none. | Usually empty |
| `TRANSCRIPT_RETENTION_DAYS`, `RECORDING_RETENTION_DAYS`, `PERSONAL_AUDIO_RETENTION_DAYS` | How long each kind of data is meant to be kept. Set from the broker's own obligations. Read the note in section 8 first. | Broker's decision |

The server checks every setting when it starts and prints each wrong or missing one in plain words, then stops. It will not start in production without `DATA_KEY`, an https `PUBLIC_URL` and a database.

### 1.3 The data key

```
openssl rand -base64 32
```

Put the output after `DATA_KEY=` in `deploy/.env`, and **put a second copy in your password manager now**. Phone numbers are stored locked with this key. A server started with a different key refuses to start, and numbers locked with the lost key cannot be read by anyone. Backups do not contain the key (section 4).

### 1.4 Start

```
docker compose --profile proxy up -d --build
docker compose logs -f app
```

Leave out `--profile proxy` if you run your own proxy (`nginx.conf.example` is an example). The app is published only on the server's own loopback (`127.0.0.1:8080`); PostgreSQL is not published at all.

In the log, look for, in order: the database schema applied, `First administrator created`, and `server started`. If `BOOTSTRAP_ADMIN_PASSWORD` was empty, the log line carries the generated password. Copy it, sign in, and choose your own (at least 10 characters). That line is the only time the password is shown, and it stays in the container's log; after signing in, clear it with `docker compose up -d --force-recreate app`.

If the log says the server cannot start, it lists each problem. Fix `.env`, then `docker compose up -d`.

### 1.5 First administrator (other ways)

If the log says no administrator exists, or you need another one:

```
docker compose run --rm --no-deps app node dist-admin/tools/admin.js create-admin --email asha@broker.in --name "Asha Rao"
```

The password is printed once. To choose it yourself, add `--password-stdin` and the command's `-T` flag, and pipe the password in (`printf '%s' 'a long password' | docker compose run --rm --no-deps -T app node dist-admin/tools/admin.js create-admin --email ... --name ... --password-stdin`). Other commands of the same tool: `reset-password`, `list-users`, `verify-audit`, `migrate`. Names must be unique across accounts, because records name their owner by name.

### 1.6 HTTPS

With the Caddy service, there is nothing to do except have DNS pointing at the server and ports 80 and 443 open: Caddy gets and renews the certificate itself. Check:

```
curl -i https://renewals.example.in/healthz        # 200 {"ok":true}
curl -s https://renewals.example.in/readyz         # parts, each with ok true or false and a plain detail
```

The `Strict-Transport-Security` header appears in the first reply. What the proxy must do, whichever you use: pass WebSocket upgrades on `/voice/*`, send `/api/events` without holding anything back (no buffering, no compression), keep the `Host` header unchanged, set `X-Forwarded-For`, and allow bodies of 6 MB (the customer list import is up to 5 MB). The `Caddyfile` and `nginx.conf.example` do all of this. Neither logs the request path of `/voice/*`, because Exotel's callback address carries a secret in its path.

### 1.7 Pointing the carrier at the server

The calling part of the server sends the carrier the addresses to call back with each call it places (Twilio-style and Plivo-style carriers take them in the request), so for those there is no address to paste into the carrier's console. What matters:

| Carrier | What you must do |
|---|---|
| All | `PUBLIC_URL` must be exactly the address the carrier can reach, with `https`. Audio streams come back on `wss://` at the same host under `/voice/`. The broker's 1600-series number must be provisioned on this carrier account (outbound only; customers cannot call it back). |
| Twilio and Twilio-compatible | Nothing else. Keep the account on the default webhook signing (the older HMAC-SHA1 one). |
| Plivo | Nothing else. The signature check for an address without a query string was written from Plivo's documentation and not confirmed against a live callback: if every Plivo callback is refused with 403 in the log, that is the cause (`docs/TELEPHONY.md`). |
| Vobiz | In the Vobiz console, set authentication credentials on the callback addresses. Without them Vobiz sends no signature and the server refuses every callback. |
| Exotel | Set `CARRIER_ACCOUNT_WEBHOOK_SECRET` to a long random string. Exotel has no signature; allow only Exotel's address ranges to reach `/voice/` at the firewall. Exotel cannot transfer a call to a person: the handover is done by the team after the call. |

Messaging webhooks (WhatsApp replies, payment confirmations) use routes the calling and messaging part of the server mounts under their own paths. They are listed in `docs/API.md`, section "Provider routes", once that part documents them; at the time of writing it did not. Enter `PUBLIC_URL` plus that path in the Meta and payment provider settings.

The first test is a call to a staff phone (`docs/GO-LIVE.md`, item 4). Do it with `VOICE_MODE=native` while the Rules calling hours are narrow and the list holds only staff numbers.

### 1.8 Backups from day one

```
./backup.sh                       # try it once now
crontab -e                        # then add, for example, one run every night:
30 1 * * *  cd /srv/halleydesk/deploy && KEEP=30 BACKUP_DIR=/srv/backups ./backup.sh >> /var/log/halleydesk-backup.log 2>&1
```

Then copy `BACKUP_DIR` off the machine (another server, object storage), and run the restore drill once (section 4).

## 2. Daily operation

A five-minute look, in this order:

| Look at | Where | Healthy | If not |
|---|---|---|---|
| Is it up and ready | `https://<host>/readyz` | `ok: true`; each part `ok: true`. A part that says "not connected" for WhatsApp or SMS is expected until those are set up. | Section 6. |
| What happened | The **Activity** screen | Calls made and ended, sign-ins, changes, in plain sentences. Look for: failed sign-ins in a run, calls outside the hours you set, changes you do not recognise. | Section 6, "A customer complains" or "Activity log check". |
| Failed background jobs | See below | None, or a few that later succeed | Read the error; it names the provider that refused. |
| Speech provider credit | The Sarvam dashboard | Enough for the day's list (about Rs 1 to 1.7 per connected minute as an estimate; the Dashboard screen shows the measured figure) | Top up, or stop calling (section 7). The product cannot see the credit balance. |
| Disk space | `df -h` and `docker system df` | Under 70 percent | Section 6, "The database or disk is full". |
| Backups | `ls -l /srv/backups` | A new pair of files since yesterday | Run `./backup.sh` by hand and read the error. |

Failed jobs are messages, payment links and similar work the server tries again and again, and gives up on after several attempts. To list them:

```
docker compose exec db psql -U renewals -d renewals -c \
  "SELECT id, effect_type, attempts, left(last_error, 120) AS error, updated_at FROM jobs WHERE status = 'failed' ORDER BY id DESC LIMIT 20"
```

Errors never contain a phone number (they are masked before they are saved). A customer whose message failed has not had it; the team should reach them another way.

Logs: `docker compose logs --since 24h app`. One JSON object per line. Cookies, passwords and tokens are replaced by `[hidden]` and anything that looks like an Indian mobile number is masked. Look for `"level":50` (errors) and `"level":40` (warnings).

Once a week, run the Activity log check (section 6) and file its printed `entries:hash` line outside the server.

## 3. Starting, stopping, restarting

| Task | Command |
|---|---|
| Status | `docker compose ps` |
| Stop the app (calls in progress may finish, up to 2 minutes) | `docker compose stop app` |
| Start | `docker compose up -d` |
| Restart the app only | `docker compose restart app` |
| Follow the log | `docker compose logs -f app` |

Do not run more than one `app` container. Several things live in the memory of one process: the live-update bus, the sign-in rate limits and the count of calls in progress (section 9).

## 4. Backups and the restore drill

`backup.sh` writes two dated files into `BACKUP_DIR` (default `deploy/backups`), in India time: `db-YYYY-MM-DD_HHMMSS.dump` (the database in PostgreSQL's custom format) and `data-YYYY-MM-DD_HHMMSS.tar.gz` (the data directory: the audio cache and recordings). It checks that the database file can be read back before it keeps it, and deletes the oldest files beyond `KEEP` (default 14) of each kind. Files are readable by their owner only.

What a backup contains and does not:

| In the backup | Not in the backup |
|---|---|
| Everything in the database, including customers' names, policies, call transcripts, the Activity log, and phone numbers in locked form | `DATA_KEY`. Keep it in your password manager. Without it the numbers in a backup cannot be read. |
| Recordings and cached audio in the data directory | `deploy/.env` and the other secrets. Keep a copy of the file somewhere safe and separate. |

Treat the backup files as personal data: restrict who can read them, copy them over an encrypted channel, and delete copies when retention says so (a deleted customer comes back with a restored backup: section 6).

**Restore drill** (do it once before go-live, then every quarter):

```
./restore.sh --drill backups/db-2026-11-22_013000.dump
```

It restores the file into a scratch database next to the real one, checks the Activity log chain of the copy, and drops the scratch database. The live database and the app are not touched. A passing drill ends with "Drill passed".

**Real restore** (the database is lost or damaged):

```
./restore.sh backups/db-<date>.dump backups/data-<date>.tar.gz
```

It asks you to type `RESTORE`, stops the app, restores the database (and the data directory if a data file is given), checks the Activity log chain, and starts the app. If the chain check fails the app is left stopped. On a brand new server, set up as in section 1 (with the original `DATA_KEY`), then restore. Everything recorded after the backup was made is lost: the carrier's records and the team's memory are the only source for calls made since.

## 5. Upgrading

1. `./backup.sh`, and copy the files off the machine.
2. Get the new version of the repository.
3. `docker compose up -d --build`. The server applies any new database migrations when it starts and logs which. A migration file that was changed after it was applied stops the start on purpose.
4. Check `/readyz`, the Activity screen, and one simulated call.
5. If the new version is bad: `docker compose stop app`, check out the old version, `./restore.sh` the backup from step 1 with its data file, then `docker compose up -d --build`. Migrations are not reversible, so going back means restoring the backup.

Upgrade outside calling hours. Stopping the app lets live calls finish for up to 2 minutes, and no new calls start until it is back.

## 6. When something goes wrong

### The carrier is down or refusing calls

You see: failed or no-answer calls in the Call log with no customer ever picking up; the log shows errors from the carrier; the carrier's own status page says so.

1. Stop calling if it lasts more than a few minutes (section 7). Every dial counts toward a customer's call limit in the Rules, and a carrier fault should not use up attempts.
2. Check the carrier account: balance, the 1600-series number's state, the credentials in `deploy/.env`.
3. When it is back, make one test call to a staff phone (GO-LIVE item 4) before starting again. Then look at the Reminder schedule for customers whose attempts ran out during the fault, and have the team call them.

### The speech provider is down or out of credit

You see: calls that end early with a report naming the speech or voice provider; errors with status 402 (no credit) or 403 (bad key) or 429 (too many requests) in the log. The server never retries 402 or 403. A call that fails this way ends; if the closing line was already prepared, Ria says it first.

1. Stop calling (section 7).
2. Out of credit: top up in the Sarvam dashboard. A bad key: make a new one there, put it in `deploy/.env`, `docker compose up -d`, and delete the old key.
3. Test with one call to a staff phone, then start again. Customers who were cut off appear in the Call log as failed; the team should follow them up.

### The database or disk is full

You see: `/readyz` returns 503 or "not reachable"; errors in the log; PostgreSQL stopped.

1. `df -h` and `docker system df -v` to see which volume is full.
2. Free space without touching the database files: old Docker logs and images (`docker image prune`), old backups in `BACKUP_DIR` (after copying them elsewhere), recordings older than `RECORDING_RETENTION_DAYS` in the `appdata` volume under `recordings/`.
3. If the disk itself is too small, enlarge it, then `docker compose up -d`.
4. Do not delete rows from `audit_log`: the database refuses it, and the chain would no longer verify. The Activity log, the records of calls and the job table only grow; plan disk for that, and read section 9 about clean-up that does not exist yet.

### A customer complains about a call

1. Find the call: **Call log**, or the customer's lead card. It shows the time, length, outcome, what was said (transcript), what Ria checked before dialling (do not call, calling hours, the AI disclosure) and what message went out.
2. Record the complaint on the customer's record (it is kept for the grievance record) and note what you promise and by when. The Script and consent screen lists complaints.
3. If the customer says "do not call me": add them to the do-not-call list from their lead card. It applies to every channel, for Ria and the team.
4. If the call was made when it should not have been (do not call, outside hours): this is an incident. Stop calling (section 7) until you know why, record it, and tell the broker's compliance lead.
5. If recording was on, the audio is in the data volume as `recordings/<call id>.wav`.
6. To give the customer a copy of what is held about them: section "A customer asks for their data".

### A customer asks for their data, or to be forgotten

For their data: open the customer's lead card and use the export of everything held about them (command `records.export`). The file lists the policy, calls, messages, notes, payment links, replies, handovers, complaints and Activity entries for that customer. It shows the phone number only in masked form. Each export is written to the Activity log. Check who is asking before you send anything.

To be forgotten: an administrator first runs `records.forget` for the policy number. It shows what will be erased, deleted and kept, and changes nothing. Then `records.erase` (`POST /api/cmd/records.erase` with `{ "policyNo": "...", "confirm": true }`, the call the web app makes) does the whole job: the records lose the name, vehicle, registration, transcripts, message texts, notes and replies (call records keep time, length, outcome and checks; consent changes and complaints are kept as evidence, without the name); then the server deletes the full phone number from the encrypted store, the cached spoken lines with that customer's details, and the recordings of that policy's calls. One Activity entry says what was deleted, without the customer's name. The policy number stays on the do-not-call list so the customer is never contacted again under it.

Read the reply. When `server.complete` is false, `server.message` says what could not be deleted and why (for example the data volume was read-only): fix that and run `records.erase` again; it deletes what is left. Tell the customer in plain words what is kept and why: Activity entries written before the request keep the name as written (section 9).

Backups made before the request still hold the data. Say how long you keep backups, and delete old ones on schedule.

### The Activity log check fails

Run it:

```
docker compose run --rm --no-deps app node dist-admin/tools/admin.js verify-audit
```

When it is fine it prints "The Activity log is intact" and an `entries:hash` end-of-log line. When it is not, it says at which entry the chain breaks and why (changed after written, missing, entries cut from the end, entries added outside the product) and exits with code 2.

1. Do not fix it by hand and do not restart anything that writes. Note the entry number and the message.
2. Make a copy of the database as it is: `docker compose exec -T db pg_dump -U renewals -d renewals --format=custom > evidence-$(date +%F).dump`. Keep it unchanged.
3. Compare with an earlier state: run `./restore.sh --drill` on last week's backup. If that is intact, the damage came after it. If you filed earlier `entries:hash` lines, pass the latest one with `--check <entries:hash>`: it says whether everything up to that entry is unchanged.
4. Find out who can reach the database (the server, the database password, backups) and whether anyone ran manual changes. A manual repair after a bug is the common innocent cause; deliberate editing is the serious one.
5. Change `POSTGRES_PASSWORD` and every administrator password if you cannot rule out misuse, and tell the broker's compliance lead.

What the check proves and does not: `docs/SECURITY.md`, section 5.

### A key or password is exposed

| What was exposed | What to do |
|---|---|
| A user's password | Administrator resets it (`reset-password`, or the account screen): their sessions end and a new password is chosen at next sign-in. |
| Every session may be stolen | End all sessions: `docker compose exec db psql -U renewals -d renewals -c "UPDATE sessions SET revoked_at = now() WHERE revoked_at IS NULL"`. Everyone signs in again. |
| `SARVAM_API_KEY`, carrier tokens, Meta token, Razorpay secrets, SMS key, `LLM_API_KEY` | Make a new one in that provider's console, change it in `deploy/.env`, `docker compose up -d`, then delete the old one at the provider. Check the provider's usage for activity you did not cause. |
| `POSTGRES_PASSWORD` | Change it in `deploy/.env` and in PostgreSQL: `docker compose exec db psql -U renewals -d postgres -c "ALTER USER renewals PASSWORD '<new>'"`, then `docker compose up -d`. |
| `DATA_KEY` | There is no key rotation tool (section 9). The key alone does not reveal numbers: someone also needs the database or a backup. If both may have been taken, treat all customer phone numbers as exposed, tell the broker's compliance lead, and use the manual procedure below. |
| A backup file or the whole server | Treat as a breach of everything in it: names, policies, transcripts, and locked phone numbers. Tell the broker's compliance lead. Rotate every secret above. |

Manual procedure for a new `DATA_KEY` (not rehearsed; the broker needs the original customer list files with the phone numbers): stop the app; take a backup; `docker compose exec db psql -U renewals -d renewals -c "DELETE FROM phone_vault; DELETE FROM meta WHERE key = 'vault_key_fingerprint'"`; put the new key in `deploy/.env`; start the app; load the customer list again so numbers are stored under the new key; check the import summary shows a number for every customer and that none was rejected for already being on file. Until then nobody can be dialled, which is the safe state. Keep the old backups only as long as you must, because they hold numbers locked with the old key.

## 7. Stopping all calling at once

The switch is **Stop all calling** on the **Rules** screen (administrator), with a reason. Through the API it is the command `rules.update`:

```
POST /api/cmd/rules.update
{"callingPaused": true, "callingPausedReason": "carrier reported wrong caller id"}
```

From that moment: no call is dialled, including calls that were already queued (each is closed with the reason in the Activity log); no WhatsApp or SMS message goes out, including messages already queued (each is marked not sent, with the reason); the planner plans nothing. Calls already in progress finish normally. `/readyz` (for an administrator) and the start-up log show a `Calling` line while it is on. To resume: the same switch, or `{"callingPaused": false}`. The planner then picks up every customer who is due, at its next minute; calls and messages that were closed while paused are not sent later on their own.

Other ways, for when the server itself is the problem, in order of speed:

| Action | Effect | Cost |
|---|---|---|
| Disable the 1600-series number or the credentials at the carrier | Nothing can be dialled and calls in progress are dropped. Does not depend on this server. | Needs the carrier's console; undo there. |
| `docker compose stop app` | The server stops taking work and lets calls in progress finish, for up to 2 minutes; then it exits. Screens and the API are down too. | No new calls until `docker compose up -d`. |
| `docker compose kill app` | Cuts everything at once, calls included. Use only for an emergency. | Calls end mid-sentence; the job in hand may repeat on restart. |
| One customer | Pause on the lead card, or add to do not call. A call to them that is still ringing is hung up; one already answered finishes. | Per customer only. |
| One live call | **Live call** screen, end the call. | One call only. |

Starting again: first fix the cause, then make one call to a staff phone, then start with a small batch (`docs/GO-LIVE.md`, item 16).

## 8. Retention

The settings `TRANSCRIPT_RETENTION_DAYS`, `RECORDING_RETENTION_DAYS` and `PERSONAL_AUDIO_RETENTION_DAYS` are read and checked at start. The scheduler applies them once a day, starting about ten minutes after the server starts (`docs/OPERATIONS.md`, section 4): cached personal audio of policies closed longer than the setting, recordings older than the setting, the transcript text of older calls, finished jobs after a week, failed jobs after 90 days, and sessions that ended more than a week ago. Each run that removes audio or recordings writes a `Retention:` entry to the Activity log; removed transcripts are recorded as well. This has been tested, not yet watched on a real deployment: after the first weeks, check the Activity log for those entries and that old files are gone from the `appdata` volume, and delete them by hand if not.

The daily job deletes by age. When the pilot is over, delete everything at once with section 12.2.

## 9. Known gaps

From `PROGRAM.md`'s open items, the reviews of 22 November 2026 and reading the code. Nothing here is hidden elsewhere in the product; the screens do not warn about these.

| Gap | What it means for you |
|---|---|
| No data-key rotation | Section 6 gives the manual way. Stored numbers carry a key version of 1 and the server refuses any other. |
| One server process only | The live-update bus, the sign-in limits (30 per address and 10 per account in 15 minutes), the live-update stream limits, the live-call count and the hang-up of a ringing call when its customer says stop are kept in memory, per process. A second process would not share them. The job queue itself is safe for several workers. |
| Activity entries keep names | The Activity table refuses changes and its hash covers each entry's text, so an erasure cannot remove a customer's name from entries written before it. The entry that records the erasure does not name the customer. Tell the customer that the audit trail is kept. |
| A forgotten customer on a new policy number | Erasure deletes the full number, so a later list that brings the same person under a new policy number is not recognised as them. Check new lists against your own record of erasure requests. |
| Delivery of SMS, inbound SMS, missed calls back | Not connected (`docs/OPERATIONS.md`, section 11). Only WhatsApp replies and WhatsApp delivery statuses arrive. |
| Recordings removed by retention | The call record keeps its `recordingRef` pointing at the removed file. |
| Transfer to a person | Needs `CARRIER_ACCOUNT_TRANSFER_TO` and a carrier that can transfer; Exotel cannot. Without it the customer hears the handover line, the call ends, and the team gets the handover. |
| Policy number repeating next year | The next renewal cycle for the same policy number is not handled yet. |
| Draft translations | Languages other than English and Tamil are drafts. Calls and messages need an approved script (outside demo mode this is required from the first start), so a draft is used only if an administrator approves it: have a native speaker review it first (`docs/GO-LIVE.md`, item 8). |
| Assamese | No Bulbul v3 voice exists for it. Keep it off. |
| `zod` advisory | `npm audit` reports a high advisory for `zod` below 4.6.6 (memory use when validating very large collections). The fix is a new major version with a different interface, not yet adopted; request bodies are limited to 1 MB and the list import to 5 MB. |
| First real call | Carriers are built to their published documents and tested against simulators. Plivo's signature check for addresses without a query string and the speech provider's behaviour at phone quality are unconfirmed until a real call (`docs/TELEPHONY.md`, `docs/VOICE-PROVIDERS.md`). |
| Docker image not built | The Dockerfile and compose file were checked by reading, not by building. CI builds the image on every push. |
| Browser access to accounts | Account creation is in the API and the admin tool. Whether the web app has an accounts screen depends on the web build; the tool always works. |

## 10. Before the meeting: warm-up, time limits and backups

### 10.1 Warm-up (RR-324)

Five minutes before the lead arrives, on the meeting laptop and its network:

```
SARVAM_API_KEY=... npx tsx tools/warmup.ts --langs en,hi,ta
```

It makes one small real request to speech to text, the voice and the language model, and has the voice speak the fixed opening lines of each language so they are in the audio cache. It prints each service by name with its time, and exits with code 1 if any failed (the last line names them). It dials nobody and makes no call record, so it is never in a session's figures. It costs a few rupees of vendor usage. If a service fails, fix it or switch to the backup (section 11) before the meeting.

What is not proved by it: that the first real call meets the latency targets. Measure that by making the first call and reading the timing (`docs/VOICE-PROVIDERS.md`); the warm-up only removes the cold start.

### 10.2 Time limits and graceful lines (RR-325)

With `VOICE_MODE=native` the runtime gives speech to text 2 seconds, the language model 1.5 seconds. A service that misses its limit is asked once more; a second miss counts as a failed service: understanding says "unclear" and the script asks again, and a failed voice ends the call with the approved closing line. A late answer from the first try is thrown away, so nothing is said twice. Each timeout and retry is in the log (`voice service timeout`, `retry`, `gave_up`) with the service name only.

Not done: the voice (1 second) limit is written (`guardTts`) but not switched on, because the hosted voice often takes longer than 1 second for a long line and a retry would pay for it twice; decide it from measured timings. The "cached filler" line during a retry is a callback (`onFiller`) with nothing connected to it yet: playing a line while the call session waits needs a small change in the call session.

### 10.3 Backup language model and stock voice (RR-326)

Set all three `LLM_BACKUP_BASE_URL`, `LLM_BACKUP_API_KEY`, `LLM_BACKUP_MODEL` (the main `LLM_*` must be set too) and `TTS_BACKUP_SPEAKER` (a stock Sarvam speaker close to the main one; choose it by listening). When the main model or voice fails, the backup answers in the same request. The model only ever picks an option for what the customer said, so the backup's answer goes through the same check as the main model's. Audio from the stock voice is stored in the cache under its own voice, never under the main one. Every switch is logged (`voice service failover`, with from, to and the reason). After 30 seconds the main one is tried again.

A cloned voice is not part of this product; the "stock voice close to the clone" is whichever speaker you set.

## 11. Backup plan (RR-327)

The checklists to run, with the times to write down, are in `docs/READINESS.md`. In short, three fallbacks, in this order:

1. Hotspot: the call runs over a phone hotspot (join it before the meeting, run the warm-up on it once).
2. Text mode on the Live call screen (RR-229): the person plays the customer by typing; no vendor voice is used.
3. The recording of a perfect run, a video file kept on the laptop and played offline.

Time the switch from the first to the last with a stopwatch; it must take under a minute.

## 12. Demo data, the end of the pilot, and vendor limits

### 12.1 Demo data only (RR-329)

Set `DEMO_DATA_ONLY=true` on the demo and rehearsal server. A customer list with a full phone number outside `DEMO_PHONE_PREFIXES` (default `98765`) is refused, with the line and the masked number, and the refusal is written to the Activity log. Numbers already masked as `98XXX XX417` are accepted. This catches a real list pasted in by mistake. It cannot tell that a name is made up, and a real number inside an allowed prefix would pass. So also, before every meeting or screen share:

1. Open the list and read the names: all made up, or the client's sample with names and numbers masked.
2. Run `npx tsx tools/demo-data-scan.ts <log folder> <export folder>`: it lists any line with a full phone number. Exit code 0 is clean.
3. Listen to the recordings you will play. Audio cannot be scanned.

### 12.2 Delete the pilot's data (RR-330)

```
npx tsx tools/pilot-purge.ts                          # dry run: says what it would delete
npx tsx tools/pilot-purge.ts --keep C-1,C-2 --confirm # delete, except the calls the client asked to keep
```

It deletes every call record with its transcript, every recording, and the cached personal audio of the customers those calls were with. It keeps the calls named in `--keep` (and their recordings and that customer's audio). Leads, policies, rules, the team and accounts are not touched. One Activity entry says how many were deleted, without names. Run it where `DATA_DIR` is, with no call live. Not deleted by it: backups made earlier (section 4), and anything already sent to the vendors (`docs/SECURITY.md`, section 7: confirm their retention).

### 12.3 Vendor minutes and spending limits (RR-331)

The server adds up what each finished call used per vendor and month in India (carrier minutes, speech minutes, voice characters actually billed, model calls) into `DATA_DIR/vendor-usage.json`. Read it with `npx tsx tools/vendor-usage.ts`. Set `VENDOR_LIMITS` (for example `carrier:twilio.minutes=1200,stt:sarvam.minutes=600,voice:sarvam.chars=450000`) and the log warns once at 80% and once at 100% of each. These are the product's own counts and only warn: the limit that stops a vendor account is set in each vendor's own dashboard, by a person.

`npx tsx tools/vendor-usage.ts --suggest` prints the least each dashboard limit should be so 20 rehearsals, the meeting and spare runs are not cut off (with a 2x margin). Tick each in `docs/READINESS.md`.

