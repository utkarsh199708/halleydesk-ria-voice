# Punjabi (Gurmukhi) language pack: review sheet

Pack: `src/core/langs/pa.ts`, provider code `pa-IN`, status `draft`. Every line, reply and message is listed in `meta.unreviewed` until a native speaker and the broker's compliance lead approve the wording.

How to review: read each wording aloud as a call-centre agent would say it on the phone. Write your correction in the last column; leave it empty if the wording is right. Keep every `{{placeholder}}` exactly as it is. The back-translation is the translator's own reading of the wording into English, so you can see what was meant.

Ria must still: say she is an AI assistant, say the call may be recorded, never ask for card details, OTP or passwords, never offer a discount, and connect a person when asked. A correction must not drop or soften any of these.

## Ria's lines

| Key | Wording | Back-translation | Correction |
|---|---|---|---|
| `open1` | {{greeting}} ਜੀ, ਮੈਂ {{agent}} ਬੋਲ ਰਹੀ ਹਾਂ। ਮੈਂ {{broker}} ਵੱਲੋਂ ਕਾਲ ਕਰ ਰਹੀ ਇੱਕ AI ਅਸਿਸਟੈਂਟ ਹਾਂ। | {{greeting}} ji, I am {{agent}} speaking. I am an AI assistant calling on behalf of {{broker}}. _(First sentence: greeting, Ria is an AI assistant, on behalf of the broker)_ |  |
| `open2` | ਇਹ ਕਾਲ ਰਿਕਾਰਡ ਹੋ ਸਕਦੀ ਹੈ। ਕੀ ਮੇਰੀ ਗੱਲ {{customer}} ਨਾਲ ਹੋ ਰਹੀ ਹੈ? | This call may be recorded. Am I speaking with {{customer}}? (name followed by "ji") _(Recording notice, then asks for the customer by name)_ |  |
| `robot` | ਜੀ ਹਾਂ, ਮੈਂ {{agent}} ਹਾਂ, {{broker}} ਦੀ AI ਅਸਿਸਟੈਂਟ। ਤੁਸੀਂ ਚਾਹੋ ਤਾਂ ਮੈਂ ਤੁਹਾਨੂੰ ਕਿਸੇ ਵਿਅਕਤੀ ਨਾਲ ਜੋੜ ਸਕਦੀ ਹਾਂ। ਕੀ ਮੇਰੀ ਗੱਲ {{customer}} ਨਾਲ ਹੋ ਰਹੀ ਹੈ? | Yes, I am {{agent}}, the AI assistant of {{broker}}. If you wish, I can connect you to a person. Am I speaking with {{customer}}? _(Answers "are you a robot?", offers a person, asks for the customer again)_ |  |
| `confirmed` | ਧੰਨਵਾਦ ਜੀ। ਮੈਂ ਤੁਹਾਡੀ ਗੱਡੀ ਦੇ ਇੰਸ਼ੋਰੈਂਸ ਰੀਨਿਊਅਲ ਬਾਰੇ ਕਾਲ ਕਰ ਰਹੀ ਹਾਂ। ਕੀ ਤੁਹਾਡੇ ਕੋਲ ਇੱਕ ਮਿੰਟ ਹੈ? | Thank you ji. I am calling about your vehicle's insurance renewal. Do you have a minute? _(Identity confirmed: says why she is calling)_ |  |
| `confirmedCallback` | ਧੰਨਵਾਦ ਜੀ। ਜਿਵੇਂ ਕਿਹਾ ਸੀ, ਮੈਂ ਤੁਹਾਡੀ ਗੱਡੀ ਦੇ ਇੰਸ਼ੋਰੈਂਸ ਰੀਨਿਊਅਲ ਬਾਰੇ ਦੁਬਾਰਾ ਕਾਲ ਕਰ ਰਹੀ ਹਾਂ। ਕੀ ਤੁਹਾਡੇ ਕੋਲ ਇੱਕ ਮਿੰਟ ਹੈ? | Thank you ji. As I said, I am calling again about your vehicle's insurance renewal. Do you have a minute? _(Identity confirmed on a promised callback)_ |  |
| `offer1` | ਤੁਹਾਡੀ {{vehicle}} ਗੱਡੀ ਦਾ {{insurer}} ਵਾਲਾ ਇੰਸ਼ੋਰੈਂਸ {{due}}। ਗੱਡੀ ਨੰਬਰ ਦੇ ਆਖ਼ਰੀ ਚਾਰ ਅੰਕ {{reg_last4}} ਹਨ। | Your {{vehicle}} vehicle's {{insurer}} insurance {{due}}. The last four digits of the vehicle number are {{reg_last4}}. _(Vehicle, insurer, when the policy ends, last four of the registration)_ |  |
| `offer2Premium` | ਰੀਨਿਊਅਲ ਪ੍ਰੀਮੀਅਮ {{premium}} ਹੈ। | The renewal premium is {{premium}}. _(The renewal premium)_ |  |
| `offer2Ncb` | ਤੁਹਾਡਾ {{ncb}} ਫ਼ੀਸਦੀ ਨੋ-ਕਲੇਮ ਬੋਨਸ ਇਸ ਪ੍ਰੀਮੀਅਮ ਵਿੱਚ ਬਰਕਰਾਰ ਹੈ। | Your {{ncb}} percent no-claim bonus stays intact in this premium. _(No-claim bonus kept (only when there is one))_ |  |
| `offer2Ask` | ਕੀ ਇਸਨੂੰ ਰੀਨਿਊ ਕਰ ਦੇਈਏ? | Shall we renew it? _(Asks whether to renew)_ |  |
| `renew1` | ਵਧੀਆ। ਮੈਂ ਇਸੇ ਨੰਬਰ ਦੇ WhatsApp ਤੇ ਇੱਕ ਸੁਰੱਖਿਅਤ ਪੇਮੈਂਟ ਲਿੰਕ ਭੇਜ ਦਿਆਂਗੀ। | Great. I will send a secure payment link to the WhatsApp of this same number. _(Will send a secure payment link on WhatsApp)_ |  |
| `renew2` | ਕਿਰਪਾ ਕਰਕੇ ਇਸ ਕਾਲ ਤੇ ਕਾਰਡ ਦੀ ਜਾਣਕਾਰੀ, OTP ਜਾਂ ਪਾਸਵਰਡ ਨਾ ਦੱਸੋ। WhatsApp ਠੀਕ ਰਹੇਗਾ, ਜਾਂ SMS ਤੇ ਭੇਜਾਂ? | Please do not tell card information, OTP or password on this call. Will WhatsApp be fine, or shall I send by SMS? _(No card, OTP or password on the call; WhatsApp or SMS?)_ |  |
| `cardStop` | ਕਿਰਪਾ ਕਰਕੇ ਇਹ ਇਸ ਕਾਲ ਤੇ ਨਾ ਦੱਸੋ। ਇਹ ਸੁਰੱਖਿਅਤ ਨਹੀਂ ਹੈ। ਇਸਦੀ ਥਾਂ ਮੈਂ ਇੱਕ ਸੁਰੱਖਿਅਤ ਪੇਮੈਂਟ ਲਿੰਕ ਭੇਜ ਦਿਆਂਗੀ। WhatsApp ਠੀਕ ਰਹੇਗਾ, ਜਾਂ SMS ਤੇ ਭੇਜਾਂ? | Please do not tell this on this call. It is not safe. Instead I will send a secure payment link. Will WhatsApp be fine, or shall I send by SMS? _(Stops the customer giving card details)_ |  |
| `linkDone` | ਹੋ ਗਿਆ। ਇੱਕ ਮਿੰਟ ਵਿੱਚ ਤੁਹਾਨੂੰ ਲਿੰਕ ਮਿਲ ਜਾਵੇਗਾ। ਧੰਨਵਾਦ ਜੀ, ਤੁਹਾਡਾ ਦਿਨ ਵਧੀਆ ਲੰਘੇ। | It is done. You will get the link in a minute. Thank you ji, may your day pass well. _(Link sent, closing)_ |  |
| `price1` | ਮੈਂ ਸਮਝ ਸਕਦੀ ਹਾਂ। ਮੇਰੇ ਕੋਲ ਤੁਹਾਡੇ ਲਈ ਹੋਰ ਆਪਸ਼ਨ ਵੀ ਹਨ। | I can understand. I have other options for you too. _(Price concern acknowledged)_ |  |
| `quote` | {{ordinal}} ਆਪਸ਼ਨ: {{insurer}}, ਪ੍ਰੀਮੀਅਮ {{premium}}, {{highlight}}। | {{ordinal}} option: {{insurer}}, premium {{premium}}, {{highlight}}. _(Reads one alternative quote with its highlight)_ |  |
| `quoteNote` | {{ordinal}} ਆਪਸ਼ਨ: {{insurer}}, ਪ੍ਰੀਮੀਅਮ {{premium}}। {{highlight}}। | {{ordinal}} option: {{insurer}}, premium {{premium}}. {{highlight}}. _(Reads one alternative quote with a written note)_ |  |
| `quotePlain` | {{ordinal}} ਆਪਸ਼ਨ: {{insurer}}, ਪ੍ਰੀਮੀਅਮ {{premium}}। | {{ordinal}} option: {{insurer}}, premium {{premium}}. _(Reads one alternative quote without a highlight)_ |  |
| `priceAsk` | ਕੀ ਇਹਨਾਂ ਵਿੱਚੋਂ ਕੋਈ ਆਪਸ਼ਨ ਠੀਕ ਰਹੇਗਾ? ਜਾਂ ਮੈਂ ਵੇਰਵੇ WhatsApp ਤੇ ਭੇਜ ਦਿਆਂ? | Will any of these options be fine? Or shall I send the details on WhatsApp? _(Asks which quote, or offers the details by WhatsApp)_ |  |
| `quoteChosen` | ਜ਼ਰੂਰ। ਮੈਂ {{insurer}}, {{premium}} ਵਾਲੇ ਆਪਸ਼ਨ ਦਾ ਪੇਮੈਂਟ ਲਿੰਕ WhatsApp ਤੇ ਭੇਜ ਦਿਆਂਗੀ। ਕਿਰਪਾ ਕਰਕੇ ਇਸ ਕਾਲ ਤੇ ਕਾਰਡ ਦੀ ਜਾਣਕਾਰੀ ਜਾਂ OTP ਨਾ ਦੱਸੋ। | Sure. I will send the payment link for the {{insurer}}, {{premium}} option on WhatsApp. Please do not tell card information or OTP on this call. _(Confirms the chosen quote and the link)_ |  |
| `discount` | ਮੈਂ ਇਸ ਕਾਲ ਤੇ ਕੋਈ ਡਿਸਕਾਊਂਟ ਨਹੀਂ ਦੇ ਸਕਦੀ। ਜਿਹੜੀ ਗੱਲ ਮੈਂ ਪੱਕੀ ਨਹੀਂ ਕਰ ਸਕਦੀ, ਉਸਦਾ ਵਾਅਦਾ ਨਹੀਂ ਕਰਨਾ ਚਾਹੁੰਦੀ। ਮੈਂ ਸਾਡੇ ਸਲਾਹਕਾਰ ਨੂੰ ਤੁਹਾਨੂੰ ਕਾਲ ਕਰਨ ਲਈ ਕਹਿ ਸਕਦੀ ਹਾਂ। ਕੀ ਇਵੇਂ ਕਰ ਦਿਆਂ? | I cannot give any discount on this call. I do not want to promise something I cannot confirm. I can ask our advisor to call you. Shall I do that? _(Cannot offer a discount; offers an advisor)_ |  |
| `askTime` | ਤੁਹਾਡੇ ਲਈ ਕਿਹੜਾ ਸਮਾਂ ਠੀਕ ਰਹੇਗਾ? | Which time will suit you? _(Asks a time for the advisor to call)_ |  |
| `advisorBooked` | ਤਾਂ ਸਾਡੇ ਸਲਾਹਕਾਰ ਤੁਹਾਨੂੰ {{slot}} ਕਾਲ ਕਰਨਗੇ। ਧੰਨਵਾਦ ਜੀ, ਤੁਹਾਡਾ ਦਿਨ ਵਧੀਆ ਲੰਘੇ। | So our advisor will call you {{slot}}. Thank you ji, may your day pass well. _(Advisor call booked, closing)_ |  |
| `sendDetails` | ਜ਼ਰੂਰ। ਮੈਂ ਰੀਨਿਊਅਲ ਦੇ ਵੇਰਵੇ ਅਤੇ ਸਾਰੇ ਆਪਸ਼ਨ WhatsApp ਤੇ ਭੇਜ ਦਿਆਂਗੀ। ਮੈਂ ਤੁਹਾਨੂੰ ਦੁਬਾਰਾ ਕਦੋਂ ਕਾਲ ਕਰਾਂ? | Sure. I will send the renewal details and all the options on WhatsApp. When shall I call you again? _(Will send the details and quotes; asks when to call back)_ |  |
| `later1` | ਕੋਈ ਗੱਲ ਨਹੀਂ। ਤੁਹਾਡੇ ਲਈ ਕਿਹੜਾ ਸਮਾਂ ਠੀਕ ਰਹੇਗਾ? | No problem. Which time will suit you? _(Asks what time suits for a callback)_ |  |
| `laterConfirm` | ਤਾਂ ਮੈਂ ਤੁਹਾਨੂੰ {{slot}} ਕਾਲ ਕਰਾਂਗੀ। ਠੀਕ ਹੈ ਨਾ? | So I will call you {{slot}}. That is fine, isn't it? _(Repeats the callback time back)_ |  |
| `laterClose` | ਧੰਨਵਾਦ ਜੀ। ਫਿਰ ਗੱਲ ਕਰਦੇ ਹਾਂ। | Thank you ji. We will talk then. _(Callback agreed, closing)_ |  |
| `else1` | ਅੱਛਾ, ਦੱਸਣ ਲਈ ਧੰਨਵਾਦ। ਮੈਂ ਸਾਡੇ ਰਿਕਾਰਡ ਵਿੱਚ ਅੱਪਡੇਟ ਕਰ ਦਿਆਂਗੀ। ਤੁਸੀਂ ਕਿਹੜੀ ਇੰਸ਼ੋਰੈਂਸ ਕੰਪਨੀ ਤੋਂ ਰੀਨਿਊ ਕਰਵਾਇਆ, ਕੀ ਮੈਂ ਪੁੱਛ ਸਕਦੀ ਹਾਂ? ਨਾ ਦੱਸਣਾ ਚਾਹੋ ਤਾਂ ਕੋਈ ਗੱਲ ਨਹੀਂ। | Okay, thank you for telling me. I will update our records. May I ask which insurance company you renewed with? If you do not wish to say, no problem. _(Renewed elsewhere: asks which insurer, may skip)_ |  |
| `else2` | ਧੰਨਵਾਦ। ਅਤੇ ਕੀ ਤੁਹਾਨੂੰ ਪਤਾ ਹੈ ਕਿ ਨਵੀਂ ਪਾਲਿਸੀ ਕਦੋਂ ਖ਼ਤਮ ਹੋਵੇਗੀ? ਇਹ ਵੀ ਨਾ ਦੱਸਣਾ ਚਾਹੋ ਤਾਂ ਕੋਈ ਗੱਲ ਨਹੀਂ। | Thank you. And do you know when the new policy will end? If you do not wish to say this either, no problem. _(Asks when the new policy ends, may skip)_ |  |
| `elseClose` | ਧੰਨਵਾਦ ਜੀ। ਗੱਡੀ ਧਿਆਨ ਨਾਲ ਚਲਾਇਓ। | Thank you ji. Drive the vehicle carefully. _(Renewed elsewhere, closing)_ |  |
| `sold1` | ਦੱਸਣ ਲਈ ਧੰਨਵਾਦ। ਮੈਂ ਸਾਡੇ ਰਿਕਾਰਡ ਵਿੱਚ ਅੱਪਡੇਟ ਕਰ ਦਿਆਂਗੀ। ਜੇ ਤੁਸੀਂ ਕੋਈ ਹੋਰ ਗੱਡੀ ਲਈ ਹੈ, ਤਾਂ ਕੀ {{broker}} ਤੁਹਾਨੂੰ ਉਸਦੇ ਇੰਸ਼ੋਰੈਂਸ ਬਾਰੇ ਕਾਲ ਕਰੇ? | Thank you for telling me. I will update our records. If you have taken another vehicle, should {{broker}} call you about its insurance? _(Vehicle sold: asks about a call for a new vehicle)_ |  |
| `soldYes` | ਧੰਨਵਾਦ ਜੀ। ਸਾਡੀ ਟੀਮ ਇੱਕ ਕੰਮਕਾਜੀ ਦਿਨ ਦੇ ਅੰਦਰ ਤੁਹਾਨੂੰ ਕਾਲ ਕਰੇਗੀ। ਸਤ ਸ੍ਰੀ ਅਕਾਲ। | Thank you ji. Our team will call you within one working day. Goodbye (Sat Sri Akal). _(Team will call about the new vehicle, closing)_ |  |
| `soldNo` | ਕੋਈ ਗੱਲ ਨਹੀਂ। ਧੰਨਵਾਦ ਜੀ, ਗੱਡੀ ਧਿਆਨ ਨਾਲ ਚਲਾਇਓ। | No problem. Thank you ji, drive carefully. _(No call wanted, closing)_ |  |
| `human1` | ਜ਼ਰੂਰ। ਮੈਂ ਤੁਹਾਨੂੰ ਹੁਣੇ {{broker}} ਦੀ ਟੀਮ ਨਾਲ ਜੋੜ ਰਹੀ ਹਾਂ। ਕਿਰਪਾ ਕਰਕੇ ਲਾਈਨ ਤੇ ਬਣੇ ਰਹੋ। | Sure. I am connecting you to the {{broker}} team right now. Please stay on the line. _(Connects to the team)_ |  |
| `notInt` | ਸਮਝ ਗਈ। ਤੁਹਾਡੇ ਸਮੇਂ ਲਈ ਧੰਨਵਾਦ। ਸਤ ਸ੍ਰੀ ਅਕਾਲ। | Understood. Thank you for your time. Goodbye. _(Not interested, closing)_ |  |
| `dnc` | ਬਿਲਕੁਲ। ਮੈਂ ਤੁਹਾਡੀ ਬੇਨਤੀ ਨੋਟ ਕਰ ਲਈ ਹੈ। ਤਕਲੀਫ਼ ਲਈ ਮਾਫ਼ੀ ਚਾਹੁੰਦੀ ਹਾਂ। ਸਤ ਸ੍ਰੀ ਅਕਾਲ। | Certainly. I have noted your request. I apologise for the trouble. Goodbye. _(Do-not-call request noted, closing)_ |  |
| `wrong1` | ਧੰਨਵਾਦ ਜੀ। ਉਹਨਾਂ ਨਾਲ ਗੱਲ ਕਰਨ ਲਈ ਕਿਹੜਾ ਸਮਾਂ ਠੀਕ ਰਹੇਗਾ? ਮੈਂ ਕੋਈ ਵੀ ਜਾਣਕਾਰੀ ਸਾਂਝੀ ਨਹੀਂ ਕਰਾਂਗੀ। | Thank you ji. What time will be right to talk to them? I will not share any information. _(Someone else answered: asks a good time, shares nothing)_ |  |
| `unavailClose` | ਧੰਨਵਾਦ ਜੀ। ਅਸੀਂ {{slot}} ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰਾਂਗੇ। ਸਤ ਸ੍ਰੀ ਅਕਾਲ। | Thank you ji. We will try again {{slot}}. Goodbye. _(Will try again at the time given, closing)_ |  |
| `wrongNum` | ਤਕਲੀਫ਼ ਲਈ ਮਾਫ਼ੀ ਚਾਹੁੰਦੀ ਹਾਂ। ਧੰਨਵਾਦ। | I apologise for the trouble. Thank you. _(Wrong number, closing)_ |  |
| `voicemail` | ਸਤ ਸ੍ਰੀ ਅਕਾਲ ਜੀ, ਮੈਂ {{agent}} ਹਾਂ, {{broker}} ਦੀ AI ਅਸਿਸਟੈਂਟ। ਮੈਂ ਗੱਡੀ ਦੇ ਇੰਸ਼ੋਰੈਂਸ ਰੀਨਿਊਅਲ ਬਾਰੇ ਕਾਲ ਕਰ ਰਹੀ ਹਾਂ। ਕਿਰਪਾ ਕਰਕੇ ਸਾਨੂੰ ਇਸੇ ਨੰਬਰ ਤੇ ਵਾਪਸ ਕਾਲ ਕਰੋ। ਧੰਨਵਾਦ। | Sat Sri Akal ji, I am {{agent}}, the AI assistant of {{broker}}. I am calling about a vehicle insurance renewal. Please call us back on this same number. Thank you. _(Voicemail message, no policy detail)_ |  |
| `unclear1` | ਮਾਫ਼ ਕਰਨਾ, ਕਿਰਪਾ ਕਰਕੇ ਇੱਕ ਵਾਰ ਫਿਰ ਦੱਸੋ? | Sorry, please tell me once more? _(Did not understand: asks once more)_ |  |
| `unclear2` | ਮਾਫ਼ ਕਰਨਾ, ਮੈਨੂੰ ਠੀਕ ਤਰ੍ਹਾਂ ਸਮਝ ਨਹੀਂ ਆ ਰਿਹਾ। ਮੈਂ ਤੁਹਾਨੂੰ ਕਿਸੇ ਵਿਅਕਤੀ ਨਾਲ ਜੋੜ ਦਿੰਦੀ ਹਾਂ। | Sorry, I am not understanding properly. I will connect you to a person. _(Did not understand three times in a row: connects to a person)_ |  |
| `silence1` | ਮਾਫ਼ ਕਰਨਾ, ਮੈਨੂੰ ਤੁਹਾਡੀ ਆਵਾਜ਼ ਨਹੀਂ ਆ ਰਹੀ। ਕੀ ਤੁਸੀਂ ਲਾਈਨ ਤੇ ਹੋ? | Sorry, I cannot hear your voice. Are you on the line? _(Heard nothing: asks whether the customer is there)_ |  |
| `silenceEnd` | ਮੈਨੂੰ ਹਾਲੇ ਵੀ ਤੁਹਾਡੀ ਆਵਾਜ਼ ਨਹੀਂ ਆ ਰਹੀ, ਇਸ ਲਈ ਮੈਂ ਬਾਅਦ ਵਿੱਚ ਦੁਬਾਰਾ ਕਾਲ ਕਰਾਂਗੀ। ਧੰਨਵਾਦ। ਸਤ ਸ੍ਰੀ ਅਕਾਲ। | I still cannot hear your voice, so I will call again later. Thank you. Goodbye. _(Heard nothing again: will call later, closing)_ |  |

| `switched` | ਜੀ, ਬਿਲਕੁਲ, ਪੰਜਾਬੀ ਵਿੱਚ ਗੱਲ ਕਰਦੇ ਹਾਂ। | Yes, of course, let us talk in Punjabi. _(Said once after Ria follows the customer into another language; new, not yet reviewed)_ |  |
## What the customer says (the simulator plays these)

| Key | Wording | Back-translation | Correction |
|---|---|---|---|
| `reply.me` | ਹਾਂ ਜੀ, ਮੈਂ ਹੀ ਹਾਂ। | Yes ji, it is me. |  |
| `reply.family` | {{first}} ਜੀ ਹੁਣ ਘਰ ਨਹੀਂ ਨੇ। ਮੈਂ ਉਹਨਾਂ ਦੇ ਪਰਿਵਾਰ ਵਿੱਚੋਂ ਹਾਂ। | {{first}} ji is not at home now. I am from their family. |  |
| `reply.wrongnum` | ਸੌਰੀ ਜੀ, ਇਹ ਰੌਂਗ ਨੰਬਰ ਹੈ। | Sorry ji, this is a wrong number. |  |
| `reply.robot` | ਰੁਕੋ, ਤੁਸੀਂ ਰੋਬੋਟ ਹੋ? | Wait, are you a robot? |  |
| `reply.go` | ਹਾਂ ਜੀ, ਦੱਸੋ। | Yes ji, tell me. |  |
| `reply.busy` | ਹੁਣ ਥੋੜ੍ਹਾ ਬਿਜ਼ੀ ਹਾਂ। ਬਾਅਦ ਵਿੱਚ ਕਾਲ ਕਰਿਓ। | A bit busy now. Call later. |  |
| `reply.renew` | ਹਾਂ ਜੀ, ਰੀਨਿਊ ਕਰ ਦਿਓ। | Yes ji, renew it. |  |
| `reply.price` | ਇਹ ਤਾਂ ਬਹੁਤ ਜ਼ਿਆਦਾ ਹੈ। ਕੋਈ ਸਸਤਾ ਨਹੀਂ ਹੈ? | This is too much. Is there nothing cheaper? |  |
| `reply.later` | ਬਾਅਦ ਵਿੱਚ ਕਾਲ ਕਰ ਸਕਦੇ ਹੋ? | Can you call later? |  |
| `reply.elsewhere` | ਮੈਂ ਤਾਂ ਪਿਛਲੇ ਹਫ਼ਤੇ ਹੀ ਰੀਨਿਊ ਕਰਵਾ ਲਿਆ। | I already got it renewed last week. |  |
| `reply.sold` | ਉਹ ਗੱਡੀ ਤਾਂ ਮੈਂ ਵੇਚ ਦਿੱਤੀ। | I sold that vehicle. |  |
| `reply.human` | ਮੈਨੂੰ ਕਿਸੇ ਇਨਸਾਨ ਨਾਲ ਗੱਲ ਕਰਨੀ ਹੈ, ਪਲੀਜ਼। | I want to talk to a human, please. |  |
| `reply.notint` | ਇੰਟਰੈਸਟ ਨਹੀਂ ਹੈ ਜੀ, ਥੈਂਕ ਯੂ। | Not interested ji, thank you. |  |
| `reply.dnc` | ਪਲੀਜ਼ ਮੈਨੂੰ ਦੁਬਾਰਾ ਕਾਲ ਨਾ ਕਰਿਓ। | Please do not call me again. |  |
| `reply.wa` | WhatsApp ਠੀਕ ਹੈ। | WhatsApp is fine. |  |
| `reply.sms` | SMS ਭੇਜ ਦਿਓ। | Send an SMS. |  |
| `reply.card` | ਮੈਂ ਆਪਣਾ ਕਾਰਡ ਨੰਬਰ ਹੁਣੇ ਦੱਸ ਦਿਆਂ? | Shall I tell you my card number right now? |  |
| `reply.q1` | ਪਹਿਲਾ ਆਪਸ਼ਨ, ਲਿੰਕ ਭੇਜ ਦਿਓ। | First option, send the link. |  |
| `reply.q2` | ਦੂਜਾ ਆਪਸ਼ਨ, ਲਿੰਕ ਭੇਜ ਦਿਓ। | Second option, send the link. |  |
| `reply.details` | ਬੱਸ ਡਿਟੇਲਾਂ WhatsApp ਤੇ ਭੇਜ ਦਿਓ। | Just send the details on WhatsApp. |  |
| `reply.discount` | ਫਿਰ ਵੀ ਜ਼ਿਆਦਾ ਹੈ। ਕੋਈ ਡਿਸਕਾਊਂਟ ਮਿਲ ਸਕਦਾ ਹੈ? | Still too much. Can I get some discount? |  |
| `reply.yesAdvisor` | ਹਾਂ ਜੀ, ਕਰਵਾ ਦਿਓ। | Yes ji, please arrange it. |  |
| `reply.noThanks` | ਨਹੀਂ ਜੀ, ਥੈਂਕ ਯੂ। | No ji, thank you. |  |
| `reply.yesNewVehicle` | ਹਾਂ ਜੀ, ਕਾਲ ਕਰਵਾ ਦਿਓ। | Yes ji, please have them call. |  |
| `reply.right` | ਹਾਂ ਜੀ, ਠੀਕ ਹੈ। | Yes ji, that is right. |  |
| `reply.notRight` | ਨਹੀਂ, ਕਿਸੇ ਹੋਰ ਟਾਈਮ ਤੇ। | No, some other time. |  |
| `reply.skip` | ਉਹ ਰਹਿਣ ਦਿਓ, ਨਹੀਂ ਦੱਸਣਾ। | Leave that, I do not want to say. |  |
| `reply.ok` | ਠੀਕ ਹੈ, ਥੈਂਕ ਯੂ। | Okay, thank you. |  |
| `reply.eve` | ਸ਼ਾਮ 6 ਵਜੇ ਤੋਂ ਬਾਅਦ ਕਾਲ ਕਰਿਓ। | Call after 6 in the evening. |  |
| `reply.mor` | ਕੱਲ੍ਹ ਸਵੇਰੇ ਕਾਲ ਕਰ ਲਿਓ। | Call tomorrow morning. |  |
| `reply.slot` | {{slot}} ਠੀਕ ਰਹੇਗਾ। | {{slot}} will be fine. |  |
| `reply.otherTime` | ਕਿਸੇ ਹੋਰ ਟਾਈਮ ਤੇ ਕਰਿਓ, ਪਲੀਜ਼। | Please do it some other time. |  |
| `reply.ins` | {{insurer}} ਤੋਂ ਕਰਵਾਇਆ। | Got it done from {{insurer}}. |  |
| `reply.insOther` | ਕਿਸੇ ਹੋਰ ਕੰਪਨੀ ਤੋਂ। | From some other company. |  |
| `reply.expsame` | ਅਗਲੇ ਸਾਲ {{date}} ਦੇ ਆਸ-ਪਾਸ ਖ਼ਤਮ ਹੋਵੇਗੀ। | It will end around {{date}} next year. |  |
| `reply.expskip` | ਪੱਕਾ ਪਤਾ ਨਹੀਂ। | I do not know for sure. |  |
| `reply.lang` | {{language}} ਵਿੱਚ ਗੱਲ ਕਰ ਸਕਦੇ ਹਾਂ? | Can we talk in {{language}}? |  |

## WhatsApp and SMS messages

| Key | Wording | Back-translation | Correction |
|---|---|---|---|
| `message.payment` | ਸਤ ਸ੍ਰੀ ਅਕਾਲ {{customer_name}}, ਇਹ ਸੁਨੇਹਾ {{broker_name}} ਵੱਲੋਂ ਹੈ। ਤੁਹਾਡੀ {{vehicle}} ਗੱਡੀ (ਨੰਬਰ ਦੇ ਆਖ਼ਰੀ ਅੰਕ {{registration_last4}}) ਦਾ ਇੰਸ਼ੋਰੈਂਸ ਰੀਨਿਊ ਕਰਨ ਲਈ: {{insurer}}, ਪ੍ਰੀਮੀਅਮ ₹{{premium}}। ਅਸੀਂ ਕਾਲ ਜਾਂ ਚੈਟ ਤੇ ਕਦੇ ਵੀ ਕਾਰਡ ਦੀ ਜਾਣਕਾਰੀ, OTP ਜਾਂ ਪਾਸਵਰਡ ਨਹੀਂ ਮੰਗਦੇ। ਤੁਹਾਡਾ ਸੁਰੱਖਿਅਤ ਲਿੰਕ: {{payment_link}} | Sat Sri Akal {{customer_name}}, this message is from {{broker_name}}. To renew the insurance of your {{vehicle}} vehicle (last digits of the number {{registration_last4}}): {{insurer}}, premium ₹{{premium}}. We never ask for card information, OTP or password on a call or chat. Your secure link: {{payment_link}} |  |
| `message.missed` | ਸਤ ਸ੍ਰੀ ਅਕਾਲ {{customer_name}}, ਇਹ ਸੁਨੇਹਾ {{broker_name}} ਵੱਲੋਂ ਹੈ। ਤੁਹਾਡੀ ਗੱਡੀ ਦਾ ਇੰਸ਼ੋਰੈਂਸ {{expiry_date}} ਨੂੰ ਖ਼ਤਮ ਹੋ ਰਿਹਾ ਹੈ, ਇਸਦੀ ਰੀਨਿਊਅਲ ਬਾਰੇ ਅਸੀਂ ਤੁਹਾਨੂੰ ਕਾਲ ਕੀਤੀ ਸੀ। ਤੁਸੀਂ ਇਸੇ ਨੰਬਰ ਤੇ ਸਾਨੂੰ ਕਾਲ ਕਰੋ, ਜਾਂ ਆਪਣੀ ਸਹੂਲਤ ਦਾ ਸਮਾਂ ਲਿਖ ਕੇ ਜਵਾਬ ਦਿਓ। | Sat Sri Akal {{customer_name}}, this message is from {{broker_name}}. Your vehicle insurance ends on {{expiry_date}}; we called you about its renewal. Call us on this same number, or reply with a time that suits you. |  |
| `message.callback` | ਸਤ ਸ੍ਰੀ ਅਕਾਲ {{customer_name}}, ਗੱਲਬਾਤ ਮੁਤਾਬਕ, ਅਸੀਂ ਤੁਹਾਡੀ ਗੱਡੀ ਦੇ ਇੰਸ਼ੋਰੈਂਸ ਰੀਨਿਊਅਲ ਬਾਰੇ ਤੁਹਾਨੂੰ {{callback_time}} ਕਾਲ ਕਰਾਂਗੇ। ਜੇ ਇਹ ਸਮਾਂ ਠੀਕ ਨਹੀਂ, ਤਾਂ ਨਵਾਂ ਸਮਾਂ ਲਿਖ ਕੇ ਜਵਾਬ ਦਿਓ। - {{broker_name}} | Sat Sri Akal {{customer_name}}, as per our conversation, we will call you {{callback_time}} about your vehicle insurance renewal. If this time is not right, reply with a new time. - {{broker_name}} |  |
| `message.renewed` | ਸਤ ਸ੍ਰੀ ਅਕਾਲ {{customer_name}}, ਧੰਨਵਾਦ। ਤੁਹਾਡੀ {{vehicle}} ਗੱਡੀ (ਨੰਬਰ ਦੇ ਆਖ਼ਰੀ ਅੰਕ {{registration_last4}}) ਦੀ ਰੀਨਿਊਅਲ ਸਾਨੂੰ ਮਿਲ ਗਈ ਹੈ। ਤੁਹਾਡੀ ਪਾਲਿਸੀ ਦਾ ਦਸਤਾਵੇਜ਼ ਜਲਦੀ ਭੇਜਿਆ ਜਾਵੇਗਾ। ਮਦਦ ਲਈ ਇਸ ਸੁਨੇਹੇ ਦਾ ਜਵਾਬ ਦਿਓ। - {{broker_name}} | Sat Sri Akal {{customer_name}}, thank you. We have received the renewal of your {{vehicle}} vehicle (last digits of the number {{registration_last4}}). Your policy document will be sent soon. For help, reply to this message. - {{broker_name}} |  |
| `message.quotes` | ਸਤ ਸ੍ਰੀ ਅਕਾਲ {{customer_name}}, ਗੱਲਬਾਤ ਮੁਤਾਬਕ, ਤੁਹਾਡੀ {{vehicle}} ਗੱਡੀ (ਨੰਬਰ ਦੇ ਆਖ਼ਰੀ ਅੰਕ {{registration_last4}}) ਦੀ ਰੀਨਿਊਅਲ ਦੇ ਆਪਸ਼ਨ: ਮੌਜੂਦਾ {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}। ਆਪਸ਼ਨ ਨੰਬਰ ਲਿਖ ਕੇ ਜਵਾਬ ਦਿਓ, ਜਾਂ ਤੈਅ ਸਮੇਂ ਤੇ ਅਸੀਂ ਤੁਹਾਨੂੰ ਕਾਲ ਕਰਾਂਗੇ। - {{broker_name}} | Sat Sri Akal {{customer_name}}, as per our conversation, the renewal options for your {{vehicle}} vehicle (last digits of the number {{registration_last4}}): current {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. Reply with the option number, or we will call you at the agreed time. - {{broker_name}} |  |

## Words, names, amounts and times (as the pack produces them)

| Key | Wording | Back-translation | Correction |
|---|---|---|---|
| `words.greeting` | ਸਤ ਸ੍ਰੀ ਅਕਾਲ | hello (the same at every hour) |  |
| `words.due.today` | ਅੱਜ ਖ਼ਤਮ ਹੋ ਰਿਹਾ ਹੈ | ends today |  |
| `words.due.tomorrow` | ਕੱਲ੍ਹ ਖ਼ਤਮ ਹੋ ਰਿਹਾ ਹੈ | ends tomorrow |  |
| `words.due.days` | {{n}} ਦਿਨਾਂ ਵਿੱਚ ਖ਼ਤਮ ਹੋ ਰਿਹਾ ਹੈ | ends in {{n}} days |  |
| `words.ordinals` | ਪਹਿਲਾ, ਦੂਜਾ | first, second |  |
| `words.months` | ਜਨਵਰੀ, ਫ਼ਰਵਰੀ, ਮਾਰਚ, ਅਪ੍ਰੈਲ, ਮਈ, ਜੂਨ, ਜੁਲਾਈ, ਅਗਸਤ, ਸਤੰਬਰ, ਅਕਤੂਬਰ, ਨਵੰਬਰ, ਦਸੰਬਰ | January to December |  |
| `words.vehicles` | Sedan: ਸੇਡਾਨ; Hatchback: ਹੈਚਬੈਕ; Motorcycle: ਮੋਟਰਸਾਈਕਲ; Scooter: ਸਕੂਟਰ; Compact SUV: ਕੰਪੈਕਟ SUV; MPV: MPV | the vehicle types, as said |  |
| `words.languageNames` | en: ਅੰਗਰੇਜ਼ੀ; ta: ਤਮਿਲ; hi: ਹਿੰਦੀ; mr: ਮਰਾਠੀ; gu: ਗੁਜਰਾਤੀ; pa: ਪੰਜਾਬੀ; as: ਅਸਾਮੀ; bn: ਬੰਗਾਲੀ; kn: ਕੰਨੜ; ml: ਮਲਿਆਲਮ; or: ਉੜੀਆ; te: ਤੇਲਗੂ | names of the languages |  |
| `customer (man)` | Suresh Raja ਜੀ | how Ria names a man (name not yet in this script) |  |
| `customer (woman)` | Priya Devi ਜੀ | how Ria names a woman (name not yet in this script) |  |
| `customer (no gender)` | Suresh Raja ਜੀ | how Ria names a customer with no gender on file |  |
| `money` | 16,600 ਰੁਪਏ | 16,600 rupees |  |
| `date` | 25 ਨਵੰਬਰ | 25 November |  |
| `slot (spoken) today 4:00 PM` | ਅੱਜ ਸ਼ਾਮ 4 ਵਜੇ | today 4:00 PM |  |
| `slot (written) today 4:00 PM` | ਅੱਜ ਸ਼ਾਮ 4:00 ਵਜੇ | today 4:00 PM |  |
| `slot (spoken) tomorrow 11:00 AM` | ਕੱਲ੍ਹ ਸਵੇਰੇ 11 ਵਜੇ | tomorrow 11:00 AM |  |
| `slot (written) tomorrow 11:00 AM` | ਕੱਲ੍ਹ ਸਵੇਰੇ 11:00 ਵਜੇ | tomorrow 11:00 AM |  |
| `slot (spoken) tomorrow 4:30 PM` | ਕੱਲ੍ਹ ਸ਼ਾਮ ਸਾਢੇ 4 ਵਜੇ | tomorrow 4:30 PM |  |
| `slot (written) tomorrow 4:30 PM` | ਕੱਲ੍ਹ ਸ਼ਾਮ 4:30 ਵਜੇ | tomorrow 4:30 PM |  |
| `slot (spoken) today 1:30 PM` | ਅੱਜ ਦੁਪਹਿਰ ਡੇਢ ਵਜੇ | today 1:30 PM |  |
| `slot (written) today 1:30 PM` | ਅੱਜ ਦੁਪਹਿਰ 1:30 ਵਜੇ | today 1:30 PM |  |
| `slot (spoken) day after tomorrow 11:15 AM` | ਪਰਸੋਂ ਸਵੇਰੇ ਸਵਾ 11 ਵਜੇ | day after tomorrow 11:15 AM |  |
| `slot (written) day after tomorrow 11:15 AM` | ਮੰਗਲਵਾਰ, 24 ਨਵੰਬਰ ਨੂੰ ਸਵੇਰੇ 11:15 ਵਜੇ | day after tomorrow 11:15 AM |  |
| `slot (spoken) in four days, 3:45 PM` | 26 ਨਵੰਬਰ ਨੂੰ ਦੁਪਹਿਰ ਪੌਣੇ 4 ਵਜੇ | in four days, 3:45 PM |  |
| `slot (written) in four days, 3:45 PM` | ਵੀਰਵਾਰ, 26 ਨਵੰਬਰ ਨੂੰ ਦੁਪਹਿਰ 3:45 ਵਜੇ | in four days, 3:45 PM |  |
| `slot (spoken) tomorrow 7:10 PM` | ਕੱਲ੍ਹ ਰਾਤ 7 ਵੱਜ ਕੇ 10 ਮਿੰਟ ਤੇ | tomorrow 7:10 PM |  |
| `slot (written) tomorrow 7:10 PM` | ਕੱਲ੍ਹ ਰਾਤ 7:10 ਵਜੇ | tomorrow 7:10 PM |  |

## Choices I am least sure of

- ਸਤ ਸ੍ਰੀ ਅਕਾਲ is the greeting and the goodbye for every customer. Should some brokers use ਨਮਸਤੇ instead? (The greeting is one word list entry, so it is easy to change.)
- `offer2Ask` asks "Shall we renew it?" (ਕੀ ਇਸਨੂੰ ਰੀਨਿਊ ਕਰ ਦੇਈਏ?) to avoid a verb form that changes with the customer's gender.
- ਇੰਸ਼ੋਰੈਂਸ is treated as masculine (ਖ਼ਤਮ ਹੋ ਰਿਹਾ ਹੈ) and ਰੀਨਿਊਅਲ as feminine (ਦੀ ਰੀਨਿਊਅਲ). Please correct the gender if usage differs. ਬੀਮਾ is the alternative.
- "ਤੇ" for "on" is written without the apostrophe ('ਤੇ).
- ਫ਼ੀਸਦੀ for percent; ਪਰਸੈਂਟ is what many people say.
- ਸਲਾਹਕਾਰ for advisor, ਵਿਅਕਤੀ for "a person" (ਬੰਦਾ is more everyday but sounds male).
- Customer replies avoid the speaker's gender: "ਹਾਂ ਜੀ, ਮੈਂ ਹੀ ਹਾਂ".
- Clock times are said the spoken way: ਸਵਾ 4, ਸਾਢੇ 4, ਪੌਣੇ 5, ਡੇਢ, ਢਾਈ; other minutes as "7 ਵੱਜ ਕੇ 10 ਮਿੰਟ ਤੇ".
- The payment message puts the link last ("...Your secure link: {{payment_link}}"), so no full stop or danda sits against the address.
- "Registration ending 2291" is said as "the last four digits of the vehicle number are 2291", and in messages "(last digits of the number 2291)".
- Ria reads a quote's highlight only when the quote has one in this language (`hlByLang.pa`); otherwise she reads the insurer and premium only (`quotePlain`). The sample policies have no highlight in this language.
- Ria is written as a woman throughout (verb forms). If a broker sets a male voice, the lines need a male version.

## Loanwords

- Kept in Latin letters: AI, WhatsApp, OTP, SMS, SUV, MPV, the ₹ sign, and every name that comes through a placeholder (broker, insurer, Ria, customer names not yet in Gurmukhi).
- Written in Gurmukhi script the way people say them: ਕਾਲ, ਰਿਕਾਰਡ, ਇੰਸ਼ੋਰੈਂਸ, ਰੀਨਿਊ, ਰੀਨਿਊਅਲ, ਪ੍ਰੀਮੀਅਮ, ਪਾਲਿਸੀ, ਪੇਮੈਂਟ, ਲਿੰਕ, ਕਾਰਡ, ਪਾਸਵਰਡ, ਆਪਸ਼ਨ, ਡਿਸਕਾਊਂਟ, ਟੀਮ, ਲਾਈਨ, ਅੱਪਡੇਟ, ਨੋਟ, ਨੋ-ਕਲੇਮ ਬੋਨਸ, ਅਸਿਸਟੈਂਟ, ਚੈਟ, ਸੇਡਾਨ, ਹੈਚਬੈਕ, ਸਕੂਟਰ; in replies also ਸੌਰੀ, ਰੌਂਗ ਨੰਬਰ, ਬਿਜ਼ੀ, ਪਲੀਜ਼, ਇੰਟਰੈਸਟ, ਥੈਂਕ ਯੂ, ਡਿਟੇਲਾਂ, ਟਾਈਮ.
