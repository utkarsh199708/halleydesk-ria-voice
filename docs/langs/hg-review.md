# Hinglish language pack: review sheet

Pack: `src/core/langs/hg.ts`, code `hg` (Hinglish has no ISO 639 code; `hg` is unassigned and is the product's code for it), provider code `hi-IN` (the speech provider speaks and transcribes it as Hindi, speech to text in code-mixed mode), status `draft`. Every line, reply and message is listed in `meta.unreviewed` until a native speaker and the broker's compliance lead approve the wording.

Hinglish here means Hindi sentences with the English words people actually use for them on a phone call (policy, renewal, premium, insurance, WhatsApp, SMS, link, payment, no-claim bonus, OTP, card, details, quote, advisor, team), written in Roman (English) letters. The reviewer should be someone who talks like this every day, ideally someone who has made or taken insurance or bank calls in Hinglish.

How to review: read each wording aloud as a call-centre agent in Delhi, Mumbai or Bengaluru would say it on the phone. Ask: would a real person say this, in this order, with these English words? Write your correction in the last column; leave it empty if the wording is right. Keep every `{{placeholder}}` exactly as it is. The back-translation is the translator's own reading of the wording into English, so you can see what was meant.

Ria must still: say she is an AI assistant in her first sentence (`open1`), say the call may be recorded before any personal detail (`open2`), never ask for card details, OTP or passwords (`renew2`, `cardStop`, `quoteChosen` tell the customer not to say them), never offer a discount (`discount`), and connect a person when asked (`human1`, `unclear2`). A correction must not drop or soften any of these.

## What to check

1. **Natural mixing.** Too much English sounds like an English script with Hindi glue; too much Hindi sounds like a Hindi script with a few loanwords. Check each line has the mix you hear on real calls. In particular: "Thank you" vs "Dhanyavaad" (the pack uses "Thank you"), "Sorry" vs "Maaf kijiye" (the pack uses "Sorry"), "Namaste" as the greeting and goodbye at every hour (not "Good morning").
2. **Spelling in Roman letters.** There is no standard spelling. The pack uses common chat spellings: hai, hain, nahi, toh, kya, theek, achha, zaroor, bilkul, hoon, karungi, bhej deti hoon, doon, karoon, aayega/jayega. Please correct any spelling that would make the voice say the word wrongly, and keep one spelling for one word.
3. **How the voice reads it.** The speech provider reads this text as Hindi. Listen to the lines in a test call (the Live call screen with Hinglish switched on) and note any word the voice says in a strange accent or with the wrong stress, especially the English words and names.
4. **Ria speaks as a woman, and never assumes the customer's gender.** Her own verbs are feminine (bol rahi hoon, bhej deti hoon, karungi, samajh gayi, de sakti). Sentences to the customer use forms that do not change with the customer's gender (baat ho sakti hai?, bataiyega?, boliyega?, bol dijiye, mat batayiye, chalaiyega; not "bata sakte hain?", "lenge", "bolenge", which are masculine). Flag any line that would be wrong for a man or for a woman.
5. **Respect.** The customer is "aap" throughout and the name is followed by "ji" ("Priya Devi ji"). Customer replies (the simulator plays them) use the everyday "karo / bhej do" that customers say to an agent.
6. **Numbers, dates and times.** Amounts are written with ₹ and Indian grouping (₹1,44,170). Dates are "5 December". Callback times are said the spoken way: "aaj shaam 4 baje", "kal subah sava 11 baje", "saadhe 4", "paune 4", "dedh", "dhaai", "parson"; other minutes as "7 bajkar 10 minute pe". In messages and in what the customer says, times are written "kal subah 11:00 baje". Check that these sound right read aloud.
7. **Messages.** WhatsApp and SMS texts in Hinglish. Check they read like a message from a broker (polite, short) and that the payment link is last in the payment message, so no full stop sits against the address.
8. **The switched line.** `switched` ("Haan ji, bilkul, Hindi mein baat karte hain.") is said once, right after Ria moves into Hinglish because the customer spoke it or asked for it, before her answer. It is never said before the AI disclosure and recording notice, and not on a turn that ends the call. Hinglish speakers call what they speak "Hindi", so the line says "Hindi mein"; say if "Hinglish" or nothing at all would be better.

## Ria's lines

| Key | Wording | Back-translation | Correction |
|---|---|---|---|
| `open1` | {{greeting}}, main {{agent}}, ek AI assistant, {{broker}} ki taraf se bol rahi hoon. | {{greeting}}, I'm {{agent}} speaking, an AI assistant on behalf of {{broker}}. _(First sentence: greeting, Ria is an AI assistant, on behalf of the broker)_ |  |
| `open2` | Yeh call record ho sakti hai. Kya meri baat {{customer}} se ho rahi hai? | This call may be recorded. Am I speaking with {{customer}}? _(Recording notice, then asks for the customer by name)_ |  |
| `robot` | Ji haan, main {{agent}} hoon, {{broker}} ki AI assistant. Aap chahein toh main hamari team mein kisi se aapki baat karwa sakti hoon. Achha, kya meri baat {{customer}} se ho rahi hai? | Yes, I'm {{agent}}, {{broker}}'s AI assistant. If you like, I can get you talking to someone in our team. Am I speaking with {{customer}}? _(Answers "are you a robot?", offers a person, asks for the customer again)_ |  |
| `confirmed` | Thank you ji. Main aapki gaadi ke insurance renewal ke baare mein call kar rahi hoon. Abhi ek minute baat ho sakti hai? | Thank you. I'm calling about your vehicle's insurance renewal. Can we talk for a minute? _(Identity confirmed: says why she is calling)_ |  |
| `confirmedCallback` | Thank you ji. Jaisa hamari baat hui thi, main aapki gaadi ke insurance renewal ke liye call back kar rahi hoon. Abhi ek minute baat ho sakti hai? | Thank you. As agreed, I'm calling again about your vehicle's insurance renewal. Can we talk for a minute? _(Identity confirmed on a promised callback)_ |  |
| `offer1` | Aapka {{vehicle}} insurance {{insurer}} ke saath hai, aur yeh {{due}}. Gaadi ka number {{reg_last4}} pe end hota hai. | Your {{vehicle}} insurance is with {{insurer}}, and it {{due}}. The vehicle's number ends in {{reg_last4}}. _(Vehicle, insurer, when the policy ends, last four of the registration)_ |  |
| `offer2Premium` | Renewal premium {{premium}} hai. | The renewal premium is {{premium}}. _(The renewal premium)_ |  |
| `offer2Ncb` | Aur aapka {{ncb}} percent no-claim bonus is premium mein bana rahega. | And your {{ncb}} percent no-claim bonus stays in this premium. _(No-claim bonus kept (only when there is one))_ |  |
| `offer2Ask` | Toh kya renew kar dein? | So shall we renew it? _(Asks whether to renew)_ |  |
| `renew1` | Badhiya. Main isi number ke WhatsApp pe ek secure payment link bhej deti hoon. | Great. I'll send a secure payment link to this number on WhatsApp. _(Will send a secure payment link on WhatsApp)_ |  |
| `renew2` | Ek zaroori baat, please is call pe card details, OTP ya password mat batayiye. WhatsApp pe bhej doon, ya SMS pe? | One important thing: please don't tell card details, OTP or password on this call. Is WhatsApp fine, or shall I send it by SMS? _(No card, OTP or password on the call; WhatsApp or SMS?)_ |  |
| `cardStop` | Ek second, please yeh is call pe mat batayiye, yeh safe nahi hai. Main aapko ek secure payment link bhej deti hoon. WhatsApp pe bhejoon, ya SMS pe? | One second, please don't say that on this call. It's not safe. I'll send you a secure payment link. Is WhatsApp fine, or shall I send it by SMS? _(Stops the customer giving card details)_ |  |
| `linkDone` | Ho gaya. Bas ek minute mein link aa jayega. Thank you, aapka din achha rahe. | Done. The link will come in a minute. Thank you, have a good day. _(Link sent, closing)_ |  |
| `price1` | Ji, samajh sakti hoon. Mere paas aapke liye kuch aur options bhi hain. | Yes, I understand. There are some other options for you too. _(Price concern acknowledged)_ |  |
| `quote` | {{ordinal}} option hai {{insurer}}, {{premium}} mein, {{highlight}}. | Option {{ordinal}} is {{insurer}}, at {{premium}}, {{highlight}}. _(Reads one alternative quote with its highlight)_ |  |
| `quoteNote` | {{ordinal}} option hai {{insurer}}, {{premium}} mein. {{highlight}}. | Option {{ordinal}} is {{insurer}}, at {{premium}}. {{highlight}}. _(Reads one alternative quote with a written note)_ |  |
| `quotePlain` | {{ordinal}} option hai {{insurer}}, {{premium}} mein. | Option {{ordinal}} is {{insurer}}, at {{premium}}. _(Reads one alternative quote without a highlight)_ |  |
| `priceAsk` | Inmein se koi theek laga? Ya main details WhatsApp pe bhej doon? | Does one of these look right? Or shall I send the details on WhatsApp? _(Asks which quote, or offers the details by WhatsApp)_ |  |
| `quoteChosen` | Theek hai. Main {{insurer}} ke {{premium}} wale option ka payment link WhatsApp pe bhej deti hoon. Aur haan, is call pe card details ya OTP mat batayiye. | Okay. I'll send the payment link for the {{insurer}} option at {{premium}} on WhatsApp. Just don't tell card details or OTP on this call. _(Confirms the chosen quote and the link)_ |  |
| `discount` | Is call pe main koi discount nahi de sakti, aur jo pakka nahi hai uska promise bhi nahi karna chahti. Haan, main hamare advisor se aapko call karwa sakti hoon. Karwa doon? | I can't give any discount on this call, and I don't want to promise what isn't certain. I can have our advisor call you. Shall I arrange it? _(Cannot offer a discount; offers an advisor)_ |  |
| `askTime` | Aapke liye kaunsa time theek rahega? | What time will suit you? _(Asks a time for the advisor to call)_ |  |
| `advisorBooked` | Theek hai, toh hamare advisor aapko {{slot}} call karenge. Thank you, aapka din achha rahe. | Okay, so our advisor will call you {{slot}}. Thank you, have a good day. _(Advisor call booked, closing)_ |  |
| `sendDetails` | Zaroor. Main renewal details aur saare quotes WhatsApp pe bhej deti hoon. Aapko phir kab call karoon? | Sure. I'll send the renewal details and all the quotes on WhatsApp. When shall I call you again? _(Will send the details and quotes; asks when to call back)_ |  |
| `later1` | Koi baat nahi. Bataiye, kis time call karoon? | No problem. What time will suit you? _(Asks what time suits for a callback)_ |  |
| `laterConfirm` | Toh main aapko {{slot}} call karungi. Theek hai? | So I'll call you {{slot}}. Is that okay? _(Repeats the callback time back)_ |  |
| `laterClose` | Thank you ji. Tab baat karte hain. | Thank you. We'll talk then. _(Callback agreed, closing)_ |  |
| `else1` | Achha, batane ke liye thank you. Main records mein update kar deti hoon. Kis company se renew karwaya, bataiyega? Na batana chahein toh koi baat nahi. | Okay, thank you for telling me. I'll update our records. Could you tell me which insurance company you renewed with? If you'd rather not say, no problem. _(Renewed elsewhere: asks which insurer, may skip)_ |  |
| `else2` | Achha ji. Aur nayi policy kab khatam hogi, yeh pata hai? Yeh batana bhi zaroori nahi hai. | Thank you. And do you know when the new policy ends? If you'd rather not say this either, no problem. _(Asks when the new policy ends, may skip)_ |  |
| `elseClose` | Thank you. Gaadi dhyan se chalaiyega. | Thank you. Please drive carefully. _(Renewed elsewhere, closing)_ |  |
| `sold1` | Batane ke liye thank you, main records mein update kar deti hoon. Agar aapne nayi gaadi li hai, toh uske insurance ke liye {{broker}} se aapko call karwa doon? | Thank you for telling me, I'll update our records. If you've bought a new vehicle, should {{broker}} call you about its insurance? _(Vehicle sold: asks about a call for a new vehicle)_ |  |
| `soldYes` | Ji, theek hai. Hamari team ek working day ke andar aapko call karegi. Thank you. Namaste. | Thank you. Our team will call you within a working day. Goodbye. _(Team will call about the new vehicle, closing)_ |  |
| `soldNo` | Koi baat nahi. Thank you, gaadi dhyan se chalaiyega. | No problem. Thank you, please drive carefully. _(No call wanted, closing)_ |  |
| `human1` | Ji, zaroor. Main abhi aapko {{broker}} ki team se connect kar rahi hoon. Please line pe bane rahiye. | Sure. I'm connecting you to the {{broker}} team now. Please stay on the line. _(Connects to the team)_ |  |
| `notInt` | Ji, samajh gayi. Time dene ke liye thank you. Namaste. | Yes, understood. Thank you for your time. Goodbye. _(Not interested, closing)_ |  |
| `dnc` | Ji, bilkul. Maine aapki request note kar li hai. Pareshani ke liye sorry. Namaste. | Yes, of course. I've noted your request. Sorry for the trouble. Goodbye. _(Do-not-call request noted, closing)_ |  |
| `wrong1` | Ji, thank you. Unse baat karne ke liye kab call karoon? Main koi details share nahi karungi. | Thank you. What time would be good to speak with them? I won't share any details. _(Someone else answered: asks a good time, shares nothing)_ |  |
| `unavailClose` | Ji, theek hai. Hum {{slot}} phir se call karenge. Thank you. Namaste. | Thank you. We'll call again {{slot}}. Goodbye. _(Will try again at the time given, closing)_ |  |
| `wrongNum` | Sorry, aapko disturb kiya. Thank you. | Sorry to have disturbed you. Thank you. _(Wrong number, closing)_ |  |
| `voicemail` | Namaste, main {{agent}} bol rahi hoon, {{broker}} ki AI assistant. Gaadi ke insurance renewal ke baare mein aapko call kiya tha. Please isi number pe humein call back kar lijiye. Thank you. | Hello, I'm {{agent}} speaking, {{broker}}'s AI assistant. I called about a vehicle insurance renewal. Please call us back on this number. Thank you. _(Voicemail message, no policy detail)_ |  |
| `unclear1` | Sorry, ek baar phir se boliyega? | Sorry, could you say that once more? _(Did not understand: asks once more)_ |  |
| `unclear2` | Sorry, mujhe theek se samajh nahi aa raha. Main aapki baat hamari team mein kisi se karwa deti hoon. | Sorry, I'm not understanding properly. I'll connect you to someone in our team. _(Did not understand three times in a row: connects to a person)_ |  |
| `silence1` | Hello? Aapki awaaz nahi aa rahi hai. Aap line pe hain? | Hello? I can't hear you. Are you on the line? _(Heard nothing: asks whether the customer is there)_ |  |
| `silenceEnd` | Abhi bhi aapki awaaz nahi aa rahi, toh main baad mein phir se call karungi. Thank you. Namaste. | I still can't hear you, so I'll call again later. Thank you. Goodbye. _(Heard nothing again: will call later, closing)_ |  |
| `endEarly` | Sorry, mujhe yeh call abhi end karni padegi. Hum aapko phir se call karenge. Thank you. | Sorry, I have to end this call now. We'll call you again. Thank you. _(The call must end at once (a speech or voice service failed mid-call): apologises, says we will call again, closing. No policy detail)_ |  |
| `switched` | Haan ji, bilkul, Hindi mein baat karte hain. | Yes, of course, let's talk in Hindi. _(Said once after Ria follows the customer into another language)_ |  |

## What the customer says (the simulator plays these)

| Key | Wording | Back-translation | Correction |
|---|---|---|---|
| `reply.me` | Haan ji, main hi hoon. | Yes, it's me. |  |
| `reply.family` | {{first}} abhi ghar pe nahi hain. Main unki family se hoon. | {{first}} isn't at home right now. I'm from their family. |  |
| `reply.wrongnum` | Sorry, aapne galat number lagaya hai. | Sorry, you've dialled the wrong number. |  |
| `reply.robot` | Ek minute, aap robot ho kya? | One minute, are you a robot? |  |
| `reply.go` | Haan, bolo. | Yes, tell me. |  |
| `reply.busy` | Abhi thoda busy hoon. Baad mein call karo. | A bit busy right now. Call later. |  |
| `reply.renew` | Haan ji, renew kar do. | Yes, renew it. |  |
| `reply.price` | Yeh toh bahut zyada hai. Kuch sasta nahi hai kya? | That's too much. Isn't there anything cheaper? |  |
| `reply.later` | Baad mein call karo, please. | Call later, please. |  |
| `reply.elsewhere` | Maine toh pichhle hafte hi renew karwa liya. | I already got it renewed last week. |  |
| `reply.sold` | Woh gaadi toh maine bech di. | I sold that vehicle. |  |
| `reply.human` | Mujhe kisi insaan se baat karni hai, please. | I want to talk to a person, please. |  |
| `reply.notint` | Interest nahi hai, thank you. | Not interested, thank you. |  |
| `reply.dnc` | Please mujhe dobara call mat karna. | Please don't call me again. |  |
| `reply.wa` | WhatsApp pe bhej do. | Send it on WhatsApp. |  |
| `reply.sms` | SMS pe bhej do. | Send it by SMS. |  |
| `reply.card` | Main apna card number abhi bata doon? | Shall I tell you my card number now? |  |
| `reply.q1` | Pehla wala option, link bhej do. | The first option, send the link. |  |
| `reply.q2` | Doosra wala option, link bhej do. | The second option, send the link. |  |
| `reply.details` | Bas details WhatsApp pe bhej do. | Just send the details on WhatsApp. |  |
| `reply.discount` | Abhi bhi zyada hai. Kuch discount mil sakta hai? | Still too much. Can I get some discount? |  |
| `reply.yesAdvisor` | Haan ji, karwa do. | Yes, arrange it. |  |
| `reply.noThanks` | Nahi, thank you. | No, thank you. |  |
| `reply.yesNewVehicle` | Haan ji, call karwa do. | Yes, have them call. |  |
| `reply.right` | Haan, sahi hai. | Yes, that's right. |  |
| `reply.notRight` | Nahi, kisi aur time pe karo. | No, do it at some other time. |  |
| `reply.skip` | Woh rehne do, nahi batana. | Leave that, I don't want to say. |  |
| `reply.ok` | Theek hai, thank you. | Okay, thank you. |  |
| `reply.eve` | Shaam 6 baje ke baad call karo. | Call after 6 in the evening. |  |
| `reply.mor` | Kal subah call kar lena. | Call tomorrow morning. |  |
| `reply.slot` | Haan, {{slot}} theek rahega. | Yes, {{slot}} will be fine. |  |
| `reply.otherTime` | Kisi aur time pe call karo, please. | Call at some other time, please. |  |
| `reply.ins` | {{insurer}} se karwaya hai. | Got it done with {{insurer}}. |  |
| `reply.insOther` | Kisi doosri company se. | With another company. |  |
| `reply.expsame` | Agle saal {{date}} ke aaspaas khatam hogi. | It ends around {{date}} next year. |  |
| `reply.expskip` | Pakka pata nahi. | I don't know for sure. |  |
| `reply.lang` | {{language}} mein baat kar sakte hain? | Can we talk in {{language}}? |  |

## WhatsApp and SMS messages

| Key | Wording | Back-translation | Correction |
|---|---|---|---|
| `message.payment` | Namaste {{customer_name}}, yeh message {{broker_name}} ki taraf se hai. Aapki gaadi ({{vehicle}}, number ending {{registration_last4}}) ka insurance renew karne ke liye: {{insurer}}, premium ₹{{premium}}. Hum call ya chat pe kabhi bhi card details, OTP ya password nahi maangte. Aapka secure link: {{payment_link}} | Hello {{customer_name}}, this message is from {{broker_name}}. To renew the insurance of your vehicle ({{vehicle}}, number ending {{registration_last4}}): {{insurer}}, premium ₹{{premium}}. We never ask for card details, OTP or password on a call or chat. Your secure link: {{payment_link}} |  |
| `message.missed` | Namaste {{customer_name}}, yeh message {{broker_name}} ki taraf se hai. Aapki gaadi ka insurance {{expiry_date}} ko renew hona hai, isi ke liye humne aapko call kiya tha. Aap isi number pe humein call back kar sakte hain, ya reply mein apna convenient time bhej dijiye. | Hello {{customer_name}}, this message is from {{broker_name}}. Your vehicle insurance is due for renewal on {{expiry_date}}; we called you about this. You can call us back on this number, or reply with a time that suits you. |  |
| `message.callback` | Namaste {{customer_name}}, baat ke mutabik hum aapko {{callback_time}} aapki gaadi ke insurance renewal ke liye call karenge. Agar yeh time theek nahi hai, toh reply mein naya time bhej dijiye. - {{broker_name}} | Hello {{customer_name}}, as discussed, we will call you {{callback_time}} about your vehicle insurance renewal. If this time does not suit you, reply with a new time. - {{broker_name}} |  |
| `message.renewed` | Namaste {{customer_name}}, thank you. Aapki gaadi ({{vehicle}}, number ending {{registration_last4}}) ka renewal humein mil gaya hai. Aapka policy document jald hi bheja jayega. Kisi bhi help ke liye is message ka reply kijiye. - {{broker_name}} | Hello {{customer_name}}, thank you. We have received the renewal for your vehicle ({{vehicle}}, number ending {{registration_last4}}). Your policy document will be sent soon. For any help, reply to this message. - {{broker_name}} |  |
| `message.quotes` | Namaste {{customer_name}}, baat ke mutabik, aapki gaadi ({{vehicle}}, number ending {{registration_last4}}) ke renewal options: abhi wala {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. Option number reply kijiye, ya tay time pe hum aapko call karenge. - {{broker_name}} | Hello {{customer_name}}, as discussed, the renewal options for your vehicle ({{vehicle}}, number ending {{registration_last4}}): current {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. Reply with the option number, or we will call you at the agreed time. - {{broker_name}} |  |
| `message.reminder` | Namaste {{customer_name}}, yeh message {{broker_name}} ki taraf se hai. Ek reminder: aapki gaadi ({{vehicle}}, number ending {{registration_last4}}) ke insurance renewal ka payment abhi baaki hai, {{insurer}}, premium ₹{{premium}}. Aapka secure link: {{payment_link}}. Agar payment ho chuka hai, toh is message ko ignore kar dijiye. Hum call ya chat pe kabhi bhi card details, OTP ya password nahi maangte. | Hello {{customer_name}}, this message is from {{broker_name}}. A reminder: the payment for your vehicle's ({{vehicle}}, number ending {{registration_last4}}) insurance renewal is still open, {{insurer}}, premium ₹{{premium}}. Your secure link: {{payment_link}}. If you have already paid, please ignore this message. We never ask for card details, OTP or password on a call or chat. |  |

## Words, names, amounts and times (as the pack produces them)

| Key | Wording | Back-translation | Correction |
|---|---|---|---|
| `words.greeting` | Namaste | hello (the same at every hour) |  |
| `words.due.today` | aaj khatam ho raha hai | ends today |  |
| `words.due.tomorrow` | kal khatam ho raha hai | ends tomorrow |  |
| `words.due.days` | {{n}} din mein khatam ho raha hai | ends in {{n}} days |  |
| `words.ordinals` | Pehla, Doosra | first, second |  |
| `words.months` | January, February, March, April, May, June, July, August, September, October, November, December | January to December |  |
| `words.vehicles` | Sedan: sedan; Hatchback: hatchback; Motorcycle: bike; Scooter: scooter; Compact SUV: compact SUV; MPV: MPV | the vehicle types, as said |  |
| `words.languageNames` | en: English; ta: Tamil; hi: Hindi; hg: Hinglish; bn: Bengali; te: Telugu; kn: Kannada; ml: Malayalam; mr: Marathi; gu: Gujarati; pa: Punjabi; or: Odia; as: Assamese | names of the languages |  |
| `customer (man)` | Suresh Raja ji | how Ria names a man |  |
| `customer (woman)` | Priya Devi ji | how Ria names a woman |  |
| `money` | ₹16,600; ₹1,44,170 | 16,600 rupees; 1,44,170 rupees |  |
| `date` | 25 November | 25 November |  |
| `slot (spoken) today 4:00 PM` | aaj shaam 4 baje | today 4:00 PM |  |
| `slot (written) today 4:00 PM` | aaj shaam 4:00 baje | today 4:00 PM |  |
| `slot (spoken) tomorrow 11:00 AM` | kal subah 11 baje | tomorrow 11:00 AM |  |
| `slot (written) tomorrow 11:00 AM` | kal subah 11:00 baje | tomorrow 11:00 AM |  |
| `slot (spoken) tomorrow 4:30 PM` | kal shaam saadhe 4 baje | tomorrow 4:30 PM |  |
| `slot (written) tomorrow 4:30 PM` | kal shaam 4:30 baje | tomorrow 4:30 PM |  |
| `slot (spoken) today 1:30 PM` | aaj dopahar dedh baje | today 1:30 PM |  |
| `slot (written) today 1:30 PM` | aaj dopahar 1:30 baje | today 1:30 PM |  |
| `slot (spoken) day after tomorrow 11:15 AM` | parson subah sava 11 baje | day after tomorrow 11:15 AM |  |
| `slot (written) day after tomorrow 11:15 AM` | Tuesday, 24 November ko subah 11:15 baje | day after tomorrow 11:15 AM |  |
| `slot (spoken) in four days, 3:45 PM` | 26 November ko dopahar paune 4 baje | in four days, 3:45 PM |  |
| `slot (written) in four days, 3:45 PM` | Thursday, 26 November ko dopahar 3:45 baje | in four days, 3:45 PM |  |
| `slot (spoken) tomorrow 7:10 PM` | kal raat 7 bajkar 10 minute pe | tomorrow 7:10 PM |  |
| `slot (written) tomorrow 7:10 PM` | kal raat 7:10 baje | tomorrow 7:10 PM |  |

## Choices I am least sure of

- `open1` puts the AI disclosure right after the name, before the broker: "Namaste, main Ria, ek AI assistant, SSG Insurance Brokers ki taraf se bol rahi hoon." Please confirm a listener hears "AI assistant" clearly at this speed.
- Third pass (conversation round): the lines were edited against `docs/langs/style-guide.md`. The rows above show the current wording; the back-translations still give the meaning.
- `offer1` says "Aapka sedan insurance Insurer B ke saath hai" (your sedan insurance is with Insurer B). This avoids "aapki sedan / aapka scooter", where the possessive would change with the vehicle type. Two-wheelers come out as "Aapka bike insurance", "Aapka scooter insurance".
- `offer2Ask` asks "Toh kya renew kar dein?" (So shall we renew it?) rather than "Aap renew karna chahenge?", whose verb changes with the customer's gender.
- `renew2` and `quoteChosen` say "please mat batayiye" (please don't tell). Is this firm enough without sounding rude? "Mat bataiyega" is softer.
- `cardStop` starts with "Ek second" to stop the customer mid-sentence. "Ruk jaiye" is stronger; is it better here?
- English words kept in English: AI assistant, call, record, insurance, renewal, premium, percent, no-claim bonus, renew, secure, payment link, WhatsApp, SMS, card details, OTP, password, safe, options, quotes, discount, promise, advisor, time, records, update, policy, company, working day, team, connect, request, sorry, thank you, line, hello, end, disturb, details, share. Hindi kept for: gaadi (vehicle), awaaz (voice), pareshani (trouble), dhyan se (carefully), samajh (understand), pakka (certain).
- Motorcycle is said "bike", as people say it.
- Ria reads a quote's highlight only when the quote has one written in Hinglish (`hlByLang.hg`); otherwise she reads the insurer and premium only (`quotePlain`). The sample policies have none, so the English highlight is not read into a Hinglish sentence.
- Customer replies avoid the speaker's gender: "Haan ji, main hi hoon" instead of "bol raha / bol rahi hoon", "Main unki family se hoon".
- Messages name the vehicle as the policy does ("Sedan") inside "aapki gaadi (Sedan, number ending 2291)", so the sentence does not depend on the vehicle's gender.
- Ria is written as a woman throughout. If a broker sets a male voice, the lines need a male version.
