# Voice agents and API connections

Two screens in the left menu, for the administrator (the desk team sees them read only):

- **Voice agents**: every agent Ria can run, with its status (live version, draft), languages and the last
  7 days' calls. **New agent** creates one; **Open** goes to the builder.
- **API connections**: HTTP endpoints defined once and used by agents, and language-model endpoints.

## Agents, drafts and versions

Each agent has one **draft** you edit (saved automatically) and numbered **published versions**. Real calls use the
**live** version; **Test call** in the builder can run the draft in your own browser (administrator only).
**Publish** freezes the draft as the next version and makes it live; it is refused while a section shows "Fix".
**Versions** lists every version; **Roll back** makes an older one live again. **View changes** shows what the draft
changes against live; **Discard draft** goes back to live.

Two kinds of agent:

| Mode | What Ria says | Used for |
|---|---|---|
| Scripted | Only the approved lines of the script (Script and consent screen) | Motor renewals (today's script) |
| Prompted | Her own sentences from your prompt, with a language model and your API connections as tools | Support and other processes |

Rules that are not settings: Ria says she is an AI assistant in her first sentence and that the call may be
recorded; she never asks for card numbers, OTPs or passwords, never promises a discount or a claim; she hands over
to a person when asked; a customer can ask not to be called again on any call. In prompted mode these rules are
added to every prompt (shown read only in the Prompt section) and every sentence the model writes is checked
before it is spoken.

## Builder sections (in call order)

| Section | What you set |
|---|---|
| Overview | Name, purpose (renewals, support, collections, other), mode, description, tags, default agent for renewal calls |
| Voice and models | Languages and the default one; speech to text (provider, model, mode, key terms); understanding; language model (an API connection of kind Language model, or the server's own `LLM_*` settings); voice (model, speaker, pace) |
| Inputs | Values the call uses: from the customer list, fetched from an API at call start (with a time limit and what to do if it fails), or fixed |
| Script / Prompt | Scripted: the approved lines per language (read only). Prompted: the opening line, the prompt with `{{variables}}`, the closing line, a preview |
| Conversation | Wait after the customer stops, interruptions, silence prompts, longest call, a filler line while a tool runs |
| Tools | Prompted: which API connections the model may call; handing over to a person |
| Transfer | Cold or warm, to the team number or a number from the customer's row, lines before and if nobody answers, fallback |
| After call | Fields the model fills at the end of a call (what the customer said, its assessment) and an API connection the results are sent to, signed |

## Voice settings: making Ria sound natural

- **Speaker.** Keep one speaker for every language: a person does not change voice when the customer moves from
  English to Hindi. Ishita on Bulbul v3 (the default, `TTS_SPEAKER=ishita`) is the voice of the recorded pack, so
  recorded and live lines match; Sarvam recommends her for English and Tamil. For a Hindi-first agent Sarvam
  recommends Priya or Suhani.
- **Pace.** 1.0 (the default). Sarvam's guidance: 1.0 for conversational agents, 1.1 to 1.2 for notifications and
  IVR menus, 0.8 to 0.9 for teaching.
- **What is not set here.** Bulbul v3 also takes temperature (default 0.6), pitch (default 0) and loudness (default
  1.0); the product sends none of them, so Sarvam's defaults apply. Sarvam publishes no advice for changing them.
- **Hinglish and Sarvam.** Sarvam says Hindi written in Roman letters ("Aapka order confirm ho gaya hai") is spoken
  noticeably worse than the same words in Devanagari. Listen to a Hinglish test call before using it with
  customers.
- **No Sarvam key (`SPEECH=offline`).** Lines without a recording are spoken by the browser on the call stage; see
  "Making Ria sound natural" in `RUN-DEMO-WINDOWS.md` (Microsoft Edge has the most natural voices).

## API connections

Method, URL, headers, sign-in (none, bearer token, own header, basic), a key (stored encrypted on the server, never
shown again), time limit and parameters. **Test** runs it once with sample values and shows the answer. Addresses on
private networks are refused, redirects are not followed, answers are cut at 64 KB, and outside demo mode only
https is allowed. Results sent after a call carry `X-Ria-Signature: sha256=<HMAC of the body>`; the administrator
gets the signing key from `POST /api/connections/signing-key`.

A language-model connection (kind Language model) takes an OpenAI-compatible base URL (for example Sarvam's
`https://api.sarvam.ai/v1`), the model name and the key.

## Writing a good prompt

A prompted agent says what the language model writes, on a phone line, to a customer who cannot scroll back. The
sample "Customer support" prompt (`SUPPORT_PROMPT` in `src/core/agents/sample.ts`) follows the points below; read
it next to this section. Its simulated evaluation, with 20 example calls, is in
`docs/prompt-evals/support-v2.md`.

**What the model receives.** Your prompt with the `{{variables}}` filled, then "Call details" (every built-in
variable that has a value: `customer_name`, `first_name`, `policy_no`, `vehicle_no`, `insurer`, `premium`,
`expiry_date`, `agent_name`, `company`, and your inputs), then "Languages you may speak on this call", then the
fixed rules shown read only in the Prompt section. The fixed rules come first when they disagree with your prompt,
so do not write against them: they already say to connect a colleague when asked, to say a short goodbye before
ending, and never to read out a phone number.

**Order the prompt like this.**

1. **Who and why**, in two or three sentences: who Ria is on this call, who the customer is, what she can and cannot
   do ("you cannot change a policy, send a message or take a payment during the call: the team does it after").
2. **How she speaks**: one to three short sentences a turn, one question a turn, an acknowledgement that changes
   ("Sure.", "Got it.", "जी, बिल्कुल।"), read details back before noting a request, amounts as ₹14,250 and dates as
   15 January 2027.
3. **Language**: reply in the call's language. The call moves into Hindi, Hinglish or Tamil when the customer
   speaks it, and the model is then told "(The call now continues in the language with code hg ...)". Tell the
   model what each code means. Ask for Hindi and Hinglish in Devanagari script: Ria speaks the model's words as
   written, and the Hindi voices read Roman Hindi badly. Add the languages to the agent in Voice and models; the
   call can move only into those.
4. **Identity**: no policy detail before the person says they are the customer; what to do with a family member
   or a wrong number; a second check (the customer says the vehicle number) before noting a change or a
   cancellation.
5. **Tools**: when to use each connection, the one short line to say while it runs (the model's words with a tool
   call are said at once as the filler), what to say when it fails, and how often to retry.
6. **Flows**: one short paragraph per reason for calling, as steps ("ask X; then Y; read back; end with
   callback"). Write what the team does after the call, and that the insurer decides claims and refunds.
7. **Never**: the things that are wrong for this process beyond the fixed rules (saying a change is done,
   inventing timelines or charges).
8. **Hand over and ending**: when to call `transfer_to_person`, which `end_call` outcome fits which ending
   (`resolved` makes no follow-up; `callback` gives the team a follow-up), and what to put in the after-call
   fields. Name the fields by their keys.
9. **Four to six short examples** of single exchanges, in the languages the agent speaks. The model copies them,
   so every example line must be something Ria may say.

**Words the sentence check blocks.** Every sentence is checked before it is said, and a sentence is dropped,
whatever it means, when it names an OTP, PIN, password, CVV, card number or card details, a debit or credit card,
net banking, a bank account number, a discount, "cheaper", cashback, a waiver, a lower or reduced premium, or a
claim with "approved" or "guaranteed" near it, or holds 10 or more digits in a row. "Please don't share your OTP"
is dropped; when nothing of the answer is left, Ria says "Let me connect you with a colleague" and the call is
handed over. Give the model words that pass: "Please don't share that with anyone on a call, including me. We
never need it."; "The premium is set by the insurer and I can't change it."; "The insurer decides on the claim
after the surveyor's check."; "pincode" written as one word. The check reads English only: a Hindi sentence that
offers a lower price is not caught, so the prompt must forbid it in every language.

**Opening and closing.** The opening is said as written, before the model speaks: the AI disclosure in the first
sentence, the recording notice next, then the customer's name. The closing line is said after the model's own
last words when the call ends normally, in English on every call; leave it empty when the model says goodbye
itself (the fixed rules ask it to), so the customer does not hear two goodbyes. The line before a transfer follows
the model's "I'll connect you with a colleague", so make it "Please stay on the line." and not a second
announcement.

**Keep it within the limits.** The prompt may be 12,000 characters. The model's most tokens for one answer
(Voice and models) must leave room for the goodbye and the `end_call` arguments: with six after-call fields, 400
rather than 200.

**Test it.** Run test calls in the builder with the real model before publishing, in each language the agent
speaks, and try the hard cases: a customer who offers an OTP, asks for a lower price, presses for a claim
decision, gets angry, talks about something else, or when the connection does not answer.

## Prompted agents need a language model

Either add an API connection of kind Language model and choose it in Voice and models, or set `LLM_BASE_URL`,
`LLM_API_KEY` and `LLM_MODEL` in `.env`. Without one, a test call is not made and the call stage says why.

## Demo samples

A fresh demo has "Motor renewals" (scripted, live v1, default for renewal calls), "Customer support" (prompted,
draft) and the connection "Policy lookup (sample)", which answers from the server itself with sample data in demo
mode only.

## Checking it

`tools/agents-e2e.mjs` drives every screen and two test calls in Chrome (needs Playwright):
`BASE=http://localhost:8080 SERVER_LOG=<server log file> node tools/agents-e2e.mjs`.
