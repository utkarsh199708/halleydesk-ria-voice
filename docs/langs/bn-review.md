# Bengali (বাংলা) pack: review sheet

File: `src/core/langs/bn.ts`. Status: draft; every line, reply and message is listed in `meta.unreviewed` until a native speaker and the broker's compliance lead approve it. Speech provider code: `bn-IN`.

Ria's lines are spoken on the phone; replies are what a customer says (the simulator plays them); messages are WhatsApp and SMS text. `{{...}}` are filled by the product and must stay exactly as they are. Write your correction in the last column; leave it empty if the wording is right.

Ria must, in every language: say she is an AI assistant in her first line; say the call may be recorded before any personal detail; never ask for card details, OTP or passwords; never offer a discount; connect a person when asked. Please check that each line still does exactly that.

| Key | Wording | Back-translation | Reviewer correction |
|---|---|---|---|
| lines.open1 | {{greeting}}, আমি {{agent}}, একজন AI সহকারী। {{broker}} থেকে ফোন করছি। | Namaskar, I am {{agent}}, an AI assistant. I am calling from {{broker}}. |  |
| lines.open2 | এই কলটি রেকর্ড করা হতে পারে। আপনি কি {{customer}} বলছেন? | This call may be recorded. Is that {{customer}} speaking? |  |
| lines.robot | হ্যাঁ, আমি {{agent}}, {{broker}} থেকে একজন AI সহকারী। আপনি চাইলে আমি আপনাকে আমাদের একজন কর্মীর সঙ্গে কানেক্ট করে দিতে পারি। আপনি কি {{customer}} বলছেন? | Yes, I am {{agent}}, an AI assistant from {{broker}}. If you want, I can connect you to one of our staff. Is that {{customer}} speaking? |  |
| lines.confirmed | ধন্যবাদ। আমি আপনার গাড়ির ইনস্যুরেন্স রিনিউ করার ব্যাপারে ফোন করছি। এক মিনিট সময় হবে? | Thank you. I am calling about renewing your vehicle insurance. Will you have a minute? |  |
| lines.confirmedCallback | ধন্যবাদ। কথামতো আবার ফোন করছি, আপনার গাড়ির ইনস্যুরেন্স রিনিউ করার ব্যাপারে। এক মিনিট সময় হবে? | Thank you. As we agreed, I am calling again, about renewing your vehicle insurance. Will you have a minute? |  |
| lines.offer1 | {{insurer}} থেকে নেওয়া আপনার {{vehicle}} ইনস্যুরেন্সের মেয়াদ {{due}}। রেজিস্ট্রেশন নম্বরের শেষ চারটে সংখ্যা {{reg_last4}}। | The term of your {{vehicle}} insurance taken from {{insurer}} {{due}}. The last four digits of the registration number are {{reg_last4}}. |  |
| lines.offer2Premium | রিনিউ করার প্রিমিয়াম হচ্ছে {{premium}}। | The premium to renew is {{premium}}. |  |
| lines.offer2Ncb | আপনার {{ncb}} পার্সেন্ট নো-ক্লেম বোনাস এই প্রিমিয়ামে বজায় থাকছে। | Your {{ncb}} percent no-claim bonus stays in this premium. |  |
| lines.offer2Ask | আপনি কি রিনিউ করতে চান? | Do you want to renew? |  |
| lines.renew1 | খুব ভালো। আমি এই নম্বরে WhatsApp-এ একটা নিরাপদ পেমেন্ট লিংক পাঠিয়ে দিচ্ছি। | Very good. I am sending a secure payment link to this number on WhatsApp. |  |
| lines.renew2 | দয়া করে এই কলে কার্ডের তথ্য, OTP বা পাসওয়ার্ড বলবেন না। WhatsApp-এ পাঠালে চলবে, নাকি SMS-এ পাঠাব? | Please do not say card details, OTP or password on this call. Will WhatsApp do, or shall I send it by SMS? |  |
| lines.cardStop | দয়া করে এই কলে ওটা বলবেন না, এটা নিরাপদ নয়। তার বদলে আমি একটা নিরাপদ পেমেন্ট লিংক পাঠিয়ে দিচ্ছি। WhatsApp-এ পাঠালে চলবে, নাকি SMS-এ পাঠাব? | Please do not say that on this call, it is not safe. Instead I am sending a secure payment link. Will WhatsApp do, or shall I send it by SMS? |  |
| lines.linkDone | পাঠিয়ে দিয়েছি। এক মিনিটের মধ্যে লিংকটা পেয়ে যাবেন। ধন্যবাদ, আপনার দিনটা ভালো কাটুক। | I have sent it. You will get the link within a minute. Thank you, have a good day. |  |
| lines.price1 | বুঝতে পারছি। আপনার জন্য আরও কয়েকটা অপশন আছে। | I understand. There are a few more options for you. |  |
| lines.quote | {{ordinal}} অপশন হল {{insurer}}, {{premium}}। {{highlight}}। | Option {{ordinal}} is {{insurer}}, {{premium}}. {{highlight}}. |  |
| lines.quoteNote | {{ordinal}} অপশন হল {{insurer}}, {{premium}}। {{highlight}}। | Option {{ordinal}} is {{insurer}}, {{premium}}. {{highlight}}. |  |
| lines.quotePlain | {{ordinal}} অপশন হল {{insurer}}, {{premium}}। | Option {{ordinal}} is {{insurer}}, {{premium}}. |  |
| lines.priceAsk | এর মধ্যে কোনওটা নেবেন? নাকি আমি WhatsApp-এ বিস্তারিত পাঠিয়ে দেব? | Will you take one of these? Or shall I send the details on WhatsApp? |  |
| lines.quoteChosen | ঠিক আছে। {{insurer}}, {{premium}}, এই অপশনের পেমেন্ট লিংক আমি WhatsApp-এ পাঠিয়ে দিচ্ছি। দয়া করে এই কলে কার্ডের তথ্য বা OTP বলবেন না। | All right. I am sending the payment link for this option, {{insurer}}, {{premium}}, on WhatsApp. Please do not say card details or OTP on this call. |  |
| lines.discount | এই কলে আমি কোনও ছাড় দিতে পারব না, আর যেটা নিশ্চিত করতে পারব না, তেমন কোনও কথা দিতে চাই না। আমি আমাদের অ্যাডভাইজারকে বলতে পারি আপনাকে ফোন করতে। সেটা করব? | On this call I cannot give any discount, and I do not want to promise anything I cannot confirm. I can ask our advisor to call you. Shall I do that? |  |
| lines.askTime | কখন আপনার সুবিধা হবে? | When will it suit you? |  |
| lines.advisorBooked | তাহলে আমাদের অ্যাডভাইজার আপনাকে {{slot}} ফোন করবেন। ধন্যবাদ, আপনার দিনটা ভালো কাটুক। | Then our advisor will call you {{slot}}. Thank you, have a good day. |  |
| lines.sendDetails | ঠিক আছে। রিনিউয়ালের বিস্তারিত আর অপশনগুলো আমি WhatsApp-এ পাঠিয়ে দিচ্ছি। কখন আবার ফোন করব? | All right. I am sending the renewal details and the options on WhatsApp. When shall I call again? |  |
| lines.later1 | কোনও অসুবিধা নেই। কখন আপনার সুবিধা হবে? | No problem at all. When will it suit you? |  |
| lines.laterConfirm | তাহলে আমি আপনাকে {{slot}} ফোন করব। ঠিক আছে তো? | Then I will call you {{slot}}. Is that all right? |  |
| lines.laterClose | ধন্যবাদ। তখন কথা হবে। | Thank you. We will talk then. |  |
| lines.else1 | জেনে ভালো লাগল, ধন্যবাদ। আমি আমাদের রেকর্ড আপডেট করে নিচ্ছি। কোন ইনস্যুরেন্স কোম্পানিতে রিনিউ করেছেন, বলবেন? না বলতে চাইলে বলতে হবে না। | Glad to know, thank you. I am updating our records. Could you tell me which insurance company you renewed with? If you do not want to say, you need not. |  |
| lines.else2 | ধন্যবাদ। নতুন পলিসির মেয়াদ কবে শেষ হচ্ছে, জানেন? এটাও না বললে চলবে। | Thank you. Do you know when the new policy's term ends? It is fine not to say this too. |  |
| lines.elseClose | ধন্যবাদ। সাবধানে চালাবেন। | Thank you. Drive carefully. |  |
| lines.sold1 | জানানোর জন্য ধন্যবাদ। আমি আমাদের রেকর্ড আপডেট করে নিচ্ছি। আপনি যদি অন্য কোনও গাড়ি কিনে থাকেন, তার ইনস্যুরেন্সের ব্যাপারে {{broker}} থেকে আপনাকে ফোন করা হোক, আপনি কি চান? | Thank you for letting me know. I am updating our records. If you have bought another vehicle, do you want a call from {{broker}} about its insurance? |  |
| lines.soldYes | ধন্যবাদ। আমাদের টিম এক কাজের দিনের মধ্যে আপনাকে ফোন করবে। নমস্কার। | Thank you. Our team will call you within one working day. Goodbye. |  |
| lines.soldNo | কোনও অসুবিধা নেই। ধন্যবাদ, সাবধানে চালাবেন। | No problem at all. Thank you, drive carefully. |  |
| lines.human1 | নিশ্চয়ই। আমি এখনই আপনাকে {{broker}} টিমের সঙ্গে কানেক্ট করে দিচ্ছি। একটু লাইনে থাকুন। | Certainly. I am connecting you to the {{broker}} team right now. Please stay on the line a moment. |  |
| lines.notInt | বুঝলাম। সময় দেওয়ার জন্য ধন্যবাদ। নমস্কার। | Understood. Thank you for your time. Goodbye. |  |
| lines.dnc | অবশ্যই। আপনার অনুরোধটা আমি নোট করে নিয়েছি। বিরক্ত করার জন্য দুঃখিত। নমস্কার। | Of course. I have noted your request. Sorry for disturbing you. Goodbye. |  |
| lines.wrong1 | ধন্যবাদ। ওনাকে কখন পাওয়া যাবে, একটু বলবেন? আমি কোনও তথ্য শেয়ার করব না। | Thank you. Could you tell me when they can be reached? I will not share any information. |  |
| lines.unavailClose | ধন্যবাদ। আমরা {{slot}} আবার চেষ্টা করব। নমস্কার। | Thank you. We will try again {{slot}}. Goodbye. |  |
| lines.wrongNum | বিরক্ত করার জন্য দুঃখিত। ধন্যবাদ। | Sorry for disturbing you. Thank you. |  |
| lines.voicemail | নমস্কার, আমি {{agent}}, {{broker}} থেকে একজন AI সহকারী। গাড়ির ইনস্যুরেন্স রিনিউ করার ব্যাপারে ফোন করেছিলাম। দয়া করে এই নম্বরে আমাদের ফোন করবেন। ধন্যবাদ। | Namaskar, I am {{agent}}, an AI assistant from {{broker}}. I called about a vehicle insurance renewal. Please call us on this number. Thank you. |  |
| lines.unclear1 | দুঃখিত, আর একবার বলবেন? | Sorry, could you say it once more? |  |
| lines.unclear2 | দুঃখিত, আমি ঠিক বুঝতে পারছি না। আমি আপনাকে আমাদের একজন কর্মীর সঙ্গে কানেক্ট করে দিচ্ছি। | Sorry, I am not quite understanding. I am connecting you to one of our staff. |  |
| lines.silence1 | দুঃখিত, আমি আপনার কথা শুনতে পাচ্ছি না। আপনি কি লাইনে আছেন? | Sorry, I cannot hear you. Are you on the line? |  |
| lines.silenceEnd | এখনও আপনার কথা শুনতে পাচ্ছি না, তাই পরে আবার ফোন করব। ধন্যবাদ। নমস্কার। | I still cannot hear you, so I will call again later. Thank you. Goodbye. |  |
| lines.switched | হ্যাঁ, নিশ্চয়ই, বাংলায় কথা বলি। | Yes, of course, let us talk in Bangla. _(Said once after Ria follows the customer into another language; new, not yet reviewed)_ |  |
| replies.me | হ্যাঁ, বলছি। | Yes, speaking. |  |
| replies.family | উনি এখন বাড়িতে নেই। আমি ওনার বাড়ির লোক বলছি। | He/she is not at home now. I am from their family, speaking. |  |
| replies.wrongnum | সরি, ভুল নম্বরে ফোন করেছেন। | Sorry, you have called the wrong number. |  |
| replies.robot | দাঁড়ান, আপনি কি রোবট? | Wait, are you a robot? |  |
| replies.go | হ্যাঁ, বলুন। | Yes, go on. |  |
| replies.busy | এখন একটু বিজি আছি। পরে ফোন করবেন। | I am a bit busy now. Call later. |  |
| replies.renew | হ্যাঁ, renew করে দিন। | Yes, renew it. |  |
| replies.price | প্রিমিয়ামটা অনেক বেশি হয়ে যাচ্ছে। এর থেকে কম কিছু আছে? | The premium is coming out too high. Is there anything less than this? |  |
| replies.later | পরে একটু ফোন করবেন? | Could you call a bit later? |  |
| replies.elsewhere | আমি তো গত সপ্তাহেই অন্য জায়গা থেকে renew করে নিয়েছি। | I already renewed it from somewhere else last week. |  |
| replies.sold | ওই গাড়িটা আমি বিক্রি করে দিয়েছি। | I have sold that vehicle. |  |
| replies.human | আমি একজন লোকের সঙ্গে কথা বলতে চাই, প্লিজ। | I want to talk to a person, please. |  |
| replies.notint | না, interested নই, থ্যাংক ইউ। | No, not interested, thank you. |  |
| replies.dnc | প্লিজ, আমাকে আর ফোন করবেন না। | Please, do not call me again. |  |
| replies.wa | WhatsApp-এই পাঠান। | Send it on WhatsApp itself. |  |
| replies.sms | SMS-এ পাঠান। | Send it by SMS. |  |
| replies.card | আমার কার্ড নম্বরটা এখনই বলে দেব? | Shall I just tell you my card number now? |  |
| replies.q1 | প্রথম অপশনটা ঠিক আছে, লিংক পাঠিয়ে দিন। | The first option is fine, send the link. |  |
| replies.q2 | দ্বিতীয় অপশনটা ঠিক আছে, লিংক পাঠিয়ে দিন। | The second option is fine, send the link. |  |
| replies.details | ডিটেলসটা WhatsApp-এ পাঠিয়ে দিন। | Send the details on WhatsApp. |  |
| replies.discount | তাও তো বেশি। একটু discount দেওয়া যায় না? | That is still high. Can't you give a little discount? |  |
| replies.yesAdvisor | হ্যাঁ, সেটাই করুন। | Yes, do that. |  |
| replies.noThanks | না, থাক, ধন্যবাদ। | No, leave it, thank you. |  |
| replies.yesNewVehicle | হ্যাঁ, সেটাই করুন। | Yes, do that. |  |
| replies.right | হ্যাঁ, ঠিক আছে। | Yes, that is fine. |  |
| replies.notRight | না, অন্য কোনও সময়ে করুন। | No, do it at some other time. |  |
| replies.skip | ওটা বলতে চাই না। | I don't want to say that. |  |
| replies.ok | আচ্ছা, ধন্যবাদ। | Okay, thank you. |  |
| replies.eve | সন্ধে 6টার পরে ফোন করবেন। | Call after 6 in the evening. |  |
| replies.mor | কাল সকালে ফোন করবেন। | Call tomorrow morning. |  |
| replies.slot | {{slot}} ফোন করবেন। | Call {{slot}}. |  |
| replies.otherTime | অন্য কোনও সময়ে ফোন করবেন। | Call at some other time. |  |
| replies.ins | {{insurer}} থেকে করিয়েছি। | I got it done with {{insurer}}. |  |
| replies.insOther | অন্য একটা কোম্পানি থেকে করিয়েছি। | I got it done with another company. |  |
| replies.expsame | সামনের বছর {{date}} পর্যন্ত। | Until {{date}} next year. |  |
| replies.expskip | ঠিক জানি না। | I don't know exactly. |  |
| replies.lang | {{language}} ভাষায় কথা বলা যাবে? | Can we talk in the {{language}} language? |  |
| messages.payment | নমস্কার {{customer_name}}, {{broker_name}} থেকে জানাচ্ছি। আপনার {{vehicle}} (নম্বরের শেষে {{registration_last4}}) ইনস্যুরেন্স রিনিউ করার নিরাপদ লিংক: {{payment_link}}। {{insurer}}, প্রিমিয়াম ₹{{premium}}। আমরা কখনও কল বা চ্যাটে কার্ডের তথ্য, OTP বা পাসওয়ার্ড চাই না। | Namaskar {{customer_name}}, writing from {{broker_name}}. Secure link to renew the insurance of your {{vehicle}} (number ending {{registration_last4}}): {{payment_link}}. {{insurer}}, premium ₹{{premium}}. We never ask for card details, OTP or password on a call or chat. |  |
| messages.missed | নমস্কার {{customer_name}}, {{broker_name}} থেকে জানাচ্ছি। {{expiry_date}} তারিখে আপনার গাড়ির ইনস্যুরেন্সের মেয়াদ শেষ হচ্ছে, তার রিনিউয়ালের ব্যাপারে আমরা আপনাকে ফোন করার চেষ্টা করেছিলাম। এই নম্বরে আমাদের ফোন করতে পারেন, অথবা আপনার সুবিধামতো সময় লিখে উত্তর দিন। | Namaskar {{customer_name}}, writing from {{broker_name}}. Your vehicle insurance term ends on {{expiry_date}}; we tried to call you about its renewal. You can call us on this number, or reply with a time that suits you. |  |
| messages.callback | নমস্কার {{customer_name}}, কথামতো আপনার গাড়ির ইনস্যুরেন্স রিনিউয়ালের ব্যাপারে আমরা আপনাকে {{callback_time}} ফোন করব। এই সময়ে অসুবিধা হলে নতুন সময় লিখে উত্তর দিন। - {{broker_name}} | Namaskar {{customer_name}}, as agreed, we will call you {{callback_time}} about your vehicle insurance renewal. If this time does not suit you, reply with a new time. - {{broker_name}} |  |
| messages.renewed | নমস্কার {{customer_name}}, ধন্যবাদ। আপনার {{vehicle}} (নম্বরের শেষে {{registration_last4}}) রিনিউয়াল আমরা পেয়েছি। পলিসির ডকুমেন্ট শীঘ্রই পাঠানো হবে। সাহায্যের জন্য এই মেসেজের উত্তর দিন। - {{broker_name}} | Namaskar {{customer_name}}, thank you. We have received the renewal for your {{vehicle}} (number ending {{registration_last4}}). The policy document will be sent soon. For help, reply to this message. - {{broker_name}} |  |
| messages.quotes | নমস্কার {{customer_name}}, কথামতো আপনার {{vehicle}} (নম্বরের শেষে {{registration_last4}}) রিনিউয়ালের অপশনগুলি: এখনকার {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}। অপশন নম্বর লিখে উত্তর দিন, নাহলে কথামতো আমরা আপনাকে ফোন করব। - {{broker_name}} | Namaskar {{customer_name}}, as agreed, the renewal options for your {{vehicle}} (number ending {{registration_last4}}): current {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. Reply with the option number, otherwise we will call you as agreed. - {{broker_name}} |  |
| words.greeting | নমস্কার (morning, afternoon and evening) | Namaskar (the same at every hour, as in the Tamil pack) |  |
| words.due.today | আজ শেষ হচ্ছে | ends today |  |
| words.due.tomorrow | আগামীকাল শেষ হচ্ছে | ends tomorrow |  |
| words.due.days | আর {{n}} দিন পরে শেষ হচ্ছে | ends after {{n}} more days |  |
| words.ordinals | প্রথম, দ্বিতীয় | first, second |  |
| words.months | জানুয়ারি, ফেব্রুয়ারি, মার্চ, এপ্রিল, মে, জুন, জুলাই, আগস্ট, সেপ্টেম্বর, অক্টোবর, নভেম্বর, ডিসেম্বর | January to December |  |
| words.vehicles | Sedan = সেডান; Hatchback = হ্যাচব্যাক; MPV = MPV; Motorcycle = মোটরসাইকেল; Scooter = স্কুটার; Compact SUV = কমপ্যাক্ট SUV | as the English keys |  |
| words.languageNames | en = ইংরেজি; ta = তামিল; bn = বাংলা; or = ওড়িয়া; as = অসমীয়া | English, Tamil, Bengali, Odia, Assamese |  |
| grammar.money (24690) | 24,690 টাকা | 24,690 rupees |  |
| grammar.slot (today at 12:30 PM) | আজ দুপুর সাড়ে বারোটায় | today at 12:30 PM |  |
| grammar.slot (tomorrow at 11 AM) | আগামীকাল সকাল এগারোটায় | tomorrow at 11 AM |  |
| grammar.slot (tomorrow at 4:30 PM) | আগামীকাল বিকেল সাড়ে চারটেয় | tomorrow at 4:30 PM |  |
| grammar.slot (the day after tomorrow at 10:30 AM) | পরশু সকাল সাড়ে দশটায় | the day after tomorrow at 10:30 AM |  |
| grammar.slot (today at 1:30 PM) | আজ দুপুর দেড়টায় | today at 1:30 PM |  |
| grammar.slot (25 November at 2:30 PM) | 25 নভেম্বর দুপুর আড়াইটেয় | 25 November at 2:30 PM |  |
| grammar.slot (tomorrow at 7:15 PM) | আগামীকাল সন্ধ্যা সাতটা বেজে 15 মিনিটে | tomorrow at 7:15 PM |  |
| grammar.slot (today at 8 PM) | আজ রাত আটটায় | today at 8 PM |  |

## Choices I am least sure of

1. **Addressing the customer.** `open2` and `robot` ask "আপনি কি {{customer}} বলছেন?" with the bare name and no honorific after it. Respect is carried by আপনি and the verb forms. If a reviewer prefers "...বাবু" / "ম্যাডাম", it can be added in `grammar.customerName` (it can add words after the name), but বাবু after a full name and a fixed female form are both doubtful, so I left it out.
2. **"On behalf of".** I wrote "{{broker}} থেকে ফোন করছি" ("calling from"), not "{{broker}}-এর পক্ষ থেকে", because the case ending (-র or -এর) depends on how the broker's name ends, and the pack never sees that name. The same reason gives "{{insurer}} থেকে নেওয়া" in `offer1`.
3. **AI সহকারী** rather than "AI অ্যাসিস্ট্যান্ট". Both are heard; I chose the native word as the Tamil pack does (உதவியாளர்).
4. **কর্মী** ("staff member") for "a person" in `robot` and `unclear2`. A reviewer may prefer "একজন মানুষের সঙ্গে", which says more plainly that it is not the AI.
5. **Dates** are said "22 নভেম্বর". Spoken Bengali often uses the ordinal form "বাইশে নভেম্বর"; whether the speech engine adds it is untested. Numbers stay in Latin digits, as in the Tamil pack.
6. **Clock times.** Hours are words with the locative (চারটেয়, দুটোয়), with দেড়টায় / আড়াইটেয় / সাড়ে ... for half hours. Other minutes are said "সাতটা বেজে 15 মিনিটে". Parts of the day: সকাল before noon, দুপুর to 3 PM, বিকেল to 6 PM, সন্ধ্যা to 8 PM, then রাত.
7. **ছাড়** for discount in Ria's `discount` line (the customer says "discount").
8. **"এক কাজের দিনের মধ্যে"** for "within a working day".
9. Case endings on brand words written with a hyphen: WhatsApp-এ, SMS-এ.

## Loanwords

- Kept in Latin letters (as the Tamil pack does): WhatsApp, SMS, OTP, AI, SUV, MPV; in customer replies, the code-mixed English words renew, interested, discount.
- Written in Bengali script as people say them: ইনস্যুরেন্স, পলিসি, প্রিমিয়াম, লিংক, রিনিউ, রিনিউয়াল, পেমেন্ট, অপশন, অ্যাডভাইজার, রেকর্ড, আপডেট, টিম, কানেক্ট, লাইন, নো-ক্লেম বোনাস, পার্সেন্ট, রেজিস্ট্রেশন, পাসওয়ার্ড, কার্ড, কল, ফোন, ডকুমেন্ট, মেসেজ, চ্যাট; in replies বিজি, ডিটেলস, প্লিজ, সরি, থ্যাংক ইউ, রোবট.
