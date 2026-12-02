# Marathi language pack: review sheet

Pack: `src/core/langs/mr.ts`, provider code `mr-IN`, status `draft`. Every line, reply and message is listed in `meta.unreviewed` until a native speaker and the broker's compliance lead approve the wording.

How to review: read each wording aloud as a call-centre agent would say it on the phone. Write your correction in the last column; leave it empty if the wording is right. Keep every `{{placeholder}}` exactly as it is. The back-translation is the translator's own reading of the wording into English, so you can see what was meant.

Ria must still: say she is an AI assistant, say the call may be recorded, never ask for card details, OTP or passwords, never offer a discount, and connect a person when asked. A correction must not drop or soften any of these.

## Ria's lines

| Key | Wording | Back-translation | Correction |
|---|---|---|---|
| `open1` | {{greeting}}, मी {{agent}} बोलतेय. मी {{broker}} यांच्या वतीने कॉल करणारी AI असिस्टंट आहे. | {{greeting}}, I am {{agent}} speaking. I am an AI assistant calling on behalf of {{broker}}. _(First sentence: greeting, Ria is an AI assistant, on behalf of the broker)_ |  |
| `open2` | हा कॉल रेकॉर्ड केला जाऊ शकतो. मी {{customer}} यांच्याशी बोलतेय का? | This call may be recorded. Am I speaking with {{customer}}? (respectful "yanchyashi") _(Recording notice, then asks for the customer by name)_ |  |
| `robot` | हो, मी {{agent}}, {{broker}} यांची AI असिस्टंट. तुम्हाला हवं असल्यास मी तुम्हाला एखाद्या व्यक्तीशी जोडून देऊ शकते. मी {{customer}} यांच्याशी बोलतेय का? | Yes, I am {{agent}}, the AI assistant of {{broker}}. If you want, I can connect you to a person. Am I speaking with {{customer}}? _(Answers "are you a robot?", offers a person, asks for the customer again)_ |  |
| `confirmed` | धन्यवाद. मी तुमच्या गाडीच्या इन्शुरन्स रिन्यूअलबद्दल कॉल करतेय. तुमच्याकडे एक मिनिट आहे का? | Thank you. I am calling about your vehicle's insurance renewal. Do you have a minute? _(Identity confirmed: says why she is calling)_ |  |
| `confirmedCallback` | धन्यवाद. सांगितल्याप्रमाणे, तुमच्या गाडीच्या इन्शुरन्स रिन्यूअलबद्दल मी पुन्हा कॉल करतेय. तुमच्याकडे एक मिनिट आहे का? | Thank you. As I said, I am calling again about your vehicle's insurance renewal. Do you have a minute? _(Identity confirmed on a promised callback)_ |  |
| `offer1` | तुमच्या {{vehicle}} गाडीचा {{insurer}} इन्शुरन्स {{due}}. गाडी नंबरचे शेवटचे चार अंक {{reg_last4}} आहेत. | Your {{vehicle}} vehicle's {{insurer}} insurance {{due}}. The last four digits of the vehicle number are {{reg_last4}}. _(Vehicle, insurer, when the policy ends, last four of the registration)_ |  |
| `offer2Premium` | रिन्यूअलचा प्रीमियम {{premium}} आहे. | The renewal premium is {{premium}}. _(The renewal premium)_ |  |
| `offer2Ncb` | तुमचा {{ncb}} टक्के नो-क्लेम बोनस या प्रीमियममध्ये कायम आहे. | Your {{ncb}} percent no-claim bonus remains in this premium. _(No-claim bonus kept (only when there is one))_ |  |
| `offer2Ask` | तुम्हाला रिन्यू करायचं आहे का? | Do you want to renew? _(Asks whether to renew)_ |  |
| `renew1` | छान. मी या नंबरच्या WhatsApp वर एक सुरक्षित पेमेंट लिंक पाठवते. | Nice. I will send a secure payment link to this number's WhatsApp. _(Will send a secure payment link on WhatsApp)_ |  |
| `renew2` | कृपया या कॉलवर कार्डची माहिती, OTP किंवा पासवर्ड सांगू नका. WhatsApp चालेल, की SMS पाठवू? | Please do not tell card information, OTP or password on this call. Will WhatsApp do, or shall I send SMS? _(No card, OTP or password on the call; WhatsApp or SMS?)_ |  |
| `cardStop` | कृपया ते या कॉलवर सांगू नका. ते सुरक्षित नाही. त्याऐवजी मी एक सुरक्षित पेमेंट लिंक पाठवते. WhatsApp चालेल, की SMS पाठवू? | Please do not tell that on this call. It is not safe. Instead I will send a secure payment link. Will WhatsApp do, or shall I send SMS? _(Stops the customer giving card details)_ |  |
| `linkDone` | झालं. एका मिनिटात तुम्हाला लिंक मिळेल. धन्यवाद, तुमचा दिवस छान जावो. | Done. You will get the link in a minute. Thank you, may your day go well. _(Link sent, closing)_ |  |
| `price1` | मी समजू शकते. माझ्याकडे तुमच्यासाठी आणखी काही पर्याय आहेत. | I can understand. I have some more options for you. _(Price concern acknowledged)_ |  |
| `quote` | {{ordinal}} पर्याय: {{insurer}}, प्रीमियम {{premium}}, {{highlight}}. | {{ordinal}} option: {{insurer}}, premium {{premium}}, {{highlight}}. _(Reads one alternative quote with its highlight)_ |  |
| `quoteNote` | {{ordinal}} पर्याय: {{insurer}}, प्रीमियम {{premium}}. {{highlight}}. | {{ordinal}} option: {{insurer}}, premium {{premium}}. {{highlight}}. _(Reads one alternative quote with a written note)_ |  |
| `quotePlain` | {{ordinal}} पर्याय: {{insurer}}, प्रीमियम {{premium}}. | {{ordinal}} option: {{insurer}}, premium {{premium}}. _(Reads one alternative quote without a highlight)_ |  |
| `priceAsk` | यापैकी एखादा पर्याय चालेल का? नाहीतर मी माहिती WhatsApp वर पाठवू शकते. | Will one of these options do? Otherwise I can send the information on WhatsApp. _(Asks which quote, or offers the details by WhatsApp)_ |  |
| `quoteChosen` | नक्की. {{insurer}}, {{premium}} या पर्यायाची पेमेंट लिंक मी WhatsApp वर पाठवते. कृपया या कॉलवर कार्डची माहिती किंवा OTP सांगू नका. | Sure. I will send the payment link for this option, {{insurer}}, {{premium}}, on WhatsApp. Please do not tell card information or OTP on this call. _(Confirms the chosen quote and the link)_ |  |
| `discount` | मी या कॉलवर कोणतीही सूट देऊ शकत नाही. जे नक्की नाही, त्याचं आश्वासन मला द्यायचं नाही. मी आमच्या सल्लागारांना तुम्हाला कॉल करायला सांगू शकते. चालेल का? | I cannot give any discount on this call. I do not want to give a promise about what is not certain. I can ask our advisor to call you. Will that do? _(Cannot offer a discount; offers an advisor)_ |  |
| `askTime` | तुम्हाला कोणती वेळ सोयीची आहे? | Which time is convenient for you? _(Asks a time for the advisor to call)_ |  |
| `advisorBooked` | तर आमचे सल्लागार तुम्हाला {{slot}} कॉल करतील. धन्यवाद, तुमचा दिवस छान जावो. | Then our advisor will call you {{slot}}. Thank you, may your day go well. _(Advisor call booked, closing)_ |  |
| `sendDetails` | नक्की. मी रिन्यूअलची माहिती आणि सगळे पर्याय WhatsApp वर पाठवते. मी तुम्हाला परत कधी कॉल करू? | Sure. I will send the renewal information and all the options on WhatsApp. When shall I call you back? _(Will send the details and quotes; asks when to call back)_ |  |
| `later1` | काही हरकत नाही. तुम्हाला कोणती वेळ सोयीची आहे? | No problem. Which time is convenient for you? _(Asks what time suits for a callback)_ |  |
| `laterConfirm` | तर मी तुम्हाला {{slot}} कॉल करेन. बरोबर आहे ना? | Then I will call you {{slot}}. That is right, isn't it? _(Repeats the callback time back)_ |  |
| `laterClose` | धन्यवाद. तेव्हा बोलूया. | Thank you. Let us talk then. _(Callback agreed, closing)_ |  |
| `else1` | बरं, सांगितल्याबद्दल धन्यवाद. मी आमच्या रेकॉर्डमध्ये अपडेट करते. तुम्ही कोणत्या इन्शुरन्स कंपनीकडून रिन्यू केलं, ते सांगाल का? सांगायचं नसेल तर हरकत नाही. | Okay, thank you for telling me. I will update our records. Will you tell me which insurance company you renewed with? If you do not want to say, no problem. _(Renewed elsewhere: asks which insurer, may skip)_ |  |
| `else2` | धन्यवाद. आणि नवीन पॉलिसी कधी संपते, ते माहीत आहे का? हेही सांगायचं नसेल तर हरकत नाही. | Thank you. And do you know when the new policy ends? If you do not want to say this either, no problem. _(Asks when the new policy ends, may skip)_ |  |
| `elseClose` | धन्यवाद. गाडी सांभाळून चालवा. | Thank you. Drive carefully. _(Renewed elsewhere, closing)_ |  |
| `sold1` | कळवल्याबद्दल धन्यवाद. मी आमच्या रेकॉर्डमध्ये अपडेट करते. तुम्ही दुसरी गाडी घेतली असेल, तर {{broker}} यांनी तिच्या इन्शुरन्सबद्दल तुम्हाला कॉल करावा का? | Thank you for letting me know. I will update our records. If you have bought another vehicle, should {{broker}} call you about its insurance? _(Vehicle sold: asks about a call for a new vehicle)_ |  |
| `soldYes` | धन्यवाद. आमची टीम एका कामाच्या दिवसात तुम्हाला कॉल करेल. नमस्कार. | Thank you. Our team will call you within one working day. Goodbye. _(Team will call about the new vehicle, closing)_ |  |
| `soldNo` | काही हरकत नाही. धन्यवाद, गाडी सांभाळून चालवा. | No problem. Thank you, drive carefully. _(No call wanted, closing)_ |  |
| `human1` | नक्की. मी तुम्हाला आत्ता {{broker}} यांच्या टीमशी जोडते. कृपया लाइनवर थांबा. | Sure. I am connecting you to the {{broker}} team now. Please hold on the line. _(Connects to the team)_ |  |
| `notInt` | समजलं. तुमच्या वेळेबद्दल धन्यवाद. नमस्कार. | Understood. Thank you for your time. Goodbye. _(Not interested, closing)_ |  |
| `dnc` | नक्कीच. मी तुमची विनंती नोंदवली आहे. त्रासाबद्दल माफ करा. नमस्कार. | Certainly. I have recorded your request. Sorry for the trouble. Goodbye. _(Do-not-call request noted, closing)_ |  |
| `wrong1` | धन्यवाद. त्यांच्याशी बोलण्यासाठी कोणती वेळ योग्य राहील? मी कोणतीही माहिती शेअर करणार नाही. | Thank you. What time would be right to speak with them? I will not share any information. _(Someone else answered: asks a good time, shares nothing)_ |  |
| `unavailClose` | धन्यवाद. आम्ही {{slot}} पुन्हा प्रयत्न करू. नमस्कार. | Thank you. We will try again {{slot}}. Goodbye. _(Will try again at the time given, closing)_ |  |
| `wrongNum` | त्रासाबद्दल माफ करा. धन्यवाद. | Sorry for the trouble. Thank you. _(Wrong number, closing)_ |  |
| `voicemail` | नमस्कार, मी {{agent}}, {{broker}} यांची AI असिस्टंट. गाडीच्या इन्शुरन्स रिन्यूअलबद्दल कॉल करतेय. कृपया आम्हाला याच नंबरवर परत कॉल करा. धन्यवाद. | Hello, I am {{agent}}, the AI assistant of {{broker}}. I am calling about a vehicle insurance renewal. Please call us back on this same number. Thank you. _(Voicemail message, no policy detail)_ |  |
| `unclear1` | माफ करा, पुन्हा एकदा सांगाल का? | Sorry, will you say that once more? _(Did not understand: asks once more)_ |  |
| `unclear2` | माफ करा, मला नीट समजत नाहीये. मी तुम्हाला एखाद्या व्यक्तीशी जोडते. | Sorry, I am not understanding properly. I will connect you to a person. _(Did not understand three times in a row: connects to a person)_ |  |
| `silence1` | माफ करा, मला तुमचा आवाज येत नाहीये. तुम्ही लाइनवर आहात का? | Sorry, I cannot hear your voice. Are you on the line? _(Heard nothing: asks whether the customer is there)_ |  |
| `silenceEnd` | मला अजूनही तुमचा आवाज येत नाहीये, म्हणून मी नंतर पुन्हा कॉल करेन. धन्यवाद. नमस्कार. | I still cannot hear your voice, so I will call again later. Thank you. Goodbye. _(Heard nothing again: will call later, closing)_ |  |

| `switched` | हो, नक्की, मराठीत बोलूया. | Yes, sure, let us talk in Marathi. _(Said once after Ria follows the customer into another language; new, not yet reviewed)_ |  |
## What the customer says (the simulator plays these)

| Key | Wording | Back-translation | Correction |
|---|---|---|---|
| `reply.me` | हो, मीच आहे. | Yes, it is me. |  |
| `reply.family` | {{first}} आत्ता घरी नाहीत. मी त्यांच्या घरच्यांपैकी आहे. | {{first}} is not at home right now. I am one of their family. |  |
| `reply.wrongnum` | सॉरी, तुम्ही चुकीचा नंबर लावलाय. | Sorry, you have dialled the wrong number. |  |
| `reply.robot` | थांबा, तुम्ही रोबोट आहात का? | Wait, are you a robot? |  |
| `reply.go` | हो, बोला. | Yes, go ahead. |  |
| `reply.busy` | आत्ता जरा बिझी आहे. नंतर कॉल करा. | A bit busy right now. Call later. |  |
| `reply.renew` | हो, रिन्यू करून टाका. | Yes, go ahead and renew it. |  |
| `reply.price` | हे फार जास्त आहे. यापेक्षा स्वस्त काही आहे का? | This is too much. Is there anything cheaper than this? |  |
| `reply.later` | नंतर कॉल करू शकाल का? | Could you call later? |  |
| `reply.elsewhere` | मी मागच्या आठवड्यातच रिन्यू करून घेतलंय. | I already got it renewed last week. |  |
| `reply.sold` | ती गाडी मी विकली. | I sold that vehicle. |  |
| `reply.human` | मला कुणा माणसाशी बोलायचंय, प्लीज. | I want to talk to a person, please. |  |
| `reply.notint` | इंटरेस्ट नाही, थँक यू. | Not interested, thank you. |  |
| `reply.dnc` | प्लीज मला परत कॉल करू नका. | Please do not call me again. |  |
| `reply.wa` | WhatsApp चालेल. | WhatsApp will do. |  |
| `reply.sms` | SMS पाठवा, प्लीज. | Send an SMS, please. |  |
| `reply.card` | मी माझा कार्ड नंबर आत्ताच सांगू का? | Shall I tell you my card number right now? |  |
| `reply.q1` | पहिला ऑप्शन, लिंक पाठवा. | First option, send the link. |  |
| `reply.q2` | दुसरा ऑप्शन, लिंक पाठवा. | Second option, send the link. |  |
| `reply.details` | फक्त डिटेल्स WhatsApp वर पाठवा. | Just send the details on WhatsApp. |  |
| `reply.discount` | तरीही जास्त आहे. काही डिस्काउंट मिळेल का? | Still too much. Will I get some discount? |  |
| `reply.yesAdvisor` | हो, चालेल. | Yes, that will do. |  |
| `reply.noThanks` | नको, थँक यू. | No, thank you. |  |
| `reply.yesNewVehicle` | हो, चालेल. | Yes, that will do. |  |
| `reply.right` | हो, बरोबर. | Yes, right. |  |
| `reply.notRight` | नाही, दुसऱ्या वेळी करा. | No, do it another time. |  |
| `reply.skip` | ते नाही सांगायचं मला. | I do not want to say that. |  |
| `reply.ok` | ठीक आहे, थँक यू. | Okay, thank you. |  |
| `reply.eve` | संध्याकाळी 6 नंतर कॉल करा. | Call after 6 in the evening. |  |
| `reply.mor` | उद्या सकाळी कॉल करा. | Call tomorrow morning. |  |
| `reply.slot` | {{slot}} चालेल. | {{slot}} will do. |  |
| `reply.otherTime` | दुसऱ्या कुठल्या वेळी करा, प्लीज. | Please do it some other time. |  |
| `reply.ins` | {{insurer}} कडून केलंय. | Done with {{insurer}}. |  |
| `reply.insOther` | दुसऱ्या कंपनीकडून. | With another company. |  |
| `reply.expsame` | पुढच्या वर्षी {{date}}च्या आसपास संपेल. | It will end around {{date}} next year. |  |
| `reply.expskip` | नक्की माहीत नाही. | I do not know for sure. |  |
| `reply.lang` | आपण {{language}}मध्ये बोलू शकतो का? | Can we speak in {{language}}? |  |

## WhatsApp and SMS messages

| Key | Wording | Back-translation | Correction |
|---|---|---|---|
| `message.payment` | नमस्कार {{customer_name}}, हा मेसेज {{broker_name}} यांच्याकडून आहे. तुमच्या {{vehicle}} गाडीचा (नंबरचे शेवटचे अंक {{registration_last4}}) इन्शुरन्स रिन्यू करण्यासाठी: {{insurer}}, प्रीमियम ₹{{premium}}. आम्ही कॉल किंवा चॅटवर कधीही कार्डची माहिती, OTP किंवा पासवर्ड विचारत नाही. तुमची सुरक्षित लिंक: {{payment_link}} | Hello {{customer_name}} ji, this message is from {{broker_name}}. To renew the insurance of your {{vehicle}} vehicle (last digits of the number {{registration_last4}}): {{insurer}}, premium ₹{{premium}}. We never ask for card information, OTP or password on a call or chat. Your secure link: {{payment_link}} |  |
| `message.missed` | नमस्कार {{customer_name}}, हा मेसेज {{broker_name}} यांच्याकडून आहे. तुमच्या गाडीचा इन्शुरन्स {{expiry_date}}ला रिन्यू करायचा आहे, त्याबद्दल आम्ही तुम्हाला कॉल केला होता. तुम्ही याच नंबरवर आम्हाला कॉल करू शकता, किंवा तुमच्या सोयीची वेळ लिहून उत्तर द्या. | Hello {{customer_name}} ji, this message is from {{broker_name}}. Your vehicle insurance is to be renewed on {{expiry_date}}; we called you about it. You can call us on this same number, or reply with a time that suits you. |  |
| `message.callback` | नमस्कार {{customer_name}}, आपल्या बोलण्याप्रमाणे, तुमच्या गाडीच्या इन्शुरन्स रिन्यूअलबद्दल आम्ही तुम्हाला {{callback_time}} कॉल करू. ही वेळ सोयीची नसेल, तर नवीन वेळ लिहून उत्तर द्या. - {{broker_name}} | Hello {{customer_name}} ji, as we discussed, we will call you {{callback_time}} about your vehicle insurance renewal. If this time does not suit you, reply with a new time. - {{broker_name}} |  |
| `message.renewed` | नमस्कार {{customer_name}}, धन्यवाद. तुमच्या {{vehicle}} गाडीचं (नंबरचे शेवटचे अंक {{registration_last4}}) रिन्यूअल आम्हाला मिळालं आहे. तुमचा पॉलिसी डॉक्युमेंट लवकरच पाठवला जाईल. मदतीसाठी या मेसेजला उत्तर द्या. - {{broker_name}} | Hello {{customer_name}} ji, thank you. We have received the renewal of your {{vehicle}} vehicle (last digits of the number {{registration_last4}}). Your policy document will be sent soon. For help, reply to this message. - {{broker_name}} |  |
| `message.quotes` | नमस्कार {{customer_name}}, आपल्या बोलण्याप्रमाणे, तुमच्या {{vehicle}} गाडीच्या (नंबरचे शेवटचे अंक {{registration_last4}}) रिन्यूअलचे पर्याय: सध्याचा {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. पर्यायाचा नंबर लिहून उत्तर द्या, किंवा ठरल्याप्रमाणे आम्ही तुम्हाला कॉल करू. - {{broker_name}} | Hello {{customer_name}} ji, as we discussed, the renewal options for your {{vehicle}} vehicle (last digits of the number {{registration_last4}}): current {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. Reply with the option number, or we will call you as agreed. - {{broker_name}} |  |

## Words, names, amounts and times (as the pack produces them)

| Key | Wording | Back-translation | Correction |
|---|---|---|---|
| `words.greeting` | नमस्कार | hello (the same at every hour) |  |
| `words.due.today` | आज संपत आहे | ends today |  |
| `words.due.tomorrow` | उद्या संपत आहे | ends tomorrow |  |
| `words.due.days` | {{n}} दिवसांत संपत आहे | ends in {{n}} days |  |
| `words.ordinals` | पहिला, दुसरा | first, second |  |
| `words.months` | जानेवारी, फेब्रुवारी, मार्च, एप्रिल, मे, जून, जुलै, ऑगस्ट, सप्टेंबर, ऑक्टोबर, नोव्हेंबर, डिसेंबर | January to December |  |
| `words.vehicles` | Sedan: सेडान; Hatchback: हॅचबॅक; Motorcycle: मोटरसायकल; Scooter: स्कूटर; Compact SUV: कॉम्पॅक्ट SUV; MPV: MPV | the vehicle types, as said |  |
| `words.languageNames` | en: इंग्रजी; ta: तमिळ; hi: हिंदी; mr: मराठी; gu: गुजराती; pa: पंजाबी; as: आसामी; bn: बंगाली; kn: कन्नड; ml: मल्याळम; or: ओडिया; te: तेलुगू | names of the languages |  |
| `customer (man)` | Suresh Raja | how Ria names a man (name not yet in this script) |  |
| `customer (woman)` | Priya Devi | how Ria names a woman (name not yet in this script) |  |
| `customer (no gender)` | Suresh Raja | how Ria names a customer with no gender on file |  |
| `money` | 16,600 रुपये | 16,600 rupees |  |
| `date` | 25 नोव्हेंबर | 25 November |  |
| `slot (spoken) today 4:00 PM` | आज संध्याकाळी 4 वाजता | today 4:00 PM |  |
| `slot (written) today 4:00 PM` | आज संध्याकाळी 4:00 वाजता | today 4:00 PM |  |
| `slot (spoken) tomorrow 11:00 AM` | उद्या सकाळी 11 वाजता | tomorrow 11:00 AM |  |
| `slot (written) tomorrow 11:00 AM` | उद्या सकाळी 11:00 वाजता | tomorrow 11:00 AM |  |
| `slot (spoken) tomorrow 4:30 PM` | उद्या संध्याकाळी साडे 4 वाजता | tomorrow 4:30 PM |  |
| `slot (written) tomorrow 4:30 PM` | उद्या संध्याकाळी 4:30 वाजता | tomorrow 4:30 PM |  |
| `slot (spoken) today 1:30 PM` | आज दुपारी दीड वाजता | today 1:30 PM |  |
| `slot (written) today 1:30 PM` | आज दुपारी 1:30 वाजता | today 1:30 PM |  |
| `slot (spoken) day after tomorrow 11:15 AM` | परवा सकाळी सव्वा 11 वाजता | day after tomorrow 11:15 AM |  |
| `slot (written) day after tomorrow 11:15 AM` | मंगळवार, 24 नोव्हेंबरला सकाळी 11:15 वाजता | day after tomorrow 11:15 AM |  |
| `slot (spoken) in four days, 3:45 PM` | 26 नोव्हेंबरला दुपारी पावणे 4 वाजता | in four days, 3:45 PM |  |
| `slot (written) in four days, 3:45 PM` | गुरुवार, 26 नोव्हेंबरला दुपारी 3:45 वाजता | in four days, 3:45 PM |  |
| `slot (spoken) tomorrow 7:10 PM` | उद्या रात्री 7 वाजून 10 मिनिटांनी | tomorrow 7:10 PM |  |
| `slot (written) tomorrow 7:10 PM` | उद्या रात्री 7:10 वाजता | tomorrow 7:10 PM |  |

## Choices I am least sure of

- In speech the customer is named with the respectful postposition, "{{customer}} यांच्याशी बोलतेय का?", and no जी. Messages add जी after the name ("नमस्कार Priya Devi जी"). Please check both.
- The broker is treated as a respected plural: "{{broker}} यांच्या वतीने", "यांची AI असिस्टंट", "यांनी ... कॉल करावा". This also keeps Marathi case endings off a name in Latin letters. Is "{{broker}} कडून" more natural for a company?
- `offer1` says "{{insurer}} इन्शुरन्स" (no genitive) for the same reason: "Insurer Bचा" would join a Marathi ending to a Latin name.
- Quotes are read as "पहिला पर्याय: {{insurer}}, प्रीमियम {{premium}}" because "{{premium}}मध्ये" would need रुपयांमध्ये, which the amount placeholder cannot give.
- Ria's future first person is "करेन" (spoken) rather than "करीन". Her present forms are spoken contractions: बोलतेय, करतेय.
- सूट for discount in Ria's line; the customer says डिस्काउंट. इन्शुरन्स rather than विमा throughout.
- Customer replies avoid the speaker's gender: "हो, मीच आहे", "मी त्यांच्या घरच्यांपैकी आहे".
- `missed` says the insurance "is to be renewed on {{expiry_date}}" (रिन्यू करायचा आहे).
- The payment message puts the link last ("...Your secure link: {{payment_link}}"), so no full stop or danda sits against the address.
- "Registration ending 2291" is said as "the last four digits of the vehicle number are 2291", and in messages "(last digits of the number 2291)".
- Ria reads a quote's highlight only when the quote has one in this language (`hlByLang.mr`); otherwise she reads the insurer and premium only (`quotePlain`). The sample policies have no highlight in this language.
- Ria is written as a woman throughout (verb forms). If a broker sets a male voice, the lines need a male version.

## Loanwords

- Kept in Latin letters: AI, WhatsApp, OTP, SMS, SUV, MPV, the ₹ sign, and every name that comes through a placeholder (broker, insurer, Ria, customer names not yet in Devanagari).
- Written in Devanagari script the way people say them: कॉल, रेकॉर्ड, इन्शुरन्स, रिन्यू, रिन्यूअल, प्रीमियम, पॉलिसी, पेमेंट, लिंक, कार्ड, पासवर्ड, टीम, लाइन, अपडेट, शेयर, नो-क्लेम बोनस, असिस्टंट, मेसेज, चॅट, डॉक्युमेंट, सेडान, हॅचबॅक, स्कूटर; in replies also सॉरी, बिझी, प्लीज, इंटरेस्ट, थँक यू, ऑप्शन, डिटेल्स, डिस्काउंट.
