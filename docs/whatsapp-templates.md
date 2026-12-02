# Message templates to register

Made from the language packs by `npx tsx src/server/providers/messaging/write-templates-doc.ts`. Do not edit by hand: change the pack, then run the script again. A test fails when this file is out of date.

WhatsApp business-initiated messages must use templates that Meta has approved; Indian SMS must use content templates registered on DLT. Register each template below with the wording exactly as shown. Wording of languages marked draft has not been reviewed by a native speaker; have it reviewed before registering it.

## Variables

| Variable | What it holds |
|---|---|
| `customer_name` | the customer's name as the language pack writes it |
| `broker_name` | the broker's name (Rules) |
| `vehicle` | the vehicle type |
| `registration_last4` | the last four characters of the registration |
| `insurer` | the insurer of the premium in the message |
| `premium` | the premium in rupees with Indian digit grouping, without the ₹ sign |
| `payment_link` | the payment link address from the payment provider |
| `expiry_date` | the date the policy ends |
| `callback_time` | the agreed callback time |
| `quote_1` | the first other quote: insurer and premium |
| `quote_2` | the second other quote: insurer and premium |
| `agent_name` | the owner on the team |

## WhatsApp (Meta)

Category: Utility. Parameter format: positional (`{{1}}`, `{{2}}` ...), numbered in the order the variables appear in that language's wording, which is the order the server sends them in. The names are the same in every language; each language is registered as its own translation of the template.

Odia and Assamese are not in Meta's list of template languages, so messages in those languages cannot go by WhatsApp: the server reports them as not sent, and they go by SMS only if the customer's channel is SMS.

### `renewal_payment_link` (Payment link), English, language code `en`

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `insurer`, {{6}} `premium`, {{7}} `payment_link`.

```
Hello {{1}}, this is {{2}}. Here is your secure link to renew insurance for your {{3}} (ending {{4}}), {{5}}, premium ₹{{6}}: {{7}}. We never ask for card details, OTP or passwords on calls or chat.
```

### `renewal_missed_call` (Missed call), English, language code `en`

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `expiry_date`.

```
Hello {{1}}, this is {{2}}. We tried to reach you about your vehicle insurance renewal due on {{3}}. You can call us back on this number, or reply with a time that suits you.
```

### `renewal_callback_confirmation` (Callback confirmation), English, language code `en`

Variables in order: {{1}} `customer_name`, {{2}} `callback_time`, {{3}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
Hello {{1}}, as discussed, we will call you on {{2}} about your vehicle insurance renewal. If this time does not suit you, reply with a new time. - {{3}}
```

### `renewal_confirmation` (Renewal confirmation), English, language code `en`

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
Hello {{1}}, thank you. Your renewal for {{2}} (ending {{3}}) has been received. Your policy document will be shared shortly. For help, reply to this message. - {{4}}
```

### `renewal_quote_details` (Quote details), English, language code `en`

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `insurer`, {{5}} `premium`, {{6}} `quote_1`, {{7}} `quote_2`, {{8}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
Hello {{1}}, as discussed, your renewal options for {{2}} (ending {{3}}): current {{4}} ₹{{5}}; {{6}}; {{7}}. Reply with an option number, or we will call you as agreed. - {{8}}
```

### `renewal_payment_reminder` (Payment reminder), English, language code `en`

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `insurer`, {{6}} `premium`, {{7}} `payment_link`.

```
Hello {{1}}, this is {{2}}. A reminder: the payment to renew insurance for your {{3}} (ending {{4}}), {{5}}, premium ₹{{6}}, is still open. Your secure link: {{7}}. If you have already paid, please ignore this message. We never ask for card details, OTP or passwords on calls or chat.
```

### `renewal_payment_link` (Payment link), Tamil, language code `ta`

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `payment_link`, {{6}} `insurer`, {{7}} `premium`.

```
வணக்கம் {{1}}, இது {{2}}. உங்கள் {{3}} ({{4}} முடிவு) வாகன காப்பீட்டைப் புதுப்பிக்க பாதுகாப்பான லிங்க்: {{5}}. {{6}}, பிரீமியம் ரூ {{7}}. அழைப்பிலோ சாட்டிலோ கார்டு விவரம், OTP, கடவுச்சொல் நாங்கள் கேட்க மாட்டோம்.
```

### `renewal_missed_call` (Missed call), Tamil, language code `ta`

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `expiry_date`.

```
வணக்கம் {{1}}, இது {{2}}. {{3}} அன்று முடியும் உங்கள் வாகன காப்பீடு புதுப்பிப்பு பற்றி உங்களை அழைக்க முயன்றோம். இதே எண்ணில் எங்களை அழைக்கலாம், அல்லது உங்களுக்கு வசதியான நேரத்தை பதிலளிக்கவும்.
```

### `renewal_callback_confirmation` (Callback confirmation), Tamil, language code `ta`

Variables in order: {{1}} `customer_name`, {{2}} `callback_time`, {{3}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
வணக்கம் {{1}}, பேசியபடி, உங்கள் வாகன காப்பீடு புதுப்பிப்பு பற்றி {{2}} அழைக்கிறோம். இந்த நேரம் வசதியில்லை என்றால் புதிய நேரத்தை பதிலளிக்கவும். - {{3}}
```

### `renewal_confirmation` (Renewal confirmation), Tamil, language code `ta`

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
வணக்கம் {{1}}, நன்றி. உங்கள் {{2}} ({{3}} முடிவு) புதுப்பிப்பு பெறப்பட்டது. பாலிசி ஆவணம் விரைவில் பகிரப்படும். உதவிக்கு இந்த செய்திக்குப் பதிலளிக்கவும். - {{4}}
```

### `renewal_quote_details` (Quote details), Tamil, language code `ta`

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `insurer`, {{5}} `premium`, {{6}} `quote_1`, {{7}} `quote_2`, {{8}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
வணக்கம் {{1}}, பேசியபடி, உங்கள் {{2}} ({{3}} முடிவு) புதுப்பிப்பு வாய்ப்புகள்: தற்போது {{4}} ரூ {{5}}; {{6}}; {{7}}. வாய்ப்பு எண்ணைப் பதிலளிக்கவும். - {{8}}
```

### `renewal_payment_reminder` (Payment reminder), Tamil, language code `ta`

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `payment_link`, {{6}} `insurer`, {{7}} `premium`.

```
வணக்கம் {{1}}, இது {{2}}. நினைவூட்டல்: உங்கள் {{3}} ({{4}} முடிவு) வாகன காப்பீட்டுப் புதுப்பிப்புக்கான கட்டணம் இன்னும் செலுத்தப்படவில்லை. பாதுகாப்பான லிங்க்: {{5}}. {{6}}, பிரீமியம் ரூ {{7}}. ஏற்கனவே செலுத்தியிருந்தால் இந்தச் செய்தியைப் புறக்கணிக்கவும். அழைப்பிலோ சாட்டிலோ கார்டு விவரம், OTP, கடவுச்சொல் நாங்கள் கேட்க மாட்டோம்.
```

### `renewal_payment_link` (Payment link), Hindi, language code `hi`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `insurer`, {{6}} `premium`, {{7}} `payment_link`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
नमस्ते {{1}}, यह मैसेज {{2}} की तरफ़ से है। आपकी {{3}} गाड़ी (नंबर के आखिरी अंक {{4}}) का इंश्योरेंस रिन्यू करने के लिए: {{5}}, प्रीमियम ₹{{6}}। हम कॉल या चैट पर कभी भी कार्ड की डिटेल्स, OTP या पासवर्ड नहीं माँगते। आपका सुरक्षित लिंक: {{7}}
```

### `renewal_missed_call` (Missed call), Hindi, language code `hi`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `expiry_date`.

```
नमस्ते {{1}}, यह मैसेज {{2}} की तरफ़ से है। आपकी गाड़ी का इंश्योरेंस {{3}} को रिन्यू होना है, इसी बारे में हमने आपको कॉल किया था। आप इसी नंबर पर हमें वापस कॉल करें, या जवाब में अपनी सुविधा का समय लिखकर भेज दें।
```

### `renewal_callback_confirmation` (Callback confirmation), Hindi, language code `hi`, draft

Variables in order: {{1}} `customer_name`, {{2}} `callback_time`, {{3}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
नमस्ते {{1}}, जैसी बात हुई थी, हम आपकी गाड़ी के इंश्योरेंस रिन्यूअल के बारे में आपको {{2}} कॉल करेंगे। अगर यह समय ठीक नहीं है, तो जवाब में नया समय लिखकर भेज दें। - {{3}}
```

### `renewal_confirmation` (Renewal confirmation), Hindi, language code `hi`, draft

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
नमस्ते {{1}}, धन्यवाद। आपकी {{2}} गाड़ी (नंबर के आखिरी अंक {{3}}) का रिन्यूअल हमें मिल गया है। आपकी पॉलिसी का डॉक्यूमेंट जल्द ही भेजा जाएगा। मदद के लिए इस मैसेज का जवाब दें। - {{4}}
```

### `renewal_quote_details` (Quote details), Hindi, language code `hi`, draft

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `insurer`, {{5}} `premium`, {{6}} `quote_1`, {{7}} `quote_2`, {{8}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
नमस्ते {{1}}, जैसी बात हुई थी, आपकी {{2}} गाड़ी (नंबर के आखिरी अंक {{3}}) के रिन्यूअल ऑप्शन: अभी वाला {{4}} ₹{{5}}; {{6}}; {{7}}। ऑप्शन नंबर लिखकर जवाब दें, या तय समय पर हम आपको कॉल करेंगे। - {{8}}
```

### `renewal_payment_reminder` (Payment reminder), Hindi, language code `hi`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `payment_link`, {{6}} `insurer`, {{7}} `premium`.

```
नमस्ते {{1}}, यह मैसेज {{2}} की तरफ़ से है। याद दिला दें: आपकी {{3}} गाड़ी (नंबर के आखिरी अंक {{4}}) के इंश्योरेंस रिन्यूअल का पेमेंट अभी बाकी है। सुरक्षित लिंक: {{5}}। {{6}}, प्रीमियम ₹{{7}}। अगर पेमेंट हो चुका है, तो इस मैसेज को अनदेखा करें। हम कॉल या चैट पर कभी भी कार्ड की डिटेल्स, OTP या पासवर्ड नहीं माँगते।
```

### `renewal_payment_link` (Payment link), Hinglish, no WhatsApp language code, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `insurer`, {{6}} `premium`, {{7}} `payment_link`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
Namaste {{1}}, yeh message {{2}} ki taraf se hai. Aapki gaadi ({{3}}, number ending {{4}}) ka insurance renew karne ke liye: {{5}}, premium ₹{{6}}. Hum call ya chat pe kabhi bhi card details, OTP ya password nahi maangte. Aapka secure link: {{7}}
```

### `renewal_missed_call` (Missed call), Hinglish, no WhatsApp language code, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `expiry_date`.

```
Namaste {{1}}, yeh message {{2}} ki taraf se hai. Aapki gaadi ka insurance {{3}} ko renew hona hai, isi ke liye humne aapko call kiya tha. Aap isi number pe humein call back kar sakte hain, ya reply mein apna convenient time bhej dijiye.
```

### `renewal_callback_confirmation` (Callback confirmation), Hinglish, no WhatsApp language code, draft

Variables in order: {{1}} `customer_name`, {{2}} `callback_time`, {{3}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
Namaste {{1}}, baat ke mutabik hum aapko {{2}} aapki gaadi ke insurance renewal ke liye call karenge. Agar yeh time theek nahi hai, toh reply mein naya time bhej dijiye. - {{3}}
```

### `renewal_confirmation` (Renewal confirmation), Hinglish, no WhatsApp language code, draft

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
Namaste {{1}}, thank you. Aapki gaadi ({{2}}, number ending {{3}}) ka renewal humein mil gaya hai. Aapka policy document jald hi bheja jayega. Kisi bhi help ke liye is message ka reply kijiye. - {{4}}
```

### `renewal_quote_details` (Quote details), Hinglish, no WhatsApp language code, draft

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `insurer`, {{5}} `premium`, {{6}} `quote_1`, {{7}} `quote_2`, {{8}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
Namaste {{1}}, baat ke mutabik, aapki gaadi ({{2}}, number ending {{3}}) ke renewal options: abhi wala {{4}} ₹{{5}}; {{6}}; {{7}}. Option number reply kijiye, ya tay time pe hum aapko call karenge. - {{8}}
```

### `renewal_payment_reminder` (Payment reminder), Hinglish, no WhatsApp language code, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `insurer`, {{6}} `premium`, {{7}} `payment_link`.

```
Namaste {{1}}, yeh message {{2}} ki taraf se hai. Ek reminder: aapki gaadi ({{3}}, number ending {{4}}) ke insurance renewal ka payment abhi baaki hai, {{5}}, premium ₹{{6}}. Aapka secure link: {{7}}. Agar payment ho chuka hai, toh is message ko ignore kar dijiye. Hum call ya chat pe kabhi bhi card details, OTP ya password nahi maangte.
```

### `renewal_payment_link` (Payment link), Bengali, language code `bn`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `payment_link`, {{6}} `insurer`, {{7}} `premium`.

```
নমস্কার {{1}}, {{2}} থেকে জানাচ্ছি। আপনার {{3}} (নম্বরের শেষে {{4}}) ইনস্যুরেন্স রিনিউ করার নিরাপদ লিংক: {{5}}। {{6}}, প্রিমিয়াম ₹{{7}}। আমরা কখনও কল বা চ্যাটে কার্ডের তথ্য, OTP বা পাসওয়ার্ড চাই না।
```

### `renewal_missed_call` (Missed call), Bengali, language code `bn`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `expiry_date`.

```
নমস্কার {{1}}, {{2}} থেকে জানাচ্ছি। {{3}} তারিখে আপনার গাড়ির ইনস্যুরেন্সের মেয়াদ শেষ হচ্ছে, তার রিনিউয়ালের ব্যাপারে আমরা আপনাকে ফোন করার চেষ্টা করেছিলাম। এই নম্বরে আমাদের ফোন করতে পারেন, অথবা আপনার সুবিধামতো সময় লিখে উত্তর দিন।
```

### `renewal_callback_confirmation` (Callback confirmation), Bengali, language code `bn`, draft

Variables in order: {{1}} `customer_name`, {{2}} `callback_time`, {{3}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
নমস্কার {{1}}, কথামতো আপনার গাড়ির ইনস্যুরেন্স রিনিউয়ালের ব্যাপারে আমরা আপনাকে {{2}} ফোন করব। এই সময়ে অসুবিধা হলে নতুন সময় লিখে উত্তর দিন। - {{3}}
```

### `renewal_confirmation` (Renewal confirmation), Bengali, language code `bn`, draft

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
নমস্কার {{1}}, ধন্যবাদ। আপনার {{2}} (নম্বরের শেষে {{3}}) রিনিউয়াল আমরা পেয়েছি। পলিসির ডকুমেন্ট শীঘ্রই পাঠানো হবে। সাহায্যের জন্য এই মেসেজের উত্তর দিন। - {{4}}
```

### `renewal_quote_details` (Quote details), Bengali, language code `bn`, draft

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `insurer`, {{5}} `premium`, {{6}} `quote_1`, {{7}} `quote_2`, {{8}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
নমস্কার {{1}}, কথামতো আপনার {{2}} (নম্বরের শেষে {{3}}) রিনিউয়ালের অপশনগুলি: এখনকার {{4}} ₹{{5}}; {{6}}; {{7}}। অপশন নম্বর লিখে উত্তর দিন, নাহলে কথামতো আমরা আপনাকে ফোন করব। - {{8}}
```

### `renewal_payment_reminder` (Payment reminder), Bengali, language code `bn`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `payment_link`, {{6}} `insurer`, {{7}} `premium`.

```
নমস্কার {{1}}, {{2}} থেকে জানাচ্ছি। মনে করিয়ে দিচ্ছি: আপনার {{3}} (নম্বরের শেষে {{4}}) ইনস্যুরেন্স রিনিউয়ের পেমেন্ট এখনও বাকি আছে। নিরাপদ লিংক: {{5}}। {{6}}, প্রিমিয়াম ₹{{7}}। পেমেন্ট হয়ে গিয়ে থাকলে এই মেসেজটি উপেক্ষা করুন। আমরা কখনও কল বা চ্যাটে কার্ডের তথ্য, OTP বা পাসওয়ার্ড চাই না।
```

### `renewal_payment_link` (Payment link), Telugu, language code `te`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `payment_link`, {{6}} `insurer`, {{7}} `premium`.

```
నమస్కారం {{1}} గారు, ఇది {{2}}. మీ {{3}} వాహనం (నంబర్ చివర {{4}}) ఇన్సూరెన్స్ రెన్యూ చేయడానికి సురక్షితమైన లింక్: {{5}}. {{6}}, ప్రీమియం ₹{{7}}. కాల్‌లో గానీ చాట్‌లో గానీ మేము కార్డ్ వివరాలు, OTP లేదా పాస్‌వర్డ్ ఎప్పుడూ అడగము.
```

### `renewal_missed_call` (Missed call), Telugu, language code `te`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `expiry_date`.

```
నమస్కారం {{1}} గారు, ఇది {{2}}. {{3}}న ముగిసే మీ వాహన ఇన్సూరెన్స్ రెన్యూవల్ గురించి మీకు కాల్ చేయడానికి ప్రయత్నించాము. ఇదే నంబర్‌కి మాకు తిరిగి కాల్ చేయవచ్చు, లేదా మీకు వీలైన సమయాన్ని రిప్లై చేయండి.
```

### `renewal_callback_confirmation` (Callback confirmation), Telugu, language code `te`, draft

Variables in order: {{1}} `customer_name`, {{2}} `callback_time`, {{3}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
నమస్కారం {{1}} గారు, మాట్లాడినట్టుగా, మీ వాహన ఇన్సూరెన్స్ రెన్యూవల్ గురించి {{2}} మీకు కాల్ చేస్తాము. ఈ సమయం మీకు వీలు కాకపోతే, కొత్త సమయాన్ని రిప్లై చేయండి. - {{3}}
```

### `renewal_confirmation` (Renewal confirmation), Telugu, language code `te`, draft

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
నమస్కారం {{1}} గారు, ధన్యవాదాలు. మీ {{2}} వాహనం (నంబర్ చివర {{3}}) రెన్యూవల్ మాకు అందింది. మీ పాలసీ డాక్యుమెంట్ త్వరలో పంపిస్తాము. సహాయం కోసం ఈ మెసేజ్‌కి రిప్లై చేయండి. - {{4}}
```

### `renewal_quote_details` (Quote details), Telugu, language code `te`, draft

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `insurer`, {{5}} `premium`, {{6}} `quote_1`, {{7}} `quote_2`, {{8}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
నమస్కారం {{1}} గారు, మాట్లాడినట్టుగా, మీ {{2}} వాహనం (నంబర్ చివర {{3}}) రెన్యూవల్ ఆప్షన్లు: ప్రస్తుతం {{4}} ₹{{5}}; {{6}}; {{7}}. ఆప్షన్ నంబర్‌తో రిప్లై చేయండి, లేదా అనుకున్నట్టుగా మేము మీకు కాల్ చేస్తాము. - {{8}}
```

### `renewal_payment_reminder` (Payment reminder), Telugu, language code `te`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `payment_link`, {{6}} `insurer`, {{7}} `premium`.

```
నమస్కారం {{1}} గారు, ఇది {{2}}. గుర్తుచేస్తున్నాము: మీ {{3}} వాహనం (నంబర్ చివర {{4}}) ఇన్సూరెన్స్ రెన్యూవల్ చెల్లింపు ఇంకా పూర్తి కాలేదు. సురక్షితమైన లింక్: {{5}}. {{6}}, ప్రీమియం ₹{{7}}. ఇప్పటికే చెల్లించి ఉంటే, ఈ మెసేజ్‌ను పట్టించుకోకండి. కాల్‌లో గానీ చాట్‌లో గానీ మేము కార్డ్ వివరాలు, OTP లేదా పాస్‌వర్డ్ ఎప్పుడూ అడగము.
```

### `renewal_payment_link` (Payment link), Kannada, language code `kn`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `payment_link`, {{6}} `insurer`, {{7}} `premium`.

```
ನಮಸ್ಕಾರ {{1}} ಅವರೇ, ಇದು {{2}}. ನಿಮ್ಮ {{3}} ವಾಹನದ (ನಂಬರ್ ಕೊನೆಯಲ್ಲಿ {{4}}) ಇನ್ಶೂರೆನ್ಸ್ ರಿನ್ಯೂ ಮಾಡಲು ಸುರಕ್ಷಿತ ಲಿಂಕ್: {{5}}. {{6}}, ಪ್ರೀಮಿಯಂ ₹{{7}}. ಕರೆಯಲ್ಲಾಗಲೀ ಚಾಟ್‌ನಲ್ಲಾಗಲೀ ನಾವು ಕಾರ್ಡ್ ವಿವರ, OTP ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ಎಂದಿಗೂ ಕೇಳುವುದಿಲ್ಲ.
```

### `renewal_missed_call` (Missed call), Kannada, language code `kn`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `expiry_date`.

```
ನಮಸ್ಕಾರ {{1}} ಅವರೇ, ಇದು {{2}}. {{3}}ರಂದು ಮುಗಿಯುವ ನಿಮ್ಮ ವಾಹನ ಇನ್ಶೂರೆನ್ಸ್ ರಿನ್ಯೂವಲ್ ಬಗ್ಗೆ ನಿಮಗೆ ಕರೆ ಮಾಡಲು ಪ್ರಯತ್ನಿಸಿದೆವು. ಇದೇ ನಂಬರ್‌ಗೆ ನಮಗೆ ಮರಳಿ ಕರೆ ಮಾಡಬಹುದು, ಅಥವಾ ನಿಮಗೆ ಅನುಕೂಲವಾದ ಸಮಯವನ್ನು ರಿಪ್ಲೈ ಮಾಡಿ.
```

### `renewal_callback_confirmation` (Callback confirmation), Kannada, language code `kn`, draft

Variables in order: {{1}} `customer_name`, {{2}} `callback_time`, {{3}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
ನಮಸ್ಕಾರ {{1}} ಅವರೇ, ಮಾತನಾಡಿದಂತೆ, ನಿಮ್ಮ ವಾಹನ ಇನ್ಶೂರೆನ್ಸ್ ರಿನ್ಯೂವಲ್ ಬಗ್ಗೆ {{2}} ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತೇವೆ. ಈ ಸಮಯ ಅನುಕೂಲವಾಗದಿದ್ದರೆ, ಹೊಸ ಸಮಯವನ್ನು ರಿಪ್ಲೈ ಮಾಡಿ. - {{3}}
```

### `renewal_confirmation` (Renewal confirmation), Kannada, language code `kn`, draft

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
ನಮಸ್ಕಾರ {{1}} ಅವರೇ, ಧನ್ಯವಾದಗಳು. ನಿಮ್ಮ {{2}} ವಾಹನದ (ನಂಬರ್ ಕೊನೆಯಲ್ಲಿ {{3}}) ರಿನ್ಯೂವಲ್ ನಮಗೆ ತಲುಪಿದೆ. ನಿಮ್ಮ ಪಾಲಿಸಿ ದಾಖಲೆಯನ್ನು ಶೀಘ್ರದಲ್ಲೇ ಕಳುಹಿಸುತ್ತೇವೆ. ಸಹಾಯಕ್ಕಾಗಿ ಈ ಮೆಸೇಜ್‌ಗೆ ರಿಪ್ಲೈ ಮಾಡಿ. - {{4}}
```

### `renewal_quote_details` (Quote details), Kannada, language code `kn`, draft

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `insurer`, {{5}} `premium`, {{6}} `quote_1`, {{7}} `quote_2`, {{8}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
ನಮಸ್ಕಾರ {{1}} ಅವರೇ, ಮಾತನಾಡಿದಂತೆ, ನಿಮ್ಮ {{2}} ವಾಹನದ (ನಂಬರ್ ಕೊನೆಯಲ್ಲಿ {{3}}) ರಿನ್ಯೂವಲ್ ಆಯ್ಕೆಗಳು: ಈಗಿನದು {{4}} ₹{{5}}; {{6}}; {{7}}. ಆಯ್ಕೆ ಸಂಖ್ಯೆಯೊಂದಿಗೆ ರಿಪ್ಲೈ ಮಾಡಿ, ಅಥವಾ ಒಪ್ಪಿದಂತೆ ನಾವು ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತೇವೆ. - {{8}}
```

### `renewal_payment_reminder` (Payment reminder), Kannada, language code `kn`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `payment_link`, {{6}} `insurer`, {{7}} `premium`.

```
ನಮಸ್ಕಾರ {{1}} ಅವರೇ, ಇದು {{2}}. ನೆನಪಿಸುತ್ತಿದ್ದೇವೆ: ನಿಮ್ಮ {{3}} ವಾಹನದ (ನಂಬರ್ ಕೊನೆಯಲ್ಲಿ {{4}}) ಇನ್ಶೂರೆನ್ಸ್ ರಿನ್ಯೂವಲ್ ಪಾವತಿ ಇನ್ನೂ ಬಾಕಿ ಇದೆ. ಸುರಕ್ಷಿತ ಲಿಂಕ್: {{5}}. {{6}}, ಪ್ರೀಮಿಯಂ ₹{{7}}. ಈಗಾಗಲೇ ಪಾವತಿಸಿದ್ದರೆ, ಈ ಸಂದೇಶವನ್ನು ನಿರ್ಲಕ್ಷಿಸಿ. ಕರೆಯಲ್ಲಾಗಲೀ ಚಾಟ್‌ನಲ್ಲಾಗಲೀ ನಾವು ಕಾರ್ಡ್ ವಿವರ, OTP ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ಎಂದಿಗೂ ಕೇಳುವುದಿಲ್ಲ.
```

### `renewal_payment_link` (Payment link), Malayalam, language code `ml`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `payment_link`, {{6}} `insurer`, {{7}} `premium`.

```
നമസ്കാരം {{1}}, ഇത് {{2}} ആണ്. നിങ്ങളുടെ {{3}} വാഹനത്തിന്റെ (നമ്പർ അവസാനം {{4}}) ഇൻഷുറൻസ് പുതുക്കാനുള്ള സുരക്ഷിത ലിങ്ക്: {{5}}. {{6}}, പ്രീമിയം ₹{{7}}. കോളിലോ ചാറ്റിലോ ഞങ്ങൾ ഒരിക്കലും കാർഡ് വിവരങ്ങൾ, OTP, പാസ്‌വേഡ് എന്നിവ ചോദിക്കില്ല.
```

### `renewal_missed_call` (Missed call), Malayalam, language code `ml`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `expiry_date`.

```
നമസ്കാരം {{1}}, ഇത് {{2}} ആണ്. {{3}}-ന് അവസാനിക്കുന്ന നിങ്ങളുടെ വാഹന ഇൻഷുറൻസ് പുതുക്കുന്ന കാര്യത്തിനായി നിങ്ങളെ വിളിക്കാൻ ശ്രമിച്ചു. ഇതേ നമ്പറിൽ ഞങ്ങളെ തിരികെ വിളിക്കാം, അല്ലെങ്കിൽ സൗകര്യമുള്ള സമയം മറുപടിയായി അയയ്ക്കുക.
```

### `renewal_callback_confirmation` (Callback confirmation), Malayalam, language code `ml`, draft

Variables in order: {{1}} `customer_name`, {{2}} `callback_time`, {{3}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
നമസ്കാരം {{1}}, സംസാരിച്ചതുപോലെ, നിങ്ങളുടെ വാഹന ഇൻഷുറൻസ് പുതുക്കുന്ന കാര്യത്തിനായി {{2}} ഞങ്ങൾ വിളിക്കും. ഈ സമയം സൗകര്യമല്ലെങ്കിൽ, പുതിയ സമയം മറുപടിയായി അയയ്ക്കുക. - {{3}}
```

### `renewal_confirmation` (Renewal confirmation), Malayalam, language code `ml`, draft

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
നമസ്കാരം {{1}}, നന്ദി. നിങ്ങളുടെ {{2}} വാഹനത്തിന്റെ (നമ്പർ അവസാനം {{3}}) പുതുക്കൽ ഞങ്ങൾക്ക് ലഭിച്ചു. പോളിസി രേഖ ഉടൻ അയയ്ക്കും. സഹായത്തിന് ഈ മെസേജിന് മറുപടി നൽകുക. - {{4}}
```

### `renewal_quote_details` (Quote details), Malayalam, language code `ml`, draft

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `insurer`, {{5}} `premium`, {{6}} `quote_1`, {{7}} `quote_2`, {{8}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
നമസ്കാരം {{1}}, സംസാരിച്ചതുപോലെ, നിങ്ങളുടെ {{2}} വാഹനത്തിന്റെ (നമ്പർ അവസാനം {{3}}) പുതുക്കൽ ഓപ്ഷനുകൾ: ഇപ്പോഴത്തേത് {{4}} ₹{{5}}; {{6}}; {{7}}. ഓപ്ഷൻ നമ്പർ മറുപടിയായി അയയ്ക്കുക, അല്ലെങ്കിൽ പറഞ്ഞതുപോലെ ഞങ്ങൾ വിളിക്കും. - {{8}}
```

### `renewal_payment_reminder` (Payment reminder), Malayalam, language code `ml`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `payment_link`, {{6}} `insurer`, {{7}} `premium`.

```
നമസ്കാരം {{1}}, ഇത് {{2}} ആണ്. ഓർമ്മപ്പെടുത്തൽ: നിങ്ങളുടെ {{3}} വാഹനത്തിന്റെ (നമ്പർ അവസാനം {{4}}) ഇൻഷുറൻസ് പുതുക്കലിന്റെ പണമടയ്ക്കൽ ഇനിയും ബാക്കിയാണ്. സുരക്ഷിത ലിങ്ക്: {{5}}. {{6}}, പ്രീമിയം ₹{{7}}. ഇതിനകം പണമടച്ചെങ്കിൽ ഈ സന്ദേശം അവഗണിക്കുക. കോളിലോ ചാറ്റിലോ ഞങ്ങൾ ഒരിക്കലും കാർഡ് വിവരങ്ങൾ, OTP, പാസ്‌വേഡ് എന്നിവ ചോദിക്കില്ല.
```

### `renewal_payment_link` (Payment link), Marathi, language code `mr`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `insurer`, {{6}} `premium`, {{7}} `payment_link`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
नमस्कार {{1}}, हा मेसेज {{2}} यांच्याकडून आहे. तुमच्या {{3}} गाडीचा (नंबरचे शेवटचे अंक {{4}}) इन्शुरन्स रिन्यू करण्यासाठी: {{5}}, प्रीमियम ₹{{6}}. आम्ही कॉल किंवा चॅटवर कधीही कार्डची माहिती, OTP किंवा पासवर्ड विचारत नाही. तुमची सुरक्षित लिंक: {{7}}
```

### `renewal_missed_call` (Missed call), Marathi, language code `mr`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `expiry_date`.

```
नमस्कार {{1}}, हा मेसेज {{2}} यांच्याकडून आहे. तुमच्या गाडीचा इन्शुरन्स {{3}}ला रिन्यू करायचा आहे, त्याबद्दल आम्ही तुम्हाला कॉल केला होता. तुम्ही याच नंबरवर आम्हाला कॉल करू शकता, किंवा तुमच्या सोयीची वेळ लिहून उत्तर द्या.
```

### `renewal_callback_confirmation` (Callback confirmation), Marathi, language code `mr`, draft

Variables in order: {{1}} `customer_name`, {{2}} `callback_time`, {{3}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
नमस्कार {{1}}, आपल्या बोलण्याप्रमाणे, तुमच्या गाडीच्या इन्शुरन्स रिन्यूअलबद्दल आम्ही तुम्हाला {{2}} कॉल करू. ही वेळ सोयीची नसेल, तर नवीन वेळ लिहून उत्तर द्या. - {{3}}
```

### `renewal_confirmation` (Renewal confirmation), Marathi, language code `mr`, draft

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
नमस्कार {{1}}, धन्यवाद. तुमच्या {{2}} गाडीचं (नंबरचे शेवटचे अंक {{3}}) रिन्यूअल आम्हाला मिळालं आहे. तुमचा पॉलिसी डॉक्युमेंट लवकरच पाठवला जाईल. मदतीसाठी या मेसेजला उत्तर द्या. - {{4}}
```

### `renewal_quote_details` (Quote details), Marathi, language code `mr`, draft

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `insurer`, {{5}} `premium`, {{6}} `quote_1`, {{7}} `quote_2`, {{8}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
नमस्कार {{1}}, आपल्या बोलण्याप्रमाणे, तुमच्या {{2}} गाडीच्या (नंबरचे शेवटचे अंक {{3}}) रिन्यूअलचे पर्याय: सध्याचा {{4}} ₹{{5}}; {{6}}; {{7}}. पर्यायाचा नंबर लिहून उत्तर द्या, किंवा ठरल्याप्रमाणे आम्ही तुम्हाला कॉल करू. - {{8}}
```

### `renewal_payment_reminder` (Payment reminder), Marathi, language code `mr`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `payment_link`, {{6}} `insurer`, {{7}} `premium`.

```
नमस्कार {{1}}, हा मेसेज {{2}} यांच्याकडून आहे. आठवण: तुमच्या {{3}} गाडीच्या (नंबरचे शेवटचे अंक {{4}}) इन्शुरन्स रिन्यूअलचे पेमेंट अजून बाकी आहे. सुरक्षित लिंक: {{5}}. {{6}}, प्रीमियम ₹{{7}}. पेमेंट झाले असल्यास या मेसेजकडे दुर्लक्ष करा. आम्ही कॉल किंवा चॅटवर कधीही कार्डची माहिती, OTP किंवा पासवर्ड विचारत नाही.
```

### `renewal_payment_link` (Payment link), Gujarati, language code `gu`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `insurer`, {{6}} `premium`, {{7}} `payment_link`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
નમસ્તે {{1}}, આ સંદેશ {{2}} તરફથી છે. આપની {{3}} ગાડીનો (નંબરના છેલ્લા અંક {{4}}) વીમો રિન્યૂ કરવા માટે: {{5}}, પ્રીમિયમ ₹{{6}}. અમે કૉલ કે ચેટ પર ક્યારેય કાર્ડની વિગતો, OTP કે પાસવર્ડ માંગતા નથી. આપની સુરક્ષિત લિંક: {{7}}
```

### `renewal_missed_call` (Missed call), Gujarati, language code `gu`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `expiry_date`.

```
નમસ્તે {{1}}, આ સંદેશ {{2}} તરફથી છે. આપની ગાડીનો વીમો {{3}}ના રોજ પૂરો થાય છે, તેના રિન્યૂઅલ વિશે અમે આપને કૉલ કર્યો હતો. આપ આ જ નંબર પર અમને કૉલ કરી શકો છો, અથવા આપને ફાવે તે સમય લખીને જવાબ આપો.
```

### `renewal_callback_confirmation` (Callback confirmation), Gujarati, language code `gu`, draft

Variables in order: {{1}} `customer_name`, {{2}} `callback_time`, {{3}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
નમસ્તે {{1}}, વાત થયા મુજબ, આપની ગાડીના વીમાના રિન્યૂઅલ વિશે અમે આપને {{2}} કૉલ કરીશું. જો આ સમય ન ફાવે, તો નવો સમય લખીને જવાબ આપો. - {{3}}
```

### `renewal_confirmation` (Renewal confirmation), Gujarati, language code `gu`, draft

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
નમસ્તે {{1}}, આભાર. આપની {{2}} ગાડીનું (નંબરના છેલ્લા અંક {{3}}) રિન્યૂઅલ અમને મળી ગયું છે. આપની પોલિસીનો દસ્તાવેજ ટૂંક સમયમાં મોકલવામાં આવશે. મદદ માટે આ સંદેશનો જવાબ આપો. - {{4}}
```

### `renewal_quote_details` (Quote details), Gujarati, language code `gu`, draft

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `insurer`, {{5}} `premium`, {{6}} `quote_1`, {{7}} `quote_2`, {{8}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
નમસ્તે {{1}}, વાત થયા મુજબ, આપની {{2}} ગાડીના (નંબરના છેલ્લા અંક {{3}}) રિન્યૂઅલના વિકલ્પો: હાલનો {{4}} ₹{{5}}; {{6}}; {{7}}. વિકલ્પ નંબર લખીને જવાબ આપો, અથવા નક્કી થયા મુજબ અમે આપને કૉલ કરીશું. - {{8}}
```

### `renewal_payment_reminder` (Payment reminder), Gujarati, language code `gu`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `payment_link`, {{6}} `insurer`, {{7}} `premium`.

```
નમસ્તે {{1}}, આ સંદેશ {{2}} તરફથી છે. યાદ અપાવીએ: આપની {{3}} ગાડીના (નંબરના છેલ્લા અંક {{4}}) વીમા રિન્યૂઅલનું પેમેન્ટ હજુ બાકી છે. સુરક્ષિત લિંક: {{5}}. {{6}}, પ્રીમિયમ ₹{{7}}. જો પેમેન્ટ થઈ ગયું હોય, તો આ સંદેશને અવગણો. અમે કૉલ કે ચેટ પર ક્યારેય કાર્ડની વિગતો, OTP કે પાસવર્ડ માંગતા નથી.
```

### `renewal_payment_link` (Payment link), Punjabi, language code `pa`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `insurer`, {{6}} `premium`, {{7}} `payment_link`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
ਸਤ ਸ੍ਰੀ ਅਕਾਲ {{1}}, ਇਹ ਸੁਨੇਹਾ {{2}} ਵੱਲੋਂ ਹੈ। ਤੁਹਾਡੀ {{3}} ਗੱਡੀ (ਨੰਬਰ ਦੇ ਆਖ਼ਰੀ ਅੰਕ {{4}}) ਦਾ ਇੰਸ਼ੋਰੈਂਸ ਰੀਨਿਊ ਕਰਨ ਲਈ: {{5}}, ਪ੍ਰੀਮੀਅਮ ₹{{6}}। ਅਸੀਂ ਕਾਲ ਜਾਂ ਚੈਟ ਤੇ ਕਦੇ ਵੀ ਕਾਰਡ ਦੀ ਜਾਣਕਾਰੀ, OTP ਜਾਂ ਪਾਸਵਰਡ ਨਹੀਂ ਮੰਗਦੇ। ਤੁਹਾਡਾ ਸੁਰੱਖਿਅਤ ਲਿੰਕ: {{7}}
```

### `renewal_missed_call` (Missed call), Punjabi, language code `pa`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `expiry_date`.

```
ਸਤ ਸ੍ਰੀ ਅਕਾਲ {{1}}, ਇਹ ਸੁਨੇਹਾ {{2}} ਵੱਲੋਂ ਹੈ। ਤੁਹਾਡੀ ਗੱਡੀ ਦਾ ਇੰਸ਼ੋਰੈਂਸ {{3}} ਨੂੰ ਖ਼ਤਮ ਹੋ ਰਿਹਾ ਹੈ, ਇਸਦੀ ਰੀਨਿਊਅਲ ਬਾਰੇ ਅਸੀਂ ਤੁਹਾਨੂੰ ਕਾਲ ਕੀਤੀ ਸੀ। ਤੁਸੀਂ ਇਸੇ ਨੰਬਰ ਤੇ ਸਾਨੂੰ ਕਾਲ ਕਰੋ, ਜਾਂ ਆਪਣੀ ਸਹੂਲਤ ਦਾ ਸਮਾਂ ਲਿਖ ਕੇ ਜਵਾਬ ਦਿਓ।
```

### `renewal_callback_confirmation` (Callback confirmation), Punjabi, language code `pa`, draft

Variables in order: {{1}} `customer_name`, {{2}} `callback_time`, {{3}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
ਸਤ ਸ੍ਰੀ ਅਕਾਲ {{1}}, ਗੱਲਬਾਤ ਮੁਤਾਬਕ, ਅਸੀਂ ਤੁਹਾਡੀ ਗੱਡੀ ਦੇ ਇੰਸ਼ੋਰੈਂਸ ਰੀਨਿਊਅਲ ਬਾਰੇ ਤੁਹਾਨੂੰ {{2}} ਕਾਲ ਕਰਾਂਗੇ। ਜੇ ਇਹ ਸਮਾਂ ਠੀਕ ਨਹੀਂ, ਤਾਂ ਨਵਾਂ ਸਮਾਂ ਲਿਖ ਕੇ ਜਵਾਬ ਦਿਓ। - {{3}}
```

### `renewal_confirmation` (Renewal confirmation), Punjabi, language code `pa`, draft

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
ਸਤ ਸ੍ਰੀ ਅਕਾਲ {{1}}, ਧੰਨਵਾਦ। ਤੁਹਾਡੀ {{2}} ਗੱਡੀ (ਨੰਬਰ ਦੇ ਆਖ਼ਰੀ ਅੰਕ {{3}}) ਦੀ ਰੀਨਿਊਅਲ ਸਾਨੂੰ ਮਿਲ ਗਈ ਹੈ। ਤੁਹਾਡੀ ਪਾਲਿਸੀ ਦਾ ਦਸਤਾਵੇਜ਼ ਜਲਦੀ ਭੇਜਿਆ ਜਾਵੇਗਾ। ਮਦਦ ਲਈ ਇਸ ਸੁਨੇਹੇ ਦਾ ਜਵਾਬ ਦਿਓ। - {{4}}
```

### `renewal_quote_details` (Quote details), Punjabi, language code `pa`, draft

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `insurer`, {{5}} `premium`, {{6}} `quote_1`, {{7}} `quote_2`, {{8}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
ਸਤ ਸ੍ਰੀ ਅਕਾਲ {{1}}, ਗੱਲਬਾਤ ਮੁਤਾਬਕ, ਤੁਹਾਡੀ {{2}} ਗੱਡੀ (ਨੰਬਰ ਦੇ ਆਖ਼ਰੀ ਅੰਕ {{3}}) ਦੀ ਰੀਨਿਊਅਲ ਦੇ ਆਪਸ਼ਨ: ਮੌਜੂਦਾ {{4}} ₹{{5}}; {{6}}; {{7}}। ਆਪਸ਼ਨ ਨੰਬਰ ਲਿਖ ਕੇ ਜਵਾਬ ਦਿਓ, ਜਾਂ ਤੈਅ ਸਮੇਂ ਤੇ ਅਸੀਂ ਤੁਹਾਨੂੰ ਕਾਲ ਕਰਾਂਗੇ। - {{8}}
```

### `renewal_payment_reminder` (Payment reminder), Punjabi, language code `pa`, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `payment_link`, {{6}} `insurer`, {{7}} `premium`.

```
ਸਤ ਸ੍ਰੀ ਅਕਾਲ {{1}}, ਇਹ ਸੁਨੇਹਾ {{2}} ਵੱਲੋਂ ਹੈ। ਯਾਦ ਕਰਵਾ ਰਹੇ ਹਾਂ: ਤੁਹਾਡੀ {{3}} ਗੱਡੀ (ਨੰਬਰ ਦੇ ਆਖ਼ਰੀ ਅੰਕ {{4}}) ਦੇ ਇੰਸ਼ੋਰੈਂਸ ਰੀਨਿਊਅਲ ਦੀ ਪੇਮੈਂਟ ਹਾਲੇ ਬਾਕੀ ਹੈ। ਸੁਰੱਖਿਅਤ ਲਿੰਕ: {{5}}। {{6}}, ਪ੍ਰੀਮੀਅਮ ₹{{7}}। ਜੇ ਪੇਮੈਂਟ ਹੋ ਚੁੱਕੀ ਹੈ, ਤਾਂ ਇਸ ਸੁਨੇਹੇ ਨੂੰ ਨਜ਼ਰਅੰਦਾਜ਼ ਕਰੋ। ਅਸੀਂ ਕਾਲ ਜਾਂ ਚੈਟ ਤੇ ਕਦੇ ਵੀ ਕਾਰਡ ਦੀ ਜਾਣਕਾਰੀ, OTP ਜਾਂ ਪਾਸਵਰਡ ਨਹੀਂ ਮੰਗਦੇ।
```

### `renewal_payment_link` (Payment link), Odia, no WhatsApp language code, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `payment_link`, {{6}} `insurer`, {{7}} `premium`.

```
ନମସ୍କାର {{1}}, {{2}} ତରଫରୁ। ଆପଣଙ୍କ {{3}} (ନମ୍ବର ଶେଷରେ {{4}}) ଇନସ୍ୟୁରାନ୍ସ ରିନ୍ୟୁ କରିବା ପାଇଁ ସୁରକ୍ଷିତ ଲିଙ୍କ: {{5}}। {{6}}, ପ୍ରିମିୟମ ₹{{7}}। ଆମେ କଲ କିମ୍ବା ଚାଟରେ କେବେ ବି କାର୍ଡ ବିବରଣୀ, OTP କିମ୍ବା ପାସୱାର୍ଡ ମାଗୁନାହିଁ।
```

### `renewal_missed_call` (Missed call), Odia, no WhatsApp language code, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `expiry_date`.

```
ନମସ୍କାର {{1}}, {{2}} ତରଫରୁ। {{3}} ତାରିଖରେ ଶେଷ ହେଉଥିବା ଆପଣଙ୍କ ଗାଡ଼ି ଇନସ୍ୟୁରାନ୍ସ ରିନ୍ୟୁ ବିଷୟରେ ଆମେ ଆପଣଙ୍କୁ ଫୋନ୍ କରିବାକୁ ଚେଷ୍ଟା କରିଥିଲୁ। ଏହି ନମ୍ବରରେ ଆମକୁ ଫୋନ୍ କରିପାରିବେ, କିମ୍ବା ଆପଣଙ୍କ ସୁବିଧା ସମୟ ଲେଖି ଉତ୍ତର ଦିଅନ୍ତୁ।
```

### `renewal_callback_confirmation` (Callback confirmation), Odia, no WhatsApp language code, draft

Variables in order: {{1}} `customer_name`, {{2}} `callback_time`, {{3}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
ନମସ୍କାର {{1}}, କଥା ହୋଇଥିବା ଅନୁସାରେ ଆପଣଙ୍କ ଗାଡ଼ି ଇନସ୍ୟୁରାନ୍ସ ରିନ୍ୟୁ ବିଷୟରେ ଆମେ {{2}} ଆପଣଙ୍କୁ ଫୋନ୍ କରିବୁ। ଏହି ସମୟ ସୁବିଧା ନ ହେଲେ ନୂଆ ସମୟ ଲେଖି ଉତ୍ତର ଦିଅନ୍ତୁ। - {{3}}
```

### `renewal_confirmation` (Renewal confirmation), Odia, no WhatsApp language code, draft

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
ନମସ୍କାର {{1}}, ଧନ୍ୟବାଦ। ଆପଣଙ୍କ {{2}} (ନମ୍ବର ଶେଷରେ {{3}}) ରିନ୍ୟୁ ଆମକୁ ମିଳିଛି। ପଲିସି ଡକ୍ୟୁମେଣ୍ଟ ଶୀଘ୍ର ପଠାଯିବ। ସାହାଯ୍ୟ ପାଇଁ ଏହି ମେସେଜର ଉତ୍ତର ଦିଅନ୍ତୁ। - {{4}}
```

### `renewal_quote_details` (Quote details), Odia, no WhatsApp language code, draft

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `insurer`, {{5}} `premium`, {{6}} `quote_1`, {{7}} `quote_2`, {{8}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
ନମସ୍କାର {{1}}, କଥା ହୋଇଥିବା ଅନୁସାରେ ଆପଣଙ୍କ {{2}} (ନମ୍ବର ଶେଷରେ {{3}}) ରିନ୍ୟୁ ପାଇଁ ଅପସନଗୁଡ଼ିକ: ବର୍ତ୍ତମାନର {{4}} ₹{{5}}; {{6}}; {{7}}। ଅପସନ ନମ୍ବର ଲେଖି ଉତ୍ତର ଦିଅନ୍ତୁ, ନହେଲେ କଥା ହୋଇଥିବା ଅନୁସାରେ ଆମେ ଆପଣଙ୍କୁ ଫୋନ୍ କରିବୁ। - {{8}}
```

### `renewal_payment_reminder` (Payment reminder), Odia, no WhatsApp language code, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `payment_link`, {{6}} `insurer`, {{7}} `premium`.

```
ନମସ୍କାର {{1}}, {{2}} ତରଫରୁ। ମନେ ପକାଇ ଦେଉଛୁ: ଆପଣଙ୍କ {{3}} (ନମ୍ବର ଶେଷରେ {{4}}) ଇନସ୍ୟୁରାନ୍ସ ରିନ୍ୟୁ ପେମେଣ୍ଟ ଏବେ ବି ବାକି ଅଛି। ସୁରକ୍ଷିତ ଲିଙ୍କ: {{5}}। {{6}}, ପ୍ରିମିୟମ ₹{{7}}। ପେମେଣ୍ଟ ହୋଇସାରିଥିଲେ ଏହି ମେସେଜକୁ ଧ୍ୟାନ ଦିଅନ୍ତୁ ନାହିଁ। ଆମେ କଲ କିମ୍ବା ଚାଟରେ କେବେ ବି କାର୍ଡ ବିବରଣୀ, OTP କିମ୍ବା ପାସୱାର୍ଡ ମାଗୁନାହିଁ।
```

### `renewal_payment_link` (Payment link), Assamese, no WhatsApp language code, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `payment_link`, {{6}} `insurer`, {{7}} `premium`.

```
নমস্কাৰ {{1}}, এইটো {{2}} কোম্পানীৰ বাৰ্তা। আপোনাৰ {{3}} (নম্বৰৰ শেষত {{4}}) বীমা ৰিনিউ কৰিবলৈ সুৰক্ষিত লিংক: {{5}}। {{6}}, প্ৰিমিয়াম ₹{{7}}। আমি কেতিয়াও কল বা চেটত কাৰ্ডৰ বিৱৰণ, OTP বা পাছৱৰ্ড নিবিচাৰোঁ।
```

### `renewal_missed_call` (Missed call), Assamese, no WhatsApp language code, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `expiry_date`.

```
নমস্কাৰ {{1}}, এইটো {{2}} কোম্পানীৰ বাৰ্তা। {{3}} তাৰিখে শেষ হ’বলগীয়া আপোনাৰ গাড়ীৰ বীমা ৰিনিউৰ বিষয়ে আমি আপোনাক ফোন কৰিবলৈ চেষ্টা কৰিছিলোঁ। এই নম্বৰতে আমাক ফোন কৰিব পাৰে, নহ’লে আপোনাৰ সুবিধাজনক সময়টো লিখি উত্তৰ দিয়ক।
```

### `renewal_callback_confirmation` (Callback confirmation), Assamese, no WhatsApp language code, draft

Variables in order: {{1}} `customer_name`, {{2}} `callback_time`, {{3}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
নমস্কাৰ {{1}}, কথা হোৱা মতে আপোনাৰ গাড়ীৰ বীমা ৰিনিউৰ বিষয়ে আমি আপোনাক {{2}} ফোন কৰিম। এই সময়ত অসুবিধা হ’লে নতুন সময় লিখি উত্তৰ দিয়ক। - {{3}}
```

### `renewal_confirmation` (Renewal confirmation), Assamese, no WhatsApp language code, draft

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
নমস্কাৰ {{1}}, ধন্যবাদ। আপোনাৰ {{2}} (নম্বৰৰ শেষত {{3}}) ৰিনিউ আমি পাইছোঁ। পলিচিৰ নথি সোনকালে পঠিয়াই দিয়া হ’ব। সহায়ৰ বাবে এই বাৰ্তাৰ উত্তৰ দিয়ক। - {{4}}
```

### `renewal_quote_details` (Quote details), Assamese, no WhatsApp language code, draft

Variables in order: {{1}} `customer_name`, {{2}} `vehicle`, {{3}} `registration_last4`, {{4}} `insurer`, {{5}} `premium`, {{6}} `quote_1`, {{7}} `quote_2`, {{8}} `broker_name`.

Check before registering: the wording ends with a variable; Meta may refuse it.

```
নমস্কাৰ {{1}}, কথা হোৱা মতে আপোনাৰ {{2}} (নম্বৰৰ শেষত {{3}}) ৰিনিউৰ বিকল্পসমূহ: বৰ্তমান {{4}} ₹{{5}}; {{6}}; {{7}}। বিকল্পৰ নম্বৰটো লিখি উত্তৰ দিয়ক, নহ’লে কথা হোৱা মতে আমি আপোনাক ফোন কৰিম। - {{8}}
```

### `renewal_payment_reminder` (Payment reminder), Assamese, no WhatsApp language code, draft

Variables in order: {{1}} `customer_name`, {{2}} `broker_name`, {{3}} `vehicle`, {{4}} `registration_last4`, {{5}} `payment_link`, {{6}} `insurer`, {{7}} `premium`.

```
নমস্কাৰ {{1}}, এইটো {{2}} কোম্পানীৰ বাৰ্তা। সোঁৱৰাই দিছোঁ: আপোনাৰ {{3}} (নম্বৰৰ শেষত {{4}}) বীমা ৰিনিউৰ পেমেণ্ট এতিয়াও বাকী আছে। সুৰক্ষিত লিংক: {{5}}। {{6}}, প্ৰিমিয়াম ₹{{7}}। পেমেণ্ট হৈ গৈছে যদি এই বাৰ্তাটো আওকাণ কৰক। আমি কেতিয়াও কল বা চেটত কাৰ্ডৰ বিৱৰণ, OTP বা পাছৱৰ্ড নিবিচাৰোঁ।
```

## SMS (DLT content templates)

Template type: Service Implicit (transactional service messages to existing customers). Each `{#var#}` takes one variable, in the order listed for the WhatsApp template of the same name and language. Register each template under the sender id (header) set in `SMS_SENDER_ID`, enter the template id DLT gives you in the SMS gateway settings file (see docs/OPERATIONS.md), and have the payment page address whitelisted for SMS (TRAI direction of 20 August 2024). Keep in mind that some operators limit one `{#var#}` to 30 characters; a long payment link address may need a shorter address from the payment provider.

### Payment link, English

```
Hello {#var#}, this is {#var#}. Here is your secure link to renew insurance for your {#var#} (ending {#var#}), {#var#}, premium ₹{#var#}: {#var#}. We never ask for card details, OTP or passwords on calls or chat.
```

### Missed call, English

```
Hello {#var#}, this is {#var#}. We tried to reach you about your vehicle insurance renewal due on {#var#}. You can call us back on this number, or reply with a time that suits you.
```

### Callback confirmation, English

```
Hello {#var#}, as discussed, we will call you on {#var#} about your vehicle insurance renewal. If this time does not suit you, reply with a new time. - {#var#}
```

### Renewal confirmation, English

```
Hello {#var#}, thank you. Your renewal for {#var#} (ending {#var#}) has been received. Your policy document will be shared shortly. For help, reply to this message. - {#var#}
```

### Quote details, English

```
Hello {#var#}, as discussed, your renewal options for {#var#} (ending {#var#}): current {#var#} ₹{#var#}; {#var#}; {#var#}. Reply with an option number, or we will call you as agreed. - {#var#}
```

### Payment reminder, English

```
Hello {#var#}, this is {#var#}. A reminder: the payment to renew insurance for your {#var#} (ending {#var#}), {#var#}, premium ₹{#var#}, is still open. Your secure link: {#var#}. If you have already paid, please ignore this message. We never ask for card details, OTP or passwords on calls or chat.
```

### Payment link, Tamil

```
வணக்கம் {#var#}, இது {#var#}. உங்கள் {#var#} ({#var#} முடிவு) வாகன காப்பீட்டைப் புதுப்பிக்க பாதுகாப்பான லிங்க்: {#var#}. {#var#}, பிரீமியம் ரூ {#var#}. அழைப்பிலோ சாட்டிலோ கார்டு விவரம், OTP, கடவுச்சொல் நாங்கள் கேட்க மாட்டோம்.
```

### Missed call, Tamil

```
வணக்கம் {#var#}, இது {#var#}. {#var#} அன்று முடியும் உங்கள் வாகன காப்பீடு புதுப்பிப்பு பற்றி உங்களை அழைக்க முயன்றோம். இதே எண்ணில் எங்களை அழைக்கலாம், அல்லது உங்களுக்கு வசதியான நேரத்தை பதிலளிக்கவும்.
```

### Callback confirmation, Tamil

```
வணக்கம் {#var#}, பேசியபடி, உங்கள் வாகன காப்பீடு புதுப்பிப்பு பற்றி {#var#} அழைக்கிறோம். இந்த நேரம் வசதியில்லை என்றால் புதிய நேரத்தை பதிலளிக்கவும். - {#var#}
```

### Renewal confirmation, Tamil

```
வணக்கம் {#var#}, நன்றி. உங்கள் {#var#} ({#var#} முடிவு) புதுப்பிப்பு பெறப்பட்டது. பாலிசி ஆவணம் விரைவில் பகிரப்படும். உதவிக்கு இந்த செய்திக்குப் பதிலளிக்கவும். - {#var#}
```

### Quote details, Tamil

```
வணக்கம் {#var#}, பேசியபடி, உங்கள் {#var#} ({#var#} முடிவு) புதுப்பிப்பு வாய்ப்புகள்: தற்போது {#var#} ரூ {#var#}; {#var#}; {#var#}. வாய்ப்பு எண்ணைப் பதிலளிக்கவும். - {#var#}
```

### Payment reminder, Tamil

```
வணக்கம் {#var#}, இது {#var#}. நினைவூட்டல்: உங்கள் {#var#} ({#var#} முடிவு) வாகன காப்பீட்டுப் புதுப்பிப்புக்கான கட்டணம் இன்னும் செலுத்தப்படவில்லை. பாதுகாப்பான லிங்க்: {#var#}. {#var#}, பிரீமியம் ரூ {#var#}. ஏற்கனவே செலுத்தியிருந்தால் இந்தச் செய்தியைப் புறக்கணிக்கவும். அழைப்பிலோ சாட்டிலோ கார்டு விவரம், OTP, கடவுச்சொல் நாங்கள் கேட்க மாட்டோம்.
```

### Payment link, Hindi, draft

```
नमस्ते {#var#}, यह मैसेज {#var#} की तरफ़ से है। आपकी {#var#} गाड़ी (नंबर के आखिरी अंक {#var#}) का इंश्योरेंस रिन्यू करने के लिए: {#var#}, प्रीमियम ₹{#var#}। हम कॉल या चैट पर कभी भी कार्ड की डिटेल्स, OTP या पासवर्ड नहीं माँगते। आपका सुरक्षित लिंक: {#var#}
```

### Missed call, Hindi, draft

```
नमस्ते {#var#}, यह मैसेज {#var#} की तरफ़ से है। आपकी गाड़ी का इंश्योरेंस {#var#} को रिन्यू होना है, इसी बारे में हमने आपको कॉल किया था। आप इसी नंबर पर हमें वापस कॉल करें, या जवाब में अपनी सुविधा का समय लिखकर भेज दें।
```

### Callback confirmation, Hindi, draft

```
नमस्ते {#var#}, जैसी बात हुई थी, हम आपकी गाड़ी के इंश्योरेंस रिन्यूअल के बारे में आपको {#var#} कॉल करेंगे। अगर यह समय ठीक नहीं है, तो जवाब में नया समय लिखकर भेज दें। - {#var#}
```

### Renewal confirmation, Hindi, draft

```
नमस्ते {#var#}, धन्यवाद। आपकी {#var#} गाड़ी (नंबर के आखिरी अंक {#var#}) का रिन्यूअल हमें मिल गया है। आपकी पॉलिसी का डॉक्यूमेंट जल्द ही भेजा जाएगा। मदद के लिए इस मैसेज का जवाब दें। - {#var#}
```

### Quote details, Hindi, draft

```
नमस्ते {#var#}, जैसी बात हुई थी, आपकी {#var#} गाड़ी (नंबर के आखिरी अंक {#var#}) के रिन्यूअल ऑप्शन: अभी वाला {#var#} ₹{#var#}; {#var#}; {#var#}। ऑप्शन नंबर लिखकर जवाब दें, या तय समय पर हम आपको कॉल करेंगे। - {#var#}
```

### Payment reminder, Hindi, draft

```
नमस्ते {#var#}, यह मैसेज {#var#} की तरफ़ से है। याद दिला दें: आपकी {#var#} गाड़ी (नंबर के आखिरी अंक {#var#}) के इंश्योरेंस रिन्यूअल का पेमेंट अभी बाकी है। सुरक्षित लिंक: {#var#}। {#var#}, प्रीमियम ₹{#var#}। अगर पेमेंट हो चुका है, तो इस मैसेज को अनदेखा करें। हम कॉल या चैट पर कभी भी कार्ड की डिटेल्स, OTP या पासवर्ड नहीं माँगते।
```

### Payment link, Hinglish, draft

```
Namaste {#var#}, yeh message {#var#} ki taraf se hai. Aapki gaadi ({#var#}, number ending {#var#}) ka insurance renew karne ke liye: {#var#}, premium ₹{#var#}. Hum call ya chat pe kabhi bhi card details, OTP ya password nahi maangte. Aapka secure link: {#var#}
```

### Missed call, Hinglish, draft

```
Namaste {#var#}, yeh message {#var#} ki taraf se hai. Aapki gaadi ka insurance {#var#} ko renew hona hai, isi ke liye humne aapko call kiya tha. Aap isi number pe humein call back kar sakte hain, ya reply mein apna convenient time bhej dijiye.
```

### Callback confirmation, Hinglish, draft

```
Namaste {#var#}, baat ke mutabik hum aapko {#var#} aapki gaadi ke insurance renewal ke liye call karenge. Agar yeh time theek nahi hai, toh reply mein naya time bhej dijiye. - {#var#}
```

### Renewal confirmation, Hinglish, draft

```
Namaste {#var#}, thank you. Aapki gaadi ({#var#}, number ending {#var#}) ka renewal humein mil gaya hai. Aapka policy document jald hi bheja jayega. Kisi bhi help ke liye is message ka reply kijiye. - {#var#}
```

### Quote details, Hinglish, draft

```
Namaste {#var#}, baat ke mutabik, aapki gaadi ({#var#}, number ending {#var#}) ke renewal options: abhi wala {#var#} ₹{#var#}; {#var#}; {#var#}. Option number reply kijiye, ya tay time pe hum aapko call karenge. - {#var#}
```

### Payment reminder, Hinglish, draft

```
Namaste {#var#}, yeh message {#var#} ki taraf se hai. Ek reminder: aapki gaadi ({#var#}, number ending {#var#}) ke insurance renewal ka payment abhi baaki hai, {#var#}, premium ₹{#var#}. Aapka secure link: {#var#}. Agar payment ho chuka hai, toh is message ko ignore kar dijiye. Hum call ya chat pe kabhi bhi card details, OTP ya password nahi maangte.
```

### Payment link, Bengali, draft

```
নমস্কার {#var#}, {#var#} থেকে জানাচ্ছি। আপনার {#var#} (নম্বরের শেষে {#var#}) ইনস্যুরেন্স রিনিউ করার নিরাপদ লিংক: {#var#}। {#var#}, প্রিমিয়াম ₹{#var#}। আমরা কখনও কল বা চ্যাটে কার্ডের তথ্য, OTP বা পাসওয়ার্ড চাই না।
```

### Missed call, Bengali, draft

```
নমস্কার {#var#}, {#var#} থেকে জানাচ্ছি। {#var#} তারিখে আপনার গাড়ির ইনস্যুরেন্সের মেয়াদ শেষ হচ্ছে, তার রিনিউয়ালের ব্যাপারে আমরা আপনাকে ফোন করার চেষ্টা করেছিলাম। এই নম্বরে আমাদের ফোন করতে পারেন, অথবা আপনার সুবিধামতো সময় লিখে উত্তর দিন।
```

### Callback confirmation, Bengali, draft

```
নমস্কার {#var#}, কথামতো আপনার গাড়ির ইনস্যুরেন্স রিনিউয়ালের ব্যাপারে আমরা আপনাকে {#var#} ফোন করব। এই সময়ে অসুবিধা হলে নতুন সময় লিখে উত্তর দিন। - {#var#}
```

### Renewal confirmation, Bengali, draft

```
নমস্কার {#var#}, ধন্যবাদ। আপনার {#var#} (নম্বরের শেষে {#var#}) রিনিউয়াল আমরা পেয়েছি। পলিসির ডকুমেন্ট শীঘ্রই পাঠানো হবে। সাহায্যের জন্য এই মেসেজের উত্তর দিন। - {#var#}
```

### Quote details, Bengali, draft

```
নমস্কার {#var#}, কথামতো আপনার {#var#} (নম্বরের শেষে {#var#}) রিনিউয়ালের অপশনগুলি: এখনকার {#var#} ₹{#var#}; {#var#}; {#var#}। অপশন নম্বর লিখে উত্তর দিন, নাহলে কথামতো আমরা আপনাকে ফোন করব। - {#var#}
```

### Payment reminder, Bengali, draft

```
নমস্কার {#var#}, {#var#} থেকে জানাচ্ছি। মনে করিয়ে দিচ্ছি: আপনার {#var#} (নম্বরের শেষে {#var#}) ইনস্যুরেন্স রিনিউয়ের পেমেন্ট এখনও বাকি আছে। নিরাপদ লিংক: {#var#}। {#var#}, প্রিমিয়াম ₹{#var#}। পেমেন্ট হয়ে গিয়ে থাকলে এই মেসেজটি উপেক্ষা করুন। আমরা কখনও কল বা চ্যাটে কার্ডের তথ্য, OTP বা পাসওয়ার্ড চাই না।
```

### Payment link, Telugu, draft

```
నమస్కారం {#var#} గారు, ఇది {#var#}. మీ {#var#} వాహనం (నంబర్ చివర {#var#}) ఇన్సూరెన్స్ రెన్యూ చేయడానికి సురక్షితమైన లింక్: {#var#}. {#var#}, ప్రీమియం ₹{#var#}. కాల్‌లో గానీ చాట్‌లో గానీ మేము కార్డ్ వివరాలు, OTP లేదా పాస్‌వర్డ్ ఎప్పుడూ అడగము.
```

### Missed call, Telugu, draft

```
నమస్కారం {#var#} గారు, ఇది {#var#}. {#var#}న ముగిసే మీ వాహన ఇన్సూరెన్స్ రెన్యూవల్ గురించి మీకు కాల్ చేయడానికి ప్రయత్నించాము. ఇదే నంబర్‌కి మాకు తిరిగి కాల్ చేయవచ్చు, లేదా మీకు వీలైన సమయాన్ని రిప్లై చేయండి.
```

### Callback confirmation, Telugu, draft

```
నమస్కారం {#var#} గారు, మాట్లాడినట్టుగా, మీ వాహన ఇన్సూరెన్స్ రెన్యూవల్ గురించి {#var#} మీకు కాల్ చేస్తాము. ఈ సమయం మీకు వీలు కాకపోతే, కొత్త సమయాన్ని రిప్లై చేయండి. - {#var#}
```

### Renewal confirmation, Telugu, draft

```
నమస్కారం {#var#} గారు, ధన్యవాదాలు. మీ {#var#} వాహనం (నంబర్ చివర {#var#}) రెన్యూవల్ మాకు అందింది. మీ పాలసీ డాక్యుమెంట్ త్వరలో పంపిస్తాము. సహాయం కోసం ఈ మెసేజ్‌కి రిప్లై చేయండి. - {#var#}
```

### Quote details, Telugu, draft

```
నమస్కారం {#var#} గారు, మాట్లాడినట్టుగా, మీ {#var#} వాహనం (నంబర్ చివర {#var#}) రెన్యూవల్ ఆప్షన్లు: ప్రస్తుతం {#var#} ₹{#var#}; {#var#}; {#var#}. ఆప్షన్ నంబర్‌తో రిప్లై చేయండి, లేదా అనుకున్నట్టుగా మేము మీకు కాల్ చేస్తాము. - {#var#}
```

### Payment reminder, Telugu, draft

```
నమస్కారం {#var#} గారు, ఇది {#var#}. గుర్తుచేస్తున్నాము: మీ {#var#} వాహనం (నంబర్ చివర {#var#}) ఇన్సూరెన్స్ రెన్యూవల్ చెల్లింపు ఇంకా పూర్తి కాలేదు. సురక్షితమైన లింక్: {#var#}. {#var#}, ప్రీమియం ₹{#var#}. ఇప్పటికే చెల్లించి ఉంటే, ఈ మెసేజ్‌ను పట్టించుకోకండి. కాల్‌లో గానీ చాట్‌లో గానీ మేము కార్డ్ వివరాలు, OTP లేదా పాస్‌వర్డ్ ఎప్పుడూ అడగము.
```

### Payment link, Kannada, draft

```
ನಮಸ್ಕಾರ {#var#} ಅವರೇ, ಇದು {#var#}. ನಿಮ್ಮ {#var#} ವಾಹನದ (ನಂಬರ್ ಕೊನೆಯಲ್ಲಿ {#var#}) ಇನ್ಶೂರೆನ್ಸ್ ರಿನ್ಯೂ ಮಾಡಲು ಸುರಕ್ಷಿತ ಲಿಂಕ್: {#var#}. {#var#}, ಪ್ರೀಮಿಯಂ ₹{#var#}. ಕರೆಯಲ್ಲಾಗಲೀ ಚಾಟ್‌ನಲ್ಲಾಗಲೀ ನಾವು ಕಾರ್ಡ್ ವಿವರ, OTP ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ಎಂದಿಗೂ ಕೇಳುವುದಿಲ್ಲ.
```

### Missed call, Kannada, draft

```
ನಮಸ್ಕಾರ {#var#} ಅವರೇ, ಇದು {#var#}. {#var#}ರಂದು ಮುಗಿಯುವ ನಿಮ್ಮ ವಾಹನ ಇನ್ಶೂರೆನ್ಸ್ ರಿನ್ಯೂವಲ್ ಬಗ್ಗೆ ನಿಮಗೆ ಕರೆ ಮಾಡಲು ಪ್ರಯತ್ನಿಸಿದೆವು. ಇದೇ ನಂಬರ್‌ಗೆ ನಮಗೆ ಮರಳಿ ಕರೆ ಮಾಡಬಹುದು, ಅಥವಾ ನಿಮಗೆ ಅನುಕೂಲವಾದ ಸಮಯವನ್ನು ರಿಪ್ಲೈ ಮಾಡಿ.
```

### Callback confirmation, Kannada, draft

```
ನಮಸ್ಕಾರ {#var#} ಅವರೇ, ಮಾತನಾಡಿದಂತೆ, ನಿಮ್ಮ ವಾಹನ ಇನ್ಶೂರೆನ್ಸ್ ರಿನ್ಯೂವಲ್ ಬಗ್ಗೆ {#var#} ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತೇವೆ. ಈ ಸಮಯ ಅನುಕೂಲವಾಗದಿದ್ದರೆ, ಹೊಸ ಸಮಯವನ್ನು ರಿಪ್ಲೈ ಮಾಡಿ. - {#var#}
```

### Renewal confirmation, Kannada, draft

```
ನಮಸ್ಕಾರ {#var#} ಅವರೇ, ಧನ್ಯವಾದಗಳು. ನಿಮ್ಮ {#var#} ವಾಹನದ (ನಂಬರ್ ಕೊನೆಯಲ್ಲಿ {#var#}) ರಿನ್ಯೂವಲ್ ನಮಗೆ ತಲುಪಿದೆ. ನಿಮ್ಮ ಪಾಲಿಸಿ ದಾಖಲೆಯನ್ನು ಶೀಘ್ರದಲ್ಲೇ ಕಳುಹಿಸುತ್ತೇವೆ. ಸಹಾಯಕ್ಕಾಗಿ ಈ ಮೆಸೇಜ್‌ಗೆ ರಿಪ್ಲೈ ಮಾಡಿ. - {#var#}
```

### Quote details, Kannada, draft

```
ನಮಸ್ಕಾರ {#var#} ಅವರೇ, ಮಾತನಾಡಿದಂತೆ, ನಿಮ್ಮ {#var#} ವಾಹನದ (ನಂಬರ್ ಕೊನೆಯಲ್ಲಿ {#var#}) ರಿನ್ಯೂವಲ್ ಆಯ್ಕೆಗಳು: ಈಗಿನದು {#var#} ₹{#var#}; {#var#}; {#var#}. ಆಯ್ಕೆ ಸಂಖ್ಯೆಯೊಂದಿಗೆ ರಿಪ್ಲೈ ಮಾಡಿ, ಅಥವಾ ಒಪ್ಪಿದಂತೆ ನಾವು ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತೇವೆ. - {#var#}
```

### Payment reminder, Kannada, draft

```
ನಮಸ್ಕಾರ {#var#} ಅವರೇ, ಇದು {#var#}. ನೆನಪಿಸುತ್ತಿದ್ದೇವೆ: ನಿಮ್ಮ {#var#} ವಾಹನದ (ನಂಬರ್ ಕೊನೆಯಲ್ಲಿ {#var#}) ಇನ್ಶೂರೆನ್ಸ್ ರಿನ್ಯೂವಲ್ ಪಾವತಿ ಇನ್ನೂ ಬಾಕಿ ಇದೆ. ಸುರಕ್ಷಿತ ಲಿಂಕ್: {#var#}. {#var#}, ಪ್ರೀಮಿಯಂ ₹{#var#}. ಈಗಾಗಲೇ ಪಾವತಿಸಿದ್ದರೆ, ಈ ಸಂದೇಶವನ್ನು ನಿರ್ಲಕ್ಷಿಸಿ. ಕರೆಯಲ್ಲಾಗಲೀ ಚಾಟ್‌ನಲ್ಲಾಗಲೀ ನಾವು ಕಾರ್ಡ್ ವಿವರ, OTP ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ಎಂದಿಗೂ ಕೇಳುವುದಿಲ್ಲ.
```

### Payment link, Malayalam, draft

```
നമസ്കാരം {#var#}, ഇത് {#var#} ആണ്. നിങ്ങളുടെ {#var#} വാഹനത്തിന്റെ (നമ്പർ അവസാനം {#var#}) ഇൻഷുറൻസ് പുതുക്കാനുള്ള സുരക്ഷിത ലിങ്ക്: {#var#}. {#var#}, പ്രീമിയം ₹{#var#}. കോളിലോ ചാറ്റിലോ ഞങ്ങൾ ഒരിക്കലും കാർഡ് വിവരങ്ങൾ, OTP, പാസ്‌വേഡ് എന്നിവ ചോദിക്കില്ല.
```

### Missed call, Malayalam, draft

```
നമസ്കാരം {#var#}, ഇത് {#var#} ആണ്. {#var#}-ന് അവസാനിക്കുന്ന നിങ്ങളുടെ വാഹന ഇൻഷുറൻസ് പുതുക്കുന്ന കാര്യത്തിനായി നിങ്ങളെ വിളിക്കാൻ ശ്രമിച്ചു. ഇതേ നമ്പറിൽ ഞങ്ങളെ തിരികെ വിളിക്കാം, അല്ലെങ്കിൽ സൗകര്യമുള്ള സമയം മറുപടിയായി അയയ്ക്കുക.
```

### Callback confirmation, Malayalam, draft

```
നമസ്കാരം {#var#}, സംസാരിച്ചതുപോലെ, നിങ്ങളുടെ വാഹന ഇൻഷുറൻസ് പുതുക്കുന്ന കാര്യത്തിനായി {#var#} ഞങ്ങൾ വിളിക്കും. ഈ സമയം സൗകര്യമല്ലെങ്കിൽ, പുതിയ സമയം മറുപടിയായി അയയ്ക്കുക. - {#var#}
```

### Renewal confirmation, Malayalam, draft

```
നമസ്കാരം {#var#}, നന്ദി. നിങ്ങളുടെ {#var#} വാഹനത്തിന്റെ (നമ്പർ അവസാനം {#var#}) പുതുക്കൽ ഞങ്ങൾക്ക് ലഭിച്ചു. പോളിസി രേഖ ഉടൻ അയയ്ക്കും. സഹായത്തിന് ഈ മെസേജിന് മറുപടി നൽകുക. - {#var#}
```

### Quote details, Malayalam, draft

```
നമസ്കാരം {#var#}, സംസാരിച്ചതുപോലെ, നിങ്ങളുടെ {#var#} വാഹനത്തിന്റെ (നമ്പർ അവസാനം {#var#}) പുതുക്കൽ ഓപ്ഷനുകൾ: ഇപ്പോഴത്തേത് {#var#} ₹{#var#}; {#var#}; {#var#}. ഓപ്ഷൻ നമ്പർ മറുപടിയായി അയയ്ക്കുക, അല്ലെങ്കിൽ പറഞ്ഞതുപോലെ ഞങ്ങൾ വിളിക്കും. - {#var#}
```

### Payment reminder, Malayalam, draft

```
നമസ്കാരം {#var#}, ഇത് {#var#} ആണ്. ഓർമ്മപ്പെടുത്തൽ: നിങ്ങളുടെ {#var#} വാഹനത്തിന്റെ (നമ്പർ അവസാനം {#var#}) ഇൻഷുറൻസ് പുതുക്കലിന്റെ പണമടയ്ക്കൽ ഇനിയും ബാക്കിയാണ്. സുരക്ഷിത ലിങ്ക്: {#var#}. {#var#}, പ്രീമിയം ₹{#var#}. ഇതിനകം പണമടച്ചെങ്കിൽ ഈ സന്ദേശം അവഗണിക്കുക. കോളിലോ ചാറ്റിലോ ഞങ്ങൾ ഒരിക്കലും കാർഡ് വിവരങ്ങൾ, OTP, പാസ്‌വേഡ് എന്നിവ ചോദിക്കില്ല.
```

### Payment link, Marathi, draft

```
नमस्कार {#var#}, हा मेसेज {#var#} यांच्याकडून आहे. तुमच्या {#var#} गाडीचा (नंबरचे शेवटचे अंक {#var#}) इन्शुरन्स रिन्यू करण्यासाठी: {#var#}, प्रीमियम ₹{#var#}. आम्ही कॉल किंवा चॅटवर कधीही कार्डची माहिती, OTP किंवा पासवर्ड विचारत नाही. तुमची सुरक्षित लिंक: {#var#}
```

### Missed call, Marathi, draft

```
नमस्कार {#var#}, हा मेसेज {#var#} यांच्याकडून आहे. तुमच्या गाडीचा इन्शुरन्स {#var#}ला रिन्यू करायचा आहे, त्याबद्दल आम्ही तुम्हाला कॉल केला होता. तुम्ही याच नंबरवर आम्हाला कॉल करू शकता, किंवा तुमच्या सोयीची वेळ लिहून उत्तर द्या.
```

### Callback confirmation, Marathi, draft

```
नमस्कार {#var#}, आपल्या बोलण्याप्रमाणे, तुमच्या गाडीच्या इन्शुरन्स रिन्यूअलबद्दल आम्ही तुम्हाला {#var#} कॉल करू. ही वेळ सोयीची नसेल, तर नवीन वेळ लिहून उत्तर द्या. - {#var#}
```

### Renewal confirmation, Marathi, draft

```
नमस्कार {#var#}, धन्यवाद. तुमच्या {#var#} गाडीचं (नंबरचे शेवटचे अंक {#var#}) रिन्यूअल आम्हाला मिळालं आहे. तुमचा पॉलिसी डॉक्युमेंट लवकरच पाठवला जाईल. मदतीसाठी या मेसेजला उत्तर द्या. - {#var#}
```

### Quote details, Marathi, draft

```
नमस्कार {#var#}, आपल्या बोलण्याप्रमाणे, तुमच्या {#var#} गाडीच्या (नंबरचे शेवटचे अंक {#var#}) रिन्यूअलचे पर्याय: सध्याचा {#var#} ₹{#var#}; {#var#}; {#var#}. पर्यायाचा नंबर लिहून उत्तर द्या, किंवा ठरल्याप्रमाणे आम्ही तुम्हाला कॉल करू. - {#var#}
```

### Payment reminder, Marathi, draft

```
नमस्कार {#var#}, हा मेसेज {#var#} यांच्याकडून आहे. आठवण: तुमच्या {#var#} गाडीच्या (नंबरचे शेवटचे अंक {#var#}) इन्शुरन्स रिन्यूअलचे पेमेंट अजून बाकी आहे. सुरक्षित लिंक: {#var#}. {#var#}, प्रीमियम ₹{#var#}. पेमेंट झाले असल्यास या मेसेजकडे दुर्लक्ष करा. आम्ही कॉल किंवा चॅटवर कधीही कार्डची माहिती, OTP किंवा पासवर्ड विचारत नाही.
```

### Payment link, Gujarati, draft

```
નમસ્તે {#var#}, આ સંદેશ {#var#} તરફથી છે. આપની {#var#} ગાડીનો (નંબરના છેલ્લા અંક {#var#}) વીમો રિન્યૂ કરવા માટે: {#var#}, પ્રીમિયમ ₹{#var#}. અમે કૉલ કે ચેટ પર ક્યારેય કાર્ડની વિગતો, OTP કે પાસવર્ડ માંગતા નથી. આપની સુરક્ષિત લિંક: {#var#}
```

### Missed call, Gujarati, draft

```
નમસ્તે {#var#}, આ સંદેશ {#var#} તરફથી છે. આપની ગાડીનો વીમો {#var#}ના રોજ પૂરો થાય છે, તેના રિન્યૂઅલ વિશે અમે આપને કૉલ કર્યો હતો. આપ આ જ નંબર પર અમને કૉલ કરી શકો છો, અથવા આપને ફાવે તે સમય લખીને જવાબ આપો.
```

### Callback confirmation, Gujarati, draft

```
નમસ્તે {#var#}, વાત થયા મુજબ, આપની ગાડીના વીમાના રિન્યૂઅલ વિશે અમે આપને {#var#} કૉલ કરીશું. જો આ સમય ન ફાવે, તો નવો સમય લખીને જવાબ આપો. - {#var#}
```

### Renewal confirmation, Gujarati, draft

```
નમસ્તે {#var#}, આભાર. આપની {#var#} ગાડીનું (નંબરના છેલ્લા અંક {#var#}) રિન્યૂઅલ અમને મળી ગયું છે. આપની પોલિસીનો દસ્તાવેજ ટૂંક સમયમાં મોકલવામાં આવશે. મદદ માટે આ સંદેશનો જવાબ આપો. - {#var#}
```

### Quote details, Gujarati, draft

```
નમસ્તે {#var#}, વાત થયા મુજબ, આપની {#var#} ગાડીના (નંબરના છેલ્લા અંક {#var#}) રિન્યૂઅલના વિકલ્પો: હાલનો {#var#} ₹{#var#}; {#var#}; {#var#}. વિકલ્પ નંબર લખીને જવાબ આપો, અથવા નક્કી થયા મુજબ અમે આપને કૉલ કરીશું. - {#var#}
```

### Payment reminder, Gujarati, draft

```
નમસ્તે {#var#}, આ સંદેશ {#var#} તરફથી છે. યાદ અપાવીએ: આપની {#var#} ગાડીના (નંબરના છેલ્લા અંક {#var#}) વીમા રિન્યૂઅલનું પેમેન્ટ હજુ બાકી છે. સુરક્ષિત લિંક: {#var#}. {#var#}, પ્રીમિયમ ₹{#var#}. જો પેમેન્ટ થઈ ગયું હોય, તો આ સંદેશને અવગણો. અમે કૉલ કે ચેટ પર ક્યારેય કાર્ડની વિગતો, OTP કે પાસવર્ડ માંગતા નથી.
```

### Payment link, Punjabi, draft

```
ਸਤ ਸ੍ਰੀ ਅਕਾਲ {#var#}, ਇਹ ਸੁਨੇਹਾ {#var#} ਵੱਲੋਂ ਹੈ। ਤੁਹਾਡੀ {#var#} ਗੱਡੀ (ਨੰਬਰ ਦੇ ਆਖ਼ਰੀ ਅੰਕ {#var#}) ਦਾ ਇੰਸ਼ੋਰੈਂਸ ਰੀਨਿਊ ਕਰਨ ਲਈ: {#var#}, ਪ੍ਰੀਮੀਅਮ ₹{#var#}। ਅਸੀਂ ਕਾਲ ਜਾਂ ਚੈਟ ਤੇ ਕਦੇ ਵੀ ਕਾਰਡ ਦੀ ਜਾਣਕਾਰੀ, OTP ਜਾਂ ਪਾਸਵਰਡ ਨਹੀਂ ਮੰਗਦੇ। ਤੁਹਾਡਾ ਸੁਰੱਖਿਅਤ ਲਿੰਕ: {#var#}
```

### Missed call, Punjabi, draft

```
ਸਤ ਸ੍ਰੀ ਅਕਾਲ {#var#}, ਇਹ ਸੁਨੇਹਾ {#var#} ਵੱਲੋਂ ਹੈ। ਤੁਹਾਡੀ ਗੱਡੀ ਦਾ ਇੰਸ਼ੋਰੈਂਸ {#var#} ਨੂੰ ਖ਼ਤਮ ਹੋ ਰਿਹਾ ਹੈ, ਇਸਦੀ ਰੀਨਿਊਅਲ ਬਾਰੇ ਅਸੀਂ ਤੁਹਾਨੂੰ ਕਾਲ ਕੀਤੀ ਸੀ। ਤੁਸੀਂ ਇਸੇ ਨੰਬਰ ਤੇ ਸਾਨੂੰ ਕਾਲ ਕਰੋ, ਜਾਂ ਆਪਣੀ ਸਹੂਲਤ ਦਾ ਸਮਾਂ ਲਿਖ ਕੇ ਜਵਾਬ ਦਿਓ।
```

### Callback confirmation, Punjabi, draft

```
ਸਤ ਸ੍ਰੀ ਅਕਾਲ {#var#}, ਗੱਲਬਾਤ ਮੁਤਾਬਕ, ਅਸੀਂ ਤੁਹਾਡੀ ਗੱਡੀ ਦੇ ਇੰਸ਼ੋਰੈਂਸ ਰੀਨਿਊਅਲ ਬਾਰੇ ਤੁਹਾਨੂੰ {#var#} ਕਾਲ ਕਰਾਂਗੇ। ਜੇ ਇਹ ਸਮਾਂ ਠੀਕ ਨਹੀਂ, ਤਾਂ ਨਵਾਂ ਸਮਾਂ ਲਿਖ ਕੇ ਜਵਾਬ ਦਿਓ। - {#var#}
```

### Renewal confirmation, Punjabi, draft

```
ਸਤ ਸ੍ਰੀ ਅਕਾਲ {#var#}, ਧੰਨਵਾਦ। ਤੁਹਾਡੀ {#var#} ਗੱਡੀ (ਨੰਬਰ ਦੇ ਆਖ਼ਰੀ ਅੰਕ {#var#}) ਦੀ ਰੀਨਿਊਅਲ ਸਾਨੂੰ ਮਿਲ ਗਈ ਹੈ। ਤੁਹਾਡੀ ਪਾਲਿਸੀ ਦਾ ਦਸਤਾਵੇਜ਼ ਜਲਦੀ ਭੇਜਿਆ ਜਾਵੇਗਾ। ਮਦਦ ਲਈ ਇਸ ਸੁਨੇਹੇ ਦਾ ਜਵਾਬ ਦਿਓ। - {#var#}
```

### Quote details, Punjabi, draft

```
ਸਤ ਸ੍ਰੀ ਅਕਾਲ {#var#}, ਗੱਲਬਾਤ ਮੁਤਾਬਕ, ਤੁਹਾਡੀ {#var#} ਗੱਡੀ (ਨੰਬਰ ਦੇ ਆਖ਼ਰੀ ਅੰਕ {#var#}) ਦੀ ਰੀਨਿਊਅਲ ਦੇ ਆਪਸ਼ਨ: ਮੌਜੂਦਾ {#var#} ₹{#var#}; {#var#}; {#var#}। ਆਪਸ਼ਨ ਨੰਬਰ ਲਿਖ ਕੇ ਜਵਾਬ ਦਿਓ, ਜਾਂ ਤੈਅ ਸਮੇਂ ਤੇ ਅਸੀਂ ਤੁਹਾਨੂੰ ਕਾਲ ਕਰਾਂਗੇ। - {#var#}
```

### Payment reminder, Punjabi, draft

```
ਸਤ ਸ੍ਰੀ ਅਕਾਲ {#var#}, ਇਹ ਸੁਨੇਹਾ {#var#} ਵੱਲੋਂ ਹੈ। ਯਾਦ ਕਰਵਾ ਰਹੇ ਹਾਂ: ਤੁਹਾਡੀ {#var#} ਗੱਡੀ (ਨੰਬਰ ਦੇ ਆਖ਼ਰੀ ਅੰਕ {#var#}) ਦੇ ਇੰਸ਼ੋਰੈਂਸ ਰੀਨਿਊਅਲ ਦੀ ਪੇਮੈਂਟ ਹਾਲੇ ਬਾਕੀ ਹੈ। ਸੁਰੱਖਿਅਤ ਲਿੰਕ: {#var#}। {#var#}, ਪ੍ਰੀਮੀਅਮ ₹{#var#}। ਜੇ ਪੇਮੈਂਟ ਹੋ ਚੁੱਕੀ ਹੈ, ਤਾਂ ਇਸ ਸੁਨੇਹੇ ਨੂੰ ਨਜ਼ਰਅੰਦਾਜ਼ ਕਰੋ। ਅਸੀਂ ਕਾਲ ਜਾਂ ਚੈਟ ਤੇ ਕਦੇ ਵੀ ਕਾਰਡ ਦੀ ਜਾਣਕਾਰੀ, OTP ਜਾਂ ਪਾਸਵਰਡ ਨਹੀਂ ਮੰਗਦੇ।
```

### Payment link, Odia, draft

```
ନମସ୍କାର {#var#}, {#var#} ତରଫରୁ। ଆପଣଙ୍କ {#var#} (ନମ୍ବର ଶେଷରେ {#var#}) ଇନସ୍ୟୁରାନ୍ସ ରିନ୍ୟୁ କରିବା ପାଇଁ ସୁରକ୍ଷିତ ଲିଙ୍କ: {#var#}। {#var#}, ପ୍ରିମିୟମ ₹{#var#}। ଆମେ କଲ କିମ୍ବା ଚାଟରେ କେବେ ବି କାର୍ଡ ବିବରଣୀ, OTP କିମ୍ବା ପାସୱାର୍ଡ ମାଗୁନାହିଁ।
```

### Missed call, Odia, draft

```
ନମସ୍କାର {#var#}, {#var#} ତରଫରୁ। {#var#} ତାରିଖରେ ଶେଷ ହେଉଥିବା ଆପଣଙ୍କ ଗାଡ଼ି ଇନସ୍ୟୁରାନ୍ସ ରିନ୍ୟୁ ବିଷୟରେ ଆମେ ଆପଣଙ୍କୁ ଫୋନ୍ କରିବାକୁ ଚେଷ୍ଟା କରିଥିଲୁ। ଏହି ନମ୍ବରରେ ଆମକୁ ଫୋନ୍ କରିପାରିବେ, କିମ୍ବା ଆପଣଙ୍କ ସୁବିଧା ସମୟ ଲେଖି ଉତ୍ତର ଦିଅନ୍ତୁ।
```

### Callback confirmation, Odia, draft

```
ନମସ୍କାର {#var#}, କଥା ହୋଇଥିବା ଅନୁସାରେ ଆପଣଙ୍କ ଗାଡ଼ି ଇନସ୍ୟୁରାନ୍ସ ରିନ୍ୟୁ ବିଷୟରେ ଆମେ {#var#} ଆପଣଙ୍କୁ ଫୋନ୍ କରିବୁ। ଏହି ସମୟ ସୁବିଧା ନ ହେଲେ ନୂଆ ସମୟ ଲେଖି ଉତ୍ତର ଦିଅନ୍ତୁ। - {#var#}
```

### Renewal confirmation, Odia, draft

```
ନମସ୍କାର {#var#}, ଧନ୍ୟବାଦ। ଆପଣଙ୍କ {#var#} (ନମ୍ବର ଶେଷରେ {#var#}) ରିନ୍ୟୁ ଆମକୁ ମିଳିଛି। ପଲିସି ଡକ୍ୟୁମେଣ୍ଟ ଶୀଘ୍ର ପଠାଯିବ। ସାହାଯ୍ୟ ପାଇଁ ଏହି ମେସେଜର ଉତ୍ତର ଦିଅନ୍ତୁ। - {#var#}
```

### Quote details, Odia, draft

```
ନମସ୍କାର {#var#}, କଥା ହୋଇଥିବା ଅନୁସାରେ ଆପଣଙ୍କ {#var#} (ନମ୍ବର ଶେଷରେ {#var#}) ରିନ୍ୟୁ ପାଇଁ ଅପସନଗୁଡ଼ିକ: ବର୍ତ୍ତମାନର {#var#} ₹{#var#}; {#var#}; {#var#}। ଅପସନ ନମ୍ବର ଲେଖି ଉତ୍ତର ଦିଅନ୍ତୁ, ନହେଲେ କଥା ହୋଇଥିବା ଅନୁସାରେ ଆମେ ଆପଣଙ୍କୁ ଫୋନ୍ କରିବୁ। - {#var#}
```

### Payment reminder, Odia, draft

```
ନମସ୍କାର {#var#}, {#var#} ତରଫରୁ। ମନେ ପକାଇ ଦେଉଛୁ: ଆପଣଙ୍କ {#var#} (ନମ୍ବର ଶେଷରେ {#var#}) ଇନସ୍ୟୁରାନ୍ସ ରିନ୍ୟୁ ପେମେଣ୍ଟ ଏବେ ବି ବାକି ଅଛି। ସୁରକ୍ଷିତ ଲିଙ୍କ: {#var#}। {#var#}, ପ୍ରିମିୟମ ₹{#var#}। ପେମେଣ୍ଟ ହୋଇସାରିଥିଲେ ଏହି ମେସେଜକୁ ଧ୍ୟାନ ଦିଅନ୍ତୁ ନାହିଁ। ଆମେ କଲ କିମ୍ବା ଚାଟରେ କେବେ ବି କାର୍ଡ ବିବରଣୀ, OTP କିମ୍ବା ପାସୱାର୍ଡ ମାଗୁନାହିଁ।
```

### Payment link, Assamese, draft

```
নমস্কাৰ {#var#}, এইটো {#var#} কোম্পানীৰ বাৰ্তা। আপোনাৰ {#var#} (নম্বৰৰ শেষত {#var#}) বীমা ৰিনিউ কৰিবলৈ সুৰক্ষিত লিংক: {#var#}। {#var#}, প্ৰিমিয়াম ₹{#var#}। আমি কেতিয়াও কল বা চেটত কাৰ্ডৰ বিৱৰণ, OTP বা পাছৱৰ্ড নিবিচাৰোঁ।
```

### Missed call, Assamese, draft

```
নমস্কাৰ {#var#}, এইটো {#var#} কোম্পানীৰ বাৰ্তা। {#var#} তাৰিখে শেষ হ’বলগীয়া আপোনাৰ গাড়ীৰ বীমা ৰিনিউৰ বিষয়ে আমি আপোনাক ফোন কৰিবলৈ চেষ্টা কৰিছিলোঁ। এই নম্বৰতে আমাক ফোন কৰিব পাৰে, নহ’লে আপোনাৰ সুবিধাজনক সময়টো লিখি উত্তৰ দিয়ক।
```

### Callback confirmation, Assamese, draft

```
নমস্কাৰ {#var#}, কথা হোৱা মতে আপোনাৰ গাড়ীৰ বীমা ৰিনিউৰ বিষয়ে আমি আপোনাক {#var#} ফোন কৰিম। এই সময়ত অসুবিধা হ’লে নতুন সময় লিখি উত্তৰ দিয়ক। - {#var#}
```

### Renewal confirmation, Assamese, draft

```
নমস্কাৰ {#var#}, ধন্যবাদ। আপোনাৰ {#var#} (নম্বৰৰ শেষত {#var#}) ৰিনিউ আমি পাইছোঁ। পলিচিৰ নথি সোনকালে পঠিয়াই দিয়া হ’ব। সহায়ৰ বাবে এই বাৰ্তাৰ উত্তৰ দিয়ক। - {#var#}
```

### Quote details, Assamese, draft

```
নমস্কাৰ {#var#}, কথা হোৱা মতে আপোনাৰ {#var#} (নম্বৰৰ শেষত {#var#}) ৰিনিউৰ বিকল্পসমূহ: বৰ্তমান {#var#} ₹{#var#}; {#var#}; {#var#}। বিকল্পৰ নম্বৰটো লিখি উত্তৰ দিয়ক, নহ’লে কথা হোৱা মতে আমি আপোনাক ফোন কৰিম। - {#var#}
```

### Payment reminder, Assamese, draft

```
নমস্কাৰ {#var#}, এইটো {#var#} কোম্পানীৰ বাৰ্তা। সোঁৱৰাই দিছোঁ: আপোনাৰ {#var#} (নম্বৰৰ শেষত {#var#}) বীমা ৰিনিউৰ পেমেণ্ট এতিয়াও বাকী আছে। সুৰক্ষিত লিংক: {#var#}। {#var#}, প্ৰিমিয়াম ₹{#var#}। পেমেণ্ট হৈ গৈছে যদি এই বাৰ্তাটো আওকাণ কৰক। আমি কেতিয়াও কল বা চেটত কাৰ্ডৰ বিৱৰণ, OTP বা পাছৱৰ্ড নিবিচাৰোঁ।
```

