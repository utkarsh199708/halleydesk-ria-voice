# Build brief (binding for everyone working in this repository)

Read this, then `docs/ARCHITECTURE.md`, then `src/core/kernel.ts`, before anything else.

## What we are building

The real product behind a finished demo. The demo is a single offline web page that simulates an AI voice agent ("Ria") making motor-insurance renewal calls for an insurance broker in India. It is complete as a demonstration: screens, call script in English and Tamil, outcomes, leads, tasks, compliance records, dashboard, rules, import and export. It has no server and dials nobody.

This repository is the working product: a server with a database and a live voice runtime that makes real calls, and the same screens on top. **The demo is the specification of behaviour.** Port its behaviour faithfully. Where the demo does something only because it is a demo (seeded history, fake clocks, an "illustrative book of 132 policies", guided-demo paths, on-screen wording about being a demo), leave it out and say so in your report.

| Where | What |
|---|---|
| `/home/claude/ssg/premium/src/js/*.js` | The demo's source: the behaviour to port. Read-only. |
| `/home/claude/ssg/premium/DESIGN.md` | Design and wording rules of the demo. Read-only. |
| `/home/claude/ssg/renewal-voice-agent-spec.md` | The written product spec for the voice agent (flow, outcomes, cadence, guardrails). Read-only. |
| `/home/claude/ssg/premium/tools/voice/.work/lines_en.json`, `lines_ta.json` | Every line the demo can speak, per sample policy and call path. Parity data. Read-only. |
| `/home/claude/ssg/product` | This repository. Work only in the paths you own. |

Never edit anything under `/home/claude/ssg/premium` or `/home/claude/ssg/out`.

## Fixed technical choices

- Node.js 22, TypeScript (strict), ES modules (`"type": "module"`, `module: NodeNext`: relative imports end in `.js`).
- Tests: vitest (`npx vitest run <path>`). Type check: `npx tsc --noEmit -p tsconfig.json`. Both must pass for your paths before you report. Do not leave type errors in files you own; if another owner's file fails to compile, do not fix it, mention it.
- Dependencies already installed: fastify, @fastify/cookie, @fastify/static, @fastify/websocket, pg, @electric-sql/pglite, pino, ws, zod, tsx, typescript, vitest. Add a dependency only if you cannot reasonably do without it; list it in your report with the reason. No dependency may phone home or need a licence key.
- No network access in unit tests. Anything that talks to a provider is behind an interface with a fake for tests.
- The core (`src/core`) is pure: no IO, no `Date.now()`, no `Math.random()`, no `process.env`. Time comes in as `now: Date`; randomness and ids come from the `Store` or are passed in.

## Rules of the domain that every part must respect

- **India time.** Every time shown or exported is India time (UTC+05:30). Stored times are ISO strings with the `+05:30` offset. Never use the machine's local zone.
- **Money** is whole rupees in integers. Indian digit grouping when shown (1,44,170).
- **Phone numbers** are personal data. Records and logs hold only the masked form `98XXX XX417`. The full number exists in exactly one place (an encrypted store owned by the server) and is handed only to the dialler and the message sender. Never log it, never put it in an error message, never return it from the API.
- **Do not call means no contact on any channel**, by Ria or by the team, and it fails closed: a customer with no usable do-not-call answer is treated as do not call.
- **Ria says only approved lines.** She says she is an AI assistant in her first sentence, says the call may be recorded before any personal detail, confirms who she is speaking to before any policy detail, never takes card numbers, OTPs or passwords, never offers a discount, and hands over to a person when asked. These are not settings.
- **Calling hours**: the broker's own window inside the legal outer limit of 9 AM to 9 PM India time. Outside it nothing is dialled.
- **Nothing is assumed about money.** Brokerage, cost per minute and fees come from the broker's own figures or from measured usage, never from invented defaults.
- **Honest wording.** No claims of certifications, customers, accuracy percentages or live integrations that do not exist. Where something is not connected, the product says "not connected" once, plainly. No marketing language anywhere, including code comments and documents.

## How to write the code

- Small modules with one job; exported functions typed; no `any` except at a boundary with a comment saying why.
- Comments say why, not what. No commented-out code, no TODO left as a silent stub: if something cannot work without an account or key, throw a clear `NotConfiguredError` naming what is missing and document it.
- Errors a user can cause are `CommandError` with a plain-language message that says what to do. Errors of the system are logged with context and without personal data.
- Validate every input that crosses a boundary (HTTP body, CSV, webhook, provider response) with zod or explicit checks.
- Names in plain English matching the screens ("handover", "do not call", "comparison group"), not invented jargon.
- Each command is defined with `defineCommand` from `kernel.ts`, has a zod schema, checks permissions through its `allow` list, records an Activity entry with `ctx.audit` in the words the Activity screen uses, and records side effects with `ctx.effect` instead of doing them.

## Tests

- Every module you write has tests beside it (`*.test.ts`) or under `test/`. Test behaviour, including the refusals (what must not happen), not implementation details.
- Use the in-memory store from `src/core/testing` (the Call core owner writes it early; if it is not there yet when you need it, write your tests against the `Store` interface with a tiny local fake and switch later).
- Fixed clocks: tests pass a `now`. No test depends on today's date.

## Working with the other owners

- You own only the paths listed for you. Do not create files elsewhere and do not edit `kernel.ts` or another owner's files. If you need something from another owner that is not there yet, code against the interface, note the assumption in your report, and move on.
- `src/core/types.ts` is written by the Call core owner as their first step. If you need a field on a shared record that is yours to define (for example the People owner's `paused` or `handler`), add it in your own `src/core/types.<area>.ts` with TypeScript declaration merging, for example:
  ```ts
  declare module './types.js' { interface Lead { handler?: string | null } }
  ```
- Each area exports its commands as an array (`export const commands: CommandDef[]`) from its own index file. The lead assembles the registry.

## Your report (the last thing you write)

Plain language, no headings beyond these, under 500 words:
1. What you built, as a list of files with one line each.
2. Test evidence: the exact commands you ran and their pass and fail counts. If anything fails, say which and why.
3. Where you departed from the demo's behaviour, and why.
4. What the other owners and the lead must know (assumptions, things you need, risks).
5. What is not done.

Do not say something works unless you ran it.
