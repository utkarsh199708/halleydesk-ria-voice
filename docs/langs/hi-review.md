# Hindi language pack: review sheet

Pack: `src/core/langs/hi.ts`, provider code `hi-IN`, status `draft`. Every line, reply and message is listed in `meta.unreviewed` until a native speaker and the broker's compliance lead approve the wording.

How to review: read each wording aloud as a call-centre agent would say it on the phone. Write your correction in the last column; leave it empty if the wording is right. Keep every `{{placeholder}}` exactly as it is. The back-translation is the translator's own reading of the wording into English, so you can see what was meant.

Ria must still: say she is an AI assistant, say the call may be recorded, never ask for card details, OTP or passwords, never offer a discount, and connect a person when asked. A correction must not drop or soften any of these.

## Ria's lines

| Key | Wording | Back-translation | Correction |
|---|---|---|---|
| `open1` | {{greeting}}, मैं {{agent}} हूँ। मैं {{broker}} की तरफ़ से कॉल कर रही एक AI असिस्टेंट हूँ। | {{greeting}}, I am {{agent}}. I am an AI assistant calling on behalf of {{broker}}. _(First sentence: greeting, Ria is an AI assistant, on behalf of the broker)_ |  |
| `open2` | यह कॉल रिकॉर्ड हो सकती है। क्या मेरी बात {{customer}} से हो रही है? | This call may be recorded. Am I speaking with {{customer}}? (name followed by "ji") _(Recording notice, then asks for the customer by name)_ |  |
| `robot` | जी हाँ, मैं {{agent}} हूँ, {{broker}} की AI असिस्टेंट। आप चाहें तो मैं आपको किसी व्यक्ति से जोड़ सकती हूँ। क्या मेरी बात {{customer}} से हो रही है? | Yes, I am {{agent}}, the AI assistant of {{broker}}. If you wish, I can connect you to a person. Am I speaking with {{customer}}? _(Answers "are you a robot?", offers a person, asks for the customer again)_ |  |
| `confirmed` | धन्यवाद। मैं आपकी गाड़ी के इंश्योरेंस रिन्यूअल के बारे में कॉल कर रही हूँ। क्या आपके पास एक मिनट है? | Thank you. I am calling about your vehicle's insurance renewal. Do you have a minute? _(Identity confirmed: says why she is calling)_ |  |
| `confirmedCallback` | धन्यवाद। जैसा कहा था, मैं आपकी गाड़ी के इंश्योरेंस रिन्यूअल के बारे में दोबारा कॉल कर रही हूँ। क्या आपके पास एक मिनट है? | Thank you. As I said, I am calling again about your vehicle's insurance renewal. Do you have a minute? _(Identity confirmed on a promised callback)_ |  |
| `offer1` | आपकी {{vehicle}} गाड़ी का {{insurer}} वाला इंश्योरेंस {{due}}। गाड़ी नंबर के आखिरी चार अंक {{reg_last4}} हैं। | Your {{vehicle}} vehicle's {{insurer}} insurance {{due}}. The last four digits of the vehicle number are {{reg_last4}}. _(Vehicle, insurer, when the policy ends, last four of the registration)_ |  |
| `offer2Premium` | रिन्यूअल प्रीमियम {{premium}} है। | The renewal premium is {{premium}}. _(The renewal premium)_ |  |
| `offer2Ncb` | आपका {{ncb}} प्रतिशत नो-क्लेम बोनस इस प्रीमियम में बरकरार है। | Your {{ncb}} percent no-claim bonus stays intact in this premium. _(No-claim bonus kept (only when there is one))_ |  |
| `offer2Ask` | तो क्या इसे रिन्यू कर दें? | So shall we renew it? _(Asks whether to renew)_ |  |
| `renew1` | बढ़िया। मैं इसी नंबर के WhatsApp पर एक सुरक्षित पेमेंट लिंक भेज दूँगी। | Great. I will send a secure payment link to the WhatsApp of this same number. _(Will send a secure payment link on WhatsApp)_ |  |
| `renew2` | कृपया इस कॉल पर कार्ड की डिटेल्स, OTP या पासवर्ड न बताएँ। WhatsApp ठीक रहेगा, या SMS पर भेजूँ? | Please do not tell card details, OTP or password on this call. Will WhatsApp be fine, or shall I send it by SMS? _(No card, OTP or password on the call; WhatsApp or SMS?)_ |  |
| `cardStop` | कृपया यह इस कॉल पर न बताएँ। यह सुरक्षित नहीं है। मैं इसकी जगह एक सुरक्षित पेमेंट लिंक भेज दूँगी। WhatsApp ठीक रहेगा, या SMS पर भेजूँ? | Please do not tell this on this call. It is not safe. Instead I will send a secure payment link. Will WhatsApp be fine, or shall I send it by SMS? _(Stops the customer giving card details)_ |  |
| `linkDone` | हो गया। एक मिनट में आपको लिंक मिल जाएगा। धन्यवाद, आपका दिन अच्छा रहे। | It is done. You will get the link in a minute. Thank you, have a good day. _(Link sent, closing)_ |  |
| `price1` | मैं समझ सकती हूँ। मेरे पास आपके लिए कुछ और ऑप्शन भी हैं। | I can understand. I have some other options for you too. _(Price concern acknowledged)_ |  |
| `quote` | {{ordinal}} ऑप्शन है {{insurer}}, {{premium}} में, {{highlight}}। | The {{ordinal}} option is {{insurer}}, at {{premium}}, {{highlight}}. _(Reads one alternative quote with its highlight)_ |  |
| `quoteNote` | {{ordinal}} ऑप्शन है {{insurer}}, {{premium}} में। {{highlight}}। | The {{ordinal}} option is {{insurer}}, at {{premium}}. {{highlight}}. _(Reads one alternative quote with a written note)_ |  |
| `quotePlain` | {{ordinal}} ऑप्शन है {{insurer}}, {{premium}} में। | The {{ordinal}} option is {{insurer}}, at {{premium}}. _(Reads one alternative quote without a highlight)_ |  |
| `priceAsk` | क्या इनमें से कोई ऑप्शन ठीक रहेगा? या मैं डिटेल्स WhatsApp पर भेज दूँ? | Will any of these options be fine? Or shall I send the details on WhatsApp? _(Asks which quote, or offers the details by WhatsApp)_ |  |
| `quoteChosen` | ज़रूर। मैं {{insurer}} के {{premium}} वाले ऑप्शन का पेमेंट लिंक WhatsApp पर भेज दूँगी। कृपया इस कॉल पर कार्ड की डिटेल्स या OTP न बताएँ। | Sure. I will send the payment link for the {{premium}} option of {{insurer}} on WhatsApp. Please do not tell card details or OTP on this call. _(Confirms the chosen quote and the link)_ |  |
| `discount` | मैं इस कॉल पर कोई डिस्काउंट नहीं दे सकती। और जो बात मैं पक्की नहीं कर सकती, उसका वादा नहीं करना चाहती। मैं हमारे एडवाइज़र से आपको कॉल करवा सकती हूँ। क्या ऐसा कर दूँ? | I cannot give any discount on this call. And I do not want to promise something I cannot confirm. I can have our advisor call you. Shall I do that? _(Cannot offer a discount; offers an advisor)_ |  |
| `askTime` | आपके लिए कौन-सा समय ठीक रहेगा? | Which time will suit you? _(Asks a time for the advisor to call)_ |  |
| `advisorBooked` | तो हमारे एडवाइज़र आपको {{slot}} कॉल करेंगे। धन्यवाद, आपका दिन अच्छा रहे। | So our advisor will call you {{slot}}. Thank you, have a good day. _(Advisor call booked, closing)_ |  |
| `sendDetails` | ज़रूर। मैं रिन्यूअल की डिटेल्स और सारे ऑप्शन WhatsApp पर भेज दूँगी। मैं आपको दोबारा कब कॉल करूँ? | Sure. I will send the renewal details and all the options on WhatsApp. When shall I call you again? _(Will send the details and quotes; asks when to call back)_ |  |
| `later1` | कोई बात नहीं। आपके लिए कौन-सा समय ठीक रहेगा? | No problem. Which time will suit you? _(Asks what time suits for a callback)_ |  |
| `laterConfirm` | तो मैं आपको {{slot}} कॉल करूँगी। सही है? | So I will call you {{slot}}. Is that right? _(Repeats the callback time back)_ |  |
| `laterClose` | धन्यवाद। तब बात करते हैं। | Thank you. We will talk then. _(Callback agreed, closing)_ |  |
| `else1` | अच्छा, बताने के लिए धन्यवाद। मैं हमारे रिकॉर्ड में अपडेट कर दूँगी। आपने किस इंश्योरेंस कंपनी से रिन्यू करवाया, क्या मैं यह पूछ सकती हूँ? न बताना चाहें तो कोई बात नहीं। | Okay, thank you for telling me. I will update it in our records. May I ask which insurance company you renewed with? If you do not wish to say, no problem. _(Renewed elsewhere: asks which insurer, may skip)_ |  |
| `else2` | धन्यवाद। और क्या आपको पता है कि नई पॉलिसी कब खत्म होगी? यह भी न बताना चाहें तो कोई बात नहीं। | Thank you. And do you know when the new policy will end? If you do not wish to say this either, no problem. _(Asks when the new policy ends, may skip)_ |  |
| `elseClose` | धन्यवाद। गाड़ी ध्यान से चलाइएगा। | Thank you. Please drive carefully. _(Renewed elsewhere, closing)_ |  |
| `sold1` | बताने के लिए धन्यवाद। मैं हमारे रिकॉर्ड में अपडेट कर दूँगी। अगर आपने कोई और गाड़ी ली है, तो क्या {{broker}} उसके इंश्योरेंस के बारे में आपको कॉल करे? | Thank you for telling me. I will update it in our records. If you have taken another vehicle, should {{broker}} call you about its insurance? _(Vehicle sold: asks about a call for a new vehicle)_ |  |
| `soldYes` | धन्यवाद। हमारी टीम एक वर्किंग डे के अंदर आपको कॉल करेगी। नमस्ते। | Thank you. Our team will call you within one working day. Goodbye. _(Team will call about the new vehicle, closing)_ |  |
| `soldNo` | कोई बात नहीं। धन्यवाद, गाड़ी ध्यान से चलाइएगा। | No problem. Thank you, please drive carefully. _(No call wanted, closing)_ |  |
| `human1` | ज़रूर। मैं अभी आपको {{broker}} की टीम से जोड़ रही हूँ। कृपया लाइन पर बने रहें। | Sure. I am connecting you to the {{broker}} team now. Please stay on the line. _(Connects to the team)_ |  |
| `notInt` | समझ गई। आपके समय के लिए धन्यवाद। नमस्ते। | Understood. Thank you for your time. Goodbye. _(Not interested, closing)_ |  |
| `dnc` | बिल्कुल। मैंने आपकी रिक्वेस्ट नोट कर ली है। परेशानी के लिए माफ़ी चाहती हूँ। नमस्ते। | Certainly. I have noted your request. I apologise for the trouble. Goodbye. _(Do-not-call request noted, closing)_ |  |
| `wrong1` | धन्यवाद। उनसे बात करने के लिए कौन-सा समय सही रहेगा? मैं कोई भी डिटेल शेयर नहीं करूँगी। | Thank you. What time would be right to speak with them? I will not share any details. _(Someone else answered: asks a good time, shares nothing)_ |  |
| `unavailClose` | धन्यवाद। हम {{slot}} फिर से कोशिश करेंगे। नमस्ते। | Thank you. We will try again {{slot}}. Goodbye. _(Will try again at the time given, closing)_ |  |
| `wrongNum` | परेशान करने के लिए माफ़ी चाहती हूँ। धन्यवाद। | I apologise for disturbing you. Thank you. _(Wrong number, closing)_ |  |
| `voicemail` | नमस्ते, मैं {{agent}} हूँ, {{broker}} की AI असिस्टेंट। मैं गाड़ी के इंश्योरेंस रिन्यूअल के बारे में कॉल कर रही हूँ। कृपया हमें इसी नंबर पर वापस कॉल करें। धन्यवाद। | Hello, I am {{agent}}, the AI assistant of {{broker}}. I am calling about a vehicle insurance renewal. Please call us back on this same number. Thank you. _(Voicemail message, no policy detail)_ |  |
| `unclear1` | माफ़ कीजिए, ज़रा एक बार फिर से बताइए? | Excuse me, please say it once more? _(Did not understand: asks once more)_ |  |
| `unclear2` | माफ़ कीजिए, मुझे ठीक से समझ नहीं आ रहा। मैं आपको किसी व्यक्ति से जोड़ देती हूँ। | Excuse me, I am not understanding properly. I will connect you to a person. _(Did not understand twice: connects to a person)_ |  |
| `silence1` | माफ़ कीजिए, मुझे आपकी आवाज़ नहीं आ रही। क्या आप लाइन पर हैं? | Excuse me, I cannot hear your voice. Are you on the line? _(Heard nothing: asks whether the customer is there)_ |  |
| `silenceEnd` | मुझे अब भी आपकी आवाज़ नहीं आ रही, इसलिए मैं बाद में फिर कॉल करूँगी। धन्यवाद। नमस्ते। | I still cannot hear your voice, so I will call again later. Thank you. Goodbye. _(Heard nothing again: will call later, closing)_ |  |

## What the customer says (the simulator plays these)

| Key | Wording | Back-translation | Correction |
|---|---|---|---|
| `reply.me` | हाँ जी, मैं ही हूँ। | Yes, it is me. |  |
| `reply.family` | {{first}} जी अभी घर पर नहीं हैं। मैं उनकी फैमिली से हूँ। | {{first}} ji is not at home right now. I am from their family. |  |
| `reply.wrongnum` | सॉरी, आपने गलत नंबर लगाया है। | Sorry, you have dialled the wrong number. |  |
| `reply.robot` | एक मिनट, आप रोबोट हैं क्या? | One minute, are you a robot? |  |
| `reply.go` | हाँ, बोलिए। | Yes, go ahead. |  |
| `reply.busy` | अभी थोड़ा बिज़ी हूँ। बाद में कॉल कीजिए। | A bit busy right now. Call later. |  |
| `reply.renew` | हाँ जी, रिन्यू कर दीजिए। | Yes, renew it. |  |
| `reply.price` | ये तो बहुत ज़्यादा है। कुछ सस्ता नहीं है क्या? | This is too much. Is there nothing cheaper? |  |
| `reply.later` | बाद में कॉल कर लीजिए, प्लीज़। | Please call later. |  |
| `reply.elsewhere` | मैंने तो पिछले हफ़्ते ही रिन्यू करवा लिया। | I already got it renewed last week. |  |
| `reply.sold` | वो गाड़ी तो मैंने बेच दी। | I sold that vehicle. |  |
| `reply.human` | मुझे किसी इंसान से बात करनी है, प्लीज़। | I want to talk to a human, please. |  |
| `reply.notint` | इंटरेस्ट नहीं है, थैंक यू। | Not interested, thank you. |  |
| `reply.dnc` | प्लीज़ मुझे दोबारा कॉल मत कीजिए। | Please do not call me again. |  |
| `reply.wa` | WhatsApp ठीक है। | WhatsApp is fine. |  |
| `reply.sms` | SMS भेज दीजिए। | Send an SMS. |  |
| `reply.card` | मैं अपना कार्ड नंबर अभी बता दूँ? | Shall I tell you my card number now? |  |
| `reply.q1` | पहला वाला ऑप्शन, लिंक भेज दीजिए। | The first option, send the link. |  |
| `reply.q2` | दूसरा वाला ऑप्शन, लिंक भेज दीजिए। | The second option, send the link. |  |
| `reply.details` | बस डिटेल्स WhatsApp पर भेज दीजिए। | Just send the details on WhatsApp. |  |
| `reply.discount` | अब भी ज़्यादा है। कुछ डिस्काउंट मिल सकता है? | Still too much. Can I get some discount? |  |
| `reply.yesAdvisor` | हाँ जी, करवा दीजिए। | Yes, please arrange it. |  |
| `reply.noThanks` | नहीं, थैंक यू। | No, thank you. |  |
| `reply.yesNewVehicle` | हाँ जी, कॉल करवा दीजिए। | Yes, please have them call. |  |
| `reply.right` | हाँ, सही है। | Yes, that is right. |  |
| `reply.notRight` | नहीं, किसी और टाइम पर कीजिए। | No, do it at some other time. |  |
| `reply.skip` | वो रहने दीजिए, नहीं बताना। | Leave that, I do not want to say. |  |
| `reply.ok` | ठीक है, थैंक यू। | Okay, thank you. |  |
| `reply.eve` | शाम 6 बजे के बाद कॉल कीजिए। | Call after 6 in the evening. |  |
| `reply.mor` | कल सुबह कॉल कर लीजिए। | Call tomorrow morning. |  |
| `reply.slot` | {{slot}} ठीक रहेगा। | {{slot}} will be fine. |  |
| `reply.otherTime` | किसी और टाइम पर कॉल कीजिए, प्लीज़। | Please call at some other time. |  |
| `reply.ins` | {{insurer}} से करवाया है। | I got it done with {{insurer}}. |  |
| `reply.insOther` | किसी दूसरी कंपनी से। | With another company. |  |
| `reply.expsame` | अगले साल {{date}} के आसपास खत्म होगी। | It will end around {{date}} next year. |  |
| `reply.expskip` | पक्का पता नहीं। | I do not know for sure. |  |
| `reply.lang` | {{language}} में बात कर सकते हैं? | Can we talk in {{language}}? |  |

## WhatsApp and SMS messages

| Key | Wording | Back-translation | Correction |
|---|---|---|---|
| `message.payment` | नमस्ते {{customer_name}}, यह मैसेज {{broker_name}} की तरफ़ से है। आपकी {{vehicle}} गाड़ी (नंबर के आखिरी अंक {{registration_last4}}) का इंश्योरेंस रिन्यू करने के लिए: {{insurer}}, प्रीमियम ₹{{premium}}। हम कॉल या चैट पर कभी भी कार्ड की डिटेल्स, OTP या पासवर्ड नहीं माँगते। आपका सुरक्षित लिंक: {{payment_link}} | Hello {{customer_name}}, this message is from {{broker_name}}. To renew the insurance of your {{vehicle}} vehicle (last digits of the number {{registration_last4}}): {{insurer}}, premium ₹{{premium}}. We never ask for card details, OTP or password on a call or chat. Your secure link: {{payment_link}} |  |
| `message.missed` | नमस्ते {{customer_name}}, यह मैसेज {{broker_name}} की तरफ़ से है। आपकी गाड़ी का इंश्योरेंस {{expiry_date}} को रिन्यू होना है, इसी बारे में हमने आपको कॉल किया था। आप इसी नंबर पर हमें वापस कॉल करें, या जवाब में अपनी सुविधा का समय लिख भेजें। | Hello {{customer_name}}, this message is from {{broker_name}}. Your vehicle insurance is to be renewed on {{expiry_date}}; we called you about this. Call us back on this same number, or reply with a time that suits you. |  |
| `message.callback` | नमस्ते {{customer_name}}, बातचीत के मुताबिक, हम आपकी गाड़ी के इंश्योरेंस रिन्यूअल के बारे में आपको {{callback_time}} कॉल करेंगे। अगर यह समय ठीक नहीं है, तो जवाब में नया समय लिख भेजें। - {{broker_name}} | Hello {{customer_name}}, as per our conversation, we will call you {{callback_time}} about your vehicle insurance renewal. If this time does not suit you, reply with a new time. - {{broker_name}} |  |
| `message.renewed` | नमस्ते {{customer_name}}, धन्यवाद। आपकी {{vehicle}} गाड़ी (नंबर के आखिरी अंक {{registration_last4}}) का रिन्यूअल हमें मिल गया है। आपकी पॉलिसी का डॉक्यूमेंट जल्द ही भेजा जाएगा। मदद के लिए इस मैसेज का जवाब दें। - {{broker_name}} | Hello {{customer_name}}, thank you. We have received the renewal for your {{vehicle}} vehicle (last digits of the number {{registration_last4}}). Your policy document will be sent soon. For help, reply to this message. - {{broker_name}} |  |
| `message.quotes` | नमस्ते {{customer_name}}, बातचीत के मुताबिक, आपकी {{vehicle}} गाड़ी (नंबर के आखिरी अंक {{registration_last4}}) के रिन्यूअल ऑप्शन: अभी वाला {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}। ऑप्शन नंबर लिखकर जवाब दें, या तय समय पर हम आपको कॉल करेंगे। - {{broker_name}} | Hello {{customer_name}}, as per our conversation, the renewal options for your {{vehicle}} vehicle (last digits of the number {{registration_last4}}): current {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. Reply with the option number, or we will call you at the agreed time. - {{broker_name}} |  |

## Words, names, amounts and times (as the pack produces them)

| Key | Wording | Back-translation | Correction |
|---|---|---|---|
| `words.greeting` | नमस्ते | hello (the same at every hour) |  |
| `words.due.today` | आज खत्म हो रहा है | ends today |  |
| `words.due.tomorrow` | कल खत्म हो रहा है | ends tomorrow |  |
| `words.due.days` | {{n}} दिन में खत्म हो रहा है | ends in {{n}} days |  |
| `words.ordinals` | पहला, दूसरा | first, second |  |
| `words.months` | जनवरी, फ़रवरी, मार्च, अप्रैल, मई, जून, जुलाई, अगस्त, सितंबर, अक्टूबर, नवंबर, दिसंबर | January to December |  |
| `words.vehicles` | Sedan: सेडान; Hatchback: हैचबैक; Motorcycle: मोटरसाइकिल; Scooter: स्कूटर; Compact SUV: कॉम्पैक्ट SUV; MPV: MPV | the vehicle types, as said |  |
| `words.languageNames` | en: इंग्लिश; ta: तमिल; hi: हिंदी; mr: मराठी; gu: गुजराती; pa: पंजाबी; as: असमिया; bn: बांग्ला; kn: कन्नड़; ml: मलयालम; or: ओड़िया; te: तेलुगु | names of the languages |  |
| `customer (man)` | Suresh Raja जी | how Ria names a man (name not yet in this script) |  |
| `customer (woman)` | Priya Devi जी | how Ria names a woman (name not yet in this script) |  |
| `customer (no gender)` | Suresh Raja जी | how Ria names a customer with no gender on file |  |
| `money` | 16,600 रुपये | 16,600 rupees |  |
| `date` | 25 नवंबर | 25 November |  |
| `slot (spoken) today 4:00 PM` | आज शाम 4 बजे | today 4:00 PM |  |
| `slot (written) today 4:00 PM` | आज शाम 4:00 बजे | today 4:00 PM |  |
| `slot (spoken) tomorrow 11:00 AM` | कल सुबह 11 बजे | tomorrow 11:00 AM |  |
| `slot (written) tomorrow 11:00 AM` | कल सुबह 11:00 बजे | tomorrow 11:00 AM |  |
| `slot (spoken) tomorrow 4:30 PM` | कल शाम साढ़े 4 बजे | tomorrow 4:30 PM |  |
| `slot (written) tomorrow 4:30 PM` | कल शाम 4:30 बजे | tomorrow 4:30 PM |  |
| `slot (spoken) today 1:30 PM` | आज दोपहर डेढ़ बजे | today 1:30 PM |  |
| `slot (written) today 1:30 PM` | आज दोपहर 1:30 बजे | today 1:30 PM |  |
| `slot (spoken) day after tomorrow 11:15 AM` | परसों सुबह सवा 11 बजे | day after tomorrow 11:15 AM |  |
| `slot (written) day after tomorrow 11:15 AM` | मंगलवार, 24 नवंबर को सुबह 11:15 बजे | day after tomorrow 11:15 AM |  |
| `slot (spoken) in four days, 3:45 PM` | 26 नवंबर को दोपहर पौने 4 बजे | in four days, 3:45 PM |  |
| `slot (written) in four days, 3:45 PM` | गुरुवार, 26 नवंबर को दोपहर 3:45 बजे | in four days, 3:45 PM |  |
| `slot (spoken) tomorrow 7:10 PM` | कल रात 7 बजकर 10 मिनट पर | tomorrow 7:10 PM |  |
| `slot (written) tomorrow 7:10 PM` | कल रात 7:10 बजे | tomorrow 7:10 PM |  |

## Choices I am least sure of

- `offer2Ask` asks "So shall we renew it?" (तो क्या इसे रिन्यू कर दें?) rather than "Would you like to renew?". The natural form (चाहेंगे / चाहेंगी) changes with the customer's gender, and the lines do not know it. The same rule shaped `else1` ("may I ask") and `wrong1`. Please say whether this sounds pushy.
- The customer is named with the full name followed by जी ("Priya Devi जी"), for the identity check. Would the first name with जी be more natural?
- `offer1` says "आपकी {{vehicle}} गाड़ी", which gives "आपकी स्कूटर गाड़ी" and "आपकी मोटरसाइकिल गाड़ी" for two-wheelers. Without गाड़ी, स्कूटर would need आपके. Is गाड़ी acceptable for a scooter?
- "{{insurer}} वाला इंश्योरेंस" for "your insurance with {{insurer}}".
- Loanwords versus Hindi words: एडवाइज़र (not सलाहकार), डिस्काउंट (not छूट), इंश्योरेंस (not बीमा), वर्किंग डे (not कामकाजी दिन), रिक्वेस्ट (not अनुरोध).
- Customer replies avoid the speaker's gender because the simulator plays them for any customer: "हाँ जी, मैं ही हूँ" instead of "मैं ही बोल रहा / रही हूँ", "मैं उनकी फैमिली से हूँ".
- Sentences end with the danda (।). The voice provider's request splitter knows it.
- Clock times are said the spoken way: सवा 4, साढ़े 4, पौने 5, डेढ़, ढाई; other minutes as "7 बजकर 10 मिनट पर". Written times in messages stay as "4:30 बजे".
- The payment message puts the link last ("...Your secure link: {{payment_link}}"), so no full stop or danda sits against the address.
- "Registration ending 2291" is said as "the last four digits of the vehicle number are 2291", and in messages "(last digits of the number 2291)".
- Ria reads a quote's highlight only when the quote has one in this language (`hlByLang.hi`); otherwise she reads the insurer and premium only (`quotePlain`). The sample policies have no highlight in this language.
- Ria is written as a woman throughout (verb forms). If a broker sets a male voice, the lines need a male version.

## Loanwords

- Kept in Latin letters: AI, WhatsApp, OTP, SMS, SUV, MPV, the ₹ sign, and every name that comes through a placeholder (broker, insurer, Ria, customer names not yet in Devanagari).
- Written in Devanagari script the way people say them: कॉल, रिकॉर्ड, इंश्योरेंस, रिन्यू, रिन्यूअल, प्रीमियम, पॉलिसी, पेमेंट, लिंक, कार्ड, डिटेल्स, पासवर्ड, ऑप्शन, डिस्काउंट, एडवाइज़र, टीम, लाइन, अपडेट, शेयर, रिक्वेस्ट, नो-क्लेम बोनस, असिस्टेंट, वर्किंग डे, मैसेज, चैट, डॉक्यूमेंट, सेडान, हैचबैक, स्कूटर; in replies also सॉरी, बिज़ी, प्लीज़, इंटरेस्ट, थैंक यू, टाइम, फैमिली.
