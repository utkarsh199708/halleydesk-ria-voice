# Malayalam (മലയാളം) pack: review sheet

File: `src/core/langs/ml.ts`. Status: draft, not yet reviewed by a native speaker. Every line, reply and message is listed in `meta.unreviewed`.

How to use this sheet: read the Malayalam column aloud as a call-centre agent would say it on the phone. If it is wrong, stiff or unclear, write your wording in the last column. The back-translation is the translator's own reading of the Malayalam, made without looking at the English, so that the meaning can be checked against the English original. Words in `{{double braces}}` are filled in by the product and must stay exactly as they are.

Things that must not change in meaning: Ria says she is an AI assistant (open1, robot, voicemail); the call may be recorded (open2); she never asks for card details, OTPs or passwords (renew2, cardStop, quoteChosen, message.payment); she cannot offer a discount (discount); she connects a person when asked (robot, human1, unclear2).

## Ria's lines

| Key | Malayalam (draft) | Back-translation | English original | Reviewer correction |
|---|---|---|---|---|
| `open1` | {{greeting}}, ഞാൻ {{agent}} ആണ്. {{broker}} സ്ഥാപനത്തിനു വേണ്ടി വിളിക്കുന്ന AI അസിസ്റ്റന്റ് ആണ്. | Namaskaram, I am {{agent}}. I am an AI assistant calling on behalf of the firm {{broker}}. | {{greeting}}, this is {{agent}}. I'm an AI assistant calling on behalf of {{broker}}. |  |
| `open2` | ഈ കോൾ റെക്കോർഡ് ചെയ്തേക്കാം. {{customer}} ആണോ സംസാരിക്കുന്നത്? | (We) may record this call. Is it {{customer}} who is speaking? | This call may be recorded. Am I speaking with {{customer}}? |  |
| `robot` | അതെ, ഞാൻ {{agent}}, {{broker}} സ്ഥാപനത്തിന്റെ AI അസിസ്റ്റന്റ് ആണ്. വേണമെങ്കിൽ ഒരാളുമായി കണക്ട് ചെയ്യാം. {{customer}} ആണോ സംസാരിക്കുന്നത്? | Yes, I am {{agent}}, the AI assistant of the firm {{broker}}. If you want, I can connect you with someone. Is it {{customer}} who is speaking? | Yes, I'm {{agent}}, an AI assistant from {{broker}}. I can connect you to a person if you like. Am I speaking with {{customer}}? |  |
| `confirmed` | നന്ദി. നിങ്ങളുടെ വാഹന ഇൻഷുറൻസ് പുതുക്കുന്ന കാര്യത്തിനാണ് വിളിച്ചത്. ഒരു മിനിറ്റ് സമയമുണ്ടോ? | Thank you. I called about renewing your vehicle insurance. Do you have a minute? | Thank you. I'm calling about your vehicle insurance renewal. Do you have a minute? |  |
| `confirmedCallback` | നന്ദി. പറഞ്ഞതുപോലെ, നിങ്ങളുടെ വാഹന ഇൻഷുറൻസ് പുതുക്കുന്ന കാര്യത്തിന് വീണ്ടും വിളിക്കുകയാണ്. ഒരു മിനിറ്റ് സമയമുണ്ടോ? | Thank you. As I said, I am calling again about renewing your vehicle insurance. Do you have a minute? | Thank you. I'm calling back as promised, about your vehicle insurance renewal. Do you have a minute? |  |
| `offer1` | നിങ്ങളുടെ {{vehicle}} വാഹനത്തിന്റെ {{insurer}} ഇൻഷുറൻസ് {{due}}. രജിസ്ട്രേഷൻ നമ്പറിന്റെ അവസാന നാല് അക്കം {{reg_last4}}. | Your {{vehicle}} vehicle's {{insurer}} insurance {{due}}. The last four digits of the registration number are {{reg_last4}}. | Your {{vehicle}} insurance with {{insurer}} {{due}}. That's the registration ending {{reg_last4}}. |  |
| `offer2Premium` | പുതുക്കാനുള്ള പ്രീമിയം {{premium}} ആണ്. | The premium to renew is {{premium}}. | The renewal premium is {{premium}}. |  |
| `offer2Ncb` | നിങ്ങളുടെ {{ncb}} ശതമാനം നോ-ക്ലെയിം ബോണസ് ഈ പ്രീമിയത്തിൽ തുടരും. | Your {{ncb}} percent no-claim bonus continues in this premium. | Your no-claim bonus of {{ncb}} percent is retained in this premium. |  |
| `offer2Ask` | പുതുക്കാൻ താൽപ്പര്യമുണ്ടോ? | Would you like to renew? | Would you like to renew? |  |
| `renew1` | നല്ലത്. ഈ നമ്പറിലേക്ക് WhatsApp-ൽ സുരക്ഷിതമായ പേയ്മെന്റ് ലിങ്ക് അയയ്ക്കാം. | Good. I will send a secure payment link to this number on WhatsApp. | Great. I'll send a secure payment link to this number on WhatsApp. |  |
| `renew2` | ദയവായി കാർഡ് വിവരങ്ങൾ, OTP, പാസ്‌വേഡ് ഒന്നും ഈ കോളിൽ പറയരുത്. WhatsApp മതിയോ, അതോ SMS വേണോ? | Please do not say any of card details, OTP, password on this call. Is WhatsApp enough, or do you want SMS? | Please don't share card details, OTP or passwords on this call. Is WhatsApp fine, or would you prefer SMS? |  |
| `cardStop` | ദയവായി അത് ഈ കോളിൽ പറയരുത്. അത് സുരക്ഷിതമല്ല. പകരം സുരക്ഷിതമായ പേയ്മെന്റ് ലിങ്ക് അയയ്ക്കാം. WhatsApp മതിയോ, അതോ SMS വേണോ? | Please do not say that on this call. It is not safe. Instead I will send a secure payment link. Is WhatsApp enough, or do you want SMS? | Please don't share that on this call. It's not safe. I'll send a safe payment link instead. Is WhatsApp fine, or would you prefer SMS? |  |
| `linkDone` | അയച്ചിട്ടുണ്ട്. ഒരു മിനിറ്റിനുള്ളിൽ ലിങ്ക് കിട്ടും. നന്ദി, നല്ലൊരു ദിവസം ആശംസിക്കുന്നു. | I have sent it. You will get the link within a minute. Thank you, I wish you a good day. | Done. You'll get the link in a minute. Thank you, and have a good day. |  |
| `price1` | മനസ്സിലായി. നിങ്ങൾക്കായി വേറെ ഓപ്ഷനുകളും ഉണ്ട്. | Understood. There are other options for you too. | I understand. I do have other options for you. |  |
| `quote` | {{ordinal}} ഓപ്ഷൻ: {{insurer}}, {{premium}}. {{highlight}}. | {{ordinal}} option: {{insurer}}, {{premium}}. {{highlight}}. | Option {{ordinal}} is {{insurer}} at {{premium}}, {{highlight}}. |  |
| `quoteNote` | {{ordinal}} ഓപ്ഷൻ: {{insurer}}, {{premium}}. {{highlight}}. | {{ordinal}} option: {{insurer}}, {{premium}}. {{highlight}}. | Option {{ordinal}} is {{insurer}} at {{premium}}. {{highlight}}. |  |
| `quotePlain` | {{ordinal}} ഓപ്ഷൻ: {{insurer}}, {{premium}}. | {{ordinal}} option: {{insurer}}, {{premium}}. | Option {{ordinal}} is {{insurer}} at {{premium}}. |  |
| `priceAsk` | ഇവയിൽ ഏതെങ്കിലും ഒന്ന് വേണോ? അല്ലെങ്കിൽ വിവരങ്ങൾ WhatsApp-ൽ അയയ്ക്കട്ടെ? | Do you want any one of these? Or shall I send the details on WhatsApp? | Would you like one of these? Or I can send the details on WhatsApp. |  |
| `quoteChosen` | ശരി. {{insurer}}, {{premium}} ഓപ്ഷനുള്ള പേയ്മെന്റ് ലിങ്ക് WhatsApp-ൽ അയയ്ക്കാം. ദയവായി കാർഡ് വിവരങ്ങൾ, OTP ഒന്നും ഈ കോളിൽ പറയരുത്. | Okay. I will send the payment link for the {{insurer}}, {{premium}} option on WhatsApp. Please do not say any card details or OTP on this call. | Sure. I'll send you the payment link for {{insurer}} at {{premium}} on WhatsApp. Please don't share card details or OTP on this call. |  |
| `discount` | ഈ കോളിൽ എനിക്ക് ഡിസ്കൗണ്ട് തരാൻ കഴിയില്ല. ഉറപ്പിക്കാൻ കഴിയാത്ത ഒരു കാര്യം വാഗ്ദാനം ചെയ്യാൻ ഞാൻ ആഗ്രഹിക്കുന്നില്ല. ഞങ്ങളുടെ അഡ്വൈസറോട് നിങ്ങളെ വിളിക്കാൻ പറയാം. പറയട്ടെ? | I cannot give a discount on this call. I do not wish to promise something that cannot be confirmed. I can tell our advisor to call you. Shall I tell them? | I can't offer a discount on this call, and I don't want to promise something I can't confirm. I can ask our advisor to call you. Would you like that? |  |
| `askTime` | ഏത് സമയമാണ് നിങ്ങൾക്ക് സൗകര്യം? | Which time is convenient for you? | What time suits you? |  |
| `advisorBooked` | ശരി, {{slot}} ഞങ്ങളുടെ അഡ്വൈസർ നിങ്ങളെ വിളിക്കും. നന്ദി, നല്ലൊരു ദിവസം ആശംസിക്കുന്നു. | Okay, our advisor will call you {{slot}}. Thank you, I wish you a good day. | So our advisor will call you {{slot}}. Thank you, and have a good day. |  |
| `sendDetails` | ശരി. പുതുക്കലിന്റെ വിവരങ്ങളും ഓപ്ഷനുകളും WhatsApp-ൽ അയയ്ക്കാം. എപ്പോഴാണ് തിരികെ വിളിക്കേണ്ടത്? | Okay. I will send the renewal details and options on WhatsApp. When should I call back? | Sure. I'll send the renewal details and the quotes on WhatsApp. When shall I call you back? |  |
| `later1` | കുഴപ്പമില്ല. ഏത് സമയമാണ് നിങ്ങൾക്ക് സൗകര്യം? | No problem. Which time is convenient for you? | No problem. What time suits you? |  |
| `laterConfirm` | അപ്പോൾ, {{slot}} ഞാൻ വിളിക്കാം. ശരിയല്ലേ? | Then, I will call {{slot}}. Is that right? | So I'll call you {{slot}}. Is that right? |  |
| `laterClose` | നന്ദി. അപ്പോൾ സംസാരിക്കാം. | Thank you. Let us talk then. | Thank you. Talk to you then. |  |
| `else1` | അറിയിച്ചതിന് നന്ദി. ഞങ്ങളുടെ റെക്കോർഡ് അപ്ഡേറ്റ് ചെയ്യാം. ഏത് ഇൻഷുറൻസ് കമ്പനിയിലാണ് പുതുക്കിയത് എന്ന് പറയാമോ? വേണമെങ്കിൽ ഇത് ഒഴിവാക്കാം. | Thank you for letting us know. I will update our record. Can you say which insurance company you renewed with? You can skip this if you want. | Good to know, thank you. I'll update our records. Could I ask which insurer you renewed with? You can skip that if you like. |  |
| `else2` | നന്ദി. പുതിയ പോളിസി എപ്പോൾ അവസാനിക്കും എന്ന് അറിയാമോ? ഇതും വേണമെങ്കിൽ ഒഴിവാക്കാം. | Thank you. Do you know when the new policy ends? You can skip this too if you want. | Thank you. And do you know when the new policy ends? Again, you can skip this. |  |
| `elseClose` | നന്ദി. സൂക്ഷിച്ച് വാഹനം ഓടിക്കൂ. | Thank you. Drive (your vehicle) carefully. | Thank you. Drive safe. |  |
| `sold1` | അറിയിച്ചതിന് നന്ദി. ഞങ്ങളുടെ റെക്കോർഡ് അപ്ഡേറ്റ് ചെയ്യാം. നിങ്ങൾ വേറെ വാഹനം വാങ്ങിയിട്ടുണ്ടെങ്കിൽ, അതിന്റെ ഇൻഷുറൻസിനെക്കുറിച്ച് {{broker}} ടീമിൽ നിന്ന് നിങ്ങളെ വിളിക്കണോ? | Thank you for letting us know. I will update our record. If you have bought another vehicle, shall the {{broker}} team call you about its insurance? | Thanks for letting me know. I'll update our records. If you've bought another vehicle, would you like {{broker}} to call you about its insurance? |  |
| `soldYes` | നന്ദി. ഞങ്ങളുടെ ടീം ഒരു പ്രവൃത്തി ദിവസത്തിനുള്ളിൽ നിങ്ങളെ വിളിക്കും. നമസ്കാരം. | Thank you. Our team will call you within one working day. Namaskaram. | Thank you. Our team will call you within a working day. Goodbye. |  |
| `soldNo` | കുഴപ്പമില്ല. നന്ദി, സൂക്ഷിച്ച് വാഹനം ഓടിക്കൂ. | No problem. Thank you, drive carefully. | No problem. Thank you, and drive safe. |  |
| `human1` | ശരി. ഇപ്പോൾ തന്നെ {{broker}} ടീമിലേക്ക് കണക്ട് ചെയ്യാം. ദയവായി ലൈനിൽ തുടരൂ. | Okay. I will connect you to the {{broker}} team right now. Please stay on the line. | Sure. I'll connect you to the {{broker}} team now. Please hold. |  |
| `notInt` | മനസ്സിലായി. സമയം തന്നതിന് നന്ദി. നമസ്കാരം. | Understood. Thank you for giving your time. Namaskaram. | Understood. Thank you for your time. Goodbye. |  |
| `dnc` | തീർച്ചയായും. നിങ്ങളുടെ ആവശ്യം നോട്ട് ചെയ്തിട്ടുണ്ട്. ബുദ്ധിമുട്ടിച്ചതിൽ ക്ഷമിക്കണം. നമസ്കാരം. | Certainly. I have noted your request. Sorry for troubling you. Namaskaram. | Of course. I've noted your request. Sorry for the trouble. Goodbye. |  |
| `wrong1` | നന്ദി. അവരെ എപ്പോൾ വിളിച്ചാൽ കിട്ടും എന്ന് പറയാമോ? ഞാൻ ഒരു വിവരവും പറയില്ല. | Thank you. Can you tell me when they can be reached if I call? I will not tell any details. | Thank you. Could you tell me a good time to reach them? I won't share any details. |  |
| `unavailClose` | നന്ദി. {{slot}} വീണ്ടും ശ്രമിക്കാം. നമസ്കാരം. | Thank you. We will try again {{slot}}. Namaskaram. | Thank you. We'll try {{slot}}. Goodbye. |  |
| `wrongNum` | ബുദ്ധിമുട്ടിച്ചതിൽ ക്ഷമിക്കണം. നന്ദി. | Sorry for troubling you. Thank you. | Sorry for the disturbance. Thank you. |  |
| `voicemail` | നമസ്കാരം, ഞാൻ {{agent}}, {{broker}} സ്ഥാപനത്തിന്റെ AI അസിസ്റ്റന്റ് ആണ്. ഒരു വാഹന ഇൻഷുറൻസ് പുതുക്കുന്ന കാര്യത്തിനാണ് വിളിച്ചത്. ദയവായി ഇതേ നമ്പറിൽ ഞങ്ങളെ തിരികെ വിളിക്കൂ. നന്ദി. | Namaskaram, I am {{agent}}, the AI assistant of the firm {{broker}}. I called about a vehicle insurance renewal. Please call us back on this same number. Thank you. | Hello, this is {{agent}}, an AI assistant from {{broker}}, calling about a vehicle insurance renewal. Please call us back on this number. Thank you. |  |
| `unclear1` | ക്ഷമിക്കണം, ഒന്നുകൂടി പറയാമോ? | Sorry, can you say it once more? | Sorry, could you say that again? |  |
| `unclear2` | ക്ഷമിക്കണം, എനിക്ക് ശരിക്ക് മനസ്സിലാകുന്നില്ല. ഒരാളുമായി കണക്ട് ചെയ്യാം. | Sorry, I am not understanding properly. I will connect you with someone. | Sorry, I'm not catching that. Let me connect you to a person. |  |
| `silence1` | ക്ഷമിക്കണം, നിങ്ങൾ പറയുന്നത് കേൾക്കുന്നില്ല. ലൈനിൽ ഉണ്ടോ? | Sorry, I cannot hear what you are saying. Are you on the line? | Sorry, I can't hear you. Are you still there? |  |
| `silenceEnd` | ഇപ്പോഴും കേൾക്കുന്നില്ല. പിന്നീട് വീണ്ടും വിളിക്കാം. നന്ദി. നമസ്കാരം. | I still cannot hear. I will call again later. Thank you. Namaskaram. | I still can't hear you, so I'll call again later. Thank you. Goodbye. |  |

| `switched` | ശരി, തീർച്ചയായും, മലയാളത്തിൽ സംസാരിക്കാം. | Okay, sure, we can talk in Malayalam. _(Said once after Ria follows the customer into another language; new, not yet reviewed)_ | Sure, let's continue in English. |  |
## Customer replies (played by the simulator, shown in the transcript)

| Key | Malayalam (draft) | Back-translation | English original | Reviewer correction |
|---|---|---|---|---|
| `reply.me` | അതെ, ഞാൻ തന്നെയാണ്. | Yes, it is me. | Yes, speaking. |  |
| `reply.family` | ആള് ഇപ്പോ ഇവിടെ ഇല്ല. ഞാൻ വീട്ടിലുള്ളതാണ്. | The person is not here now. I am from the household. | {{first}} isn't here right now. I'm family. |  |
| `reply.wrongnum` | സോറി, ഇത് റോങ് നമ്പറാണ്. | Sorry, this is a wrong number. | Sorry, you have the wrong number. |  |
| `reply.robot` | ഒരു മിനിറ്റ്, നിങ്ങൾ റോബോട്ടാണോ? | One minute, are you a robot? | Wait, are you a robot? |  |
| `reply.go` | ശരി, പറഞ്ഞോളൂ. | Okay, go ahead and tell. | Yes, go ahead. |  |
| `reply.busy` | ഇപ്പോ കുറച്ച് ബിസിയാണ്. പിന്നെ വിളിക്കൂ. | I am a bit busy now. Call later. | I'm busy right now. Call me later. |  |
| `reply.renew` | ശരി, renew ചെയ്യാം. | Okay, let us renew. | Yes, let's renew it. |  |
| `reply.price` | പ്രീമിയം വളരെ കൂടുതലാണ്. കുറഞ്ഞത് വല്ലതും ഉണ്ടോ? | The premium is very high. Is there anything cheaper? | That's too high. Anything cheaper? |  |
| `reply.later` | പിന്നെ വിളിക്കാമോ? | Can you call later? | Can you call me later? |  |
| `reply.elsewhere` | കഴിഞ്ഞ ആഴ്ച തന്നെ വേറെ സ്ഥലത്ത് renew ചെയ്തു. | I already renewed it somewhere else last week. | I already renewed it last week. |  |
| `reply.sold` | ആ വണ്ടി ഞാൻ വിറ്റു. | I sold that vehicle. | I sold that vehicle. |  |
| `reply.human` | എനിക്ക് ഒരു ആളോട് സംസാരിക്കണം. | I want to talk to a person. | I'd like to speak to a person, please. |  |
| `reply.notint` | വേണ്ട, interest ഇല്ല. | No, not interested. | Not interested, thanks. |  |
| `reply.dnc` | ദയവായി ഇനി വിളിക്കരുത്. | Please do not call again. | Please don't call me again. |  |
| `reply.wa` | WhatsApp-ൽ തന്നെ അയച്ചോളൂ. | Send it on WhatsApp itself. | WhatsApp is fine. |  |
| `reply.sms` | SMS അയച്ചോളൂ. | Send an SMS. | Please send an SMS. |  |
| `reply.card` | എന്റെ കാർഡ് നമ്പർ ഇപ്പോ തന്നെ പറയട്ടെ? | Shall I say my card number right now? | Can I just give you my card number now? |  |
| `reply.q1` | ഒന്നാമത്തെ ഓപ്ഷൻ ഓക്കേ, ലിങ്ക് അയച്ചോളൂ. | First option is okay, send the link. | Option one, please send the link. |  |
| `reply.q2` | രണ്ടാമത്തെ ഓപ്ഷൻ ഓക്കേ, ലിങ്ക് അയച്ചോളൂ. | Second option is okay, send the link. | Option two, please send the link. |  |
| `reply.details` | ഡീറ്റെയിൽസ് WhatsApp-ൽ അയച്ചാൽ മതി. | Sending the details on WhatsApp is enough. | Just send me the details on WhatsApp. |  |
| `reply.discount` | ഇപ്പോഴും കൂടുതലാണ്. എന്തെങ്കിലും discount തരാൻ പറ്റുമോ? | It is still high. Can you give some discount? | Still too high. Can you give a discount? |  |
| `reply.yesAdvisor` | ശരി, അങ്ങനെ ചെയ്യൂ. | Okay, do that. | Yes, please. |  |
| `reply.noThanks` | വേണ്ട, താങ്ക്സ്. | No, thanks. | No, thanks. |  |
| `reply.yesNewVehicle` | ശരി, അങ്ങനെ ചെയ്യൂ. | Okay, do that. | Yes, please. |  |
| `reply.right` | അതെ, ശരിയാണ്. | Yes, that is right. | Yes, that's right. |  |
| `reply.notRight` | അല്ല, വേറെ സമയം പറയാം. | No, I will say another time. | No, another time please. |  |
| `reply.skip` | അത് പറയാൻ താൽപ്പര്യമില്ല. | I am not interested in saying that. | I'd rather not say. |  |
| `reply.ok` | ശരി, താങ്ക്സ്. | Okay, thanks. | Okay, thank you. |  |
| `reply.eve` | വൈകുന്നേരം 6 മണി കഴിഞ്ഞ് വിളിക്കൂ. | Call after 6 in the evening. | Call after 6 pm. |  |
| `reply.mor` | നാളെ രാവിലെ വിളിക്കൂ. | Call tomorrow morning. | Try tomorrow morning. |  |
| `reply.slot` | {{slot}} വിളിച്ചോളൂ. | Call {{slot}}. | {{slot}} works for me. |  |
| `reply.otherTime` | വേറെ ഒരു സമയത്ത് വിളിക്കൂ. | Call at some other time. | Another time, please. |  |
| `reply.ins` | {{insurer}}-ൽ ആണ് എടുത്തത്. | I took it with {{insurer}}. | With {{insurer}}. |  |
| `reply.insOther` | വേറെ കമ്പനിയിൽ ആണ് എടുത്തത്. | I took it with another company. | With another insurer. |  |
| `reply.expsame` | അടുത്ത വർഷം {{date}} വരെ ഉണ്ട്. | It is there until {{date}} next year. | It ends around {{date}} next year. |  |
| `reply.expskip` | കൃത്യമായി അറിയില്ല. | I do not know exactly. | I'm not sure. |  |
| `reply.lang` | ഭാഷ {{language}} ആക്കാമോ? | Can you make the language {{language}}? | Can we speak in {{language}}? |  |

## WhatsApp and SMS messages

| Key | Malayalam (draft) | Back-translation | English original | Reviewer correction |
|---|---|---|---|---|
| `message.payment` | നമസ്കാരം {{customer_name}}, ഇത് {{broker_name}} ആണ്. നിങ്ങളുടെ {{vehicle}} വാഹനത്തിന്റെ (നമ്പർ അവസാനം {{registration_last4}}) ഇൻഷുറൻസ് പുതുക്കാനുള്ള സുരക്ഷിത ലിങ്ക്: {{payment_link}}. {{insurer}}, പ്രീമിയം ₹{{premium}}. കോളിലോ ചാറ്റിലോ ഞങ്ങൾ ഒരിക്കലും കാർഡ് വിവരങ്ങൾ, OTP, പാസ്‌വേഡ് എന്നിവ ചോദിക്കില്ല. | Namaskaram {{customer_name}}, this is {{broker_name}}. Secure link to renew the insurance of your {{vehicle}} vehicle (number ending {{registration_last4}}): {{payment_link}}. {{insurer}}, premium ₹{{premium}}. We will never ask for card details, OTP or password on a call or in chat. | Hello {{customer_name}}, this is {{broker_name}}. Here is your secure link to renew insurance for your {{vehicle}} (ending {{registration_last4}}), {{insurer}}, premium ₹{{premium}}: {{payment_link}}. We never ask for card details, OTP or passwords on calls or chat. |  |
| `message.missed` | നമസ്കാരം {{customer_name}}, ഇത് {{broker_name}} ആണ്. {{expiry_date}}-ന് അവസാനിക്കുന്ന നിങ്ങളുടെ വാഹന ഇൻഷുറൻസ് പുതുക്കുന്ന കാര്യത്തിനായി നിങ്ങളെ വിളിക്കാൻ ശ്രമിച്ചു. ഇതേ നമ്പറിൽ ഞങ്ങളെ തിരികെ വിളിക്കാം, അല്ലെങ്കിൽ സൗകര്യമുള്ള സമയം മറുപടിയായി അയയ്ക്കുക. | Namaskaram {{customer_name}}, this is {{broker_name}}. We tried to call you about renewing your vehicle insurance that ends on {{expiry_date}}. You can call us back on this same number, or send a convenient time as a reply. | Hello {{customer_name}}, this is {{broker_name}}. We tried to reach you about your vehicle insurance renewal due on {{expiry_date}}. You can call us back on this number, or reply with a time that suits you. |  |
| `message.callback` | നമസ്കാരം {{customer_name}}, സംസാരിച്ചതുപോലെ, നിങ്ങളുടെ വാഹന ഇൻഷുറൻസ് പുതുക്കുന്ന കാര്യത്തിനായി {{callback_time}} ഞങ്ങൾ വിളിക്കും. ഈ സമയം സൗകര്യമല്ലെങ്കിൽ, പുതിയ സമയം മറുപടിയായി അയയ്ക്കുക. - {{broker_name}} | Namaskaram {{customer_name}}, as we talked, we will call {{callback_time}} about renewing your vehicle insurance. If this time is not convenient, send a new time as a reply. - {{broker_name}} | Hello {{customer_name}}, as discussed, we will call you on {{callback_time}} about your vehicle insurance renewal. If this time does not suit you, reply with a new time. - {{broker_name}} |  |
| `message.renewed` | നമസ്കാരം {{customer_name}}, നന്ദി. നിങ്ങളുടെ {{vehicle}} വാഹനത്തിന്റെ (നമ്പർ അവസാനം {{registration_last4}}) പുതുക്കൽ ഞങ്ങൾക്ക് ലഭിച്ചു. പോളിസി രേഖ ഉടൻ അയയ്ക്കും. സഹായത്തിന് ഈ മെസേജിന് മറുപടി നൽകുക. - {{broker_name}} | Namaskaram {{customer_name}}, thank you. We have received the renewal of your {{vehicle}} vehicle (number ending {{registration_last4}}). The policy document will be sent soon. For help, reply to this message. - {{broker_name}} | Hello {{customer_name}}, thank you. Your renewal for {{vehicle}} (ending {{registration_last4}}) has been received. Your policy document will be shared shortly. For help, reply to this message. - {{broker_name}} |  |
| `message.quotes` | നമസ്കാരം {{customer_name}}, സംസാരിച്ചതുപോലെ, നിങ്ങളുടെ {{vehicle}} വാഹനത്തിന്റെ (നമ്പർ അവസാനം {{registration_last4}}) പുതുക്കൽ ഓപ്ഷനുകൾ: ഇപ്പോഴത്തേത് {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. ഓപ്ഷൻ നമ്പർ മറുപടിയായി അയയ്ക്കുക, അല്ലെങ്കിൽ പറഞ്ഞതുപോലെ ഞങ്ങൾ വിളിക്കും. - {{broker_name}} | Namaskaram {{customer_name}}, as we talked, renewal options for your {{vehicle}} vehicle (number ending {{registration_last4}}): current one {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. Send the option number as a reply, or as agreed we will call. - {{broker_name}} | Hello {{customer_name}}, as discussed, your renewal options for {{vehicle}} (ending {{registration_last4}}): current {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. Reply with an option number, or we will call you as agreed. - {{broker_name}} |  |

## Small words and how dates, times and money come out

| Item | Malayalam | Reviewer correction |
|---|---|---|
| greeting (all times of day) | നമസ്കാരം |  |
| due.today / tomorrow / days | ഇന്ന് അവസാനിക്കും / നാളെ അവസാനിക്കും / ഇനി {{n}} ദിവസത്തിനുള്ളിൽ അവസാനിക്കും |  |
| ordinals | ഒന്നാമത്തെ, രണ്ടാമത്തെ |  |
| months | ജനുവരി, ഫെബ്രുവരി, മാർച്ച്, ഏപ്രിൽ, മേയ്, ജൂൺ, ജൂലൈ, ഓഗസ്റ്റ്, സെപ്റ്റംബർ, ഒക്ടോബർ, നവംബർ, ഡിസംബർ |  |
| vehicles | Sedan = സെഡാൻ; Hatchback = ഹാച്ച്ബാക്ക്; MPV = MPV; Motorcycle = മോട്ടോർ സൈക്കിൾ; Scooter = സ്കൂട്ടർ; Compact SUV = കോംപാക്ട് SUV |  |
| language names | en = English; hi = ഹിന്ദി; ta = തമിഴ്; te = തെലുങ്ക്; kn = കന്നഡ; ml = മലയാളം |  |
| money (24690) | 24,690 രൂപ |  |
| date (2026-11-28) | നവംബർ 28 |  |
| slot: today 1 PM | ഇന്ന് ഉച്ചയ്ക്ക് 1 മണിക്ക് |  |
| slot: tomorrow 11 AM | നാളെ രാവിലെ 11 മണിക്ക് |  |
| slot: day after tomorrow 5:15 PM | മറ്റന്നാൾ വൈകുന്നേരം 5:15 മണിക്ക് |  |
| slot: in five days 7:30 PM | നവംബർ 27-ന് രാത്രി 7:30 മണിക്ക് |  |

## Choices I am least sure of

1. **"Renew" as പുതുക്കുക.** In Ria's lines and the messages I used the native verb (`പുതുക്കുന്ന കാര്യത്തിനാണ് വിളിച്ചത്`, `പുതുക്കാനുള്ള പ്രീമിയം`), as the Tamil pack uses புதுப்பி, because it is everyday Malayalam. Customers say `renew ചെയ്യാം`. Should Ria say `റിന്യൂ` instead?
2. **open1 / robot / voicemail.** `{{broker}} സ്ഥാപനത്തിനു വേണ്ടി` ("on behalf of the firm {{broker}}"). The extra word സ്ഥാപനം is there because a case ending cannot be attached to an English broker name through the format. Does it sound natural?
3. **open2.** `{{customer}} ആണോ സംസാരിക്കുന്നത്?` ("Is it {{customer}} speaking?") with no സാർ / മാഡം, because the pack does not know the form of address the customer prefers.
4. **"AI അസിസ്റ്റന്റ്"** for AI assistant, so the disclosure is understood at once.
5. **renew2 / quoteChosen.** `കാർഡ് വിവരങ്ങൾ, OTP, പാസ്‌വേഡ് ഒന്നും ... പറയരുത്` ("do not say any of ...") avoids attaching -ഓ to "OTP".
6. **linkDone / advisorBooked.** `നല്ലൊരു ദിവസം ആശംസിക്കുന്നു` for "have a good day". It may sound formal.
7. **reply.lang** is `ഭാഷ {{language}} ആക്കാമോ?` ("can you make the language Tamil?") because `തമിഴിൽ`, `ഇംഗ്ലീഷിൽ` need endings the format cannot attach. reply.ins (`{{insurer}}-ൽ`) attaches -ൽ to the English name with a hyphen, as the Tamil pack does.
8. **Times.** `ഉച്ചയ്ക്ക്` (noon to 4 PM), `വൈകുന്നേരം` (4 to 7 PM), `രാത്രി` after 7 PM; `6:30 മണിക്ക്`. People also say `ആറരയ്ക്ക്`; please check how the speech engine reads "6:30".
9. **Month first in dates** (`നവംബർ 28`, `നവംബർ 25-ന്`), with the hyphen before -ന്.

## Loanwords

- **Kept in Latin letters** (as the Tamil pack does): WhatsApp, SMS, OTP, AI, MPV, SUV, and in customer replies renew, interest, discount. The language name "English" is kept in Latin letters, as in the Tamil pack.
- **Written in Malayalam script** as people say them: ഇൻഷുറൻസ്, പ്രീമിയം, പോളിസി, ലിങ്ക്, പേയ്മെന്റ്, കാർഡ്, പാസ്‌വേഡ്, നമ്പർ, രജിസ്ട്രേഷൻ, ഓപ്ഷൻ, ഡിസ്കൗണ്ട്, അഡ്വൈസർ, ടീം, കണക്ട്, ലൈൻ, കോൾ, റെക്കോർഡ്, അപ്ഡേറ്റ്, നോ-ക്ലെയിം ബോണസ്, മെസേജ്, കമ്പനി, and the vehicle types (സെഡാൻ, ഹാച്ച്ബാക്ക്, സ്കൂട്ടർ, മോട്ടോർ സൈക്കിൾ, കോംപാക്ട്).
- **Native words chosen**: പുതുക്കുക / പുതുക്കൽ (renew, renewal), വാഹനം (vehicle), സുരക്ഷിതം (secure), വിവരങ്ങൾ (details), ശതമാനം (percent), മറുപടി (reply, in messages), രേഖ (document).
