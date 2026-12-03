# Conversation design: Ria on a phone call

How Ria should behave so a renewal call flows like a call with a polite, competent person from the broker's renewal
desk. Each rule says what Ria does, the evidence behind it, and which part of the code owns it. The acceptance
scenarios for these rules are in `test/conversations/scenarios/human.ts` (category `human`).

The rules in `BRIEF.md` still come first: AI disclosure in the first sentence, recording notice before personal
details, identity before policy details, approved lines only, no card numbers / OTPs / passwords, no discounts,
handover when asked, do not call honoured on every channel.

## Why this document exists

The product owner's call C-261203-1238-00122 (Neha Gupta, Hinglish, laptop speakers) failed in five ways that a
person on the phone would never fail:

| What happened | What a person does | Rule |
|---|---|---|
| He said "listen" while she spoke; she kept talking | Stops at once | T1 |
| His answer came back with her own sentence in front of it | Hears only him | T4 |
| He asked for English; one answer later she was back in Hinglish | Stays in English | L1, L3 |
| "Why were you not listening to me" ended the call as "not interested" | Apologises and tries again | R1, R2 |
| One possibly misheard answer closed the call | Checks before closing | G1 |

The PO's words: she kept talking when he said "listen", she did not follow "talk in English", she ended the call
abruptly; it must flow like a human on a phone call, with emotion and tone.

## Sources

Research done for this round (web search and reading, 3 December 2026). Where a page could not be opened, it says so;
those points also rest on established conversation-analysis and call-centre practice.

1. Stivers et al. 2009, *Universals and cultural variation in turn-taking in conversation*, PNAS 106(26). Read:
   <https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608>. Across ten languages the most common gap between turns is
   0 to 200 ms; the cross-language median is +100 ms, the mean +208 ms; language means lie within about 250 ms of it.
   People expect a reply almost at once, and a long pause after a question is itself a signal (hesitation, trouble).
2. Dingemanse, Torreira, Enfield 2013, *Is "Huh?" a universal word?*, PLoS ONE. Read:
   <https://pmc.ncbi.nlm.nih.gov/articles/PMC3832628/>. Every language studied has other-initiated repair: a short
   signal ("huh?", "what?", "sorry?") that the listener did not hear or understand, which the speaker answers by
   repeating or rephrasing. Repair is ordinary conversational machinery, not a breakdown.
3. Schegloff, Jefferson, Sacks 1977, *The preference for self-correction in the organization of repair in
   conversation*, Language 53(2) (listed: <https://muse.jhu.edu/article/453740/summary>, PDF at
   <https://conversationanalysis.org/mp-files/preference-for-self-correction-in-the-organization-of-repair-in-conversation.pdf>;
   not re-read this round). Repair is initiated right after the trouble and the speaker of the trouble fixes it.
4. Clark and Brennan 1991, *Grounding in communication* (listed:
   <https://web.stanford.edu/~clark/1990s/Clark,%20H.H.%20_%20Brennan,%20S.E.%20_Grounding%20in%20communication_%201991.pdf>;
   not re-read this round). Speakers keep checking that what was said was understood (acknowledgements, repeating
   back, asking to confirm), with more care when a mistake would be costly.
5. CX Today, *The Power of Polite: 11 Phone Etiquette Tips for Contact Center Agents*. Read:
   <https://www.cxtoday.com/contact-centre/the-power-of-polite-11-phone-etiquette-tips-for-contact-center-agents/>.
   Do not cut customers off; let them explain fully; ask permission before a hold or transfer; give hold-time
   estimates and periodic updates during a hold.
6. Barge-in in voice agents: AWS Nova Sonic barge-in guide (listed:
   <https://docs.aws.amazon.com/nova/latest/nova2-userguide/sonic-barge-in.html>), Deepgram interrupt handling (listed:
   <https://developers.deepgram.com/docs/flux-tts/interrupt-handling.md>). The sipgate barge-in guide
   (<https://flow.sipgate.io/api/guides/barge-in-best-practices.html>) could not be opened (permission not given in
   time). Common practice: stop the agent's audio as soon as real user speech is detected, ignore the agent's own echo,
   and keep track of how much of the line was heard.
7. Hindi-English code-switching: Changes in code-switching patterns among Hindi-English bilinguals in northern India
   (listed: <https://journals.ed.ac.uk/lifespansstyles/article/view/1827>); Code-switching in South Asia, Matrix
   Language Frame with Hinglish (listed:
   <https://edizionicafoscari.unive.it/it/edizioni4/riviste/bhasha/2025/1/code-switching-in-south-asia-comparing-the-equival/>);
   Translating politeness across cultures, Hindi and English (listed: <https://arxiv.org/pdf/2112.01822>). Not read in
   full this round. Established points used here: Hinglish speakers mix English words into Hindi grammar all the time
   ("renew kar do", "WhatsApp pe bhej do"), so English words alone do not mean a switch; honorific "ji", "aap" and
   "-iye" verb forms carry politeness in service talk.
8. TRAI, Telecom Commercial Communications Customer Preference Regulations 2018 (TCCCPR) overview (read:
   <https://www.trai.gov.in/tcccpr>). Commercial calls go to customers who opted in or set their preferences. The
   page does not state an opt-out timeline; our rule (do not call is honoured at once, on every channel, fails closed)
   comes from `BRIEF.md`.
9. Google conversation design guidance on errors (listed:
   <https://developers.google.cn/assistant/conversation-design/errors>; the page refused automated reading). Established
   practice: after a no-match, re-ask quickly and more simply, escalate help, and do not loop forever.

## The rules

Owners: **H2** browser (`web-src/js/live/livekit.js`), **H3** server session and language
(`src/voice/session/**`, `src/voice/livekit/**`, `src/voice/nlu/detect-lang.ts`), **H4** understanding
(`src/voice/nlu/**`), **H5** script and language packs (`src/core/script/**`, `src/core/langs/**`), **H6** tone and voice
(`web-src/js/live/voice-human.js`, `src/core/langs/tone.ts`, Sarvam TTS), **H7** realistic browser test.

### Turn-taking

**T1. The customer can interrupt at any time; Ria stops within about 300 ms.** People reply within a fraction of a
second and expect the same of others (source 1); a speaker who talks on after being interrupted is heard as not
listening. On recorded lines the server's voice activity detection already stops her. On lines the browser speaks,
the page keeps recognition running while she speaks, and as soon as the recognised words contain customer words
(any repair word, or at least two real words not in her line) it cancels speech synthesis, sends
`ria.voice {state:'stopped', key, at}` and sends the customer's words as the answer. Owner: H2 (page), H3 (server
treats 'stopped' as 'done' for that line).

**T2. After an interruption she does not restart the turn.** The rest of the turn's queued lines are dropped. She
answers what the customer said. If the customer answered the question ("yes, renew it" over the offer), she goes on
from that answer. If the customer asked her to wait, repeat or slow down, she does that, and only then says the
pending question again (briefly where a short form exists). Owner: H3 (drop queued lines, mark the line cut), H5
(what to say next). Scenarios: `int-*`.

**T3. Closing lines are said in full.** A customer saying "okay, thanks, bye" over the goodbye does not cut it short:
the call is ending and the closing carries the next step. Owner: H3 (no barge-in on `turn.end`). Scenario:
`int-closing-said-in-full`.

**T4. Her own voice is never the customer's answer.** With laptop speakers the recogniser hears her line and then
the customer in one result. The page removes a leading run of her recent lines' words (caption and spoken form,
Roman and Devanagari, tolerant of a word misheard or reordered) with `lkStripEcho(text, lines) -> { echo, rest }`
and sends only `rest`. A result that is all echo is not sent. Owner: H2. Scenarios: `echo-*`, `po-call-echo-stripped`.

**T5. Reply quickly, with a short acknowledgement first.** A gap above about a second after the customer stops reads
as trouble (source 1). Keep the latency round's targets (median ≤ 1.2 s to her first sound). Start replies to
answers with a short acknowledgement ("Sure.", "Ji, bilkul.", "Achha.") from the rotating `ack1..3`. Owner: H3 (timing,
existing), H5 (acks).

### Repair

**R1. Repair and meta utterances have meanings of their own, at every point.** They are intents offered everywhere
(like the FAQ intents), never a miss, never an outcome:

| Intent | The customer says (en / hg / hi, also Devanagari-written English) | Ria does |
|---|---|---|
| `rep_notlistening` | "you're not listening", "listen to me", "suniye", "aap sun nahi rahi", "व्हाय आर यू नॉट लिसनिंग" | `repSorry` (brief apology, "I'm listening"), then the pending question in simpler words |
| `rep_confused` | "I don't understand", "what do you mean", "samajh nahi aaya" | `repConfused` ("Sorry, let me put it more simply."), then the simpler question |
| `rep_repeat` | "repeat", "what did you say", "sorry?", "pardon", "phir se bolo", "रिपीट" | the pending question again (short form if one exists); after a time read-back, the time again |
| `rep_slow` | "slowly", "dheere boliye" | `repSlow`, then the pending question |
| `rep_hello` | "hello?", "are you there?", "haan hello" | `repHello` ("Yes, I'm here."), then the pending question |
| `rep_wait` | "wait", "hold on", "one second", "ruko", "ek minute", "वेट" | `repWait` ("Sure, take your time."), then a long quiet listen (H) |

All six are offered during the identity check too: none of them reveals anything about the policy (her reply is
the apology or hold line plus the identity question again), and "you're not listening" at "Am I speaking to Neha
ji?" deserves the apology, not a bare repeat.
Owner: H4 (cues), H5 (lines and flow). Evidence: sources 2, 3, 9.

**R2. A complaint never ends the call.** "Why were you not listening to me" is a repair request, not a refusal. Ria
owns the problem briefly ("Sorry about that, I'm listening.") and re-asks simply. She does not argue or explain
the technology. Owner: H4 (complaint wording maps to `rep_notlistening`), H5. Scenarios: `po-call-*`,
`rep-not-listening-*`, `rep-complaint-not-terminal`.

**R3. Which reading wins when an answer carries two.** In this order:
1. do not call (compliance: "you're not listening, just don't call me again" is do not call);
2. a request for a person;
3. wrong number / someone else answered;
4. a language request;
5. a real request or question that follows a repair word used as a discourse marker ("wait, what is IDV?" is the
   IDV question; "ruko, kisi insaan se baat karao" is a request for a person);
6. the repair intents;
7. everything else (yes / no / renew / not interested / sold ...).
Owner: H4. Scenarios: `rep-plus-dnc`, `rep-wait-plus-human`, `rep-wait-plus-faq`.

**R4. Repairs do not count towards the "not understood three times" handover.** Three repairs in a row are a bad
line or a confused customer, not three misses; the handover rule applies to real misses only. Owner: H5.
Scenario: `rep-three-repairs-no-handover`.

**R5. Strict negatives.** A bare "no", "not" or "nahi" inside a longer sentence is never "not interested":
"why not, tell me" is yes; "no problem, go ahead" is yes; "nahi nahi, main sun rahi hoon, boliye" is go ahead;
"no wait, I did not get the amount" is repeat; "I'm not sure" is not a refusal. `notint`, `dnc`, `sold` and
`elsewhere` need their own clear words. Understanding returns its confidence honestly. Owner: H4. Scenarios: `neg-*`.

### Grounding

**G1. Confirm before an outcome that cannot be undone.** Before `not_interested` Ria asks once: "Just to confirm,
you don't want to renew this time?" (`confirmNotInt`), unless the customer already confirmed or said it twice.
Before `vehicle_sold` and `already_renewed_elsewhere` she confirms only when understanding was not confident
(`data.confidence` < 0.8: `confirmSold`, `confirmElsewhere`). If the customer then asks to hear the offer again, the
call goes back to the offer. Evidence: source 4 (more care where a mistake is costly). Owner: H4 (confidence), H5.
Scenarios: `notint-*`, `sold-*`.

**G2. Do not call and wrong number are honoured at once.** No "are you sure?" question; the closing line itself says
politely what will happen ("I've noted that, we won't call you again."). Owner: H5 (wording). Scenarios:
`dnc-no-confirm-question`, `wrongnum-no-confirm-question`, `int-dnc-over-offer`.

**G3. Repeat back key details.** A callback time is read back before it is booked (`laterConfirm`); asked "kitne
baje?", she reads it again. The payment channel is named in the closing. Owner: H5. Scenario:
`rep-repeat-callback-time`.

### Language

**L1. Follow an explicit language request and stay there.** The requested language is stored. Ria moves away from
it only when the customer clearly and repeatedly speaks another language: two consecutive clear answers in that
language, and never within the two turns after the request. Owner: H3. Scenarios: `po-call-english-stays`,
`lang-sticky-*`, `lang-hindi-request-sticky`.

**L2. English words inside Hindi are Hinglish, not a switch.** "Haan, tell me", "Okay, renew kar do" on a Hinglish
call stay Hinglish; "Haan, go ahead" on an English call stays English. Switch on the language the sentence is built
in, not on single borrowed words (source 7). Owner: H3. Scenarios: `lang-hg-english-words`, `lang-haan-go-ahead-en`.

**L3. English written in Devanagari is English.** A hi-IN recogniser writes English as "सो टेल मी व्हाट इस थे मैटर".
Words that are also Hindi (थे "the", में "me", है "hey") do not make it Hindi when the call is in English or English
was requested. Owner: H3 (`detect-lang.ts`). Scenarios: `lang-en-request-devanagari`, `lang-homograph-me`,
`po-call-verbatim`.

**L4. The recogniser follows her language at once.** When Ria's language changes, the page restarts recognition in
the new locale immediately (abort and start), and the server emits the change before her first line in the new
language. Owner: H2 (page), H3 (event order). Tested by H7 (browser scenario 8).

### Holding

**H1. "Wait" gets a hold, not a question.** Ria says "Sure, take your time." (`repWait`), stays quiet and listens
for about 20 s (`Turn.listenMs` 20000) instead of the usual silence prompt. If nothing comes, "Ready when you are."
(`repWaitBack`), then the normal silence handling. If the customer comes back with an answer, the answer is taken
directly. Evidence: source 5 (ask before a hold, check in during it). Owner: H5 (flow), H3 (honour the long listen).
Scenarios: `hold-*`.

### Pacing and tone

**P1. Short sentences; no monologues.** At most two sentences before a question or a check-in ("Theek hai?"). Long
turns are split. Owner: H5.

**P2. Tone per line.** Each line key has a tone (`src/core/langs/tone.ts`): `apology` (repSorry, empathy: slower,
softer), `important` (amounts, dates, the payment warning: slower, small pauses at commas), `question` (slight rise),
`bright` (greetings, thanks: slightly faster and higher), `warm`, `neutral`. The browser maps tone to rate and pitch;
Sarvam maps it to pace. Owner: H6.

**P3. Empathy once.** A customer who sounds frustrated (complaint words, or two repairs in a row) hears an empathy
line once ("I understand.", "Sorry for the trouble."), not as a refrain. Owner: H5. Scenarios:
`rep-two-in-a-row-empathy`, `frustrated-*`.

### Closing

**C1. Summarise, thank, wish well.** The closing names the next step (link on WhatsApp, a call at 5 pm tomorrow,
a colleague will call), thanks the customer and wishes them well. It is never cut off (T3). Owner: H5.

### Politeness in Indian service calls

**I1.** Address with "ji" and "aap"; Hindi/Hinglish requests in the polite "-iye" form ("bataiye", "boliye"). Use the
customer's name with "ji" once at identity, not in every line. Thank before closing. Owner: H5 (pack wording).

## Code-switching inside one answer

Customers mix languages inside one sentence ("Haan haan, but WhatsApp pe mat bhejo, SMS karo"; "I am busy, kal subah
11 baje call karo"). Understanding reads the meaning across both languages, and the negation that belongs to a
channel ("WhatsApp pe mat bhejo") is not a refusal of the renewal. Owner: H4. Scenarios: `cs-*`.

## How the scenarios check these rules

`test/conversations/runner.ts` runs each scenario through the real call session (loopback carrier, virtual clock,
offline browser words, rules understanding, script engine). For this round it can also:

- interrupt at a chosen point in Ria's line (`{ say, at: ms }`) and check that a line was cut (`expect.cut`), that a
  closing was not (`expect.notCut`) and that a line cut by an answer is not started again (`expect.noRestart`);
- put Ria's last line (caption or spoken form) in front of the customer's words (`{ say, echo: 'speak' }`) and pass
  the result through the page's own echo code (`test/conversations/page.ts` runs `lkStripEcho` from `livekit.js`, or
  the page's older whole-utterance echo check before it exists), then check no customer words start with her line
  (`expect.echoFree`);
- check Ria's reply to a given answer (`expect.replies`), a hold of at least N seconds (`expect.waits`), and that a
  line is said at most once (`expect.atMostOnce`);
- as rules for every call: a repair answer is never followed by a "not understood" line, and saying the same
  sentence again is allowed only right after the customer asked to repeat or to slow down.

What the loopback carrier cannot show: the browser's own speech being stopped (a browser-spoken line is a recorded
line here), the recogniser locale change, and real echo timing. Those are in H7's browser test
(`tools/livekit/real-audio-e2e.mjs`, scenarios 6 to 10).
