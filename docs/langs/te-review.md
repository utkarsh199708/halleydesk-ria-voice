# Telugu (తెలుగు) pack: review sheet

File: `src/core/langs/te.ts`. Status: draft, not yet reviewed by a native speaker. Every line, reply and message is listed in `meta.unreviewed`.

How to use this sheet: read the Telugu column aloud as a call-centre agent would say it on the phone. If it is wrong, stiff or unclear, write your wording in the last column. The back-translation is the translator's own reading of the Telugu, made without looking at the English, so that the meaning can be checked against the English original. Words in `{{double braces}}` are filled in by the product and must stay exactly as they are.

Things that must not change in meaning: Ria says she is an AI assistant (open1, robot, voicemail); the call may be recorded (open2); she never asks for card details, OTPs or passwords (renew2, cardStop, quoteChosen, message.payment); she cannot offer a discount (discount); she connects a person when asked (robot, human1, unclear2).

## Ria's lines

| Key | Telugu (draft) | Back-translation | English original | Reviewer correction |
|---|---|---|---|---|
| `open1` | {{greeting}}, నేను {{agent}}. {{broker}} తరఫున కాల్ చేస్తున్న AI అసిస్టెంట్‌ని. | Namaskaram, I am {{agent}}. I am an AI assistant calling on behalf of {{broker}}. | {{greeting}}, this is {{agent}}. I'm an AI assistant calling on behalf of {{broker}}. |  |
| `open2` | ఈ కాల్ రికార్డ్ కావచ్చు. నేను {{customer}} గారితో మాట్లాడుతున్నానా? | This call may get recorded. Am I speaking with {{customer}} garu? | This call may be recorded. Am I speaking with {{customer}}? |  |
| `robot` | అవునండి, నేను {{agent}}, {{broker}} నుంచి AI అసిస్టెంట్‌ని. మీకు కావాలంటే ఒక వ్యక్తితో కనెక్ట్ చేస్తాను. నేను {{customer}} గారితో మాట్లాడుతున్నానా? | Yes (polite), I am {{agent}}, an AI assistant from {{broker}}. If you want, I will connect you to a person. Am I speaking with {{customer}} garu? | Yes, I'm {{agent}}, an AI assistant from {{broker}}. I can connect you to a person if you like. Am I speaking with {{customer}}? |  |
| `confirmed` | ధన్యవాదాలు. మీ వాహన ఇన్సూరెన్స్ రెన్యూవల్ గురించి కాల్ చేశాను. మీకు ఒక్క నిమిషం సమయం ఉందా? | Thank you. I called about your vehicle insurance renewal. Do you have one minute of time? | Thank you. I'm calling about your vehicle insurance renewal. Do you have a minute? |  |
| `confirmedCallback` | ధన్యవాదాలు. చెప్పినట్టుగా, మీ వాహన ఇన్సూరెన్స్ రెన్యూవల్ గురించి మళ్ళీ కాల్ చేస్తున్నాను. మీకు ఒక్క నిమిషం సమయం ఉందా? | Thank you. As I said, I am calling again about your vehicle insurance renewal. Do you have one minute of time? | Thank you. I'm calling back as promised, about your vehicle insurance renewal. Do you have a minute? |  |
| `offer1` | మీ {{vehicle}} వాహనానికి ఉన్న {{insurer}} ఇన్సూరెన్స్ {{due}}. రిజిస్ట్రేషన్ నంబర్ చివరి నాలుగు అంకెలు {{reg_last4}}. | The {{insurer}} insurance on your {{vehicle}} vehicle {{due}}. The last four digits of the registration number are {{reg_last4}}. | Your {{vehicle}} insurance with {{insurer}} {{due}}. That's the registration ending {{reg_last4}}. |  |
| `offer2Premium` | రెన్యూవల్ ప్రీమియం {{premium}}. | The renewal premium is {{premium}}. | The renewal premium is {{premium}}. |  |
| `offer2Ncb` | మీ {{ncb}} శాతం నో-క్లెయిమ్ బోనస్ ఈ ప్రీమియంలో కొనసాగుతుంది. | Your {{ncb}} percent no-claim bonus continues in this premium. | Your no-claim bonus of {{ncb}} percent is retained in this premium. |  |
| `offer2Ask` | రెన్యూ చేసుకుంటారా? | Will you renew it? | Would you like to renew? |  |
| `renew1` | మంచిది. ఈ నంబర్‌కి WhatsApp-లో సురక్షితమైన పేమెంట్ లింక్ పంపిస్తాను. | Good. I will send a secure payment link to this number on WhatsApp. | Great. I'll send a secure payment link to this number on WhatsApp. |  |
| `renew2` | దయచేసి ఈ కాల్‌లో కార్డ్ వివరాలు, OTP లేదా పాస్‌వర్డ్ చెప్పకండి. WhatsApp సరిపోతుందా, లేదా SMS కావాలా? | Please do not tell card details, OTP or password on this call. Is WhatsApp enough, or do you want SMS? | Please don't share card details, OTP or passwords on this call. Is WhatsApp fine, or would you prefer SMS? |  |
| `cardStop` | దయచేసి అది ఈ కాల్‌లో చెప్పకండి. అది సురక్షితం కాదు. బదులుగా సురక్షితమైన పేమెంట్ లింక్ పంపిస్తాను. WhatsApp సరిపోతుందా, లేదా SMS కావాలా? | Please do not tell that on this call. It is not safe. Instead I will send a secure payment link. Is WhatsApp enough, or do you want SMS? | Please don't share that on this call. It's not safe. I'll send a safe payment link instead. Is WhatsApp fine, or would you prefer SMS? |  |
| `linkDone` | పంపించాను. ఒక్క నిమిషంలో లింక్ వస్తుంది. ధన్యవాదాలు, మీ రోజు బాగా గడవాలి. | I have sent it. The link will come in one minute. Thank you, may your day go well. | Done. You'll get the link in a minute. Thank you, and have a good day. |  |
| `price1` | అర్థమైంది. మీ కోసం వేరే ఆప్షన్లు కూడా ఉన్నాయి. | Understood. There are other options for you too. | I understand. I do have other options for you. |  |
| `quote` | {{ordinal}} ఆప్షన్: {{insurer}}, {{premium}}. {{highlight}}. | {{ordinal}} option: {{insurer}}, {{premium}}. {{highlight}}. | Option {{ordinal}} is {{insurer}} at {{premium}}, {{highlight}}. |  |
| `quoteNote` | {{ordinal}} ఆప్షన్: {{insurer}}, {{premium}}. {{highlight}}. | {{ordinal}} option: {{insurer}}, {{premium}}. {{highlight}}. | Option {{ordinal}} is {{insurer}} at {{premium}}. {{highlight}}. |  |
| `quotePlain` | {{ordinal}} ఆప్షన్: {{insurer}}, {{premium}}. | {{ordinal}} option: {{insurer}}, {{premium}}. | Option {{ordinal}} is {{insurer}} at {{premium}}. |  |
| `priceAsk` | వీటిలో ఒకటి తీసుకుంటారా? లేదా వివరాలు WhatsApp-లో పంపించమంటారా? | Will you take one of these? Or shall I send the details on WhatsApp? | Would you like one of these? Or I can send the details on WhatsApp. |  |
| `quoteChosen` | సరే. {{insurer}}, {{premium}} ఆప్షన్‌కి పేమెంట్ లింక్ WhatsApp-లో పంపిస్తాను. దయచేసి ఈ కాల్‌లో కార్డ్ వివరాలు లేదా OTP చెప్పకండి. | Okay. I will send the payment link for the {{insurer}}, {{premium}} option on WhatsApp. Please do not tell card details or OTP on this call. | Sure. I'll send you the payment link for {{insurer}} at {{premium}} on WhatsApp. Please don't share card details or OTP on this call. |  |
| `discount` | ఈ కాల్‌లో నేను డిస్కౌంట్ ఇవ్వలేను. నేను ఖచ్చితంగా చెప్పలేని విషయానికి హామీ ఇవ్వాలనుకోవడం లేదు. మా అడ్వైజర్‌ని మీకు కాల్ చేయమని చెప్పగలను. చెప్పమంటారా? | I cannot give a discount on this call. I do not want to guarantee something I cannot say for certain. I can tell our advisor to call you. Shall I tell them? | I can't offer a discount on this call, and I don't want to promise something I can't confirm. I can ask our advisor to call you. Would you like that? |  |
| `askTime` | మీకు ఏ సమయం వీలవుతుంది? | What time suits you? | What time suits you? |  |
| `advisorBooked` | సరే, {{slot}} మా అడ్వైజర్ మీకు కాల్ చేస్తారు. ధన్యవాదాలు, మీ రోజు బాగా గడవాలి. | Okay, our advisor will call you {{slot}}. Thank you, may your day go well. | So our advisor will call you {{slot}}. Thank you, and have a good day. |  |
| `sendDetails` | సరే. రెన్యూవల్ వివరాలు, ఆప్షన్లు WhatsApp-లో పంపిస్తాను. మళ్ళీ ఎప్పుడు కాల్ చేయమంటారు? | Okay. I will send the renewal details and options on WhatsApp. When shall I call again? | Sure. I'll send the renewal details and the quotes on WhatsApp. When shall I call you back? |  |
| `later1` | పర్వాలేదు. మీకు ఏ సమయం వీలవుతుంది? | No problem. What time suits you? | No problem. What time suits you? |  |
| `laterConfirm` | అంటే, {{slot}} మీకు కాల్ చేస్తాను. సరేనా? | So, I will call you {{slot}}. Okay? | So I'll call you {{slot}}. Is that right? |  |
| `laterClose` | ధన్యవాదాలు. అప్పుడు మాట్లాడదాం. | Thank you. Let us talk then. | Thank you. Talk to you then. |  |
| `else1` | తెలియజేసినందుకు ధన్యవాదాలు. మా రికార్డులు అప్‌డేట్ చేస్తాను. ఏ ఇన్సూరెన్స్ కంపెనీలో రెన్యూ చేశారో చెప్పగలరా? ఇష్టం లేకపోతే చెప్పనవసరం లేదు. | Thank you for letting us know. I will update our records. Can you tell me which insurance company you renewed with? If you do not wish to, you need not say. | Good to know, thank you. I'll update our records. Could I ask which insurer you renewed with? You can skip that if you like. |  |
| `else2` | ధన్యవాదాలు. కొత్త పాలసీ ఎప్పుడు ముగుస్తుందో మీకు తెలుసా? ఇది కూడా చెప్పనవసరం లేదు. | Thank you. Do you know when the new policy ends? You need not say this either. | Thank you. And do you know when the new policy ends? Again, you can skip this. |  |
| `elseClose` | ధన్యవాదాలు. జాగ్రత్తగా వాహనం నడపండి. | Thank you. Drive (your vehicle) carefully. | Thank you. Drive safe. |  |
| `sold1` | చెప్పినందుకు ధన్యవాదాలు. మా రికార్డులు అప్‌డేట్ చేస్తాను. మీరు వేరే వాహనం కొన్నట్లయితే, దాని ఇన్సూరెన్స్ గురించి {{broker}} నుంచి మీకు కాల్ చేయమంటారా? | Thank you for telling me. I will update our records. If you have bought another vehicle, shall {{broker}} call you about its insurance? | Thanks for letting me know. I'll update our records. If you've bought another vehicle, would you like {{broker}} to call you about its insurance? |  |
| `soldYes` | ధన్యవాదాలు. మా టీమ్ ఒక పని రోజు లోపు మీకు కాల్ చేస్తుంది. నమస్కారం. | Thank you. Our team will call you within one working day. Namaskaram. | Thank you. Our team will call you within a working day. Goodbye. |  |
| `soldNo` | పర్వాలేదు. ధన్యవాదాలు, జాగ్రత్తగా వాహనం నడపండి. | No problem. Thank you, drive carefully. | No problem. Thank you, and drive safe. |  |
| `human1` | సరే. ఇప్పుడే మిమ్మల్ని {{broker}} టీమ్‌కి కనెక్ట్ చేస్తాను. దయచేసి లైన్‌లో ఉండండి. | Okay. I will connect you to the {{broker}} team right now. Please stay on the line. | Sure. I'll connect you to the {{broker}} team now. Please hold. |  |
| `notInt` | అర్థమైంది. మీ సమయానికి ధన్యవాదాలు. నమస్కారం. | Understood. Thank you for your time. Namaskaram. | Understood. Thank you for your time. Goodbye. |  |
| `dnc` | తప్పకుండా. మీ అభ్యర్థన నోట్ చేసుకున్నాను. ఇబ్బంది కలిగించినందుకు క్షమించండి. నమస్కారం. | Certainly. I have noted your request. Sorry for the trouble caused. Namaskaram. | Of course. I've noted your request. Sorry for the trouble. Goodbye. |  |
| `wrong1` | ధన్యవాదాలు. వారికి ఎప్పుడు కాల్ చేస్తే బాగుంటుందో చెప్పగలరా? నేను ఏ వివరాలూ చెప్పను. | Thank you. Can you tell me when it would be good to call them? I will not tell any details. | Thank you. Could you tell me a good time to reach them? I won't share any details. |  |
| `unavailClose` | ధన్యవాదాలు. {{slot}} మళ్ళీ ప్రయత్నిస్తాం. నమస్కారం. | Thank you. We will try again {{slot}}. Namaskaram. | Thank you. We'll try {{slot}}. Goodbye. |  |
| `wrongNum` | ఇబ్బంది కలిగించినందుకు క్షమించండి. ధన్యవాదాలు. | Sorry for the trouble caused. Thank you. | Sorry for the disturbance. Thank you. |  |
| `voicemail` | నమస్కారం, నేను {{agent}}, {{broker}} నుంచి AI అసిస్టెంట్‌ని. వాహన ఇన్సూరెన్స్ రెన్యూవల్ గురించి కాల్ చేశాను. దయచేసి ఇదే నంబర్‌కి మాకు తిరిగి కాల్ చేయండి. ధన్యవాదాలు. | Namaskaram, I am {{agent}}, an AI assistant from {{broker}}. I called about a vehicle insurance renewal. Please call us back on this same number. Thank you. | Hello, this is {{agent}}, an AI assistant from {{broker}}, calling about a vehicle insurance renewal. Please call us back on this number. Thank you. |  |
| `unclear1` | క్షమించండి, మళ్ళీ ఒకసారి చెప్తారా? | Sorry, will you say it once more? | Sorry, could you say that again? |  |
| `unclear2` | క్షమించండి, నాకు సరిగ్గా అర్థం కావడం లేదు. మిమ్మల్ని ఒక వ్యక్తితో కనెక్ట్ చేస్తాను. | Sorry, I am not understanding properly. I will connect you to a person. | Sorry, I'm not catching that. Let me connect you to a person. |  |
| `silence1` | క్షమించండి, మీ మాట వినిపించడం లేదు. లైన్‌లో ఉన్నారా? | Sorry, I cannot hear you. Are you on the line? | Sorry, I can't hear you. Are you still there? |  |
| `silenceEnd` | ఇంకా మీ మాట వినిపించడం లేదు. తర్వాత మళ్ళీ కాల్ చేస్తాను. ధన్యవాదాలు. నమస్కారం. | I still cannot hear you. I will call again later. Thank you. Namaskaram. | I still can't hear you, so I'll call again later. Thank you. Goodbye. |  |

| `switched` | సరే, తప్పకుండా, తెలుగులో మాట్లాడదాం. | Okay, sure, let us talk in Telugu. _(Said once after Ria follows the customer into another language; new, not yet reviewed)_ | Sure, let's continue in English. |  |
## Customer replies (played by the simulator, shown in the transcript)

| Key | Telugu (draft) | Back-translation | English original | Reviewer correction |
|---|---|---|---|---|
| `reply.me` | అవునండి, నేనే మాట్లాడుతున్నాను. | Yes (polite), I myself am speaking. | Yes, speaking. |  |
| `reply.family` | వాళ్ళు ఇప్పుడు ఇంట్లో లేరండి. నేను వాళ్ళ ఫ్యామిలీ మెంబర్‌ని. | They are not at home now. I am their family member. | {{first}} isn't here right now. I'm family. |  |
| `reply.wrongnum` | సారీ, ఇది రాంగ్ నంబర్ అండి. | Sorry, this is a wrong number. | Sorry, you have the wrong number. |  |
| `reply.robot` | ఆగండి, మీరు రోబోనా? | Wait, are you a robot? | Wait, are you a robot? |  |
| `reply.go` | సరే, చెప్పండి. | Okay, tell me. | Yes, go ahead. |  |
| `reply.busy` | ఇప్పుడు కొంచెం బిజీగా ఉన్నాను. తర్వాత కాల్ చేయండి. | I am a bit busy now. Call later. | I'm busy right now. Call me later. |  |
| `reply.renew` | సరే, renew చేసేద్దాం. | Okay, let us just renew it. | Yes, let's renew it. |  |
| `reply.price` | ప్రీమియం చాలా ఎక్కువగా ఉంది. ఇంకా తక్కువది ఏమైనా ఉందా? | The premium is very high. Is there anything cheaper? | That's too high. Anything cheaper? |  |
| `reply.later` | తర్వాత కాల్ చేస్తారా? | Will you call later? | Can you call me later? |  |
| `reply.elsewhere` | నేను పోయిన వారమే వేరే చోట renew చేసేశాను. | I already renewed it somewhere else last week. | I already renewed it last week. |  |
| `reply.sold` | ఆ బండి అమ్మేశానండి. | I sold that vehicle. | I sold that vehicle. |  |
| `reply.human` | నేను ఎవరైనా మనిషితో మాట్లాడాలండి. | I need to talk to some person. | I'd like to speak to a person, please. |  |
| `reply.notint` | వద్దండి, interest లేదు. | No thanks, not interested. | Not interested, thanks. |  |
| `reply.dnc` | దయచేసి మళ్ళీ కాల్ చేయకండి. | Please do not call again. | Please don't call me again. |  |
| `reply.wa` | WhatsApp-లోనే పంపండి. | Send it on WhatsApp itself. | WhatsApp is fine. |  |
| `reply.sms` | SMS పంపండి. | Send an SMS. | Please send an SMS. |  |
| `reply.card` | నా కార్డ్ నంబర్ ఇప్పుడే చెప్పేయనా? | Shall I just tell my card number right now? | Can I just give you my card number now? |  |
| `reply.q1` | మొదటి ఆప్షన్ ఓకే, లింక్ పంపండి. | First option is okay, send the link. | Option one, please send the link. |  |
| `reply.q2` | రెండో ఆప్షన్ ఓకే, లింక్ పంపండి. | Second option is okay, send the link. | Option two, please send the link. |  |
| `reply.details` | వివరాలు WhatsApp-లో పంపండి చాలు. | Just send the details on WhatsApp, that is enough. | Just send me the details on WhatsApp. |  |
| `reply.discount` | ఇంకా ఎక్కువే ఉంది. ఏమైనా discount ఇవ్వగలరా? | It is still high. Can you give some discount? | Still too high. Can you give a discount? |  |
| `reply.yesAdvisor` | సరే, అలాగే చేయండి. | Okay, do that. | Yes, please. |  |
| `reply.noThanks` | వద్దు, థ్యాంక్స్. | No, thanks. | No, thanks. |  |
| `reply.yesNewVehicle` | సరే, అలాగే చేయండి. | Okay, do that. | Yes, please. |  |
| `reply.right` | అవును, కరెక్ట్. | Yes, correct. | Yes, that's right. |  |
| `reply.notRight` | లేదు, వేరే టైమ్ చెప్తాను. | No, I will tell another time. | No, another time please. |  |
| `reply.skip` | అది చెప్పాలని లేదండి. | I do not want to say that. | I'd rather not say. |  |
| `reply.ok` | సరే, థ్యాంక్స్. | Okay, thanks. | Okay, thank you. |  |
| `reply.eve` | సాయంత్రం 6 తర్వాత కాల్ చేయండి. | Call after 6 in the evening. | Call after 6 pm. |  |
| `reply.mor` | రేపు పొద్దున కాల్ చేయండి. | Call tomorrow morning. | Try tomorrow morning. |  |
| `reply.slot` | {{slot}} కాల్ చేయండి. | Call {{slot}}. | {{slot}} works for me. |  |
| `reply.otherTime` | వేరే టైమ్‌లో కాల్ చేయండి. | Call at another time. | Another time, please. |  |
| `reply.ins` | {{insurer}}-లో తీసుకున్నాను. | I took it with {{insurer}}. | With {{insurer}}. |  |
| `reply.insOther` | వేరే కంపెనీలో తీసుకున్నాను. | I took it with another company. | With another insurer. |  |
| `reply.expsame` | వచ్చే సంవత్సరం {{date}} వరకు ఉంటుంది. | It is there until {{date}} next year. | It ends around {{date}} next year. |  |
| `reply.expskip` | సరిగ్గా తెలియదండి. | I do not know exactly. | I'm not sure. |  |
| `reply.lang` | {{language}}లో మాట్లాడొచ్చా? | Can we talk in {{language}}? | Can we speak in {{language}}? |  |

## WhatsApp and SMS messages

| Key | Telugu (draft) | Back-translation | English original | Reviewer correction |
|---|---|---|---|---|
| `message.payment` | నమస్కారం {{customer_name}} గారు, ఇది {{broker_name}}. మీ {{vehicle}} వాహనం (నంబర్ చివర {{registration_last4}}) ఇన్సూరెన్స్ రెన్యూ చేయడానికి సురక్షితమైన లింక్: {{payment_link}}. {{insurer}}, ప్రీమియం ₹{{premium}}. కాల్‌లో గానీ చాట్‌లో గానీ మేము కార్డ్ వివరాలు, OTP లేదా పాస్‌వర్డ్ ఎప్పుడూ అడగము. | Namaskaram {{customer_name}} garu, this is {{broker_name}}. Secure link to renew the insurance of your {{vehicle}} vehicle (number ending {{registration_last4}}): {{payment_link}}. {{insurer}}, premium ₹{{premium}}. We never ask for card details, OTP or password on a call or in chat. | Hello {{customer_name}}, this is {{broker_name}}. Here is your secure link to renew insurance for your {{vehicle}} (ending {{registration_last4}}), {{insurer}}, premium ₹{{premium}}: {{payment_link}}. We never ask for card details, OTP or passwords on calls or chat. |  |
| `message.missed` | నమస్కారం {{customer_name}} గారు, ఇది {{broker_name}}. {{expiry_date}}న ముగిసే మీ వాహన ఇన్సూరెన్స్ రెన్యూవల్ గురించి మీకు కాల్ చేయడానికి ప్రయత్నించాము. ఇదే నంబర్‌కి మాకు తిరిగి కాల్ చేయవచ్చు, లేదా మీకు వీలైన సమయాన్ని రిప్లై చేయండి. | Namaskaram {{customer_name}} garu, this is {{broker_name}}. We tried to call you about your vehicle insurance renewal ending on {{expiry_date}}. You can call us back on this same number, or reply with a time that suits you. | Hello {{customer_name}}, this is {{broker_name}}. We tried to reach you about your vehicle insurance renewal due on {{expiry_date}}. You can call us back on this number, or reply with a time that suits you. |  |
| `message.callback` | నమస్కారం {{customer_name}} గారు, మాట్లాడినట్టుగా, మీ వాహన ఇన్సూరెన్స్ రెన్యూవల్ గురించి {{callback_time}} మీకు కాల్ చేస్తాము. ఈ సమయం మీకు వీలు కాకపోతే, కొత్త సమయాన్ని రిప్లై చేయండి. - {{broker_name}} | Namaskaram {{customer_name}} garu, as we talked, we will call you {{callback_time}} about your vehicle insurance renewal. If this time does not suit you, reply with a new time. - {{broker_name}} | Hello {{customer_name}}, as discussed, we will call you on {{callback_time}} about your vehicle insurance renewal. If this time does not suit you, reply with a new time. - {{broker_name}} |  |
| `message.renewed` | నమస్కారం {{customer_name}} గారు, ధన్యవాదాలు. మీ {{vehicle}} వాహనం (నంబర్ చివర {{registration_last4}}) రెన్యూవల్ మాకు అందింది. మీ పాలసీ డాక్యుమెంట్ త్వరలో పంపిస్తాము. సహాయం కోసం ఈ మెసేజ్‌కి రిప్లై చేయండి. - {{broker_name}} | Namaskaram {{customer_name}} garu, thank you. We have received the renewal of your {{vehicle}} vehicle (number ending {{registration_last4}}). We will send your policy document soon. For help, reply to this message. - {{broker_name}} | Hello {{customer_name}}, thank you. Your renewal for {{vehicle}} (ending {{registration_last4}}) has been received. Your policy document will be shared shortly. For help, reply to this message. - {{broker_name}} |  |
| `message.quotes` | నమస్కారం {{customer_name}} గారు, మాట్లాడినట్టుగా, మీ {{vehicle}} వాహనం (నంబర్ చివర {{registration_last4}}) రెన్యూవల్ ఆప్షన్లు: ప్రస్తుతం {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. ఆప్షన్ నంబర్‌తో రిప్లై చేయండి, లేదా అనుకున్నట్టుగా మేము మీకు కాల్ చేస్తాము. - {{broker_name}} | Namaskaram {{customer_name}} garu, as we talked, renewal options for your {{vehicle}} vehicle (number ending {{registration_last4}}): currently {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. Reply with the option number, or as agreed we will call you. - {{broker_name}} | Hello {{customer_name}}, as discussed, your renewal options for {{vehicle}} (ending {{registration_last4}}): current {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. Reply with an option number, or we will call you as agreed. - {{broker_name}} |  |

## Small words and how dates, times and money come out

| Item | Telugu | Reviewer correction |
|---|---|---|
| greeting (all times of day) | నమస్కారం |  |
| due.today / tomorrow / days | ఈరోజుతో ముగుస్తుంది / రేపటితో ముగుస్తుంది / ఇంకా {{n}} రోజుల్లో ముగుస్తుంది |  |
| ordinals | మొదటి, రెండో |  |
| months | జనవరి, ఫిబ్రవరి, మార్చి, ఏప్రిల్, మే, జూన్, జులై, ఆగస్టు, సెప్టెంబర్, అక్టోబర్, నవంబర్, డిసెంబర్ |  |
| vehicles | Sedan = సెడాన్; Hatchback = హ్యాచ్‌బ్యాక్; MPV = MPV; Motorcycle = మోటార్ సైకిల్; Scooter = స్కూటర్; Compact SUV = కాంపాక్ట్ SUV |  |
| language names | en = English; hi = హిందీ; ta = తమిళం; te = తెలుగు; kn = కన్నడ; ml = మలయాళం |  |
| money (24690) | 24,690 రూపాయలు |  |
| date (2026-11-28) | నవంబర్ 28 |  |
| slot: today 1 PM | ఈరోజు మధ్యాహ్నం 1 గంటకు |  |
| slot: tomorrow 11 AM | రేపు ఉదయం 11 గంటలకు |  |
| slot: day after tomorrow 5:15 PM | ఎల్లుండి సాయంత్రం 5:15 గంటలకు |  |
| slot: in five days 7:30 PM | నవంబర్ 27న రాత్రి 7:30 గంటలకు |  |

## Choices I am least sure of

1. **Register.** Ria uses standard spoken Telugu with -అండి politeness in places and గారు after the customer's name; customers speak colloquially. Please check that she sounds warm and not stiff, in particular `ధన్యవాదాలు` (would `థ్యాంక్యూ అండి` be more natural on a call?) and `నమస్కారం` as the closing word.
2. **offer1.** `మీ {{vehicle}} వాహనానికి ఉన్న {{insurer}} ఇన్సూరెన్స్ {{due}}` then the last four digits as a separate sentence, so no case ending has to attach to a number or an English insurer name. Is the order natural?
3. **"AI అసిస్టెంట్"** instead of `సహాయకురాలు`. I chose the English word because it is what callers will understand at once; the disclosure must be unmistakable.
4. **`అడ్వైజర్`** for advisor (instead of `సలహాదారు`).
5. **discount.** "I don't want to promise something I can't confirm" became `నేను ఖచ్చితంగా చెప్పలేని విషయానికి హామీ ఇవ్వాలనుకోవడం లేదు`. Please check it does not sound cold.
6. **Times.** `ఉదయం 11 గంటలకు`, `సాయంత్రం 6:30 గంటలకు`, one o'clock as `1 గంటకు`. People often say `ఆరున్నరకి`; the format gives the time as digits, so the speech engine reads "6:30". Please check how the engine reads it.
7. **Month first in dates** (`నవంబర్ 28`, `నవంబర్ 25న`).
8. **reply.lang** is `{{language}}లో మాట్లాడొచ్చా?`. With the English name kept in Latin letters this renders as `Englishలో`.
9. **reply.family** leaves out the customer's first name (as the Tamil pack does) and uses the respectful plural `వాళ్ళు`.

## Loanwords

- **Kept in Latin letters** (as the Tamil pack does): WhatsApp, SMS, OTP, AI, MPV, SUV, and in customer replies renew, interest, discount. The language name "English" is kept in Latin letters, as in the Tamil pack.
- **Written in Telugu script** as people say them: ఇన్సూరెన్స్, ప్రీమియం, పాలసీ, లింక్, రెన్యూవల్ / రెన్యూ, పేమెంట్, కార్డ్, పాస్‌వర్డ్, నంబర్, రిజిస్ట్రేషన్, ఆప్షన్, డిస్కౌంట్, అడ్వైజర్, టీమ్, కనెక్ట్, లైన్, రికార్డ్, అప్‌డేట్, నో-క్లెయిమ్ బోనస్, డాక్యుమెంట్, మెసేజ్, రిప్లై, కంపెనీ, and the vehicle types (సెడాన్, హ్యాచ్‌బ్యాక్, స్కూటర్, మోటార్ సైకిల్, కాంపాక్ట్).
- **Native words chosen** where they are the everyday word: వాహనం (vehicle), సురక్షితమైన (secure), వివరాలు (details), శాతం (percent), అభ్యర్థన (request).
