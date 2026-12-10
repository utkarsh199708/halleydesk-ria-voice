# The web app (live mode)

The screens are the demo's screens, running on the server. The browser shows; the server decides.

## How it works

```
 sign in ──► GET /api/me ──► GET /api/state (once, with sync {version, epoch}) ──► draw the open screen
                                                                                        │ a person acts
                                                                                        ▼
 POST /api/cmd/<name> ──► one transaction; the store notes every record written ──► change log: version N+1
                                                                                        │
 GET /api/events: changed {version} to every page (no record, no policy a person may not see)
                                                                                        ▼
 GET /api/state/delta?since=N ──► the touched policies' records this person may see, the whole-list
                                  figures recomputed ──► merged into what the page holds; the open screen redrawn
```

| Part | Where | What it does |
|---|---|---|
| State | `src/server/state/index.ts` (`buildClientState`) | Everything the screens need for the signed-in person, already filtered: a POSP gets only their own customers, leads, calls, tasks and Activity entries (`seesPolicy`, `seesLead`, `seesCall` from the People area). Figures the server also decides on or exports come from the core: the dashboard (`computeBook`, cost from each call's measured usage priced at `state/prices.ts`), the renewal estimate (`renewalScore`, sent in a compact form), team tasks (`buildTasks`, `taskView`), why Ria is not calling a customer (`noCallReason`), the reminder line (`timeline`), consent (`consentOf`) and the checks on every call (`callChecks`). No full phone number is in it. |
| Changes, numbered | `src/server/db/store.ts`, `src/server/changes.ts`, `src/server/bus.ts`, `src/server/state/index.ts` (`clientDelta`) | The store tells the runner every record a command writes, with the policy it belongs to and the names that could see it before and after (owner, handler, handover target, the person who raised a complaint). The bus numbers each committed change (`version`, in memory, last 2,000; `epoch` changes at every start). `changed` events carry only the number. `GET /api/state/delta` returns, for the touched policies, everything tied to each one that this person may see (the policy with its estimate, reminder line, consent and why Ria is not calling, worked out for those policies only; its leads, calls, handovers, replies, complaints, consent changes), new Activity entries, and the whole-list figures (dashboard, counts, tasks, estimate summary and order, compliance counts, calls in progress). A touched policy the person could never see is not named. Estimates are kept between requests and worked out again only when the policy, its calls, the rules or the day change. A rules change, a list import of more than 400 policies, a page too far behind or a restart sends the page back to the whole state. |
| Talking to the server | `web-src/js/live/api.js` | `api()` sends every request with `X-Requested-With: fetch`. `cmd(name, args, { el })` runs one command: the control is disabled while the request is out, the server's refusal is shown next to it (`.lv-err`), and on success the page catches up (`liveSync`: the delta since the version it holds) before anything on screen changes. Nothing about money, do not call or consent is changed on screen first. Downloads go through `/api/export/<name>` and are saved under the name the server gives. |
| State on screen | `web-src/js/live/state.js` | Puts the state where the demo's code reads it: `S` (policies, leads, calls, audit, handovers ...), `CONFIG` (the rules), `TEMPLATES` (message wording per enabled language), `TODAY` (the server's India date). `S.ui` (tab, filters, open cards, chosen customer) survives every refresh; typed text, focus, selection and scroll positions are put back after a re-draw. `changed` events are joined (40 ms) into one delta request; an event whose number the page already holds (its own command) asks for nothing. `liveMerge` replaces the records of each policy named in the delta, puts new Activity entries on top and replaces the whole-list figures, then the open screen is drawn again (only the open screen is ever drawn). |
| Address, Back and reload | `web-src/js/shell.js` | The open screen is in the address (`#leads`): Back goes to the screen before, reload stays on it. |
| Connection | `web-src/js/live/api.js` | When the server cannot be reached for more than a moment (restart, network), a bar above every screen says the screen may be out of date; it goes when the event stream is back and the state has been fetched again. A refusal because someone else changed the record first (409, 404) is shown in place and the state is fetched again. |
| Sign-in | `web-src/js/live/signin.js` | Sign-in, the forced new password (a new account or a reset), sign-out. A `signed_out` reply or event brings the sign-in screen back. |
| Live call controls | `web-src/js/live/controls.js` (used by `call.js`) | The bar at the top of the call: Start, Mute (`POST /api/live/mute`), End (the same stop as Stop the call, asked once), the call time, the microphone level (this browser's microphone, shown once the browser has allowed it, flat when muted) and the agent state from the call's `state` events (Listening, Thinking, Speaking, Reconnecting). |
| Live call | `web-src/js/call.js` | Calls in progress from the `call` events: dialling, ringing, answered, each line Ria says, what the customer was heard to say, the checks as they are met, the outcome. Stop asks `POST /api/live/stop` (falls back to `calls.stop`). "Start AI call" runs `calls.start`. When the server runs the simulator, "Play the customer yourself" starts the call with `interactive: true`; the replies come from `GET /api/live/<callId>` and the choice goes to `POST /api/live/reply`. |
| Rules, team and accounts | `web-src/js/live/rules.js`, `live/team.js` | Every change is one `rules.update` patch (or `pilot.setComparisonGroup`, `rules.restoreDefaults`, `dnc.undo`). Stop all calling (`callingPaused` with `callingPausedReason`, a reason is required) is the first section; while it is on, every screen of every person shows a bar with who stopped it, when and why, and Start AI call is not offered. Languages with a pack can be switched on and off, and "Approved script only" sets `languages.requireApproval`; Start AI call is not offered in a language whose script is not approved while it is on. The renewal list goes to `POST /api/import`; its summary, warnings and the link to the rejected rows show in place. The administrator adds a person (`POST /api/users`, then `team.add` under the same id), changes a role (account and team), resets a password (shown once) and marks someone away. A name already on the team with an account is refused before any account is made. A renewal owner first named in a list (no account) gets one with "Give an account", or by adding a person with that name: one request (`POST /api/users/link`) makes the account under that name and moves the team entry to it (`team.linkAccount`) in one transaction, with one Activity entry; the customers stay with the person because owners are kept by name. If it is refused, no account is made. |
| The other screens | `web-src/js/*.js` | The demo's files, changed where the data now comes from the server (see below). Later files replace functions of earlier ones by assignment, as in the demo. |

### Which screen uses what

| Screen | Data from the server | Changes it makes |
|---|---|---|
| Renewals due | policies with `payable`, `noCall`, `score` | `calls.start` |
| Renewal likelihood | `score` per policy, `score.order` | download `estimates` |
| Reminder schedule | `timeline` per policy, message wording per language | `calls.start`, `dnc.add` |
| Live call | `call` events, `/api/live/*`, call record after the end | `calls.start`, `/api/live/reply`, `/api/live/stop` |
| Leads | leads, handovers, replies | `leads.addNote`, `leads.reassign`, `leads.pause`, `leads.resume`, `leads.markLost`, `leads.reopen`, `payments.record`, `complaints.raise`, `dnc.add`, `dnc.undo` |
| Team tasks | `tasks.list` (grouped by the server), team | `tasks.markDone`, `tasks.reopen`, `tasks.bookCallback`, `team.setAway` |
| Call log | calls with `checks` | download `calls`, `outcomes` |
| Dashboard | `dashboard` (the core's book) | none |
| Rules | rules, languages, import batches, file columns, accounts | see above |
| Script and consent | script states and lines per enabled language, `consentRow`, call checks, complaints | `script.approve`, `complaints.raise`, `complaints.update`, `records.export`, download `consent` |
| Activity | Activity entries (the newest 3,000) | download `activity` |

What a role may not do is not offered: the state carries `user.can` (the People area's permission table), and the screens hide or disable what it does not allow. The server checks every request again.

## What was removed from the demo, and why

| Removed | Why |
|---|---|
| The "Working as" switch | Each person signs in with their own account; the role comes from the account. |
| Demo controls, the guided demo, the call queue button | They drove sample calls in the browser. The server's scheduler runs the real queue. |
| Sample data (`RAW_POLICIES`, seeded leads and calls, the illustrative 132-policy book) | The data is the broker's, from the server. Demo mode seeds sample policies on the server. |
| "Demo with sample data. Nothing is dialled" notes, "in this demo" wording | Not true of the product. Where a part is not connected, the screen says so in the server's status words. |
| The recorded voice (`voice.js`) and browser speech, the microphone | The voice is on the phone call, not in the browser. |
| The client-side call engine (`engine.js`), Ria's lines and the customer intents in the browser | The server's script engine decides every line; the browser only shows what the server reports. |
| Reset to sample data, rules kept in local storage, the client's CSV parser and file makers | The server keeps the rules and the list, checks every import, and makes every file. |

## Build

```
npm run build:web          # or: node tools/build-web.mjs
```

Writes `src/web/dist/index.html`, `app.css`, `app.js` and `fonts/*`, and a brotli and a gzip copy of the first three, which the server sends as they are. The output depends only on the sources (the two files are linked with a content hash, so a browser never keeps an old script). The build stops with an error naming the file if a source is missing, if `shell.html` contains inline code, or if `app.js` does not compile as a classic script. The server serves `src/web/dist` at `/`.

## Tests

- `npx vitest run src/server/state`: the state builder on the in-memory store (what each role receives, core figures, no full phone numbers, connections, languages).
- `npx vitest run test/server/delta.test.ts`: the change log and the delta, including that a POSP never receives a record, a policy number or an Activity entry of a customer who is not theirs through it.
- `bash test/perf/run.sh` (not part of the e2e run): the speed table under Limits.
- `bash test/e2e/run.sh`: builds, starts the server in demo mode on a free port with a temporary data folder, waits for `/readyz`, runs `test/e2e/t*.py` (Playwright for Python, Chrome) and stops the server. Screenshots of every screen at 1440 and 390 pixels wide go to `test/e2e/shots/`. Calls can only be dialled between 9 AM and 9 PM India time; outside that the call tests check the refusal and skip the rest.

## Limits

- **Speed with a long list.** Measured with `bash test/perf/run.sh` (2,000 policies, a quarter of them a POSP's; median of 5; one machine, Chrome headless; `DATABASE_URL=... bash test/perf/run.sh` for PostgreSQL 16). Bytes are on the wire, with the decompressed size in brackets.

  | 2,000 policies | Before (PGlite) | After, PGlite | After, PostgreSQL |
  |---|---|---|---|
  | First load, desk (sign-in done to Renewals drawn) | 1,728 ms, 8.07 MB | 953 ms, 182 KB (8.06 MB) | 933 ms, 182 KB (8.06 MB) |
  | First load, POSP | 502 ms, 2.07 MB | 385 ms, 58 KB (2.06 MB) | 357 ms, 60 KB (2.07 MB) |
  | Change by the same person (click to drawn) | 2,638 ms, 8.09 MB | 273 to 297 ms, 12 KB (42 KB) | 130 to 178 ms, 12 KB (42 KB) |
  | Change arriving in another person's open page | 1,899 ms, 8.09 MB | 281 to 311 ms, 11 KB (42 KB) | 196 to 220 ms, 11 KB (42 KB) |

  The delta takes 110 to 130 ms on the server on PGlite and 55 to 80 ms on PostgreSQL; merging and drawing take about 50 ms in the browser. The built files are about 100 KB compressed (`app.js` 75 KB, `app.css` 24 KB) and are cached by content hash. At 10,000 policies (PostgreSQL, median of 2): first load 4.0 s, a change 0.47 to 0.53 s.

  What still limits it: the first load builds and sends every policy the person may see with its estimate breakdown, reminder line and consent (8 MB of JSON at 2,000; the estimate's factor list is half of it); building it takes about 0.5 s on the server, and parsing and drawing about 0.4 s in the browser. Each delta still reads every record once to recompute the whole-list figures (dashboard, tasks, estimate summary and order) and sends the order of every policy (40 KB at 2,000, 124 KB at 10,000, before compression). A rules change sends every page back to the whole state. Renewals due and Renewal likelihood draw 100 rows at a time (Show more); search waits for a pause in typing on a long list. Loading the 2,000-row file takes 3 s on PostgreSQL, 9 s on PGlite.
- The Activity screen shows the newest 3,000 entries; the Activity export has more.
- The script is shown worded for one of the person's customers, chosen by the server, with English beside one other enabled language at a time.
- Live call shows the calls in progress from the moment the page is open; lines said before that are not replayed. A call started on another screen shows as "In progress" until its next line. A call waiting for a free line says so after a few seconds.
- A person playing the customer can also say nothing, say something unclear, hang up, or name a time of their own when Ria asks when to call back: from the list, or typed in the customer's own words ("tomorrow after six"), which the server reads with the same understanding layer as a real call. Stop the call is recorded as stopped by that person (Stopped by your team), never as the customer hanging up.
- When the server signs a person out (the session ended) while they were typing a note or a reason, the words and the open form are kept in the page's memory only and put back when the same person signs in again; signing out on purpose forgets them.
- The waveform moves for about as long as a line takes to say; the browser does not hear the call.

## What a later rewrite should do differently

- Fetch per screen and per page of rows instead of the whole cycle (the first load is what still grows with the list); send the estimate's factor list only when a customer is opened; keep the whole-list figures up to date incrementally instead of reading every record for each delta; share the change number across server processes (PostgreSQL LISTEN/NOTIFY) before running more than one.
- Move from one shared global scope with functions replaced by assignment to modules with explicit imports; render with a small component library instead of string-built HTML.
- Give the server a route for the script listing of any one customer, so the Script screen can follow the chosen customer.
- Keep the call transcript on the server while a call runs, so a page opened mid-call can show the whole call.
