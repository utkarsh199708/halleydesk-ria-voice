# Kannada (ಕನ್ನಡ) pack: review sheet

File: `src/core/langs/kn.ts`. Status: draft, not yet reviewed by a native speaker. Every line, reply and message is listed in `meta.unreviewed`.

How to use this sheet: read the Kannada column aloud as a call-centre agent would say it on the phone. If it is wrong, stiff or unclear, write your wording in the last column. The back-translation is the translator's own reading of the Kannada, made without looking at the English, so that the meaning can be checked against the English original. Words in `{{double braces}}` are filled in by the product and must stay exactly as they are.

Things that must not change in meaning: Ria says she is an AI assistant (open1, robot, voicemail); the call may be recorded (open2); she never asks for card details, OTPs or passwords (renew2, cardStop, quoteChosen, message.payment); she cannot offer a discount (discount); she connects a person when asked (robot, human1, unclear2).

## Ria's lines

| Key | Kannada (draft) | Back-translation | English original | Reviewer correction |
|---|---|---|---|---|
| `open1` | {{greeting}}, ನಾನು {{agent}}. {{broker}} ಪರವಾಗಿ ಕರೆ ಮಾಡುತ್ತಿರುವ AI ಅಸಿಸ್ಟೆಂಟ್. | Namaskara, I am {{agent}}. An AI assistant calling on behalf of {{broker}}. | {{greeting}}, this is {{agent}}. I'm an AI assistant calling on behalf of {{broker}}. |  |
| `open2` | ಈ ಕರೆ ರೆಕಾರ್ಡ್ ಆಗಬಹುದು. ನಾನು {{customer}} ಅವರ ಜೊತೆ ಮಾತನಾಡುತ್ತಿದ್ದೇನಾ? | This call may get recorded. Am I speaking with {{customer}} (avaru, respectful)? | This call may be recorded. Am I speaking with {{customer}}? |  |
| `robot` | ಹೌದು, ನಾನು {{agent}}, {{broker}} ಕಡೆಯಿಂದ AI ಅಸಿಸ್ಟೆಂಟ್. ನಿಮಗೆ ಬೇಕಾದರೆ ಒಬ್ಬ ವ್ಯಕ್ತಿಯ ಜೊತೆ ಕನೆಕ್ಟ್ ಮಾಡುತ್ತೇನೆ. ನಾನು {{customer}} ಅವರ ಜೊತೆ ಮಾತನಾಡುತ್ತಿದ್ದೇನಾ? | Yes, I am {{agent}}, an AI assistant from {{broker}}. If you want, I will connect you with a person. Am I speaking with {{customer}}? | Yes, I'm {{agent}}, an AI assistant from {{broker}}. I can connect you to a person if you like. Am I speaking with {{customer}}? |  |
| `confirmed` | ಧನ್ಯವಾದಗಳು. ನಿಮ್ಮ ವಾಹನ ಇನ್ಶೂರೆನ್ಸ್ ರಿನ್ಯೂವಲ್ ಬಗ್ಗೆ ಕರೆ ಮಾಡಿದ್ದೇನೆ. ಒಂದು ನಿಮಿಷ ಮಾತನಾಡಬಹುದಾ? | Thank you. I have called about your vehicle insurance renewal. Can we talk for one minute? | Thank you. I'm calling about your vehicle insurance renewal. Do you have a minute? |  |
| `confirmedCallback` | ಧನ್ಯವಾದಗಳು. ಹೇಳಿದ ಹಾಗೆ, ನಿಮ್ಮ ವಾಹನ ಇನ್ಶೂರೆನ್ಸ್ ರಿನ್ಯೂವಲ್ ಬಗ್ಗೆ ಮತ್ತೆ ಕರೆ ಮಾಡುತ್ತಿದ್ದೇನೆ. ಒಂದು ನಿಮಿಷ ಮಾತನಾಡಬಹುದಾ? | Thank you. As I said, I am calling again about your vehicle insurance renewal. Can we talk for one minute? | Thank you. I'm calling back as promised, about your vehicle insurance renewal. Do you have a minute? |  |
| `offer1` | ನಿಮ್ಮ {{vehicle}} ವಾಹನದ {{insurer}} ಇನ್ಶೂರೆನ್ಸ್ {{due}}. ರಿಜಿಸ್ಟ್ರೇಷನ್ ನಂಬರ್‌ನ ಕೊನೆಯ ನಾಲ್ಕು ಅಂಕೆಗಳು {{reg_last4}}. | Your {{vehicle}} vehicle's {{insurer}} insurance {{due}}. The last four digits of the registration number are {{reg_last4}}. | Your {{vehicle}} insurance with {{insurer}} {{due}}. That's the registration ending {{reg_last4}}. |  |
| `offer2Premium` | ರಿನ್ಯೂವಲ್ ಪ್ರೀಮಿಯಂ {{premium}}. | The renewal premium is {{premium}}. | The renewal premium is {{premium}}. |  |
| `offer2Ncb` | ನಿಮ್ಮ {{ncb}} ಪರ್ಸೆಂಟ್ ನೋ-ಕ್ಲೇಮ್ ಬೋನಸ್ ಈ ಪ್ರೀಮಿಯಂನಲ್ಲಿ ಮುಂದುವರಿಯುತ್ತದೆ. | Your {{ncb}} percent no-claim bonus continues in this premium. | Your no-claim bonus of {{ncb}} percent is retained in this premium. |  |
| `offer2Ask` | ರಿನ್ಯೂ ಮಾಡೋಣವಾ? | Shall we renew? | Would you like to renew? |  |
| `renew1` | ಒಳ್ಳೆಯದು. ಈ ನಂಬರ್‌ಗೆ WhatsApp-ನಲ್ಲಿ ಸುರಕ್ಷಿತ ಪೇಮೆಂಟ್ ಲಿಂಕ್ ಕಳುಹಿಸುತ್ತೇನೆ. | Good. I will send a secure payment link to this number on WhatsApp. | Great. I'll send a secure payment link to this number on WhatsApp. |  |
| `renew2` | ದಯವಿಟ್ಟು ಈ ಕರೆಯಲ್ಲಿ ಕಾರ್ಡ್ ವಿವರ, OTP ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ಹೇಳಬೇಡಿ. WhatsApp ಸರಿಯಾ, ಅಥವಾ SMS ಬೇಕಾ? | Please do not say card details, OTP or password on this call. Is WhatsApp fine, or do you want SMS? | Please don't share card details, OTP or passwords on this call. Is WhatsApp fine, or would you prefer SMS? |  |
| `cardStop` | ದಯವಿಟ್ಟು ಅದನ್ನು ಈ ಕರೆಯಲ್ಲಿ ಹೇಳಬೇಡಿ. ಅದು ಸುರಕ್ಷಿತ ಅಲ್ಲ. ಬದಲಿಗೆ ಸುರಕ್ಷಿತ ಪೇಮೆಂಟ್ ಲಿಂಕ್ ಕಳುಹಿಸುತ್ತೇನೆ. WhatsApp ಸರಿಯಾ, ಅಥವಾ SMS ಬೇಕಾ? | Please do not say that on this call. It is not safe. Instead I will send a secure payment link. Is WhatsApp fine, or do you want SMS? | Please don't share that on this call. It's not safe. I'll send a safe payment link instead. Is WhatsApp fine, or would you prefer SMS? |  |
| `linkDone` | ಕಳುಹಿಸಿದ್ದೇನೆ. ಒಂದು ನಿಮಿಷದಲ್ಲಿ ಲಿಂಕ್ ಬರುತ್ತದೆ. ಧನ್ಯವಾದಗಳು, ನಿಮ್ಮ ದಿನ ಚೆನ್ನಾಗಿರಲಿ. | I have sent it. The link will come in one minute. Thank you, may your day be good. | Done. You'll get the link in a minute. Thank you, and have a good day. |  |
| `price1` | ಅರ್ಥವಾಯಿತು. ನಿಮಗಾಗಿ ಬೇರೆ ಆಯ್ಕೆಗಳೂ ಇವೆ. | Understood. There are other options for you too. | I understand. I do have other options for you. |  |
| `quote` | {{ordinal}} ಆಯ್ಕೆ: {{insurer}}, {{premium}}. {{highlight}}. | {{ordinal}} option: {{insurer}}, {{premium}}. {{highlight}}. | Option {{ordinal}} is {{insurer}} at {{premium}}, {{highlight}}. |  |
| `quoteNote` | {{ordinal}} ಆಯ್ಕೆ: {{insurer}}, {{premium}}. {{highlight}}. | {{ordinal}} option: {{insurer}}, {{premium}}. {{highlight}}. | Option {{ordinal}} is {{insurer}} at {{premium}}. {{highlight}}. |  |
| `quotePlain` | {{ordinal}} ಆಯ್ಕೆ: {{insurer}}, {{premium}}. | {{ordinal}} option: {{insurer}}, {{premium}}. | Option {{ordinal}} is {{insurer}} at {{premium}}. |  |
| `priceAsk` | ಇವುಗಳಲ್ಲಿ ಒಂದನ್ನು ತೆಗೆದುಕೊಳ್ಳುತ್ತೀರಾ? ಅಥವಾ ವಿವರಗಳನ್ನು WhatsApp-ನಲ್ಲಿ ಕಳುಹಿಸಲಾ? | Will you take one of these? Or shall I send the details on WhatsApp? | Would you like one of these? Or I can send the details on WhatsApp. |  |
| `quoteChosen` | ಸರಿ. {{insurer}}, {{premium}} ಆಯ್ಕೆಗೆ ಪೇಮೆಂಟ್ ಲಿಂಕ್ ಅನ್ನು WhatsApp-ನಲ್ಲಿ ಕಳುಹಿಸುತ್ತೇನೆ. ದಯವಿಟ್ಟು ಈ ಕರೆಯಲ್ಲಿ ಕಾರ್ಡ್ ವಿವರ ಅಥವಾ OTP ಹೇಳಬೇಡಿ. | Okay. I will send the payment link for the {{insurer}}, {{premium}} option on WhatsApp. Please do not say card details or OTP on this call. | Sure. I'll send you the payment link for {{insurer}} at {{premium}} on WhatsApp. Please don't share card details or OTP on this call. |  |
| `discount` | ಈ ಕರೆಯಲ್ಲಿ ನಾನು ಡಿಸ್ಕೌಂಟ್ ಕೊಡಲು ಸಾಧ್ಯವಿಲ್ಲ. ಖಚಿತಪಡಿಸಲು ಆಗದ ವಿಷಯಕ್ಕೆ ಮಾತು ಕೊಡಲು ನನಗೆ ಇಷ್ಟವಿಲ್ಲ. ನಮ್ಮ ಅಡ್ವೈಸರ್ ನಿಮಗೆ ಕರೆ ಮಾಡುವ ಹಾಗೆ ಹೇಳಬಹುದು. ಹೇಳಲಾ? | On this call it is not possible for me to give a discount. I do not like to give my word on something that cannot be confirmed. I can tell our advisor to call you. Shall I tell them? | I can't offer a discount on this call, and I don't want to promise something I can't confirm. I can ask our advisor to call you. Would you like that? |  |
| `askTime` | ನಿಮಗೆ ಯಾವ ಸಮಯ ಅನುಕೂಲ? | What time is convenient for you? | What time suits you? |  |
| `advisorBooked` | ಸರಿ, {{slot}} ನಮ್ಮ ಅಡ್ವೈಸರ್ ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತಾರೆ. ಧನ್ಯವಾದಗಳು, ನಿಮ್ಮ ದಿನ ಚೆನ್ನಾಗಿರಲಿ. | Okay, our advisor will call you {{slot}}. Thank you, may your day be good. | So our advisor will call you {{slot}}. Thank you, and have a good day. |  |
| `sendDetails` | ಸರಿ. ರಿನ್ಯೂವಲ್ ವಿವರಗಳು ಮತ್ತು ಆಯ್ಕೆಗಳನ್ನು WhatsApp-ನಲ್ಲಿ ಕಳುಹಿಸುತ್ತೇನೆ. ಮತ್ತೆ ಯಾವಾಗ ಕರೆ ಮಾಡಲಿ? | Okay. I will send the renewal details and options on WhatsApp. When shall I call again? | Sure. I'll send the renewal details and the quotes on WhatsApp. When shall I call you back? |  |
| `later1` | ಪರವಾಗಿಲ್ಲ. ನಿಮಗೆ ಯಾವ ಸಮಯ ಅನುಕೂಲ? | No problem. What time is convenient for you? | No problem. What time suits you? |  |
| `laterConfirm` | ಅಂದರೆ, {{slot}} ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತೇನೆ. ಸರಿಯಾ? | That is, I will call you {{slot}}. Is that right? | So I'll call you {{slot}}. Is that right? |  |
| `laterClose` | ಧನ್ಯವಾದಗಳು. ಆಗ ಮಾತನಾಡೋಣ. | Thank you. Let us talk then. | Thank you. Talk to you then. |  |
| `else1` | ತಿಳಿಸಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದಗಳು. ನಮ್ಮ ರೆಕಾರ್ಡ್ ಅಪ್‌ಡೇಟ್ ಮಾಡುತ್ತೇನೆ. ಯಾವ ಇನ್ಶೂರೆನ್ಸ್ ಕಂಪನಿಯಲ್ಲಿ ರಿನ್ಯೂ ಮಾಡಿದಿರಿ ಅಂತ ಹೇಳಬಹುದಾ? ಇಷ್ಟವಿಲ್ಲದಿದ್ದರೆ ಹೇಳಬೇಕಾಗಿಲ್ಲ. | Thank you for letting us know. I will update our record. Can you tell me which insurance company you renewed with? If you do not wish to, you need not say. | Good to know, thank you. I'll update our records. Could I ask which insurer you renewed with? You can skip that if you like. |  |
| `else2` | ಧನ್ಯವಾದಗಳು. ಹೊಸ ಪಾಲಿಸಿ ಯಾವಾಗ ಮುಗಿಯುತ್ತದೆ ಅಂತ ನಿಮಗೆ ಗೊತ್ತಿದೆಯಾ? ಇದನ್ನೂ ಹೇಳಬೇಕಾಗಿಲ್ಲ. | Thank you. Do you know when the new policy ends? You need not say this either. | Thank you. And do you know when the new policy ends? Again, you can skip this. |  |
| `elseClose` | ಧನ್ಯವಾದಗಳು. ಹುಷಾರಾಗಿ ವಾಹನ ಓಡಿಸಿ. | Thank you. Drive (your vehicle) carefully. | Thank you. Drive safe. |  |
| `sold1` | ತಿಳಿಸಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದಗಳು. ನಮ್ಮ ರೆಕಾರ್ಡ್ ಅಪ್‌ಡೇಟ್ ಮಾಡುತ್ತೇನೆ. ನೀವು ಬೇರೆ ವಾಹನ ತೆಗೆದುಕೊಂಡಿದ್ದರೆ, ಅದರ ಇನ್ಶೂರೆನ್ಸ್ ಬಗ್ಗೆ {{broker}} ಕಡೆಯಿಂದ ನಿಮಗೆ ಕರೆ ಮಾಡಬೇಕಾ? | Thank you for letting us know. I will update our record. If you have got another vehicle, should we call you from {{broker}} about its insurance? | Thanks for letting me know. I'll update our records. If you've bought another vehicle, would you like {{broker}} to call you about its insurance? |  |
| `soldYes` | ಧನ್ಯವಾದಗಳು. ನಮ್ಮ ತಂಡ ಒಂದು ಕೆಲಸದ ದಿನದೊಳಗೆ ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತದೆ. ನಮಸ್ಕಾರ. | Thank you. Our team will call you within one working day. Namaskara. | Thank you. Our team will call you within a working day. Goodbye. |  |
| `soldNo` | ಪರವಾಗಿಲ್ಲ. ಧನ್ಯವಾದಗಳು, ಹುಷಾರಾಗಿ ವಾಹನ ಓಡಿಸಿ. | No problem. Thank you, drive carefully. | No problem. Thank you, and drive safe. |  |
| `human1` | ಸರಿ. ಈಗಲೇ ನಿಮ್ಮನ್ನು {{broker}} ತಂಡಕ್ಕೆ ಕನೆಕ್ಟ್ ಮಾಡುತ್ತೇನೆ. ದಯವಿಟ್ಟು ಲೈನ್‌ನಲ್ಲಿರಿ. | Okay. I will connect you to the {{broker}} team right now. Please stay on the line. | Sure. I'll connect you to the {{broker}} team now. Please hold. |  |
| `notInt` | ಅರ್ಥವಾಯಿತು. ನಿಮ್ಮ ಸಮಯಕ್ಕೆ ಧನ್ಯವಾದಗಳು. ನಮಸ್ಕಾರ. | Understood. Thank you for your time. Namaskara. | Understood. Thank you for your time. Goodbye. |  |
| `dnc` | ಖಂಡಿತ. ನಿಮ್ಮ ಮನವಿಯನ್ನು ನೋಟ್ ಮಾಡಿಕೊಂಡಿದ್ದೇನೆ. ತೊಂದರೆಗೆ ಕ್ಷಮಿಸಿ. ನಮಸ್ಕಾರ. | Certainly. I have noted your request. Sorry for the trouble. Namaskara. | Of course. I've noted your request. Sorry for the trouble. Goodbye. |  |
| `wrong1` | ಧನ್ಯವಾದಗಳು. ಅವರಿಗೆ ಯಾವಾಗ ಕರೆ ಮಾಡಿದರೆ ಸಿಗುತ್ತಾರೆ ಅಂತ ಹೇಳಬಹುದಾ? ನಾನು ಯಾವ ವಿವರವನ್ನೂ ಹೇಳುವುದಿಲ್ಲ. | Thank you. Can you tell me when they will be available if I call? I will not tell any details. | Thank you. Could you tell me a good time to reach them? I won't share any details. |  |
| `unavailClose` | ಧನ್ಯವಾದಗಳು. {{slot}} ಮತ್ತೆ ಪ್ರಯತ್ನಿಸುತ್ತೇವೆ. ನಮಸ್ಕಾರ. | Thank you. We will try again {{slot}}. Namaskara. | Thank you. We'll try {{slot}}. Goodbye. |  |
| `wrongNum` | ತೊಂದರೆ ಕೊಟ್ಟಿದ್ದಕ್ಕೆ ಕ್ಷಮಿಸಿ. ಧನ್ಯವಾದಗಳು. | Sorry for causing trouble. Thank you. | Sorry for the disturbance. Thank you. |  |
| `voicemail` | ನಮಸ್ಕಾರ, ನಾನು {{agent}}, {{broker}} ಕಡೆಯಿಂದ AI ಅಸಿಸ್ಟೆಂಟ್. ವಾಹನ ಇನ್ಶೂರೆನ್ಸ್ ರಿನ್ಯೂವಲ್ ಬಗ್ಗೆ ಕರೆ ಮಾಡಿದ್ದೇನೆ. ದಯವಿಟ್ಟು ಇದೇ ನಂಬರ್‌ಗೆ ನಮಗೆ ಮರಳಿ ಕರೆ ಮಾಡಿ. ಧನ್ಯವಾದಗಳು. | Namaskara, I am {{agent}}, an AI assistant from {{broker}}. I have called about a vehicle insurance renewal. Please call us back on this same number. Thank you. | Hello, this is {{agent}}, an AI assistant from {{broker}}, calling about a vehicle insurance renewal. Please call us back on this number. Thank you. |  |
| `unclear1` | ಕ್ಷಮಿಸಿ, ಇನ್ನೊಮ್ಮೆ ಹೇಳುತ್ತೀರಾ? | Sorry, will you say it once more? | Sorry, could you say that again? |  |
| `unclear2` | ಕ್ಷಮಿಸಿ, ನನಗೆ ಸರಿಯಾಗಿ ಅರ್ಥವಾಗುತ್ತಿಲ್ಲ. ನಿಮ್ಮನ್ನು ಒಬ್ಬ ವ್ಯಕ್ತಿಯ ಜೊತೆ ಕನೆಕ್ಟ್ ಮಾಡುತ್ತೇನೆ. | Sorry, I am not understanding properly. I will connect you with a person. | Sorry, I'm not catching that. Let me connect you to a person. |  |
| `silence1` | ಕ್ಷಮಿಸಿ, ನಿಮ್ಮ ಧ್ವನಿ ಕೇಳಿಸುತ್ತಿಲ್ಲ. ಲೈನ್‌ನಲ್ಲಿ ಇದ್ದೀರಾ? | Sorry, your voice is not audible. Are you on the line? | Sorry, I can't hear you. Are you still there? |  |
| `silenceEnd` | ಇನ್ನೂ ನಿಮ್ಮ ಧ್ವನಿ ಕೇಳಿಸುತ್ತಿಲ್ಲ. ಆಮೇಲೆ ಮತ್ತೆ ಕರೆ ಮಾಡುತ್ತೇನೆ. ಧನ್ಯವಾದಗಳು. ನಮಸ್ಕಾರ. | Your voice is still not audible. I will call again later. Thank you. Namaskara. | I still can't hear you, so I'll call again later. Thank you. Goodbye. |  |

| `switched` | ಸರಿ, ಖಂಡಿತ, ಕನ್ನಡದಲ್ಲಿ ಮಾತಾಡೋಣ. | Okay, sure, let us talk in Kannada. _(Said once after Ria follows the customer into another language; new, not yet reviewed)_ | Sure, let's continue in English. |  |
## Customer replies (played by the simulator, shown in the transcript)

| Key | Kannada (draft) | Back-translation | English original | Reviewer correction |
|---|---|---|---|---|
| `reply.me` | ಹೌದು, ನಾನೇ ಮಾತಾಡ್ತಿರೋದು. | Yes, it is me who is talking. | Yes, speaking. |  |
| `reply.family` | ಅವರು ಈಗ ಇಲ್ಲ ರೀ. ನಾನು ಅವರ ಮನೆಯವರು. | They are not here now. I am from their household. | {{first}} isn't here right now. I'm family. |  |
| `reply.wrongnum` | ಸಾರಿ, ಇದು ರಾಂಗ್ ನಂಬರ್. | Sorry, this is a wrong number. | Sorry, you have the wrong number. |  |
| `reply.robot` | ಒಂದ್ ನಿಮಿಷ, ನೀವು ರೋಬೋಟಾ? | One minute, are you a robot? | Wait, are you a robot? |  |
| `reply.go` | ಸರಿ, ಹೇಳಿ. | Okay, tell me. | Yes, go ahead. |  |
| `reply.busy` | ಈಗ ಸ್ವಲ್ಪ ಬ್ಯುಸಿ ಇದೀನಿ. ಆಮೇಲೆ ಕಾಲ್ ಮಾಡಿ. | I am a bit busy now. Call later. | I'm busy right now. Call me later. |  |
| `reply.renew` | ಸರಿ, renew ಮಾಡ್ಬಿಡೋಣ. | Okay, let us just renew it. | Yes, let's renew it. |  |
| `reply.price` | ಪ್ರೀಮಿಯಂ ತುಂಬಾ ಜಾಸ್ತಿ ಆಯ್ತು. ಕಮ್ಮಿದು ಏನಾದ್ರೂ ಇದ್ಯಾ? | The premium has become too much. Is there anything cheaper? | That's too high. Anything cheaper? |  |
| `reply.later` | ಆಮೇಲೆ ಕಾಲ್ ಮಾಡ್ತೀರಾ? | Will you call later? | Can you call me later? |  |
| `reply.elsewhere` | ನಾನು ಹೋದ ವಾರನೇ ಬೇರೆ ಕಡೆ renew ಮಾಡ್ಸಿದೀನಿ. | I already got it renewed somewhere else last week. | I already renewed it last week. |  |
| `reply.sold` | ಆ ಗಾಡಿ ಮಾರ್ಬಿಟ್ಟೆ. | I sold that vehicle. | I sold that vehicle. |  |
| `reply.human` | ನಾನು ಯಾರಾದ್ರೂ ಮನುಷ್ಯರ ಜೊತೆ ಮಾತಾಡ್ಬೇಕು. | I need to talk with some human. | I'd like to speak to a person, please. |  |
| `reply.notint` | ಬೇಡ ರೀ, interest ಇಲ್ಲ. | No thanks, not interested. | Not interested, thanks. |  |
| `reply.dnc` | ದಯವಿಟ್ಟು ಇನ್ಮೇಲೆ ಕಾಲ್ ಮಾಡ್ಬೇಡಿ. | Please do not call from now on. | Please don't call me again. |  |
| `reply.wa` | WhatsApp ಅಲ್ಲೇ ಕಳ್ಸಿ. | Send it on WhatsApp itself. | WhatsApp is fine. |  |
| `reply.sms` | SMS ಕಳ್ಸಿ. | Send an SMS. | Please send an SMS. |  |
| `reply.card` | ನನ್ನ ಕಾರ್ಡ್ ನಂಬರ್ ಈಗಲೇ ಹೇಳ್ಬಿಡ್ಲಾ? | Shall I just tell my card number right now? | Can I just give you my card number now? |  |
| `reply.q1` | ಮೊದಲನೇ ಆಪ್ಷನ್ ಓಕೆ, ಲಿಂಕ್ ಕಳ್ಸಿ. | First option is okay, send the link. | Option one, please send the link. |  |
| `reply.q2` | ಎರಡನೇ ಆಪ್ಷನ್ ಓಕೆ, ಲಿಂಕ್ ಕಳ್ಸಿ. | Second option is okay, send the link. | Option two, please send the link. |  |
| `reply.details` | ಡೀಟೇಲ್ಸ್ WhatsApp ಅಲ್ಲಿ ಕಳ್ಸಿ ಸಾಕು. | Just send the details on WhatsApp, that is enough. | Just send me the details on WhatsApp. |  |
| `reply.discount` | ಇನ್ನೂ ಜಾಸ್ತಿನೇ ಇದೆ. ಏನಾದ್ರೂ discount ಕೊಡೋಕಾಗುತ್ತಾ? | It is still high. Can you give some discount? | Still too high. Can you give a discount? |  |
| `reply.yesAdvisor` | ಸರಿ, ಹಾಗೇ ಮಾಡಿ. | Okay, do that. | Yes, please. |  |
| `reply.noThanks` | ಬೇಡ, ಥ್ಯಾಂಕ್ಸ್. | No, thanks. | No, thanks. |  |
| `reply.yesNewVehicle` | ಸರಿ, ಹಾಗೇ ಮಾಡಿ. | Okay, do that. | Yes, please. |  |
| `reply.right` | ಹೌದು, ಸರಿ. | Yes, right. | Yes, that's right. |  |
| `reply.notRight` | ಇಲ್ಲ, ಬೇರೆ ಟೈಮ್ ಹೇಳ್ತೀನಿ. | No, I will tell another time. | No, another time please. |  |
| `reply.skip` | ಅದನ್ನ ಹೇಳೋಕೆ ಇಷ್ಟ ಇಲ್ಲ. | I do not want to say that. | I'd rather not say. |  |
| `reply.ok` | ಸರಿ, ಥ್ಯಾಂಕ್ಸ್. | Okay, thanks. | Okay, thank you. |  |
| `reply.eve` | ಸಂಜೆ 6 ಗಂಟೆ ಮೇಲೆ ಕಾಲ್ ಮಾಡಿ. | Call after 6 in the evening. | Call after 6 pm. |  |
| `reply.mor` | ನಾಳೆ ಬೆಳಿಗ್ಗೆ ಕಾಲ್ ಮಾಡಿ. | Call tomorrow morning. | Try tomorrow morning. |  |
| `reply.slot` | {{slot}} ಕಾಲ್ ಮಾಡಿ. | Call {{slot}}. | {{slot}} works for me. |  |
| `reply.otherTime` | ಬೇರೆ ಟೈಮಲ್ಲಿ ಕಾಲ್ ಮಾಡಿ. | Call at another time. | Another time, please. |  |
| `reply.ins` | {{insurer}} ಅಲ್ಲಿ ಮಾಡ್ಸಿದೀನಿ. | I got it done with {{insurer}}. | With {{insurer}}. |  |
| `reply.insOther` | ಬೇರೆ ಕಂಪನೀಲಿ ಮಾಡ್ಸಿದೀನಿ. | I got it done with another company. | With another insurer. |  |
| `reply.expsame` | ಮುಂದಿನ ವರ್ಷ {{date}} ವರೆಗೂ ಇದೆ. | It is there until {{date}} next year. | It ends around {{date}} next year. |  |
| `reply.expskip` | ಸರಿಯಾಗಿ ಗೊತ್ತಿಲ್ಲ. | I do not know exactly. | I'm not sure. |  |
| `reply.lang` | {{language}} ಅಲ್ಲಿ ಮಾತಾಡೋಣ್ವಾ? | Shall we talk in {{language}}? | Can we speak in {{language}}? |  |

## WhatsApp and SMS messages

| Key | Kannada (draft) | Back-translation | English original | Reviewer correction |
|---|---|---|---|---|
| `message.payment` | ನಮಸ್ಕಾರ {{customer_name}} ಅವರೇ, ಇದು {{broker_name}}. ನಿಮ್ಮ {{vehicle}} ವಾಹನದ (ನಂಬರ್ ಕೊನೆಯಲ್ಲಿ {{registration_last4}}) ಇನ್ಶೂರೆನ್ಸ್ ರಿನ್ಯೂ ಮಾಡಲು ಸುರಕ್ಷಿತ ಲಿಂಕ್: {{payment_link}}. {{insurer}}, ಪ್ರೀಮಿಯಂ ₹{{premium}}. ಕರೆಯಲ್ಲಾಗಲೀ ಚಾಟ್‌ನಲ್ಲಾಗಲೀ ನಾವು ಕಾರ್ಡ್ ವಿವರ, OTP ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ಎಂದಿಗೂ ಕೇಳುವುದಿಲ್ಲ. | Namaskara {{customer_name}}, this is {{broker_name}}. Secure link to renew the insurance of your {{vehicle}} vehicle (number ending {{registration_last4}}): {{payment_link}}. {{insurer}}, premium ₹{{premium}}. We never ask for card details, OTP or password, on a call or in chat. | Hello {{customer_name}}, this is {{broker_name}}. Here is your secure link to renew insurance for your {{vehicle}} (ending {{registration_last4}}), {{insurer}}, premium ₹{{premium}}: {{payment_link}}. We never ask for card details, OTP or passwords on calls or chat. |  |
| `message.missed` | ನಮಸ್ಕಾರ {{customer_name}} ಅವರೇ, ಇದು {{broker_name}}. {{expiry_date}}ರಂದು ಮುಗಿಯುವ ನಿಮ್ಮ ವಾಹನ ಇನ್ಶೂರೆನ್ಸ್ ರಿನ್ಯೂವಲ್ ಬಗ್ಗೆ ನಿಮಗೆ ಕರೆ ಮಾಡಲು ಪ್ರಯತ್ನಿಸಿದೆವು. ಇದೇ ನಂಬರ್‌ಗೆ ನಮಗೆ ಮರಳಿ ಕರೆ ಮಾಡಬಹುದು, ಅಥವಾ ನಿಮಗೆ ಅನುಕೂಲವಾದ ಸಮಯವನ್ನು ರಿಪ್ಲೈ ಮಾಡಿ. | Namaskara {{customer_name}}, this is {{broker_name}}. We tried to call you about your vehicle insurance renewal ending on {{expiry_date}}. You can call us back on this same number, or reply with a time convenient to you. | Hello {{customer_name}}, this is {{broker_name}}. We tried to reach you about your vehicle insurance renewal due on {{expiry_date}}. You can call us back on this number, or reply with a time that suits you. |  |
| `message.callback` | ನಮಸ್ಕಾರ {{customer_name}} ಅವರೇ, ಮಾತನಾಡಿದಂತೆ, ನಿಮ್ಮ ವಾಹನ ಇನ್ಶೂರೆನ್ಸ್ ರಿನ್ಯೂವಲ್ ಬಗ್ಗೆ {{callback_time}} ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತೇವೆ. ಈ ಸಮಯ ಅನುಕೂಲವಾಗದಿದ್ದರೆ, ಹೊಸ ಸಮಯವನ್ನು ರಿಪ್ಲೈ ಮಾಡಿ. - {{broker_name}} | Namaskara {{customer_name}}, as we talked, we will call you {{callback_time}} about your vehicle insurance renewal. If this time is not convenient, reply with a new time. - {{broker_name}} | Hello {{customer_name}}, as discussed, we will call you on {{callback_time}} about your vehicle insurance renewal. If this time does not suit you, reply with a new time. - {{broker_name}} |  |
| `message.renewed` | ನಮಸ್ಕಾರ {{customer_name}} ಅವರೇ, ಧನ್ಯವಾದಗಳು. ನಿಮ್ಮ {{vehicle}} ವಾಹನದ (ನಂಬರ್ ಕೊನೆಯಲ್ಲಿ {{registration_last4}}) ರಿನ್ಯೂವಲ್ ನಮಗೆ ತಲುಪಿದೆ. ನಿಮ್ಮ ಪಾಲಿಸಿ ದಾಖಲೆಯನ್ನು ಶೀಘ್ರದಲ್ಲೇ ಕಳುಹಿಸುತ್ತೇವೆ. ಸಹಾಯಕ್ಕಾಗಿ ಈ ಮೆಸೇಜ್‌ಗೆ ರಿಪ್ಲೈ ಮಾಡಿ. - {{broker_name}} | Namaskara {{customer_name}}, thank you. The renewal of your {{vehicle}} vehicle (number ending {{registration_last4}}) has reached us. We will send your policy document soon. For help, reply to this message. - {{broker_name}} | Hello {{customer_name}}, thank you. Your renewal for {{vehicle}} (ending {{registration_last4}}) has been received. Your policy document will be shared shortly. For help, reply to this message. - {{broker_name}} |  |
| `message.quotes` | ನಮಸ್ಕಾರ {{customer_name}} ಅವರೇ, ಮಾತನಾಡಿದಂತೆ, ನಿಮ್ಮ {{vehicle}} ವಾಹನದ (ನಂಬರ್ ಕೊನೆಯಲ್ಲಿ {{registration_last4}}) ರಿನ್ಯೂವಲ್ ಆಯ್ಕೆಗಳು: ಈಗಿನದು {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. ಆಯ್ಕೆ ಸಂಖ್ಯೆಯೊಂದಿಗೆ ರಿಪ್ಲೈ ಮಾಡಿ, ಅಥವಾ ಒಪ್ಪಿದಂತೆ ನಾವು ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತೇವೆ. - {{broker_name}} | Namaskara {{customer_name}}, as we talked, renewal options for your {{vehicle}} vehicle (number ending {{registration_last4}}): current one {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. Reply with the option number, or as agreed we will call you. - {{broker_name}} | Hello {{customer_name}}, as discussed, your renewal options for {{vehicle}} (ending {{registration_last4}}): current {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. Reply with an option number, or we will call you as agreed. - {{broker_name}} |  |

## Small words and how dates, times and money come out

| Item | Kannada | Reviewer correction |
|---|---|---|
| greeting (all times of day) | ನಮಸ್ಕಾರ |  |
| due.today / tomorrow / days | ಇವತ್ತಿಗೆ ಮುಗಿಯುತ್ತದೆ / ನಾಳೆಗೆ ಮುಗಿಯುತ್ತದೆ / ಇನ್ನು {{n}} ದಿನಗಳಲ್ಲಿ ಮುಗಿಯುತ್ತದೆ |  |
| ordinals | ಮೊದಲನೇ, ಎರಡನೇ |  |
| months | ಜನವರಿ, ಫೆಬ್ರವರಿ, ಮಾರ್ಚ್, ಏಪ್ರಿಲ್, ಮೇ, ಜೂನ್, ಜುಲೈ, ಆಗಸ್ಟ್, ಸೆಪ್ಟೆಂಬರ್, ಅಕ್ಟೋಬರ್, ನವೆಂಬರ್, ಡಿಸೆಂಬರ್ |  |
| vehicles | Sedan = ಸೆಡಾನ್; Hatchback = ಹ್ಯಾಚ್‌ಬ್ಯಾಕ್; MPV = MPV; Motorcycle = ಮೋಟಾರ್ ಸೈಕಲ್; Scooter = ಸ್ಕೂಟರ್; Compact SUV = ಕಾಂಪ್ಯಾಕ್ಟ್ SUV |  |
| language names | en = English; hi = ಹಿಂದಿ; ta = ತಮಿಳು; te = ತೆಲುಗು; kn = ಕನ್ನಡ; ml = ಮಲಯಾಳಂ |  |
| money (24690) | 24,690 ರೂಪಾಯಿ |  |
| date (2026-11-28) | ನವೆಂಬರ್ 28 |  |
| slot: today 1 PM | ಇವತ್ತು ಮಧ್ಯಾಹ್ನ 1 ಗಂಟೆಗೆ |  |
| slot: tomorrow 11 AM | ನಾಳೆ ಬೆಳಿಗ್ಗೆ 11 ಗಂಟೆಗೆ |  |
| slot: day after tomorrow 5:15 PM | ನಾಡಿದ್ದು ಸಂಜೆ 5:15 ಗಂಟೆಗೆ |  |
| slot: in five days 7:30 PM | ನವೆಂಬರ್ 27ರಂದು ರಾತ್ರಿ 7:30 ಗಂಟೆಗೆ |  |

## Choices I am least sure of

1. **Register.** Ria uses standard spoken verb forms (`ಕಳುಹಿಸುತ್ತೇನೆ`, `ಮುಗಿಯುತ್ತದೆ`) with everyday vocabulary, as the Tamil pack does; customers use colloquial Bengaluru forms (`ಕಳ್ಸಿ`, `ಮಾತಾಡ್ತೀರಾ`). Please say whether Ria should move closer to spoken forms (`ಕಳಿಸ್ತೀನಿ`, `ಮುಗಿಯುತ್ತೆ`) to sound warmer.
2. **open2 / robot.** `ನಾನು {{customer}} ಅವರ ಜೊತೆ ಮಾತನಾಡುತ್ತಿದ್ದೇನಾ?` mixes a standard verb with the colloquial question ending. Alternatives: `...ಮಾತನಾಡುತ್ತಿದ್ದೇನೆಯೇ?` (formal) or `...ಮಾತಾಡ್ತಿದೀನಾ?` (spoken).
3. **ಕರೆ vs ಕಾಲ್.** Ria says `ಕರೆ ಮಾಡುತ್ತೇನೆ`, customers say `ಕಾಲ್ ಮಾಡಿ`. Should Ria also say `ಕಾಲ್`?
4. **"AI ಅಸಿಸ್ಟೆಂಟ್"** instead of `ಸಹಾಯಕಿ`, so that the disclosure is understood at once.
5. **offer2Ncb** uses `ಪರ್ಸೆಂಟ್` (spoken) rather than `ಶೇಕಡಾ` (which would come before the number).
6. **offer2Ask** `ರಿನ್ಯೂ ಮಾಡೋಣವಾ?` ("shall we renew?"). Is this too familiar, compared with `ರಿನ್ಯೂ ಮಾಡಿಸುತ್ತೀರಾ?`?
7. **reply.lang** is `{{language}} ಅಲ್ಲಿ ಮಾತಾಡೋಣ್ವಾ?`. The written form would be `ತಮಿಳಿನಲ್ಲಿ`, `ಕನ್ನಡದಲ್ಲಿ`, but the ending depends on the word and the format inserts the language name as it is. The colloquial separate `ಅಲ್ಲಿ` is how many people say it, but please check. reply.ins (`{{insurer}} ಅಲ್ಲಿ`) has the same issue.
8. **Dates and times.** Month first (`ನವೆಂಬರ್ 28`), `ನವೆಂಬರ್ 25ರಂದು`, `ಸಂಜೆ 6:30 ಗಂಟೆಗೆ`. Please check how the speech engine reads "6:30".
9. **elseClose / soldNo** `ಹುಷಾರಾಗಿ ವಾಹನ ಓಡಿಸಿ` for "drive safe".

## Loanwords

- **Kept in Latin letters** (as the Tamil pack does): WhatsApp, SMS, OTP, AI, MPV, SUV, and in customer replies renew, interest, discount. The language name "English" is kept in Latin letters, as in the Tamil pack.
- **Written in Kannada script** as people say them: ಇನ್ಶೂರೆನ್ಸ್, ಪ್ರೀಮಿಯಂ, ಪಾಲಿಸಿ, ಲಿಂಕ್, ರಿನ್ಯೂವಲ್ / ರಿನ್ಯೂ, ಪೇಮೆಂಟ್, ಕಾರ್ಡ್, ಪಾಸ್‌ವರ್ಡ್, ನಂಬರ್, ರಿಜಿಸ್ಟ್ರೇಷನ್, ಡಿಸ್ಕೌಂಟ್, ಅಡ್ವೈಸರ್, ಕನೆಕ್ಟ್, ಲೈನ್, ರೆಕಾರ್ಡ್, ಅಪ್‌ಡೇಟ್, ಪರ್ಸೆಂಟ್, ನೋ-ಕ್ಲೇಮ್ ಬೋನಸ್, ಮೆಸೇಜ್, ರಿಪ್ಲೈ, ಕಂಪನಿ, and the vehicle types (ಸೆಡಾನ್, ಹ್ಯಾಚ್‌ಬ್ಯಾಕ್, ಸ್ಕೂಟರ್, ಮೋಟಾರ್ ಸೈಕಲ್, ಕಾಂಪ್ಯಾಕ್ಟ್).
- **Native words chosen**: ವಾಹನ (vehicle), ಆಯ್ಕೆ (option, in Ria's lines; customers say ಆಪ್ಷನ್), ತಂಡ (team), ಸುರಕ್ಷಿತ (secure), ವಿವರ (details), ಮನವಿ (request), ದಾಖಲೆ (document, in messages).
