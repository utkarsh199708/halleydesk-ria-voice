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
