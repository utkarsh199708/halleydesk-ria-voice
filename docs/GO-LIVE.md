# Go-live checklist

For the broker and Halley Desk. Work through it in order, before the first real call. Each item says who does it and how both of you confirm it is done. Tick an item only when its "Confirm" line has been seen with your own eyes, not when someone says it is done.

Before item 1: the server is deployed and answering at its https address (`docs/RUNBOOK.md`, section 1), and `VOICE_MODE` is still `simulated`. Calls are switched to real only in item 4.

**Script approval is on from the first start.** Outside demo mode the server saves its first rules with script approval required (`Script approval: Required` in the start-up log and, for an administrator, in `/readyz`). Until an administrator approves a language's script on the **Script and consent** screen, Ria dials nobody and sends no message in that language, whatever else is set: a call is closed with the reason "No call language has an approved script" in the Activity log, and a queued message is marked not sent. That is intended. Approve English (or the language of the test) for item 4, and every other language only through item 8.

| # | Item | Who |
|---|---|---|
| 1 | Carrier account and the broker's 1600-series caller id | Broker, with Halley Desk |
| 2 | The server can be reached by the carrier | Halley Desk |
| 3 | Speech provider key, with credit | Halley Desk |
| 4 | A test call to a staff phone | Halley Desk and one staff member |
| 5 | The renewal list, with do-not-call and consent columns | Broker |
| 6 | The team's accounts | Broker's administrator |
| 7 | Rules: calling hours, call limit, handover desk and backup | Broker's administrator |
| 8 | Languages, each approved before it is enabled | Broker's compliance lead and a native speaker |
| 9 | WhatsApp Business templates | Broker |
| 10 | SMS DLT templates | Broker |
| 11 | Where the customer pays | Broker |
| 12 | Comparison group for the pilot | Broker and Halley Desk |
| 13 | The three figures for the dashboard | Broker and Halley Desk |
| 14 | Backups running, and a restore drill done | Halley Desk |
| 15 | A named person to call if something goes wrong | Both |
| 16 | First day: a small batch, with a person listening | Both |

## 1. Carrier account and the broker's 1600-series caller id

**Who:** the broker opens or confirms the carrier account (Twilio-style, Plivo, Vobiz or Exotel; `docs/TELEPHONY.md`) and has the 1600-series number provisioned by their telecom operator and routed to that account. Halley Desk enters the account values in the env file.
**Why:** insurance intermediaries regulated by IRDAI are directed to make service and transactional calls from 1600-series numbers. Whether this applies to this broker's calls, and the exact rule, is for the broker's compliance lead to confirm.
**Confirm:** the carrier's console shows the number active for outbound calls on this account; `CALLER_ID` in the env file is that number in the form `+911600123456`; the Rules screen shows the same number. 1600 numbers are outbound only, so customers who call back reach a different number: the broker decides what answers it.

## 2. The server can be reached by the carrier

**Who:** Halley Desk.
**Do:** `PUBLIC_URL` is the exact https address the carrier will call; ports 80 and 443 are open; the proxy passes WebSocket upgrades on `/voice/*` (the supplied Caddy file and nginx example do). For Vobiz, set authentication on the callback addresses in its console; for Exotel, set the webhook secret and restrict by address range (`docs/RUNBOOK.md`, section 1.7).
**Confirm, from a machine outside your own network (a phone on mobile data will do):**

```
curl -i https://<host>/healthz                              # 200
curl -i -X POST https://<host>/voice/<carrier>/status/test  # the app answers (403 expected); a timeout, 502 or a proxy 404 means the path is not reaching the app
```

The second check needs `VOICE_MODE=native` with the carrier settings in place; with `simulated` the voice routes answer 404 by design. The real confirmation of item 2 is item 4.

## 3. Speech provider key, with credit

**Who:** Halley Desk.
**Do:** put `SARVAM_API_KEY` in the env file (never in a message or a repository). Check the balance in the Sarvam dashboard against the first week's expected calling. As an estimate only, a connected minute costs about Rs 1 to 1.7 in speech and voice, and the Dashboard screen shows the measured figure once calls have run.
**Confirm:** the dashboard shows credit; `docker compose logs app` shows no complaint about the key at start; `/readyz` lists the voice part as connected. (`tools/voice-smoke.ts --dry-run` prints what a trial would cost before spending anything.)

## 4. A test call to a staff phone

**Who:** Halley Desk starts it; one staff member answers on a real mobile phone, preferably on the network most customers use.
**Do:** set `VOICE_MODE=native` and the carrier values, restart. Have an administrator approve the English script on the Script and consent screen (read it first: it is what the staff member will hear). Put only staff numbers in a test list (marked `n` for do not call, with call consent `y`), set the Rules calling hours so that now is inside them, start one call from the Live call screen.
**Confirm, all of these:**

- The phone rings and shows the broker's 1600-series number.
- Ria's first sentence says she is an AI assistant, and she says the call may be recorded before any personal detail.
- She asks who is speaking before any policy detail.
- Say "I want to speak to a person": the call is handed over to the desk, or the handover is raised (with Exotel it is raised and the call ends, because that carrier cannot transfer).
- The Call log shows the call with its transcript and its checks; the Activity screen shows it in plain words; `docker compose logs app` shows no error.
- Sound is clear both ways and the pauses before she answers are tolerable. Make the call from two phones. If it is not good enough, do not go on: tell Halley Desk what you heard.

## 5. The renewal list, with a do-not-call column and consent columns

**Who:** the broker prepares the file; an administrator loads it (Renewals due, the import).
**Do:** download the template from the import screen and use its column names. The columns that matter here:

| Column | Meaning |
|---|---|
| `do_not_call` | `n`, `no`, `false` or `0` means Ria may call. Anything else, and a blank, means do not call. A file with no such column loads everyone as do not call. |
| `consent_call` | `y` or `n`. If the column exists, anything but `y` means do not call. |
| `consent_whatsapp`, `consent_sms` | `y` or `n`. Without consent for either channel no payment link can be sent. |
| `consent_call_source`, `consent_call_date` (and the same for WhatsApp and SMS) | Where and when each consent was given. Shown in the consent register. |
| `assigned_agent` | The owner. It must be spelled exactly like the owner's account name (item 6), or a POSP will not see the customer. A blank goes to the renewal desk. |
| `preferred_language` | A language that is enabled (item 8). |

**Confirm:** the import summary shows how many were loaded, how many are do not call and why, and how many were rejected (download the rejected rows and fix them). The count of customers Ria may call matches what the broker expects. Open five customers at random and check their consent and do-not-call state against the broker's own register. The broker is responsible for the register being right and for any national do-not-disturb checks; the product only follows what the list says.

## 6. The team's accounts

**Who:** the broker's administrator (the first administrator already exists from the deployment).
**Do:** one account per person with the role they need: administrator (everything), renewal desk (sees every customer, exports, records payments), POSP (sees only their own customers). No shared logins. Give each person their first password in person or over a call, not in the same message as their email address; they must choose their own at first sign-in. The account name must match the owner name in the list.
**Confirm:** each person has signed in and changed their password (the account list shows no "must change password"); one POSP signs in and sees only their own customers; a person who has left is switched off.

## 7. Rules: calling hours, call limit, handover desk and backup

**Who:** the broker's administrator, on the **Rules** screen.

| Rule | Set to | Why |
|---|---|---|
| Calling hours | The broker's own window inside 9 AM to 9 PM India time. Start narrower than the legal limit. | Outside the window nothing is dialled. |
| Call limit | Calls per customer per cycle (every dial counts, answered or not), attempts per reminder, and hours between attempts | Stops the same customer being called too often |
| Handover desk and backup | Two named people who will be at their desks during calling hours | When a customer asks for a person, the desk is told; if nobody accepts within the wait time, the task goes to the backup as urgent |
| Broker name and Ria's name | As the customer will hear them | Spoken in the first sentence |

**Confirm:** the Rules screen shows the values and the Activity log records who set them; both desk people know they are the handover desk and have the screen open during calling hours.

## 8. Languages: enabled only after approval

**Who:** the broker's compliance lead and a native speaker of each language.
**Do:** for each language the broker wants (English and Tamil are enabled by default; the other languages are drafts for review, with a review sheet per language in `docs/langs/`): the native speaker reads the whole script and the messages in that language on the **Script and consent** screen and signs off the wording; the compliance lead agrees it is acceptable to say to customers; an administrator approves that language there. The screen shows the version approved; any change to the wording or the Rules that the script uses makes it need approval again.
Only then add the language to the enabled languages in Rules.
**Confirm:** for each enabled language, the Script and consent screen shows "approved" with a name and a date, at the current version; the Activity log has the approval. Languages not on this screen as approved stay off. Assamese has no suitable voice yet: keep it off. The product refuses real calls and messages in a language whose script is not approved at its current version, and the language a customer may switch to on a call is limited to approved ones; do not switch script approval off on the Rules screen.

## 9. WhatsApp Business templates

**Who:** the broker, in their WhatsApp Business (Meta) account.
**Do:** register and get approved a template for each message the product sends, in each enabled language: payment link, missed call, callback confirmation, renewal confirmation, quote details. The wording is the text in the language packs (`src/core/langs/<code>.ts`, `messages`), with the placeholders the product fills: customer name, broker name, vehicle, last four of the registration, insurer, premium, expiry date, payment link, callback time. Then set `WHATSAPP_PROVIDER=meta` and the four Meta values, and enter the webhook address in Meta's settings (`docs/RUNBOOK.md`, section 1.7). A payment-reminder template is not in the packs yet.
**Confirm:** each template shows "approved" in Meta; send one test message of each kind to a staff phone and read it; reply to it from the phone and see the reply appear against the customer. Until this is done leave `WHATSAPP_PROVIDER=log`: messages are written to the log and nothing is sent, and the product says "not connected".

## 10. SMS DLT templates

**Who:** the broker, through their SMS operator.
**Do:** the broker's entity, sender id (header) and the content templates for the same five messages are registered on the operator's DLT platform and approved. Put the gateway address, key, sender id and DLT entity id in the env file and set `SMS_PROVIDER=http`.
**Confirm:** the operator shows each template approved; one test SMS of each kind arrives on a staff phone from the right sender id; its text matches the approved template. Until then keep `SMS_PROVIDER=log`.

## 11. Where the customer pays

**Who:** the broker.
**Do:** decide the payment page: the insurer's own or the broker's page (`PAYMENT_PROVIDER=manual`, with `PAYMENT_LINK_BASE` as the https address the link id is added to), or Razorpay (`PAYMENT_PROVIDER=razorpay` and its three values). The customer enters card or bank details only on that page, never to Ria.
**Confirm:** a test link opens the right page for the right amount; the person on the desk who records payments knows how a payment is marked paid (recorded by hand with `manual`, by the provider's confirmation with Razorpay).

## 12. Comparison group for the pilot

**Who:** the broker and Halley Desk agree; an administrator sets it in the pilot section of the **Dashboard**.
**Do:** choose the share of customers Ria will not call, who are renewed by the team as before, so results can be compared fairly. The choices are 0, 10, 20, 30 or 50 percent. Decide it before the first call: changing it later changes who is in the group. Say in writing what will be compared and for how long.
**Confirm:** the Dashboard shows the percentage and how many customers are in the group; the customers in it show as "comparison group" and are not dialled.

## 13. The three figures for the dashboard

**Who:** the broker gives them; an administrator enters them on the Rules screen.

| Figure | What it is |
|---|---|
| Brokerage | The broker's brokerage as a percent of premium |
| Cost per minute | What a connected minute costs the broker, in rupees, as agreed with Halley Desk, or measured |
| Monthly pilot fee | The pilot fee in rupees |

Nothing is assumed: the product has no default for money, and the Dashboard says that nothing is assumed until they are entered in Rules. Do not enter an estimate you have not agreed.
**Confirm:** the Dashboard shows the money figures, and the Activity log shows who entered them.

## 14. Backups running, and a restore drill done

**Who:** Halley Desk.
**Do:** schedule `deploy/backup.sh` every night; copy the files off the server; store `DATA_KEY` and a copy of the env file in a password manager that is not the server; run `./restore.sh --drill` on a real backup (`docs/RUNBOOK.md`, section 4).
**Confirm:** a pair of new files exists dated today, a copy sits off the server, the drill ended with "Drill passed", and a second person knows where the key is kept.

## 15. A named person to call if something goes wrong

**Who:** both sides write it down.
**Do:** for the first two weeks, one named person at the broker and one at Halley Desk, each with a mobile number, who can decide to stop calling. Agree who may stop calling alone (`docs/RUNBOOK.md`, section 7: it takes one step at the carrier, or `docker compose stop app`). Agree who talks to a customer who complains, and who informs the broker's compliance lead.
**Confirm:** the two names and numbers are on a page both sides have; each person has read section 6 and section 7 of the runbook; each has the carrier console and server login they would need.

## 16. First day: a small batch, with a person listening

**Who:** both sides, together, in the same room or on one call.
**Do:**

1. Set `VOICE_MODE=native` (item 4 did this) and load only a small batch: 10 to 20 customers who have all been checked by hand (item 5), with `MAX_CONCURRENT_CALLS` at 1 or 2. Make sure the Rules window is open.
2. One person watches the Live call screen and listens to each call as it happens; another watches the Activity screen and the server log.
3. After each call read the transcript and the checks in the Call log.
4. Stop at once (`docs/RUNBOOK.md`, section 7) if Ria says anything not in the approved script, calls a customer who should not be called, calls outside the hours, a customer sounds distressed or confused about who is calling, a handover is missed, or the sound is poor.
5. At the end of the day review every call, every handover and every message together, note what to change, then decide the next batch. Widen slowly: a larger batch only after a clean day.

**Confirm:** at the end of the day the broker and Halley Desk both say, in writing, whether to widen, hold or stop, and the reason. The first week's measured cost per minute is compared with the figure in item 13.
