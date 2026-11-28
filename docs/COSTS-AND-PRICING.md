# Costs and pricing

Researched on 22 November 2026 from public pricing pages and from a real Sarvam account. Prices change; re-check before quoting a customer. Every price here is before GST.

## 1. What the market charges for AI calling in India

| Vendor | Published price per minute | What is included | Source |
|---|---|---|---|
| TaskVox | Rs 2 to 4 | Telephony included | taskvox.in |
| Sarvam Voice Agents (Samvaad) | Rs 3.50 pay as you go, Rs 3.00 on Business | Speech, model and voice. Telephony extra: Rs 0.20 per 30 seconds, number Rs 59 per 30 days | docs.sarvam.ai, sicada.ai |
| Bolna | From USD 0.06 (about Rs 5.52) | Bundled models. Telephony and a platform fee are added | bolna.ai, amomic.in |
| Ringg AI | Rs 6 per connected minute | Telephony included. Number Rs 499 a month | ringg.ai via dasha.ai, myoperator.com |
| Retell AI | USD 0.07 to 0.31 (about Rs 6.7 to 30) | Telephony USD 0.015 extra | bolna.ai comparison |
| Vapi | USD 0.05 hosting plus speech, model, voice (about Rs 8.6 to 12.9) | Carrier billed separately | taskvox.in, amomic.in |

One survey of 15 vendors' pricing pages on 2 November 2026 found published rates from Rs 2 to Rs 28.52 a minute (amomic.in). The lowest segment is therefore Rs 2 to 4 a minute, all in.

None of these is built for insurance renewals. They sell a general voice-agent platform; the buyer still has to build the renewal workflow, the compliance record and the team's follow-up screens. That is what this product adds.

## 2. What a connected minute costs us

List prices of the parts:

| Part | Price | Source |
|---|---|---|
| Telephony, India, outbound | Rs 0.38 to 0.65 a minute (Vobiz, Plivo); Exotel is quote-based, about Rs 0.80 | vobiz.ai, plivo.com, autointerviewai.com |
| Speech to text (Sarvam Saaras) | Rs 0.49 a minute, pay as you go | Measured on account: 29.1 minutes cost Rs 14.23 |
| Voice (Sarvam Bulbul v3) | Rs 3 per 1,000 characters | Measured on account |
| Voice (Sarvam Bulbul v4 Flash) | Rs 2 per 1,000 characters | Measured on account |
| WhatsApp utility message, India | Rs 0.115 a message (Meta's rate card; resellers add a little) | freepressjournal.in, aisensy.com |

How the design brings the cost down:

| Part | Naive cost per minute | What the product does | Expected cost per minute |
|---|---|---|---|
| Telephony | Rs 0.45 to 0.65 | Nothing to save; billed when connected | Rs 0.45 to 0.65 |
| Speech to text | Rs 0.49 | Sends audio only while Ria is listening, and only the customer's utterance | Rs 0.20 to 0.35 |
| Voice | Rs 1.80 to 2.70 (about 900 characters a minute if every word were synthesized) | Fixed lines are synthesized once and reused for ever. Personal lines (name, premium, registration) are synthesized once per policy and reused on later attempts | Rs 0.25 to 0.50 |
| Language model | Small | Rules decide most turns; the model is asked only when they cannot | under Rs 0.05 |
| Hosting | | One small server carries many calls at once | under Rs 0.10 |
| **Total** | **Rs 2.8 to 3.9** | | **about Rs 1.0 to 1.7** |

A call that is not answered costs nothing for speech or voice, because nothing is synthesized before the customer picks up.

These are estimates until real calls run. The product records the actual usage of every call, and the dashboard prices it, so the true figure replaces this table after the first week of a pilot.

## 3. Cost per policy, per renewal cycle

| Assumption | Value |
|---|---|
| Call attempts per policy | 3 |
| Attempts answered | 1.5 to 2 |
| Length of an answered call | 1.5 to 2.5 minutes |
| Connected minutes per policy | about 3 to 4 |
| Messages per policy | 2 |

Cost per policy is about Rs 4 to 7. A motor policy of Rs 15,000 at a brokerage of 10 to 15 percent earns the broker Rs 1,500 to 2,250, so the calling cost is under half a percent of what one saved renewal is worth.

## 4. Proposed price (for Utkarsh and Adhyatik to decide)

| Plan | Price | Why |
|---|---|---|
| Pay as you go | **Rs 2.50 per connected minute**, telephony included. Messages at Rs 0.20 each. No platform fee, no setup fee for a pilot | Inside the lowest segment (Rs 2 to 4), below Sarvam's own agent price once telephony is added (about Rs 3.90), and under half of Ringg and Bolna. Leaves a gross margin of roughly 30 to 60 percent depending on measured cost |
| Volume | Rs 2.25 a minute above 20,000 minutes a month | Keeps the price the lowest published as the customer grows |
| Per renewal (alternative) | A fixed fee per renewal paid, for example Rs 75 to 100, with calls included | Brokers think per policy, not per minute; this aligns the fee with their income and is easier to approve. It carries the risk of low conversion, so cap the calls per policy |

What makes the low price safe:
- The cost floor is telephony plus speech to text, about Rs 0.65 to 1.00 a minute; everything else is mostly cached.
- The margin does not depend on a model provider's token price, because the model is rarely used.
- If a provider raises prices, the voice and speech providers sit behind interfaces and can be changed.

What would break it:
- Very long calls with a lot of customer speech (speech to text dominates).
- A carrier that bills unanswered attempts or in long pulses.
- Low answer rates do not raise the cost per minute, but they lower revenue per policy under per-minute pricing and raise cost per renewal under per-renewal pricing.

## 5. Quality at this price

| What a buyer checks | How the product answers |
|---|---|
| Does it sound human | One natural Indian voice in every language, the same persona throughout |
| Will it say something wrong | It cannot: every sentence comes from the approved script. The model only chooses among the intents the script expects |
| Languages | The script exists as one pack per language; the call follows the customer's language |
| Speed | Fixed lines play instantly from the cache; personal lines are ready before they are needed |
| Compliance | 1600-series caller id, calling hours, do-not-call that fails closed, consent register, AI disclosure, recording notice, identity check, full audit trail |
| Proof | A comparison group that Ria does not call, so the lift is measured, and a dashboard that counts policies and money, not calls |

## 6. Regulation that affects cost and setup

- Insurance companies and intermediaries must make service and transactional voice calls from 1600-series numbers (TRAI direction of 16 December 2025, last date 15 February 2026). The broker obtains the number from their telecom operator; the product dials through it. Check the operator's rate for 1600-series outbound calls: it may differ from the carrier rates above.
- WhatsApp charges for utility templates even inside the 24-hour service window from 1 October 2026.

## Sources

- https://docs.sarvam.ai/voice-agents/why-voice-agents
- https://docs.sarvam.ai/voice-agents/overview
- https://sicada.ai/blogs/sarvam-samvaad-pricing-vs-sicada
- https://www.bolna.ai/ai-voice-agent-companies-india
- https://dasha.ai/blog/bolna-ai-alternatives
- https://myoperator.com/blog/voice-ai-agent-pricing-india-2026
- https://taskvox.in/blog/ai-voice-agent-pricing-india
- https://amomic.in/blog/ai-voice-agent-pricing-india
- https://www.vobiz.ai/resources/blogs/buyers-guide/migrating-to-vobiz-plivo-twilio-exotel-telnyx-switching-guide/
- https://www.autointerviewai.com/blog/plivo-vs-vobiz-sip-provider-india-ai-calling-2026
- https://www.plivo.com/livekit/
- https://www.freepressjournal.in/tech/how-much-does-india-have-to-pay-for-whatsapp-messages-from-october-1
- https://m.aisensy.com/blog/whatsapp-pricing-update-october-2026/
- https://www.pib.gov.in/PressReleasePage.aspx?PRID=2205350&reg=1&lang=1
