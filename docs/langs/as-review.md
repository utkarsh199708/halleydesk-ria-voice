# Assamese (অসমীয়া) pack: review sheet

File: `src/core/langs/as.ts`. Status: draft; every line, reply and message is listed in `meta.unreviewed` until a native speaker and the broker's compliance lead approve it. Speech provider code: `as-IN`.

Ria's lines are spoken on the phone; replies are what a customer says (the simulator plays them); messages are WhatsApp and SMS text. `{{...}}` are filled by the product and must stay exactly as they are. Write your correction in the last column; leave it empty if the wording is right.

Ria must, in every language: say she is an AI assistant in her first line; say the call may be recorded before any personal detail; never ask for card details, OTP or passwords; never offer a discount; connect a person when asked. Please check that each line still does exactly that.

| Key | Wording | Back-translation | Reviewer correction |
|---|---|---|---|
| lines.open1 | {{greeting}}, মই {{agent}}, এগৰাকী AI সহায়ক। {{broker}} কোম্পানীৰ হৈ ফোন কৰিছোঁ। | Namaskar, I am {{agent}}, an AI assistant. I am calling on behalf of {{broker}} company. |  |
| lines.open2 | এই কলটো ৰেকৰ্ড কৰা হ’ব পাৰে। আপুনি {{customer}} কৈছে নেকি? | This call may be recorded. Is that {{customer}} speaking? |  |
| lines.robot | হয়, মই {{agent}}, {{broker}} কোম্পানীৰ AI সহায়ক। আপুনি বিচাৰিলে মই আপোনাক আমাৰ টীমৰ এজন মানুহৰ লগত কথা পতাই দিব পাৰোঁ। আপুনি {{customer}} কৈছে নেকি? | Yes, I am {{agent}}, {{broker}} company's AI assistant. If you want, I can put you through to talk with a person from our team. Is that {{customer}} speaking? |  |
| lines.confirmed | ধন্যবাদ। আপোনাৰ গাড়ীৰ বীমা ৰিনিউ কৰাৰ বিষয়ে ফোন কৰিছোঁ। আপোনাৰ হাতত এক মিনিট সময় আছে নেকি? | Thank you. I am calling about renewing your vehicle's insurance. Do you have a minute? |  |
| lines.confirmedCallback | ধন্যবাদ। কথা দিয়া মতে, আপোনাৰ গাড়ীৰ বীমা ৰিনিউ কৰাৰ বিষয়ে পুনৰ ফোন কৰিছোঁ। আপোনাৰ হাতত এক মিনিট সময় আছে নেকি? | Thank you. As I promised, I am calling again about renewing your vehicle's insurance. Do you have a minute? |  |
| lines.offer1 | {{insurer}} কোম্পানীৰ পৰা লোৱা আপোনাৰ {{vehicle}} বীমাৰ ম্যাদ {{due}}। ৰেজিষ্ট্ৰেচন নম্বৰৰ শেষৰ চাৰিটা সংখ্যা {{reg_last4}}। | The term of your {{vehicle}} insurance taken from {{insurer}} company {{due}}. The last four digits of the registration number are {{reg_last4}}. |  |
| lines.offer2Premium | ৰিনিউ কৰিবলৈ প্ৰিমিয়াম {{premium}}। | The premium to renew: {{premium}}. |  |
| lines.offer2Ncb | আপোনাৰ {{ncb}} শতাংশ নো-ক্লেইম বোনাছ এই প্ৰিমিয়ামত বৰ্তি থাকিব। | Your {{ncb}} percent no-claim bonus will remain in this premium. |  |
| lines.offer2Ask | আপুনি ৰিনিউ কৰিব বিচাৰেনে? | Do you want to renew? |  |
| lines.renew1 | বঢ়িয়া। মই এই নম্বৰলৈ WhatsApp-ত এটা সুৰক্ষিত পেমেণ্ট লিংক পঠিয়াই দিম। | Great. I will send a secure payment link to this number on WhatsApp. |  |
| lines.renew2 | অনুগ্ৰহ কৰি এই কলত কাৰ্ডৰ বিৱৰণ, OTP বা পাছৱৰ্ড নক’ব। WhatsApp-ত পঠালে হ’বনে, নে SMS-ত পঠাম? | Please do not tell card details, OTP or password on this call. Will it do if I send it on WhatsApp, or shall I send it by SMS? |  |
| lines.cardStop | অনুগ্ৰহ কৰি সেইটো এই কলত নক’ব, এইটো সুৰক্ষিত নহয়। তাৰ সলনি মই এটা সুৰক্ষিত পেমেণ্ট লিংক পঠিয়াই দিম। WhatsApp-ত পঠালে হ’বনে, নে SMS-ত পঠাম? | Please do not tell that on this call, it is not safe. Instead I will send a secure payment link. Will it do if I send it on WhatsApp, or shall I send it by SMS? |  |
| lines.linkDone | পঠিয়াই দিলোঁ। এক মিনিটৰ ভিতৰত লিংকটো পাব। ধন্যবাদ, আপোনাৰ দিনটো ভাল কটক। | I have sent it. You will get the link within a minute. Thank you, may your day go well. |  |
| lines.price1 | মই বুজি পাইছোঁ। আপোনাৰ বাবে আৰু কেইটামান বিকল্পও আছে। | I understand. There are some more options for you too. |  |
| lines.quote | {{ordinal}} বিকল্প হৈছে {{insurer}}, {{premium}}। {{highlight}}। | Option {{ordinal}} is {{insurer}}, {{premium}}. {{highlight}}. |  |
| lines.quoteNote | {{ordinal}} বিকল্প হৈছে {{insurer}}, {{premium}}। {{highlight}}। | Option {{ordinal}} is {{insurer}}, {{premium}}. {{highlight}}. |  |
| lines.quotePlain | {{ordinal}} বিকল্প হৈছে {{insurer}}, {{premium}}। | Option {{ordinal}} is {{insurer}}, {{premium}}. |  |
| lines.priceAsk | ইয়াৰে এটা ল’ব নেকি? নহ’লে মই WhatsApp-ত বিৱৰণ পঠিয়াই দিব পাৰোঁ। | Will you take any one of these? Otherwise I can send the details on WhatsApp. |  |
| lines.quoteChosen | হ’ব। {{insurer}}, {{premium}}, এই বিকল্পটোৰ পেমেণ্ট লিংক মই WhatsApp-ত পঠিয়াই দিম। অনুগ্ৰহ কৰি এই কলত কাৰ্ডৰ বিৱৰণ বা OTP নক’ব। | Okay. I will send the payment link for this option, {{insurer}}, {{premium}}, on WhatsApp. Please do not tell card details or OTP on this call. |  |
| lines.discount | এই কলত মই কোনো ৰেহাই দিব নোৱাৰোঁ, আৰু যিটো নিশ্চিত কৰিব নোৱাৰোঁ তেনে কথা দিব নিবিচাৰোঁ। মই আমাৰ এডভাইজাৰক আপোনাক ফোন কৰিবলৈ ক’ব পাৰোঁ। সেইটো কৰিম নেকি? | On this call I cannot give any discount, and I do not wish to promise something I cannot confirm. I can ask our advisor to call you. Shall I do that? |  |
| lines.askTime | আপোনাৰ কেতিয়া সুবিধা হ’ব? | When will it suit you? |  |
| lines.advisorBooked | তেন্তে আমাৰ এডভাইজাৰে আপোনাক {{slot}} ফোন কৰিব। ধন্যবাদ, আপোনাৰ দিনটো ভাল কটক। | Then our advisor will call you {{slot}}. Thank you, have a good day. |  |
| lines.sendDetails | হ’ব। ৰিনিউৰ বিৱৰণ আৰু বিকল্পবোৰ মই WhatsApp-ত পঠিয়াই দিম। আকৌ কেতিয়া ফোন কৰিম? | Okay. I will send the renewal details and the options on WhatsApp. When shall I call again? |  |
| lines.later1 | কোনো অসুবিধা নাই। আপোনাৰ কেতিয়া সুবিধা হ’ব? | No problem at all. When will it suit you? |  |
| lines.laterConfirm | তেন্তে মই আপোনাক {{slot}} ফোন কৰিম। ঠিক আছে নে? | Then I will call you {{slot}}. Is that all right? |  |
| lines.laterClose | ধন্যবাদ। তেতিয়া কথা হ’ব। | Thank you. We will talk then. |  |
| lines.else1 | জানি ভাল লাগিল, ধন্যবাদ। মই আমাৰ ৰেকৰ্ড আপডেট কৰি ল’ম। কোন বীমা কোম্পানীত ৰিনিউ কৰিলে, ক’ব পাৰিবনে? ক’ব নিবিচাৰিলে নক’লেও হ’ব। | Glad to know, thank you. I will update our records. Could you say which insurance company you renewed with? If you do not wish to say, it is fine not to. |  |
| lines.else2 | ধন্যবাদ। নতুন পলিচিখনৰ ম্যাদ কেতিয়া শেষ হ’ব, জানেনে? এইটোও নক’লেও হ’ব। | Thank you. Do you know when the new policy's term will end? It is fine not to say this too. |  |
| lines.elseClose | ধন্যবাদ। সাৱধানে গাড়ী চলাব। | Thank you. Drive carefully. |  |
| lines.sold1 | জনোৱাৰ বাবে ধন্যবাদ। মই আমাৰ ৰেকৰ্ড আপডেট কৰি ল’ম। আপুনি যদি আন এখন গাড়ী কিনিছে, তাৰ বীমাৰ বিষয়ে {{broker}} কোম্পানীৰ পৰা আপোনাক ফোন কৰাটো বিচাৰিবনে? | Thank you for letting me know. I will update our records. If you have bought another vehicle, would you like a call from {{broker}} company about its insurance? |  |
| lines.soldYes | ধন্যবাদ। আমাৰ টীমে এটা কামৰ দিনৰ ভিতৰত আপোনাক ফোন কৰিব। নমস্কাৰ। | Thank you. Our team will call you within one working day. Goodbye. |  |
| lines.soldNo | কোনো অসুবিধা নাই। ধন্যবাদ, সাৱধানে গাড়ী চলাব। | No problem at all. Thank you, drive carefully. |  |
| lines.human1 | নিশ্চয়। মই এতিয়াই আপোনাক {{broker}} টীমৰ লগত সংযোগ কৰি দিছোঁ। অনুগ্ৰহ কৰি লাইনত থাকক। | Certainly. I am connecting you with the {{broker}} team right now. Please stay on the line. |  |
| lines.notInt | বুজি পালোঁ। সময় দিয়াৰ বাবে ধন্যবাদ। নমস্কাৰ। | Understood. Thank you for giving your time. Goodbye. |  |
| lines.dnc | নিশ্চয়। আপোনাৰ অনুৰোধটো মই টুকি ৰাখিলোঁ। অসুবিধা দিয়াৰ বাবে দুঃখিত। নমস্কাৰ। | Certainly. I have noted down your request. Sorry for the trouble. Goodbye. |  |
| lines.wrong1 | ধন্যবাদ। তেখেতক কেতিয়া পোৱা যাব, অনুগ্ৰহ কৰি ক’ব পাৰিবনে? মই কোনো বিৱৰণ নজনাওঁ। | Thank you. Could you please tell me when they can be reached? I will not reveal any details. |  |
| lines.unavailClose | ধন্যবাদ। আমি {{slot}} আকৌ চেষ্টা কৰিম। নমস্কাৰ। | Thank you. We will try again {{slot}}. Goodbye. |  |
| lines.wrongNum | অসুবিধা দিয়াৰ বাবে দুঃখিত। ধন্যবাদ। | Sorry for the trouble. Thank you. |  |
| lines.voicemail | নমস্কাৰ, মই {{agent}}, {{broker}} কোম্পানীৰ AI সহায়ক। গাড়ীৰ বীমা ৰিনিউ কৰাৰ বিষয়ে ফোন কৰিছিলোঁ। অনুগ্ৰহ কৰি এই নম্বৰতে আমাক ঘূৰাই ফোন কৰিব। ধন্যবাদ। | Namaskar, I am {{agent}}, {{broker}} company's AI assistant. I called about renewing vehicle insurance. Please call us back on this same number. Thank you. |  |
| lines.unclear1 | দুঃখিত, আকৌ এবাৰ ক’ব পাৰিবনে? | Sorry, could you say it once more? |  |
| lines.unclear2 | দুঃখিত, মই ঠিকমতে বুজি পোৱা নাই। মই আপোনাক আমাৰ টীমৰ এজন মানুহৰ লগত সংযোগ কৰি দিছোঁ। | Sorry, I have not understood properly. I am connecting you with a person from our team. |  |
| lines.silence1 | দুঃখিত, মই আপোনাৰ মাত শুনা পোৱা নাই। আপুনি লাইনত আছেনে? | Sorry, I cannot hear your voice. Are you on the line? |  |
| lines.silenceEnd | এতিয়াও আপোনাৰ মাত শুনা পোৱা নাই, সেয়ে পিছত আকৌ ফোন কৰিম। ধন্যবাদ। নমস্কাৰ। | I still cannot hear your voice, so I will call again later. Thank you. Goodbye. |  |
| lines.switched | হয়, নিশ্চয়, অসমীয়াত কথা পাতোঁ। | Yes, of course, let us talk in Assamese. _(Said once after Ria follows the customer into another language; new, not yet reviewed)_ |  |
| replies.me | হয়, মই কৈছোঁ। | Yes, I am speaking. |  |
| replies.family | তেওঁ এতিয়া ঘৰত নাই। মই ঘৰৰ মানুহ কৈছোঁ। | He/she is not at home now. I am a family member, speaking. |  |
| replies.wrongnum | ছৰি, এইটো ভুল নম্বৰ। | Sorry, this is the wrong number. |  |
| replies.robot | ৰ’ব, আপুনি ৰবট নেকি? | Wait, are you a robot? |  |
| replies.go | হয়, কওক। | Yes, tell me. |  |
| replies.busy | এতিয়া অলপ ব্যস্ত আছোঁ। পিছত ফোন কৰক। | I am a bit busy now. Call later. |  |
| replies.renew | হয়, renew কৰি দিয়ক। | Yes, renew it. |  |
| replies.price | প্ৰিমিয়ামটো বহুত বেছি হৈছে। সস্তা কিবা আছে নেকি? | The premium has become very high. Is there something cheaper? |  |
| replies.later | পিছত অলপ ফোন কৰিব পাৰিবনে? | Could you call a bit later? |  |
| replies.elsewhere | মই যোৱা সপ্তাহতে আন ঠাইৰ পৰা renew কৰি লৈছোঁ। | I already renewed from another place last week. |  |
| replies.sold | সেই গাড়ীখন মই বেচি দিলোঁ। | I have sold that vehicle. |  |
| replies.human | মই এজন মানুহৰ লগত কথা পাতিব বিচাৰোঁ। | I want to talk with a person. |  |
| replies.notint | নালাগে, interest নাই, ধন্যবাদ। | Not needed, no interest, thank you. |  |
| replies.dnc | অনুগ্ৰহ কৰি মোক আৰু ফোন নকৰিব। | Please do not call me again. |  |
| replies.wa | WhatsApp-তে পঠিয়াওক। | Send it on WhatsApp itself. |  |
| replies.sms | SMS-ত পঠিয়াওক। | Send it by SMS. |  |
| replies.card | মোৰ কাৰ্ড নম্বৰটো এতিয়াই কৈ দিওঁ নেকি? | Shall I tell my card number right now? |  |
| replies.q1 | প্ৰথম বিকল্পটো ঠিক আছে, লিংক পঠিয়াওক। | The first option is fine, send the link. |  |
| replies.q2 | দ্বিতীয় বিকল্পটো ঠিক আছে, লিংক পঠিয়াওক। | The second option is fine, send the link. |  |
| replies.details | বিৱৰণখিনি WhatsApp-ত পঠিয়াই দিয়ক। | Send the details on WhatsApp. |  |
| replies.discount | তথাপি বেছি। অলপ discount দিব নোৱাৰে নেকি? | Still high. Can't you give a little discount? |  |
| replies.yesAdvisor | হয়, তেনেকৈয়ে কৰক। | Yes, do it that way. |  |
| replies.noThanks | নালাগে, ধন্যবাদ। | Not needed, thank you. |  |
| replies.yesNewVehicle | হয়, তেনেকৈয়ে কৰক। | Yes, do it that way. |  |
| replies.right | হয়, ঠিক আছে। | Yes, that is fine. |  |
| replies.notRight | নহয়, আন কোনো সময়ত কৰক। | No, do it at some other time. |  |
| replies.skip | সেইটো ক’ব নিবিচাৰোঁ। | I don't wish to say that. |  |
| replies.ok | হ’ব, ধন্যবাদ। | Okay, thank you. |  |
| replies.eve | সন্ধিয়া 6 বজাৰ পিছত ফোন কৰক। | Call after 6 in the evening. |  |
| replies.mor | কাইলৈ পুৱা ফোন কৰক। | Call tomorrow morning. |  |
| replies.slot | {{slot}} ফোন কৰক। | Call {{slot}}. |  |
| replies.otherTime | আন কোনো সময়ত ফোন কৰক। | Call at some other time. |  |
| replies.ins | {{insurer}} কোম্পানীৰ পৰা লৈছোঁ। | I took it from {{insurer}} company. |  |
| replies.insOther | আন এটা কোম্পানীৰ পৰা লৈছোঁ। | I took it from another company. |  |
| replies.expsame | অহা বছৰৰ {{date}} লৈকে। | Until {{date}} of next year. |  |
| replies.expskip | ঠিক নাজানোঁ। | Don't know exactly. |  |
| replies.lang | {{language}} ভাষাত কথা পাতিব পাৰিনে? | Can we talk in the {{language}} language? |  |
| messages.payment | নমস্কাৰ {{customer_name}}, এইটো {{broker_name}} কোম্পানীৰ বাৰ্তা। আপোনাৰ {{vehicle}} (নম্বৰৰ শেষত {{registration_last4}}) বীমা ৰিনিউ কৰিবলৈ সুৰক্ষিত লিংক: {{payment_link}}। {{insurer}}, প্ৰিমিয়াম ₹{{premium}}। আমি কেতিয়াও কল বা চেটত কাৰ্ডৰ বিৱৰণ, OTP বা পাছৱৰ্ড নিবিচাৰোঁ। | Namaskar {{customer_name}}, this is a message from {{broker_name}} company. Secure link to renew your {{vehicle}} (number ending {{registration_last4}}) insurance: {{payment_link}}. {{insurer}}, premium ₹{{premium}}. We never ask for card details, OTP or password on a call or chat. |  |
| messages.missed | নমস্কাৰ {{customer_name}}, এইটো {{broker_name}} কোম্পানীৰ বাৰ্তা। {{expiry_date}} তাৰিখে শেষ হ’বলগীয়া আপোনাৰ গাড়ীৰ বীমা ৰিনিউৰ বিষয়ে আমি আপোনাক ফোন কৰিবলৈ চেষ্টা কৰিছিলোঁ। এই নম্বৰতে আমাক ফোন কৰিব পাৰে, নহ’লে আপোনাৰ সুবিধাজনক সময়টো লিখি উত্তৰ দিয়ক। | Namaskar {{customer_name}}, this is a message from {{broker_name}} company. We tried to call you about renewing your vehicle insurance, due to end on {{expiry_date}}. You can call us on this same number, or reply with a time that suits you. |  |
| messages.callback | নমস্কাৰ {{customer_name}}, কথা হোৱা মতে আপোনাৰ গাড়ীৰ বীমা ৰিনিউৰ বিষয়ে আমি আপোনাক {{callback_time}} ফোন কৰিম। এই সময়ত অসুবিধা হ’লে নতুন সময় লিখি উত্তৰ দিয়ক। - {{broker_name}} | Namaskar {{customer_name}}, as discussed, we will call you {{callback_time}} about your vehicle insurance renewal. If this time does not suit you, reply with a new time. - {{broker_name}} |  |
| messages.renewed | নমস্কাৰ {{customer_name}}, ধন্যবাদ। আপোনাৰ {{vehicle}} (নম্বৰৰ শেষত {{registration_last4}}) ৰিনিউ আমি পাইছোঁ। পলিচিৰ নথি সোনকালে পঠিয়াই দিয়া হ’ব। সহায়ৰ বাবে এই বাৰ্তাৰ উত্তৰ দিয়ক। - {{broker_name}} | Namaskar {{customer_name}}, thank you. We have received the renewal for your {{vehicle}} (number ending {{registration_last4}}). The policy document will be sent soon. For help, reply to this message. - {{broker_name}} |  |
| messages.quotes | নমস্কাৰ {{customer_name}}, কথা হোৱা মতে আপোনাৰ {{vehicle}} (নম্বৰৰ শেষত {{registration_last4}}) ৰিনিউৰ বিকল্পসমূহ: বৰ্তমান {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}। বিকল্পৰ নম্বৰটো লিখি উত্তৰ দিয়ক, নহ’লে কথা হোৱা মতে আমি আপোনাক ফোন কৰিম। - {{broker_name}} | Namaskar {{customer_name}}, as agreed, the renewal options for your {{vehicle}} (number ending {{registration_last4}}): current {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. Reply with the option number, otherwise we will call you as agreed. - {{broker_name}} |  |
| words.greeting | নমস্কাৰ (morning, afternoon and evening) | Namaskar (the same at every hour, as in the Tamil pack) |  |
| words.due.today | আজি শেষ হ’ব | will end today |  |
| words.due.tomorrow | কাইলৈ শেষ হ’ব | will end tomorrow |  |
| words.due.days | আৰু {{n}} দিনৰ পিছত শেষ হ’ব | will end after {{n}} more days |  |
| words.ordinals | প্ৰথম, দ্বিতীয় | first, second |  |
| words.months | জানুৱাৰী, ফেব্ৰুৱাৰী, মাৰ্চ, এপ্ৰিল, মে, জুন, জুলাই, আগষ্ট, ছেপ্তেম্বৰ, অক্টোবৰ, নৱেম্বৰ, ডিচেম্বৰ | January to December |  |
| words.vehicles | Sedan = ছেডান; Hatchback = হেচবেক; MPV = MPV; Motorcycle = মটৰ চাইকেল; Scooter = স্কুটাৰ; Compact SUV = কম্পেক্ট SUV | as the English keys |  |
| words.languageNames | en = ইংৰাজী; ta = তামিল; bn = বাংলা; or = ওড়িয়া; as = অসমীয়া | English, Tamil, Bengali, Odia, Assamese |  |
| grammar.money (24690) | 24,690 টকা | 24,690 rupees |  |
| grammar.slot (today at 12:30 PM) | আজি দুপৰীয়া সাঢ়ে বাৰ বজাত | today at 12:30 PM |  |
| grammar.slot (tomorrow at 11 AM) | কাইলৈ পুৱা এঘাৰ বজাত | tomorrow at 11 AM |  |
| grammar.slot (tomorrow at 4:30 PM) | কাইলৈ আবেলি সাঢ়ে চাৰি বজাত | tomorrow at 4:30 PM |  |
| grammar.slot (the day after tomorrow at 10:30 AM) | পৰহিলৈ পুৱা সাঢ়ে দহ বজাত | the day after tomorrow at 10:30 AM |  |
| grammar.slot (today at 1:30 PM) | আজি দুপৰীয়া ডেৰ বজাত | today at 1:30 PM |  |
| grammar.slot (25 November at 2:30 PM) | 25 নৱেম্বৰ দুপৰীয়া আঢ়ৈ বজাত | 25 November at 2:30 PM |  |
| grammar.slot (tomorrow at 7:15 PM) | কাইলৈ সন্ধিয়া সাত বাজি 15 মিনিটত | tomorrow at 7:15 PM |  |
| grammar.slot (today at 8 PM) | আজি ৰাতি আঠ বজাত | today at 8 PM |  |

## How sure I am

This pack needs the most careful review of the three. The polite verb forms (আপুনি with কৰক, কওক, নক’ব, চলাব, থাকক) are what I am most confident of; idiom, word choice and the spelling of English loanwords are what I am least confident of.

## Choices I am least sure of

1. **বীমা** for insurance in Ria's lines and messages, rather than a transliteration of "insurance", whose Assamese spelling varies. This departs from the rule that "insurance" is written in the language's script as people say it; the Tamil pack also uses its native word (காப்பீடு) in Ria's lines.
2. **"{{broker}} কোম্পানীৰ হৈ"** and **"{{insurer}} কোম্পানীৰ পৰা"**: I put কোম্পানী after the name so the case ending goes on a word the pack knows, as the Tamil pack does with நிறுவனத்தின். With a name like "SSG Insurance Brokers" it reads "SSG Insurance Brokers company's", which is redundant.
3. **"এগৰাকী AI সহায়ক"** in `open1`: is এগৰাকী right for an AI agent, or should it be এজন / no classifier?
4. **"আপুনি {{customer}} কৈছে নেকি?"** ("Is that X speaking?") for "Am I speaking with X?", and no honorific after the name (দেউ / বাইদেউ were possible through `grammar.customerName`, but I was not sure they suit a call-centre agent).
5. **Clock times.** "পুৱা এঘাৰ বজাত", "সাঢ়ে চাৰি বজাত", ডেৰ / আঢ়ৈ বজাত for 1:30 / 2:30, "সাত বাজি 15 মিনিটত" for other minutes. Parts of the day: পুৱা, দুপৰীয়া (noon to 3 PM), আবেলি (to 6 PM), সন্ধিয়া (to 8 PM), ৰাতি. Day words: আজি, কাইলৈ, পৰহিলৈ.
6. **"ফোন কৰিছোঁ"** for "I am calling" (present perfect used for the call in progress).
7. **"কথা দিয়া মতে"** ("as promised") and **"কথা হোৱা মতে"** ("as discussed").
8. **"বৰ্তি থাকিব"** for "is retained"; **ৰেহাই** for discount; **"মাত শুনা পোৱা নাই"** for "I can't hear you"; **"টুকি ৰাখিলোঁ"** for "I've noted".
9. **Spellings**: ৰেজিষ্ট্ৰেচন, নো-ক্লেইম বোনাছ, পেমেণ্ট, এডভাইজাৰ, পাছৱৰ্ড, চেট, টীম, পলিচি, ছেপ্তেম্বৰ, ডিচেম্বৰ, হেচবেক, কম্পেক্ট, মটৰ চাইকেল, স্কুটাৰ, ছেডান, ৰবট.
10. Case endings on brand words written with a hyphen: WhatsApp-ত, SMS-ত.

## Loanwords

- Kept in Latin letters: WhatsApp, SMS, OTP, AI, SUV, MPV; in customer replies renew, interest, discount.
- Written in Assamese script: পলিচি, প্ৰিমিয়াম, লিংক, ৰিনিউ, পেমেণ্ট, এডভাইজাৰ, ৰেকৰ্ড, আপডেট, টীম, লাইন, নো-ক্লেইম বোনাছ, ৰেজিষ্ট্ৰেচন, পাছৱৰ্ড, কাৰ্ড, কল, ফোন, চেট; in replies ছৰি, ৰবট.
- Native words used where the Tamil pack uses native words: বীমা (insurance), বিকল্প (option), সহায়ক (assistant), শতাংশ (percent), বিৱৰণ (details).
