# Halley Desk · Renewal Voice: design brief and working rules

## What this is
A browser demo of an AI voice agent ("Ria") that calls motor-insurance customers before their policy expires,
for SSG Insurance Brokers in Chennai. It will be presented live to the broker's founder (a chartered accountant
and former insurer CEO) and his operations lead. They judge it as a product they would pay for. The previous
version worked but looked like a generic generated dashboard: system font, blue buttons, identical rounded
cards, filled pills everywhere. The job now is to make it look and feel like a premium, considered product.

Five screens: Renewals due, Reminder schedule, Live call, Leads, Dashboard. All data is fictional sample data.

## The design in one paragraph
A calm renewals desk with one loud thing. The desk is light, quiet and typographic: cool paper, deep plum ink,
hairline rules, generous space, big confident figures. The one loud thing is the live call: a dark plum stage
where Ria's voice shows as a marigold waveform. Marigold is the colour of the voice and appears only on dark
plum. Everything else stays disciplined so that the call is what people remember.

## Tokens (defined in src/css/base.css; use the variables, do not invent colours)
| Role | Variable | Value |
|---|---|---|
| Page | --paper | #f6f5f8 |
| Surface | --surface, --surface-2 | #ffffff, #faf9fb |
| Ink | --ink, --ink-2, --ink-3 | #1e1626, #4a4254, #6f677a |
| Rules | --line, --line-2 | #e6e2ec, #cfc8d8 |
| Brand | --plum, --plum-2, --plum-deep, --plum-soft, --plum-line | #4b1d5e, #3a1549, #2a1035, #f1eaf5, #dccbe5 |
| Voice (dark surfaces only) | --marigold, --marigold-soft | #f5b301, #ffe9a8 |
| Text on dark | --on-dark, --on-dark-2, --dark-line | #f4eef7, #c3b3cd, #4a2d57 |
| Status | --good, --warn, --bad, --cold (+ -soft) | green, ochre, red, slate |
| Chart series | --series-1, --series-1-light | #5b2a72, #cdb9d9 |

Type: `--display` (Bricolage Grotesque) for headings and large figures; `--font` (Hanken Grotesk) for all text;
Anek Tamil renders Tamil automatically. Sizes only from the scale: --t-xs 12, --t-sm 13, --t-base 14, --t-md 16,
--t-lg 20, --t-xl 25, --t-2xl 31, --t-3xl 39. Use `.fig` for big numerals. Figures are tabular. Rupee amounts
use Indian digit grouping (the `inr()` helper).
Space: --s-1..--s-7 (4, 8, 12, 16, 24, 32, 48). Radius: --r-sm 6, --r 10, --r-lg 16. No shadows, except
`--lift` on things that float (toasts, tooltips, menus).

Shared components already restyled in base.css: `.btn` (+ -primary, -sm, -ghost, -danger), `.seg`, `.search`,
`select`, `.pill` (a status mark: coloured dot plus words), tables, `.kv`, `.banner`, `.card`, `.msgphone`/`.bubble`,
toasts, tooltip, guided-demo bar. The shell (dark rail navigation) is done.

## Rules for every screen
1. Do not box everything. Identical rounded cards in a grid are the look we are leaving. Use alignment, space
   and hairline rules first. Use `.card` only where enclosure means something.
2. Status is a dot plus words (`.pill`). No filled pills, badges or coloured chips. Colour is for status only.
3. Marigold only on dark plum. On light surfaces the accent is plum.
4. No ALL-CAPS labels, no small label above every block, no decorative gradients, no emoji, no icons as decoration.
5. Avoid strings joined with middle dots ("A · B · C"). Put separate facts in separate elements or columns.
6. Copy is plain and in sentence case, written for a broker's operations person. No developer words on screen
   (no function names, enum values, "state", "intent id"). A button says what it does.
7. Motion only answers an action, plus the waveform while Ria speaks. Respect prefers-reduced-motion.
8. Works at 1440, 1280, 1024 and 390 px wide with no horizontal page scroll. Visible keyboard focus. Text
   contrast at least 4.5:1.
9. Everything stays in one self-contained file: no network requests, no external fonts or images, no
   alert/confirm/prompt.

## Per-screen direction
**Renewals due** (first screen people see). Replace the four stat boxes with one figures band: large display
numerals, short labels, hairline dividers, no boxes. Turn "days left" into a runway: a short 30-day track with a
marker, coloured by urgency, with the number beside it. Reduce the twelve columns by grouping related facts
(customer with phone; vehicle with registration; insurer with expiry; premium with change against last year and
NCB) while keeping every required fact visible: name, vehicle, registration, insurer, expiry date, days left,
last-year premium, renewal premium, NCB %, language, status. Row actions are quiet and sit on one line. The
do-not-call customer is clear without shouting.

**Reminder schedule.** The cadence is a real sequence, so draw it: a horizontal 30-day line from T-30 to expiry
with the call and message steps placed on it and a "today" marker, then the step details beneath. Keep the
customer list as a quiet index on the left. Message templates: readable preview, variables marked with a plum
underline (not highlighter yellow), English and Tamil.

**Live call** (the signature screen; spend the boldness here). A dark plum call stage across the top of the
call panel: customer name in large display type, masked number and vehicle beneath, a large tabular timer, a
status lamp, and a real waveform (two dozen or more bars in marigold) that moves only while Ria is speaking and
rests as a flat line while she listens. The transcript below reads like a call, not a chat app: Ria and the
customer are clearly different, and system events (pre-dial checks, payment link requested, outcome saved) are
quiet inline notes, not pills. The response tray ("you play the customer") is tidy, with keyboard hints. The
right column (call data, guardrails, live insights, messages sent, call summary) should read as one panel with
ruled sections, not five boxes. The call summary at the end is the payoff: outcome, what happened, next action,
owner.

**Leads.** Four lanes (Hot, Warm, Cold, Closed) with a lane header that carries the temperature mark, count and
premium total. Lead cards are flat with a hairline, the timing line ("Payment link sent today, 4:05 PM") is a
status mark, and the owner sits at the bottom. A newly added lead is briefly ringed in plum.

**Dashboard.** A figures band for the six headline numbers (no boxes). Charts in the plum series with thin,
precise marks: calls per day, outcome breakdown, renewal funnel. A compact recent-calls table. Nothing glows.

## How the code is organised
```
src/shell.html            page shell (design lead)
src/css/base.css          tokens + shared components + shell (design lead)
src/css/responsive.css    shell breakpoints (design lead)
src/css/<view>.css        one per screen (view team)
src/js/core.js            config, data, utilities, speech (shared; do not edit)
src/js/engine.js          call engine and transcript markup (call team)
src/js/outcomes.js        messages, summaries, call wrap-up (shared; do not edit)
src/js/shared.js          statusPill, daysPill, linkify (shared; do not edit)
src/js/<view>.js          render functions for one screen (view team)
src/js/shell.js           counts, tabs, guided demo, event handlers, start-up (design lead)
tools/build.py            assembles everything into one HTML file
tools/run-test.js         functional test (16 call paths, guided demo, phone width)
tools/shots.py            screenshots of every screen at 1440 and 390 px
```

## Working rules for view teams
- You work in your own sandbox copy. Edit only the files you own. Other files are read-only for you, even if
  you see something you would change; report it instead.
- Scope your css under your screen (`#view-renewals …`) so it cannot leak into other screens. New class names
  take your prefix (rn-, sc-, cl-, ld-, db-). You may stop using old classes inside your screen, and you may
  delete old rules from your own css file.
- If you need status or days-left markup that differs from `statusPill()` / `daysPill()`, write a local helper
  in your own js file with your prefix. Do not change shared.js.
- Keep every element id and every `data-*` attribute your screen currently emits: the event handlers in
  `src/js/shell.js` (section "Events"), the guided demo and the test all find elements by them. Keep global
  function names and signatures. Do not change sample data, call logic, outcomes or wording of Ria's lines.
- Build: `python3 tools/build.py src dist/index.html`
- Screenshots: `python3 tools/shots.py $PWD/dist/index.html $PWD/dist/shots` then open the PNGs with the Read
  tool and look at them critically. Iterate at least three build-and-look rounds. Check 1440 and 390 px.
- Test (about 4 minutes): `DEMO_FILE=$PWD/dist/index.html SHOT_DIR=$PWD/dist/shots NODE_PATH=$(npm root -g) node tools/run-test.js`
  It must finish with "console errors/warnings: none" and no ASSERT failure.
- Before you finish, look at your screen once more as the broker's founder would and remove one thing that is
  only decoration.

---

# Round 2 decisions (after the independent design and QA reviews)

Read `review1/design-findings.md` and `review1/qa-findings.md` for the full findings. These decisions apply to every screen.

**One colour language.** Use the helpers in `src/js/shared.js` and nothing else for status colour:
`toneClass(tone)`, `outcomeTone(outcomeKey)`, `leadTone(lead)`, `statusTone(statusText)`, `outcomeMark(outcomeKey)`, `statusPill(statusText)`.
Tones: hot = plum, warm = ochre, cold = slate, won = green, lost = grey (ink-3), stop = red. Red means do-not-call and errors only.
A renewal that was agreed is plum, never red. A closed lead that was lost is grey, never green. A premium change is ink-2 with a sign,
never red or green. Days-left urgency is ochre at 7 days or fewer and neutral otherwise. The classes `p-bad`, `p-good`, `p-warn`,
`p-accent` are legacy; do not use them.

**Type.** Sizes only from the scale (12, 13, 14, 16, 20, 25, 31, 39). No 11, 11.5, 15 or 19 px. Table data is 14 px; 13 px only for
secondary lines; 12 px only for captions. Weights 400, 500 and 600 only.

**Figures bands** (Renewals, Dashboard): numerals in `.fig` at 39 px (`--t-3xl`), weight 600, ink; the rupee sign inline at the same
size; label 13 px weight 500 below; detail line 12 px ink-3. A figure may flash plum when it changes but returns to ink. Leads lane
totals use 25 px.

**Tables** are open on the paper: header text 12 px ink-3 over a 1 px ink rule, hairline rows, no card around the table.
Cards are for the call panel and lead cards only.

**Empty states**: one pattern, the `.empty-note` class in base.css: a plain sentence and a next step, left aligned, no dashed box.

**Copy.** No demo-mechanics wording on screen ("simulated", "scripted", "demo override", "masked", "understood as", "made in this
demo"). Use "Heard as", "number hidden", "Mark as paid". Write "30 days before expiry" in headings; "T-30" only as a secondary tag.
No middle-dot strings. Template variables are shown as plain words with a plum underline: use `varWords(name)` from shared.js.

**Data.** The sample data was rebuilt: every lead and past call belongs to a policy on the Renewals list, plus two closed leads for
customers who have left the list. Dashboard figures are an illustrative cycle for a book of 132 policies and reconcile
(agreed = paid + awaiting payment). Do not change sample data or the figures' arithmetic; report anything that does not add up.

**Payment links** now look like `https://pay.example/r/00107-1037` (a reserved, non-working address on purpose).

## Round 3 decisions (binding)

Made by the design lead after the second independent review (`review2/design-findings.md`, findings N1 to N24).

- **Sample data.** Premiums now fit the vehicle class and no-claim bonus, each policy carries an insured value (`p.idv`), other quotes vary by policy, phone numbers are hidden as `98XXX XX417`, and the payment link is `https://pay.halleydesk.com/r/ABC123` shown as text (never a live link). There is no invented phone number anywhere: the voicemail and the messages say "call us back on this number" or "reply to this message".
- **A chosen quote** sets `p.agreed = { ins, premium }`; every screen shows that premium as the amount to collect.
- **Status vocabulary** comes from `statusWords()` in `shared.js`: "Callback booked", "No answer, reminder sent", "Payment link sent", "Payment link sent (other insurer)". "Reminder sent" is neutral, not ochre.
- **Past reminders** on the schedule each have a call in the call log.
- **Calling hours.** Outside hours Ria does not dial by default. Tests and screenshot scripts set `CONFIG.enforceCallingWindowInDemo = false` after loading.
- **Call language** defaults to the customer's preferred language.
- **Voice.** Ria's lines play from recordings made with a neural voice (English and Tamil). The browser voice is only a fallback, so no screen may say "Tamil shown as text" when recordings are present.
- **No receipts we cannot back.** Do not show "Delivered" or "Read" for messages; show the time only.
- **Structured moments stay in view.** The quote card and the handover card must be fully visible when they appear and when the call ends, at every width.
- **Phone layout.** Below 600 px a board shows one lane at a time; the call result and the stage are brought into view when a call ends; the demo menu never covers the tabs.

## Round 4: enterprise build (binding)

A five-person buyer panel (operations, compliance, finance, renewal desk, IT) used version 3. Their reports are in `panel1/*.md`. All said "would pay for a pilot if conditions are met". This round builds what a demo can show of those conditions. Three owners work in parallel; nobody edits a file they do not own.

**Never change** Ria's or the customer's spoken wording (`LINES`, `INTENTS`, slot wording, `speechText`), `src/voice/`, `src/js/voice.js` or `tools/voice/`: the lines are recorded. Do not add network requests, alert/confirm/prompt, or claims about certifications, customers, prices or live integrations. Anything the demo cannot really do is described as what the live service would do, in plain words, once.

**Shared contracts** (defaults are in `src/js/shared.js`; the owner replaces them by declaring the same function name in their own file):

| Function | Owner | Meaning |
|---|---|---|
| `currentUser()` → `{ name, role }` | People | Who is working. Roles: `admin`, `desk`, `posp`. |
| `can(action)` | People | Permission check: `rules`, `import`, `export`, `pay`, `reassign`, `undoDnc`, `seeAll`, `allowOutsideHours`. |
| `audit(action, text, policyNo)` | People | Adds an entry to `S.audit` (ISO time, user, role, action, text, policy). Every module calls it for anything a person does. |
| `seesPolicy(p)` | People | Per-owner visibility. Every list filters with it. |
| `transferTarget(p)` | People | Who takes a live handover for this policy (the owner by default, a backup if set). |
| `payable(p)` | Money | Premium to collect on a policy. |
| `recordPayment(leadId, { ref, method })` | Money | Records a payment with a reference; replaces the bare "mark paid". |
| `moneyRules()` | Data | The broker's own figures from Rules: brokerage %, cost per connected minute, pilot fee. Never pre-filled with invented values. |
| `noCallWord(p)` | Lead | Why Ria may not call this policy now ('' if she may). Includes an open payment link, a person handling it, and `p.paused`. |

**Data model additions** (agree on these names):
- Policy: `p.owner` is `p.agent` (never changed by a transfer); `p.paused = { by, at } | null`; `p.link = { id, amount, ins, sentAt, status: 'open' | 'paid' | 'replaced' | 'expired' } | null`; `p.holdout = true` for the comparison group.
- Lead: `l.agent` is the owner and is not overwritten by a transfer; `l.handler` (who took a handover); `l.notes = [{ by, at, text }]`; `l.lost = { reason, by, at } | null`; `l.payment = { ref, method, by, at, source: 'staff' | 'gateway' } | null`; `l.history = [...]` (earlier outcomes on the same policy are kept, never overwritten).
- State: `S.audit = []`, `S.user = { name, role }`.

**Tests.** `tools/run-test.js`, `tools/feat-test.py`, `tools/import-test.py`, `tools/voice/voice-test.py` must pass. Update a test only when the product behaviour it checks has deliberately changed, and say so in your report. Tests and screenshot scripts set `CONFIG.enforceCallingWindowInDemo = false` and open `#demoMenu` after loading.

## Live mode (the product)

The same screens now run on the server. What changed from the rules above, and only this:
- The page is built into separate files (`index.html`, `app.css`, `app.js`, fonts) by `tools/build-web.mjs`; nothing is inline, because the server's Content-Security-Policy allows no inline script and no `<style>` element. Rule 9 now reads: requests only to the page's own server, never anywhere else; still no alert, confirm or prompt.
- Copy rule 6 still holds. The demo-only wording ("sample data", "nothing is dialled", "in this demo") is gone; where something is not connected the screen says so once, in the server's words.
- A refusal from the server is shown next to the control that asked, in red text (`.lv-err`), until the screen re-draws.
- See `docs/WEB.md` for how live mode works.
