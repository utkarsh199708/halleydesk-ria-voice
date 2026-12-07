# Outcome events

Ria Voice can report what happened to each renewal to the Halley Desk collector, so the shared dashboard can work out renewals saved. This is ticket X-10 (Jira RR-155). It is **off by default**. With it off nothing is built, stored or sent, and the product behaves exactly as before.

This document says what is sent, when, where every field comes from, and what was **not** checked. It was written from the version 1.0 contract as the ticket states it, and tested against a stand-in written from the same text (`test/hd-events/collector.ts`). Two things were later checked against the real collector (`hd_collector`, run inside one process from the platform repository, not over a network): every event of "20 policies loaded at 0%, then a comparison group of 50%" is accepted, and its monthly totals then count both groups with the right numbers and no `assignment_conflicts_ignored`; and the shape of its 422 answer. **Nothing else has been run against the real collector.**

## Turning it on

Five settings, the same names in every Halley Desk product. They are read in `src/server/config.ts` and checked by `src/server/hd-events/settings.ts`.

| Setting | What it is |
|---|---|
| `HD_EVENTS` | `off` (the default) or `on` |
| `HD_EVENTS_URL` | The collector's address. Events go to `<address>/v1/events`. Must be `https`; `http` is accepted only for `localhost`, `127.0.0.1` and `[::1]`. No user name, password, query or fragment. |
| `HD_EVENTS_KEY` | The credential, sent as `Authorization: Bearer ...`. At least 32 characters. A secret. |
| `HD_EVENTS_TENANT` | This deployment's tenant at Halley Desk, for example `demo-motors`. 2 to 63 lower-case letters, digits or hyphens. |
| `HD_EVENTS_HASH_SECRET` | The secret that turns a policy number or a call id into a key. At least 32 characters, and not the same as `HD_EVENTS_KEY`. A secret. |

With `HD_EVENTS=on`, a missing or wrong setting stops the start. The message names the setting and never prints its value. With `HD_EVENTS=off` the other four are not looked at.

`HD_EVENTS_HASH_SECRET` must be the same in every Halley Desk product of one tenant, or the same policy gets different keys and one renewal is counted twice. Changing it later changes every key and every event id.

The credential is read through one function (`src/server/hd-events/credential.ts`), once per request. Today it returns `HD_EVENTS_KEY`. It can later return a short-lived token from the identity service without touching the sender.

## How an event travels

1. A command in `src/core` saves a business change and, at that same place, states the fact with `ctx.outcome(...)`. Facts are never worked out later from logs or by comparing records.
2. The command runner (`src/server/runner.ts`) stores the facts as events in the table `hd_events_outbox` (migration `010_hd_events_outbox.sql`), **inside the command's own database transaction**. An event exists exactly when its change was saved. The insert sits behind a savepoint and its errors are caught, so a problem with the outbox can never fail the change.
3. A background sender (`src/server/hd-events/sender.ts`) takes rows from the outbox, oldest first, and posts each to the collector. It runs on its own timer, about every 5 seconds and shortly after a command that stored something. It holds no database transaction while it waits for the collector.

Nothing on a call's audio path writes to the database or waits on the sender. A call's result is applied after the call ends, by the command runner, and that is where its events are stored.

With `HD_EVENTS=off` the runner gives commands no `ctx.outcome` at all, the outbox and the sender are not created, and the table stays empty.

### What the sender does with each answer

| Answer | Meaning | What happens to the row |
|---|---|---|
| 201 | Accepted | `delivered` |
| 200 | The collector already has this event with this content | `delivered` |
| 409 | Same id, other content | `failed`, never sent again |
| 422 | Malformed | `failed`, never sent again. The field names the answer lists are kept in the row's note and the log (see "The 422 answer" below). |
| 403 | Refused for this credential or tenant | `failed`, never sent again |
| 401, any 5xx, no answer in 5 seconds, no connection | Try again later | stays `pending`, with one more attempt counted |
| Anything else (a redirect, 404, 429, another 4xx) | Not in the contract; treated as "try again later" | stays `pending` |

The wait before the next try grows: 30 seconds, 1, 2, 5, 10, 20 and 40 minutes, then an hour each time. An event still not delivered 7 days after it was written is given up: the row stays, marked `failed`, with the last reason. Delivered and failed rows are kept; nothing removes them.

When an event has to wait, the pass ends there, so a collector that is down gets one request per pass and not one per waiting event. After an outage, events can therefore arrive out of order; each carries `occurred_at`.

Redirects are not followed, so the event and the credential never go to another address. Logs carry the event name, its id and the answer code. They never carry an event body or the credential.

### The 422 answer

The collector lists each problem as one line that starts with the field, for example `{"error":"invalid_event","problems":["data.policy_key: does not match the schema (pattern)"]}` (checked against the real collector). Of each line the sender keeps only the text before the first `:`, and only when it is a short plain name (letters, digits and `_ . [ ] -`, at most 64): here `data.policy_key`. The rest of the line, and any line that does not start with such a name, is dropped, so no value or sentence reaches the row's note or the log. Names under `errors`, `fields` or `details` are read the same way.

## The envelope

| Field | Value |
|---|---|
| `event_id` | UUID version 5. See "Event ids" below. |
| `event_name` | One of the six names below |
| `schema_version` | `"1.0"` |
| `tenant_id` | `HD_EVENTS_TENANT` |
| `product` | `"ria-voice"` |
| `occurred_at` | When the fact became true, India time with its offset, for example `2026-11-20T10:00:00+05:30` |
| `data` | The fields listed for each event below, and no others |

## Keys: no personal data

An event never holds a name, phone number, email, vehicle registration, policy number, call text, recording or comment.

- `policy_key` is `HMAC-SHA256(HD_EVENTS_HASH_SECRET, policy number)` as 64 lower-case hex characters. The policy number is first trimmed, upper-cased, and stripped of spaces and hyphens, so `dm-t 0001` and `DM-T-0001` give the same key, and Ria Renewals gives the same key for the same policy with the same secret.
- `case_key` is the same calculation over this product's call id.

## The events

### `renewal.assigned`

Sent once per renewal, when the policy's group is final, before Ria contacts the customer.

Which renewals: each policy the renewal list import (`import.load` in `src/core/data/import-load.ts`) loads while the setting is on and that is new to the list, or comes back with a new end date; in demo mode, the twelve sample policies when they are seeded (`src/server/demo/index.ts`). Loading the same list again sends nothing.

When: the collector keeps the first `renewal.assigned` of a policy and ignores later ones ("No policy leaves its group after assignment"), so the product sends it only when the group can no longer change (`src/core/calls/holdout.ts`):

- When an administrator has chosen the comparison group's share since the setting was turned on (`pilot.setComparisonGroup`, any value, 0% too), or the share is above 0%, a policy is reported as it is loaded.
- Otherwise the policy waits, and is reported at the first of: an administrator chooses the share (Rules screen, "Comparison group"; while policies wait, a "Confirm the share" button there keeps the share as it is and reports them), or Ria starts the first call to the customer (`startCall` in `src/core/calls/start.ts`). A policy Ria calls is in her group.

Once reported, a policy keeps that group for this end date. A later share applies only to policies not reported yet: Ria never calls a policy reported in the comparison group, and never stops calling one reported in hers (`heldOut` decides both, and the dashboard's counts). The policy record keeps the reported group (`Policy.assignment`, with group `null` while it waits) and the rules keep when the share was first chosen (`Rules.holdoutSetAt`), so nothing waiting is lost when the server starts again. With `HD_EVENTS=off` neither is written, and every policy follows the share as before.

**Choose the share at the start of a pilot, even None.** A policy that waits and is never called is reported only when the share is chosen; until then the dashboard does not count it.

| Field | Where it comes from |
|---|---|
| `policy_key` | The policy number |
| `end_date` | The policy's expiry date from the list |
| `group` | `holdout` when the policy is in the comparison group, otherwise `ria` |
| `assignment_rule_version` | `golden-v1:p<share>`, for example `golden-v1:p10`: the rule that places policies (`src/core/calls/holdout.ts`) and the share of the list it was applied with |

**The holdout group.** This product has one: the comparison group, which Ria does not call. Its share is 0% unless an administrator sets it (0, 10, 20, 30 or 50%). **At the default of 0% every policy is `ria`.**

A policy is assigned once. `assignment_rule_version` names the share that was in force when its group became final, so policies loaded at different times can carry different versions.

### `renewal.contacted`

Sent when the first call for this renewal connects. `channel` is always `voice`.

When: a call's report is applied (`applyReport` in `src/core/calls/outcomes.ts`) and it is the first connected call for the policy. A call nobody answers, a busy line or a voicemail sends nothing. `occurred_at` is the moment the call was answered.

### `renewal.completed`

Sent when a payment is confirmed by the payment gateway or by the insurer's record (`payments.confirm` in `src/core/calls/payments.ts`). The gateway confirms through the signed Razorpay webhook; the insurer's record is the confirmations file an administrator loads.

| Field | Where it comes from |
|---|---|
| `policy_key` | The policy number |
| `closed_by` | Always `voice`. A payment link is only ever opened on one of this product's calls, whatever was sent on WhatsApp before. |
| `completed_at` | When the payment was made: the gateway's time, or noon of the paid-on date in the insurer's file (never later than the moment it was loaded) |
| `basis` | Always `paid` |
| `person_involved` | True when a member of staff took part in this renewal: recorded the payment, wrote a note on the lead, was offered or accepted a handover, was asked to follow up, or stopped a call |
| `total_premium_inr` | The amount of the payment link that was paid |
| `days_after_end_date` | Whole India calendar days from the end date to the payment. **Sent only when the payment was on or after the end date.** For a payment before the end date the field is left out, because the contract does not say a number below zero is accepted. |
| `payment_confirmed_by` | `gateway` or `insurer`: whichever confirmed it |

`net_premium_inr` is never sent: the product does not hold a net premium.

**A payment recorded only by a member of staff sends nothing.** The policy shows as renewed on the screens, but the renewal is reported only when the gateway or the insurer's record confirms it, and then with `person_involved` true. So `payment_confirmed_by` is never `staff`.

If a payment were ever confirmed on a link that did not come from a call, the product would send `renewal.closed` with `renewed_elsewhere` and not claim the renewal. No such link can be made today; the guard is there in case one can later.

### `renewal.closed`

The journey ends with no renewal by this product.

| `reason` | When |
|---|---|
| `opted_out` | The customer asks not to be called: on a call, by a WhatsApp STOP reply, or recorded by a member of staff (`putOnDnc` in `src/core/people/dnc.ts`). Every policy on the same phone number is closed too. |
| `sold` | The customer says on a call that the vehicle is sold, or a person marks the lead lost with "Vehicle sold" |
| `renewed_elsewhere` | The customer says so on a call; a person marks the lead lost with "Renewed with another broker or insurer"; or a list import shows the policy as already renewed |
| `not_interested` | The customer declines on a call, or a person marks the lead lost with "Price too high" or "Customer declined" |
| `wrong_person` | The person who answered says it is a wrong number |
| `handed_to_person` | The call was handed to a person, or ended with an advisor asked to follow up |

Nothing is sent when the renewal is already paid, and nothing is sent twice for the same policy, end date and reason.

Not sent: a lead marked lost with "Could not reach the customer" or "Other" (neither is a reason in the contract); a policy that arrives from the list already marked do-not-call (no journey started here).

### `case.finished`

One case per call that reached the owner: the customer confirmed who they are, or asked for a person. Sent when the call's report is applied.

| Field | Where it comes from |
|---|---|
| `case_key` | The call id |
| `case_type` | Always `renewal_call` |
| `started_at`, `finished_at` | The call's start and end |
| `outcome` | `done`: renewal agreed, another quote chosen, callback agreed, handed to a person, advisor to follow up. `rejected`: not interested, or asked not to be called. `closed`: every other ending (vehicle sold, renewed elsewhere, the line dropped). |
| `person_involved` | True when the call was handed to a person, ended with an advisor asked to follow up, or was stopped by a member of staff |
| `corrected` | Always `false`: the product has no step that corrects a finished call |

### `case.person_action`

Sent when a person accepts a handover that a call raised (`handover.accept` in `src/core/people/handover.ts`). Raising the handover is not yet a person's action; accepting it is.

| Field | Where it comes from |
|---|---|
| `case_key` | The id of the call that raised the handover |
| `action` | Always `takeover` |
| `actor_role` | The shared role of the person: this product's admin is `administrator`, desk is `operations`, posp is `dealer` |

### Never sent by this product

- `renewal.reversed`: the product has no step that cancels or refunds a confirmed payment.
- `case.reopened`, and the actions `correction`, `approval` and `manual_message`: the product has no step that reopens or corrects a finished call, and no message a person approves or writes by hand is tied to a call.

## Event ids

`event_id` is a UUID version 5 over the fixed namespace `bad71089-7f28-48ce-8fa7-9d3c14b3316c` and the text `ria-voice|<tenant>|<event name>|<record>`. The record is made only of keys, never of raw ids:

| Event | Record |
|---|---|
| `renewal.assigned` | policy key, end date, rule version |
| `renewal.contacted`, `renewal.completed` | policy key, end date |
| `renewal.closed` | policy key, end date, reason |
| `case.finished` | case key |
| `case.person_action` | case key, action, the handover's id |

The same fact therefore has the same id however often and whenever it is stated. The outbox stores it once (the id is unique in the table), and if it ever were sent twice the collector answers 200. The end date is part of the record so that next year's renewal of the same policy is a new fact.

## What was not checked

- **The real collector**, beyond the two checks at the top. The stand-in in the tests was written from the ticket's text, so a misreading of the contract would be shared by the code and the stand-in. Before turning this on for a real tenant, send a few events to the real collector over the network and read its answers.
- **A 422 answer of another shape** than the real collector's today. The event is still marked failed with the code; only the field names would be missing from the note.
- **The namespace of the event id.** The contract asks for "a fixed namespace" and gives none, so this product uses its own constant. If the platform expects one shared namespace, change `EVENT_ID_NAMESPACE` in `src/server/hd-events/contract.ts` before the first real event is sent, not after.
- **`days_after_end_date` before the end date.** Left out, as said above. If the collector accepts numbers below zero and wants them, that is a one-line change.
- **`renewal.completed` after `renewal.closed`.** A customer handed to a person (closed with `handed_to_person`) can still pay later through the link from a call. The product then sends `renewal.completed` with `person_involved` true. Whether the collector accepts a completion after a close was not checked.
- **A policy that waits for its group** and is never called is not counted on the dashboard until an administrator chooses the share (see `renewal.assigned`).
- **A lead reopened or a customer taken off the do-not-call list** sends nothing; the contract has no event for a journey that starts again. The earlier `renewal.closed` stands.
- **Answers the contract does not list** (redirects, 404, 429, other 4xx) are tried again for 7 days and then given up. A wrong `HD_EVENTS_URL` therefore shows up as rows that stay `pending` with the code in `last_code`, and as warnings in the log.
- **Events from before the setting was turned on** are not sent. Nothing back-fills renewals that were assigned, contacted or paid while it was off.
- **The hosted demo** is wiped every night and its sample end dates move, so with the setting on it would send a fresh set of `renewal.assigned` each day.
- **Several servers on one database.** The outbox query takes a row so that two senders do not take the same one (`FOR UPDATE SKIP LOCKED`). The tests ran on the built-in database with one server; two servers on PostgreSQL were not tried.
- **No screen or `/readyz` part shows the outbox.** Rows that failed are found in the log and in the table:
  `SELECT event_name, status, attempts, last_code, last_error FROM hd_events_outbox WHERE status <> 'delivered';`
- **Erasing a customer** does not remove that customer's outbox rows. They hold a key made from the policy number, not the number itself, and the events have already left.

## Tests

`test/hd-events/` holds the stand-in collector and the tests: the contract and keys, the settings, each fact at the place it becomes true, the setting off, and every answer of the collector. `npm test` runs them with the rest.
