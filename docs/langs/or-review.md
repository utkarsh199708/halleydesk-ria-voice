# Odia (ଓଡ଼ିଆ) pack: review sheet

File: `src/core/langs/or.ts`. Status: draft; every line, reply and message is listed in `meta.unreviewed` until a native speaker and the broker's compliance lead approve it. Speech provider code: `od-IN`.

Ria's lines are spoken on the phone; replies are what a customer says (the simulator plays them); messages are WhatsApp and SMS text. `{{...}}` are filled by the product and must stay exactly as they are. Write your correction in the last column; leave it empty if the wording is right.

Ria must, in every language: say she is an AI assistant in her first line; say the call may be recorded before any personal detail; never ask for card details, OTP or passwords; never offer a discount; connect a person when asked. Please check that each line still does exactly that.

| Key | Wording | Back-translation | Reviewer correction |
|---|---|---|---|
| lines.open1 | {{greeting}}, ମୁଁ {{agent}}, ଜଣେ AI ସହାୟକ। {{broker}} ତରଫରୁ ଫୋନ୍ କରୁଛି। | Namaskar, I am {{agent}}, an AI assistant. I am calling on behalf of {{broker}}. |  |
| lines.open2 | ଏହି କଲ୍ ରେକର୍ଡ ହୋଇପାରେ। ଆପଣ କ’ଣ {{customer}} କହୁଛନ୍ତି, ଆଜ୍ଞା? | This call may be recorded. Is that {{customer}} speaking, sir/madam? |  |
| lines.robot | ହଁ, ମୁଁ {{agent}}, {{broker}} ତରଫରୁ ଜଣେ AI ସହାୟକ। ଆପଣ ଚାହିଁଲେ ମୁଁ ଆପଣଙ୍କୁ ଆମ ଟିମର ଜଣେ ଲୋକଙ୍କ ସହ କନେକ୍ଟ କରିଦେଇପାରିବି। ଆପଣ କ’ଣ {{customer}} କହୁଛନ୍ତି, ଆଜ୍ଞା? | Yes, I am {{agent}}, an AI assistant on behalf of {{broker}}. If you want, I can connect you to a person from our team. Is that {{customer}} speaking, sir/madam? |  |
| lines.confirmed | ଧନ୍ୟବାଦ। ମୁଁ ଆପଣଙ୍କ ଗାଡ଼ିର ଇନସ୍ୟୁରାନ୍ସ ରିନ୍ୟୁ କରିବା ବିଷୟରେ ଫୋନ୍ କରୁଛି। ଆପଣଙ୍କ ପାଖରେ ଏକ ମିନିଟ୍ ସମୟ ଅଛି କି? | Thank you. I am calling about renewing your vehicle's insurance. Do you have a minute? |  |
| lines.confirmedCallback | ଧନ୍ୟବାଦ। କଥା ଦେଇଥିବା ଅନୁସାରେ, ଆପଣଙ୍କ ଗାଡ଼ିର ଇନସ୍ୟୁରାନ୍ସ ରିନ୍ୟୁ କରିବା ବିଷୟରେ ପୁଣି ଫୋନ୍ କରୁଛି। ଆପଣଙ୍କ ପାଖରେ ଏକ ମିନିଟ୍ ସମୟ ଅଛି କି? | Thank you. As I promised, I am calling again about renewing your vehicle's insurance. Do you have a minute? |  |
| lines.offer1 | {{insurer}} ଠାରୁ ନେଇଥିବା ଆପଣଙ୍କ {{vehicle}} ଇନସ୍ୟୁରାନ୍ସର ମିଆଦ {{due}}। ରେଜିଷ୍ଟ୍ରେସନ ନମ୍ବରର ଶେଷ ଚାରି ଅଙ୍କ {{reg_last4}}। | The term of your {{vehicle}} insurance taken from {{insurer}} {{due}}. The last four digits of the registration number are {{reg_last4}}. |  |
| lines.offer2Premium | ରିନ୍ୟୁ କରିବା ପାଇଁ ପ୍ରିମିୟମ ହେଉଛି {{premium}}। | The premium for renewing is {{premium}}. |  |
| lines.offer2Ncb | ଆପଣଙ୍କ {{ncb}} ପ୍ରତିଶତ ନୋ-କ୍ଲେମ ବୋନସ ଏହି ପ୍ରିମିୟମରେ ବଜାୟ ରହୁଛି। | Your {{ncb}} percent no-claim bonus stays in this premium. |  |
| lines.offer2Ask | ଆପଣ ରିନ୍ୟୁ କରିବାକୁ ଚାହୁଁଛନ୍ତି କି? | Do you want to renew? |  |
| lines.renew1 | ବହୁତ ଭଲ। ମୁଁ ଏହି ନମ୍ବରକୁ WhatsApp-ରେ ଗୋଟିଏ ସୁରକ୍ଷିତ ପେମେଣ୍ଟ ଲିଙ୍କ ପଠାଉଛି। | Very good. I am sending a secure payment link to this number on WhatsApp. |  |
| lines.renew2 | ଦୟାକରି ଏହି କଲରେ କାର୍ଡ ବିବରଣୀ, OTP କିମ୍ବା ପାସୱାର୍ଡ କୁହନ୍ତୁ ନାହିଁ। WhatsApp ଠିକ୍ ଅଛି, ନା SMS ଭଲ ହେବ? | Please do not tell card details, OTP or password on this call. Is WhatsApp fine, or would SMS be better? |  |
| lines.cardStop | ଦୟାକରି ସେଇଟା ଏହି କଲରେ କୁହନ୍ତୁ ନାହିଁ, ଏହା ସୁରକ୍ଷିତ ନୁହେଁ। ତା’ ବଦଳରେ ମୁଁ ଗୋଟିଏ ସୁରକ୍ଷିତ ପେମେଣ୍ଟ ଲିଙ୍କ ପଠାଉଛି। WhatsApp ଠିକ୍ ଅଛି, ନା SMS ଭଲ ହେବ? | Please do not tell that on this call, it is not safe. Instead I am sending a secure payment link. Is WhatsApp fine, or would SMS be better? |  |
| lines.linkDone | ପଠାଇଦେଲି। ଏକ ମିନିଟ୍ ଭିତରେ ଲିଙ୍କ ପାଇଯିବେ। ଧନ୍ୟବାଦ, ଆପଣଙ୍କ ଦିନ ଶୁଭ ହେଉ। | I have sent it. You will get the link within a minute. Thank you, may your day be good. |  |
| lines.price1 | ମୁଁ ବୁଝିପାରୁଛି। ଆପଣଙ୍କ ପାଇଁ ଆଉ କିଛି ଅପସନ ବି ଅଛି। | I understand. There are some more options for you too. |  |
| lines.quote | {{ordinal}} ଅପସନ ହେଉଛି {{insurer}}, {{premium}}। {{highlight}}। | Option {{ordinal}} is {{insurer}}, {{premium}}. {{highlight}}. |  |
| lines.quoteNote | {{ordinal}} ଅପସନ ହେଉଛି {{insurer}}, {{premium}}। {{highlight}}। | Option {{ordinal}} is {{insurer}}, {{premium}}. {{highlight}}. |  |
| lines.quotePlain | {{ordinal}} ଅପସନ ହେଉଛି {{insurer}}, {{premium}}। | Option {{ordinal}} is {{insurer}}, {{premium}}. |  |
| lines.priceAsk | ଏଥିରୁ କୌଣସି ଗୋଟିଏ ନେବେ କି? ନହେଲେ ମୁଁ WhatsApp-ରେ ବିବରଣୀ ପଠାଇଦେଇପାରିବି। | Will you take any one of these? Otherwise I can send the details on WhatsApp. |  |
| lines.quoteChosen | ଠିକ୍ ଅଛି। {{insurer}}, {{premium}}, ଏହି ଅପସନର ପେମେଣ୍ଟ ଲିଙ୍କ ମୁଁ WhatsApp-ରେ ପଠାଉଛି। ଦୟାକରି ଏହି କଲରେ କାର୍ଡ ବିବରଣୀ କିମ୍ବା OTP କୁହନ୍ତୁ ନାହିଁ। | All right. I am sending the payment link for this option, {{insurer}}, {{premium}}, on WhatsApp. Please do not tell card details or OTP on this call. |  |
| lines.discount | ଏହି କଲରେ ମୁଁ କୌଣସି ରିହାତି ଦେଇପାରିବି ନାହିଁ, ଆଉ ଯାହା ନିଶ୍ଚିତ କରିପାରିବି ନାହିଁ ସେଭଳି କିଛି କଥା ଦେବାକୁ ଚାହେଁ ନାହିଁ। ମୁଁ ଆମ ଆଡଭାଇଜରଙ୍କୁ ଆପଣଙ୍କୁ ଫୋନ୍ କରିବାକୁ କହିପାରେ। ସେମିତି କରିବି କି? | On this call I cannot give any discount, and I do not want to promise anything that I cannot confirm. I can ask our advisor to call you. Shall I do that? |  |
| lines.askTime | ଆପଣଙ୍କୁ କେତେବେଳେ ସୁବିଧା ହେବ? | When will it suit you? |  |
| lines.advisorBooked | ତେବେ ଆମ ଆଡଭାଇଜର {{slot}} ଆପଣଙ୍କୁ ଫୋନ୍ କରିବେ। ଧନ୍ୟବାଦ, ଆପଣଙ୍କ ଦିନ ଶୁଭ ହେଉ। | Then our advisor will call you {{slot}}. Thank you, have a good day. |  |
| lines.sendDetails | ଠିକ୍ ଅଛି। ରିନ୍ୟୁ ବିବରଣୀ ଆଉ ଅପସନଗୁଡ଼ିକ ମୁଁ WhatsApp-ରେ ପଠାଉଛି। ପୁଣି କେତେବେଳେ ଫୋନ୍ କରିବି? | All right. I am sending the renewal details and the options on WhatsApp. When shall I call again? |  |
| lines.later1 | କିଛି ଅସୁବିଧା ନାହିଁ। ଆପଣଙ୍କୁ କେତେବେଳେ ସୁବିଧା ହେବ? | No problem at all. When will it suit you? |  |
| lines.laterConfirm | ତେବେ ମୁଁ ଆପଣଙ୍କୁ {{slot}} ଫୋନ୍ କରିବି। ଠିକ୍ ତ? | Then I will call you {{slot}}. Right? |  |
| lines.laterClose | ଧନ୍ୟବାଦ। ସେତେବେଳେ କଥା ହେବା। | Thank you. We will talk then. |  |
| lines.else1 | ଜାଣି ଭଲ ଲାଗିଲା, ଧନ୍ୟବାଦ। ମୁଁ ଆମ ରେକର୍ଡ ଅପଡେଟ କରିଦେଉଛି। କେଉଁ ଇନସ୍ୟୁରାନ୍ସ କମ୍ପାନୀରେ ରିନ୍ୟୁ କରିଛନ୍ତି, କହିପାରିବେ କି? କହିବାକୁ ନ ଚାହିଁଲେ ଛାଡ଼ି ଦେଇପାରନ୍ତି। | Glad to know, thank you. I am updating our records. Can you tell me which insurance company you renewed with? If you do not want to say, you can skip it. |  |
| lines.else2 | ଧନ୍ୟବାଦ। ନୂଆ ପଲିସିର ମିଆଦ କେବେ ଶେଷ ହେବ, ଜାଣିଛନ୍ତି କି? ଏହା ମଧ୍ୟ ଛାଡ଼ି ଦେଇପାରନ୍ତି। | Thank you. Do you know when the new policy's term will end? You can skip this too. |  |
| lines.elseClose | ଧନ୍ୟବାଦ। ସାବଧାନରେ ଗାଡ଼ି ଚଲାନ୍ତୁ। | Thank you. Drive carefully. |  |
| lines.sold1 | ଜଣାଇଥିବାରୁ ଧନ୍ୟବାଦ। ମୁଁ ଆମ ରେକର୍ଡ ଅପଡେଟ କରିଦେଉଛି। ଯଦି ଆପଣ ଆଉ ଗୋଟିଏ ଗାଡ଼ି କିଣିଛନ୍ତି, ତା’ର ଇନସ୍ୟୁରାନ୍ସ ବିଷୟରେ {{broker}} ତରଫରୁ ଆପଣଙ୍କୁ ଫୋନ୍ କରାଯାଉ ବୋଲି ଚାହିଁବେ କି? | Thank you for letting me know. I am updating our records. If you have bought another vehicle, would you want a call made to you on behalf of {{broker}} about its insurance? |  |
| lines.soldYes | ଧନ୍ୟବାଦ। ଆମ ଟିମ ଗୋଟିଏ କାମ ଦିନ ଭିତରେ ଆପଣଙ୍କୁ ଫୋନ୍ କରିବ। ନମସ୍କାର। | Thank you. Our team will call you within one working day. Goodbye. |  |
| lines.soldNo | କିଛି ଅସୁବିଧା ନାହିଁ। ଧନ୍ୟବାଦ, ସାବଧାନରେ ଗାଡ଼ି ଚଲାନ୍ତୁ। | No problem at all. Thank you, drive carefully. |  |
| lines.human1 | ନିଶ୍ଚୟ। ମୁଁ ଏବେ ଆପଣଙ୍କୁ {{broker}} ଟିମ ସହ କନେକ୍ଟ କରୁଛି। ଦୟାକରି ଲାଇନରେ ରୁହନ୍ତୁ। | Certainly. I am connecting you to the {{broker}} team now. Please stay on the line. |  |
| lines.notInt | ବୁଝିଲି। ଆପଣଙ୍କ ସମୟ ପାଇଁ ଧନ୍ୟବାଦ। ନମସ୍କାର। | Understood. Thank you for your time. Goodbye. |  |
| lines.dnc | ନିଶ୍ଚୟ। ମୁଁ ଆପଣଙ୍କ ଅନୁରୋଧ ନୋଟ କରିନେଲି। ଅସୁବିଧା ପାଇଁ କ୍ଷମା କରିବେ। ନମସ୍କାର। | Certainly. I have noted your request. Please forgive the trouble. Goodbye. |  |
| lines.wrong1 | ଧନ୍ୟବାଦ। ତାଙ୍କୁ କେତେବେଳେ ପାଇହେବ, ଦୟାକରି କହିପାରିବେ କି? ମୁଁ କୌଣସି ବିବରଣୀ କହିବି ନାହିଁ। | Thank you. Could you please tell me when they can be reached? I will not tell any details. |  |
| lines.unavailClose | ଧନ୍ୟବାଦ। ଆମେ {{slot}} ପୁଣି ଚେଷ୍ଟା କରିବୁ। ନମସ୍କାର। | Thank you. We will try again {{slot}}. Goodbye. |  |
| lines.wrongNum | ଅସୁବିଧା ପାଇଁ କ୍ଷମା କରିବେ। ଧନ୍ୟବାଦ। | Please forgive the trouble. Thank you. |  |
| lines.voicemail | ନମସ୍କାର, ମୁଁ {{agent}}, {{broker}} ତରଫରୁ ଜଣେ AI ସହାୟକ। ଗାଡ଼ି ଇନସ୍ୟୁରାନ୍ସ ରିନ୍ୟୁ ବିଷୟରେ ଫୋନ୍ କରିଥିଲି। ଦୟାକରି ଏହି ନମ୍ବରରେ ଆମକୁ ଫେରି ଫୋନ୍ କରନ୍ତୁ। ଧନ୍ୟବାଦ। | Namaskar, I am {{agent}}, an AI assistant on behalf of {{broker}}. I called about vehicle insurance renewal. Please call us back on this number. Thank you. |  |
| lines.unclear1 | କ୍ଷମା କରିବେ, ଆଉ ଥରେ କହିବେ କି? | Forgive me, will you say it once more? |  |
| lines.unclear2 | କ୍ଷମା କରିବେ, ମୁଁ ଠିକ୍ ବୁଝିପାରୁନି। ମୁଁ ଆପଣଙ୍କୁ ଆମ ଟିମର ଜଣେ ଲୋକଙ୍କ ସହ କନେକ୍ଟ କରୁଛି। | Forgive me, I am not understanding properly. I am connecting you to a person from our team. |  |
| lines.silence1 | କ୍ଷମା କରିବେ, ମୁଁ ଆପଣଙ୍କ କଥା ଶୁଣିପାରୁନି। ଆପଣ ଲାଇନରେ ଅଛନ୍ତି କି? | Forgive me, I cannot hear you. Are you on the line? |  |
| lines.silenceEnd | ଏବେ ବି ଆପଣଙ୍କ କଥା ଶୁଣିପାରୁନି, ତେଣୁ ପରେ ପୁଣି ଫୋନ୍ କରିବି। ଧନ୍ୟବାଦ। ନମସ୍କାର। | I still cannot hear you, so I will call again later. Thank you. Goodbye. |  |
| lines.switched | ହଁ, ନିଶ୍ଚୟ, ଓଡ଼ିଆରେ କଥା ହେବା। | Yes, of course, let us talk in Odia. _(Said once after Ria follows the customer into another language; new, not yet reviewed)_ |  |
| replies.me | ହଁ, ମୁଁ କହୁଛି। | Yes, I am speaking. |  |
| replies.family | ସେ ଏବେ ଘରେ ନାହାନ୍ତି। ମୁଁ ତାଙ୍କ ଘର ଲୋକ କହୁଛି। | He/she is not at home now. I am from their household, speaking. |  |
| replies.wrongnum | ସରି, ଏଇଟା ଭୁଲ ନମ୍ବର। | Sorry, this is the wrong number. |  |
| replies.robot | ରୁହନ୍ତୁ, ଆପଣ କ’ଣ ରୋବଟ? | Wait, are you a robot? |  |
| replies.go | ହଁ, କୁହନ୍ତୁ। | Yes, tell me. |  |
| replies.busy | ଏବେ ଟିକେ ବିଜି ଅଛି। ପରେ ଫୋନ୍ କରନ୍ତୁ। | I am a bit busy now. Call later. |  |
| replies.renew | ହଁ, renew କରିଦିଅନ୍ତୁ। | Yes, renew it. |  |
| replies.price | ପ୍ରିମିୟମ ବହୁତ ବେଶି ହେଉଛି। ଶସ୍ତା କିଛି ଅଛି କି? | The premium is too high. Is there anything cheaper? |  |
| replies.later | ପରେ ଟିକେ ଫୋନ୍ କରିବେ କି? | Will you call a bit later? |  |
| replies.elsewhere | ମୁଁ ତ ଗଲା ସପ୍ତାହରେ ଅନ୍ୟ ଜାଗାରୁ renew କରିସାରିଛି। | I already renewed from another place last week. |  |
| replies.sold | ସେ ଗାଡ଼ିଟା ମୁଁ ବିକିଦେଇଛି। | I have sold that vehicle. |  |
| replies.human | ମୁଁ ଜଣେ ଲୋକଙ୍କ ସହ କଥା ହେବାକୁ ଚାହୁଁଛି। | I want to talk with a person. |  |
| replies.notint | ନା, interest ନାହିଁ, ଧନ୍ୟବାଦ। | No, no interest, thank you. |  |
| replies.dnc | ଦୟାକରି ମୋତେ ଆଉ ଫୋନ୍ କରନ୍ତୁ ନାହିଁ। | Please do not call me again. |  |
| replies.wa | WhatsApp-ରେ ପଠାନ୍ତୁ। | Send it on WhatsApp. |  |
| replies.sms | SMS-ରେ ପଠାନ୍ତୁ। | Send it by SMS. |  |
| replies.card | ମୋ କାର୍ଡ ନମ୍ବର ଏବେ କହିଦେବି କି? | Shall I tell my card number now? |  |
| replies.q1 | ପ୍ରଥମ ଅପସନଟା ଠିକ୍ ଅଛି, ଲିଙ୍କ ପଠାନ୍ତୁ। | The first option is fine, send the link. |  |
| replies.q2 | ଦ୍ୱିତୀୟ ଅପସନଟା ଠିକ୍ ଅଛି, ଲିଙ୍କ ପଠାନ୍ତୁ। | The second option is fine, send the link. |  |
| replies.details | ବିବରଣୀଟା WhatsApp-ରେ ପଠାଇଦିଅନ୍ତୁ। | Send the details on WhatsApp. |  |
| replies.discount | ତଥାପି ବହୁତ ବେଶି। କିଛି discount ମିଳିବ କି? | Still too high. Will I get some discount? |  |
| replies.yesAdvisor | ହଁ, ସେମିତି କରନ୍ତୁ। | Yes, do that. |  |
| replies.noThanks | ନା, ଧନ୍ୟବାଦ। | No, thank you. |  |
| replies.yesNewVehicle | ହଁ, ସେମିତି କରନ୍ତୁ। | Yes, do that. |  |
| replies.right | ହଁ, ଠିକ୍ ଅଛି। | Yes, that is fine. |  |
| replies.notRight | ନା, ଅନ୍ୟ କେଉଁ ସମୟରେ କରନ୍ତୁ। | No, do it at some other time. |  |
| replies.skip | ସେଇଟା କହିବାକୁ ଚାହୁଁନି। | I don't want to say that. |  |
| replies.ok | ଠିକ୍ ଅଛି, ଧନ୍ୟବାଦ। | Okay, thank you. |  |
| replies.eve | ସନ୍ଧ୍ୟା 6ଟା ପରେ ଫୋନ୍ କରନ୍ତୁ। | Call after 6 in the evening. |  |
| replies.mor | କାଲି ସକାଳେ ଫୋନ୍ କରନ୍ତୁ। | Call tomorrow morning. |  |
| replies.slot | {{slot}} ଫୋନ୍ କରନ୍ତୁ। | Call {{slot}}. |  |
| replies.otherTime | ଅନ୍ୟ କେଉଁ ସମୟରେ ଫୋନ୍ କରନ୍ତୁ। | Call at some other time. |  |
| replies.ins | {{insurer}} ଠାରୁ ନେଇଛି। | I took it from {{insurer}}. |  |
| replies.insOther | ଅନ୍ୟ ଗୋଟିଏ କମ୍ପାନୀରୁ ନେଇଛି। | I took it from another company. |  |
| replies.expsame | ଆସନ୍ତା ବର୍ଷ {{date}} ଯାଏଁ। | Until {{date}} next year. |  |
| replies.expskip | ଠିକ୍ ଜାଣିନି। | Don't know exactly. |  |
| replies.lang | {{language}} ଭାଷାରେ କଥା ହୋଇପାରିବା କି? | Can we talk in the {{language}} language? |  |
| messages.payment | ନମସ୍କାର {{customer_name}}, {{broker_name}} ତରଫରୁ। ଆପଣଙ୍କ {{vehicle}} (ନମ୍ବର ଶେଷରେ {{registration_last4}}) ଇନସ୍ୟୁରାନ୍ସ ରିନ୍ୟୁ କରିବା ପାଇଁ ସୁରକ୍ଷିତ ଲିଙ୍କ: {{payment_link}}। {{insurer}}, ପ୍ରିମିୟମ ₹{{premium}}। ଆମେ କଲ କିମ୍ବା ଚାଟରେ କେବେ ବି କାର୍ଡ ବିବରଣୀ, OTP କିମ୍ବା ପାସୱାର୍ଡ ମାଗୁନାହିଁ। | Namaskar {{customer_name}}, on behalf of {{broker_name}}. Secure link to renew your {{vehicle}} (number ending {{registration_last4}}) insurance: {{payment_link}}. {{insurer}}, premium ₹{{premium}}. We never ask for card details, OTP or password on a call or chat. |  |
| messages.missed | ନମସ୍କାର {{customer_name}}, {{broker_name}} ତରଫରୁ। {{expiry_date}} ତାରିଖରେ ଶେଷ ହେଉଥିବା ଆପଣଙ୍କ ଗାଡ଼ି ଇନସ୍ୟୁରାନ୍ସ ରିନ୍ୟୁ ବିଷୟରେ ଆମେ ଆପଣଙ୍କୁ ଫୋନ୍ କରିବାକୁ ଚେଷ୍ଟା କରିଥିଲୁ। ଏହି ନମ୍ବରରେ ଆମକୁ ଫୋନ୍ କରିପାରିବେ, କିମ୍ବା ଆପଣଙ୍କ ସୁବିଧା ସମୟ ଲେଖି ଉତ୍ତର ଦିଅନ୍ତୁ। | Namaskar {{customer_name}}, on behalf of {{broker_name}}. We tried to call you about renewing your vehicle insurance that ends on {{expiry_date}}. You can call us on this number, or reply with a time that suits you. |  |
| messages.callback | ନମସ୍କାର {{customer_name}}, କଥା ହୋଇଥିବା ଅନୁସାରେ ଆପଣଙ୍କ ଗାଡ଼ି ଇନସ୍ୟୁରାନ୍ସ ରିନ୍ୟୁ ବିଷୟରେ ଆମେ {{callback_time}} ଆପଣଙ୍କୁ ଫୋନ୍ କରିବୁ। ଏହି ସମୟ ସୁବିଧା ନ ହେଲେ ନୂଆ ସମୟ ଲେଖି ଉତ୍ତର ଦିଅନ୍ତୁ। - {{broker_name}} | Namaskar {{customer_name}}, as agreed, we will call you {{callback_time}} about your vehicle insurance renewal. If this time does not suit you, reply with a new time. - {{broker_name}} |  |
| messages.renewed | ନମସ୍କାର {{customer_name}}, ଧନ୍ୟବାଦ। ଆପଣଙ୍କ {{vehicle}} (ନମ୍ବର ଶେଷରେ {{registration_last4}}) ରିନ୍ୟୁ ଆମକୁ ମିଳିଛି। ପଲିସି ଡକ୍ୟୁମେଣ୍ଟ ଶୀଘ୍ର ପଠାଯିବ। ସାହାଯ୍ୟ ପାଇଁ ଏହି ମେସେଜର ଉତ୍ତର ଦିଅନ୍ତୁ। - {{broker_name}} | Namaskar {{customer_name}}, thank you. We have received the renewal for your {{vehicle}} (number ending {{registration_last4}}). The policy document will be sent soon. For help, reply to this message. - {{broker_name}} |  |
| messages.quotes | ନମସ୍କାର {{customer_name}}, କଥା ହୋଇଥିବା ଅନୁସାରେ ଆପଣଙ୍କ {{vehicle}} (ନମ୍ବର ଶେଷରେ {{registration_last4}}) ରିନ୍ୟୁ ପାଇଁ ଅପସନଗୁଡ଼ିକ: ବର୍ତ୍ତମାନର {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}। ଅପସନ ନମ୍ବର ଲେଖି ଉତ୍ତର ଦିଅନ୍ତୁ, ନହେଲେ କଥା ହୋଇଥିବା ଅନୁସାରେ ଆମେ ଆପଣଙ୍କୁ ଫୋନ୍ କରିବୁ। - {{broker_name}} | Namaskar {{customer_name}}, as agreed, the renewal options for your {{vehicle}} (number ending {{registration_last4}}): current {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. Reply with the option number, otherwise we will call you as agreed. - {{broker_name}} |  |
| words.greeting | ନମସ୍କାର (morning, afternoon and evening) | Namaskar (the same at every hour, as in the Tamil pack) |  |
| words.due.today | ଆଜି ଶେଷ ହେବ | will end today |  |
| words.due.tomorrow | ଆସନ୍ତାକାଲି ଶେଷ ହେବ | will end tomorrow |  |
| words.due.days | ଆଉ {{n}} ଦିନ ପରେ ଶେଷ ହେବ | will end after {{n}} more days |  |
| words.ordinals | ପ୍ରଥମ, ଦ୍ୱିତୀୟ | first, second |  |
| words.months | ଜାନୁଆରୀ, ଫେବୃଆରୀ, ମାର୍ଚ୍ଚ, ଅପ୍ରେଲ, ମଇ, ଜୁନ, ଜୁଲାଇ, ଅଗଷ୍ଟ, ସେପ୍ଟେମ୍ବର, ଅକ୍ଟୋବର, ନଭେମ୍ବର, ଡିସେମ୍ବର | January to December |  |
| words.vehicles | Sedan = ସେଡାନ; Hatchback = ହ୍ୟାଚବ୍ୟାକ; MPV = MPV; Motorcycle = ମୋଟରସାଇକେଲ; Scooter = ସ୍କୁଟର; Compact SUV = କମ୍ପାକ୍ଟ SUV | as the English keys |  |
| words.languageNames | en = ଇଂରାଜୀ; ta = ତାମିଲ; bn = ବଙ୍ଗଳା; or = ଓଡ଼ିଆ; as = ଅସମୀୟା | English, Tamil, Bengali, Odia, Assamese |  |
| grammar.money (24690) | 24,690 ଟଙ୍କା | 24,690 rupees |  |
| grammar.slot (today at 12:30 PM) | ଆଜି ଦିନ ସାଢ଼େ ବାରଟା ବେଳେ | today at 12:30 PM |  |
| grammar.slot (tomorrow at 11 AM) | ଆସନ୍ତାକାଲି ସକାଳ ଏଗାରଟା ବେଳେ | tomorrow at 11 AM |  |
| grammar.slot (tomorrow at 4:30 PM) | ଆସନ୍ତାକାଲି ବିକାଳ ସାଢ଼େ ଚାରିଟା ବେଳେ | tomorrow at 4:30 PM |  |
| grammar.slot (the day after tomorrow at 10:30 AM) | ପଅରଦିନ ସକାଳ ସାଢ଼େ ଦଶଟା ବେଳେ | the day after tomorrow at 10:30 AM |  |
| grammar.slot (today at 1:30 PM) | ଆଜି ଦିନ ଦେଢ଼ଟା ବେଳେ | today at 1:30 PM |  |
| grammar.slot (25 November at 2:30 PM) | 25 ନଭେମ୍ବର ଦିନ ଅଢ଼େଇଟା ବେଳେ | 25 November at 2:30 PM |  |
| grammar.slot (tomorrow at 7:15 PM) | ଆସନ୍ତାକାଲି ସନ୍ଧ୍ୟା ସାତଟା 15 ମିନିଟରେ | tomorrow at 7:15 PM |  |
| grammar.slot (today at 8 PM) | ଆଜି ରାତି ଆଠଟା ବେଳେ | today at 8 PM |  |

## Choices I am least sure of

1. **ଆଜ୍ଞା** at the end of the identity question in `open2` and `robot` ("ଆପଣ କ’ଣ {{customer}} କହୁଛନ୍ତି, ଆଜ୍ଞା?"). I added it as the polite particle an Odia caller uses; it adds no content. Remove it if it sounds forced.
2. **Addressing the customer** by the bare name, with respect carried by ଆପଣ and the -ନ୍ତି verb forms. The honorific case ending -ଙ୍କ cannot be joined to a name the pack never sees, so the question is "Are you X speaking?".
3. **Clock times.** "ସକାଳ ଏଗାରଟା ବେଳେ", "ଦିନ ସାଢ଼େ ବାରଟା ବେଳେ", ଦେଢ଼ଟା / ଅଢ଼େଇଟା for 1:30 / 2:30, "ସାତଟା 15 ମିନିଟରେ" for other minutes. "ଏକଟା" for one o'clock (or should it be "ଗୋଟାଏ"?). Parts of the day: ସକାଳ, ଦିନ (noon to 3 PM), ବିକାଳ (to 6 PM), ସନ୍ଧ୍ୟା (to 8 PM), ରାତି.
4. **ଆସନ୍ତାକାଲି** for "tomorrow" in Ria's lines (the customer says କାଲି). ପଅରଦିନ for the day after tomorrow.
5. **ମିଆଦ** for the policy term; "ଶେଷ ଚାରି ଅଙ୍କ" for "last four digits".
6. **Spellings of loanwords**: ଇନସ୍ୟୁରାନ୍ସ, ରିନ୍ୟୁ, ଅପସନ, ଆଡଭାଇଜର, ରେଜିଷ୍ଟ୍ରେସନ, ପେମେଣ୍ଟ, ପାସୱାର୍ଡ.
7. **`sold1`**: "... ଫୋନ୍ କରାଯାଉ ବୋଲି ଚାହିଁବେ କି?" is a little long.
8. **ରିହାତି** for discount in Ria's line.
9. Case endings on brand words written with a hyphen: WhatsApp-ରେ, SMS-ରେ.

## Loanwords

- Kept in Latin letters: WhatsApp, SMS, OTP, AI, SUV, MPV; in customer replies renew, interest, discount.
- Written in Odia script: ଇନସ୍ୟୁରାନ୍ସ, ପଲିସି, ପ୍ରିମିୟମ, ଲିଙ୍କ, ରିନ୍ୟୁ, ପେମେଣ୍ଟ, ଅପସନ, ଆଡଭାଇଜର, ରେକର୍ଡ, ଅପଡେଟ, ଟିମ, କନେକ୍ଟ, ଲାଇନ, ନୋ-କ୍ଲେମ ବୋନସ, ରେଜିଷ୍ଟ୍ରେସନ, ପାସୱାର୍ଡ, କାର୍ଡ, କଲ, ଫୋନ, ଡକ୍ୟୁମେଣ୍ଟ, ମେସେଜ, ଚାଟ; in replies ବିଜି, ସରି, ରୋବଟ.
