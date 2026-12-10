# Gujarati language pack: review sheet

Pack: `src/core/langs/gu.ts`, provider code `gu-IN`, status `draft`. Every line, reply and message is listed in `meta.unreviewed` until a native speaker and the broker's compliance lead approve the wording.

How to review: read each wording aloud as a call-centre agent would say it on the phone. Write your correction in the last column; leave it empty if the wording is right. Keep every `{{placeholder}}` exactly as it is. The back-translation is the translator's own reading of the wording into English, so you can see what was meant.

Ria must still: say she is an AI assistant, say the call may be recorded, never ask for card details, OTP or passwords, never offer a discount, and connect a person when asked. A correction must not drop or soften any of these.

## Ria's lines

| Key | Wording | Back-translation | Correction |
|---|---|---|---|
| `open1` | {{greeting}}, હું {{agent}} બોલું છું. હું {{broker}} તરફથી કૉલ કરતી AI આસિસ્ટન્ટ છું. | {{greeting}}, I am {{agent}} speaking. I am an AI assistant calling from {{broker}}. _(First sentence: greeting, Ria is an AI assistant, on behalf of the broker)_ |  |
| `open2` | આ કૉલ રેકોર્ડ થઈ શકે છે. શું હું {{customer}} સાથે વાત કરી રહી છું? | This call may be recorded. Am I speaking with {{customer}}? (Sureshbhai / Priyaben form) _(Recording notice, then asks for the customer by name)_ |  |
| `robot` | હા, હું {{agent}} છું, {{broker}} તરફથી AI આસિસ્ટન્ટ. આપ ઇચ્છો તો હું આપને કોઈ વ્યક્તિ સાથે જોડી શકું છું. શું હું {{customer}} સાથે વાત કરી રહી છું? | Yes, I am {{agent}}, an AI assistant from {{broker}}. If you wish, I can connect you with a person. Am I speaking with {{customer}}? _(Answers "are you a robot?", offers a person, asks for the customer again)_ |  |
| `confirmed` | આભાર. હું આપની ગાડીનો વીમો રિન્યૂ કરાવવા વિશે કૉલ કરી રહી છું. શું આપની પાસે એક મિનિટ છે? | Thank you. I am calling about getting your vehicle insurance renewed. Do you have a minute? _(Identity confirmed: says why she is calling)_ |  |
| `confirmedCallback` | આભાર. કહ્યા પ્રમાણે, આપની ગાડીનો વીમો રિન્યૂ કરાવવા વિશે હું ફરીથી કૉલ કરી રહી છું. શું આપની પાસે એક મિનિટ છે? | Thank you. As I said, I am calling again about getting your vehicle insurance renewed. Do you have a minute? _(Identity confirmed on a promised callback)_ |  |
| `offer1` | આપની {{vehicle}} ગાડીનો {{insurer}} વાળો વીમો {{due}}. ગાડી નંબરના છેલ્લા ચાર અંક {{reg_last4}} છે. | Your {{vehicle}} vehicle's {{insurer}} insurance {{due}}. The last four digits of the vehicle number are {{reg_last4}}. _(Vehicle, insurer, when the policy ends, last four of the registration)_ |  |
| `offer2Premium` | રિન્યૂઅલ પ્રીમિયમ {{premium}} છે. | The renewal premium is {{premium}}. _(The renewal premium)_ |  |
| `offer2Ncb` | આપનું {{ncb}} ટકા નો-ક્લેમ બોનસ આ પ્રીમિયમમાં ચાલુ રહે છે. | Your {{ncb}} percent no-claim bonus continues in this premium. _(No-claim bonus kept (only when there is one))_ |  |
| `offer2Ask` | શું આપ તેને રિન્યૂ કરાવવા માંગો છો? | Do you want to get it renewed? _(Asks whether to renew)_ |  |
| `renew1` | સરસ. હું આ જ નંબર પર WhatsApp દ્વારા એક સુરક્ષિત પેમેન્ટ લિંક મોકલીશ. | Great. I will send a secure payment link to this same number through WhatsApp. _(Will send a secure payment link on WhatsApp)_ |  |
| `renew2` | કૃપા કરીને આ કૉલ પર કાર્ડની વિગતો, OTP કે પાસવર્ડ ન જણાવશો. WhatsApp ચાલશે, કે SMS મોકલું? | Please do not tell card details, OTP or password on this call. Will WhatsApp do, or shall I send SMS? _(No card, OTP or password on the call; WhatsApp or SMS?)_ |  |
| `cardStop` | કૃપા કરીને એ આ કૉલ પર ન જણાવશો. એ સુરક્ષિત નથી. એના બદલે હું સુરક્ષિત પેમેન્ટ લિંક મોકલીશ. WhatsApp ચાલશે, કે SMS મોકલું? | Please do not tell that on this call. That is not safe. Instead I will send a secure payment link. Will WhatsApp do, or shall I send SMS? _(Stops the customer giving card details)_ |  |
| `linkDone` | થઈ ગયું. એક મિનિટમાં આપને લિંક મળી જશે. આભાર, આપનો દિવસ શુભ રહે. | Done. You will get the link in a minute. Thank you, may your day be good. _(Link sent, closing)_ |  |
| `price1` | હું સમજી શકું છું. મારી પાસે આપના માટે બીજા વિકલ્પો પણ છે. | I can understand. I have other options for you too. _(Price concern acknowledged)_ |  |
| `quote` | {{ordinal}} વિકલ્પ: {{insurer}}, પ્રીમિયમ {{premium}}, {{highlight}}. | {{ordinal}} option: {{insurer}}, premium {{premium}}, {{highlight}}. _(Reads one alternative quote with its highlight)_ |  |
| `quoteNote` | {{ordinal}} વિકલ્પ: {{insurer}}, પ્રીમિયમ {{premium}}. {{highlight}}. | {{ordinal}} option: {{insurer}}, premium {{premium}}. {{highlight}}. _(Reads one alternative quote with a written note)_ |  |
| `quotePlain` | {{ordinal}} વિકલ્પ: {{insurer}}, પ્રીમિયમ {{premium}}. | {{ordinal}} option: {{insurer}}, premium {{premium}}. _(Reads one alternative quote without a highlight)_ |  |
| `priceAsk` | આમાંથી કોઈ વિકલ્પ લેવો છે? કે પછી હું WhatsApp પર વિગતો મોકલી દઉં? | Do you want to take one of these options? Or shall I send the details on WhatsApp? _(Asks which quote, or offers the details by WhatsApp)_ |  |
| `quoteChosen` | ચોક્કસ. {{insurer}}, {{premium}} વાળા વિકલ્પની પેમેન્ટ લિંક હું WhatsApp પર મોકલીશ. કૃપા કરીને આ કૉલ પર કાર્ડની વિગતો કે OTP ન જણાવશો. | Certainly. I will send the payment link for the {{insurer}}, {{premium}} option on WhatsApp. Please do not tell card details or OTP on this call. _(Confirms the chosen quote and the link)_ |  |
| `discount` | હું આ કૉલ પર કોઈ ડિસ્કાઉન્ટ આપી શકતી નથી. જે હું પાકું કહી ન શકું, એનું વચન આપવા નથી માંગતી. હું અમારા સલાહકારને આપને કૉલ કરવાનું કહી શકું છું. શું એવું કરું? | I cannot give any discount on this call. I do not want to promise what I cannot say for certain. I can ask our advisor to call you. Shall I do that? _(Cannot offer a discount; offers an advisor)_ |  |
| `askTime` | આપને કયો સમય ફાવશે? | Which time will suit you? _(Asks a time for the advisor to call)_ |  |
| `advisorBooked` | તો અમારા સલાહકાર આપને {{slot}} કૉલ કરશે. આભાર, આપનો દિવસ શુભ રહે. | So our advisor will call you {{slot}}. Thank you, may your day be good. _(Advisor call booked, closing)_ |  |
| `sendDetails` | ચોક્કસ. હું રિન્યૂઅલની વિગતો અને બધા વિકલ્પો WhatsApp પર મોકલીશ. હું આપને ફરી ક્યારે કૉલ કરું? | Certainly. I will send the renewal details and all the options on WhatsApp. When shall I call you again? _(Will send the details and quotes; asks when to call back)_ |  |
| `later1` | કોઈ વાંધો નહીં. આપને કયો સમય ફાવશે? | No problem. Which time will suit you? _(Asks what time suits for a callback)_ |  |
| `laterConfirm` | તો હું આપને {{slot}} કૉલ કરીશ. બરાબર છે ને? | So I will call you {{slot}}. That is right, isn't it? _(Repeats the callback time back)_ |  |
| `laterClose` | આભાર. ત્યારે વાત કરીએ. | Thank you. Let us talk then. _(Callback agreed, closing)_ |  |
| `else1` | સારું, જણાવવા બદલ આભાર. હું અમારા રેકોર્ડમાં અપડેટ કરી દઈશ. આપે કઈ ઇન્શ્યોરન્સ કંપનીમાંથી રિન્યૂ કરાવ્યો, એ જણાવશો? ન જણાવવું હોય તો કોઈ વાંધો નહીં. | Good, thank you for telling me. I will update our records. Will you tell me which insurance company you got it renewed from? If you do not want to tell, no problem. _(Renewed elsewhere: asks which insurer, may skip)_ |  |
| `else2` | આભાર. અને નવી પોલિસી ક્યારે પૂરી થાય છે, એ આપને ખબર છે? આ પણ ન જણાવવું હોય તો કોઈ વાંધો નહીં. | Thank you. And do you know when the new policy ends? If you do not want to tell this either, no problem. _(Asks when the new policy ends, may skip)_ |  |
| `elseClose` | આભાર. ગાડી સંભાળીને ચલાવજો. | Thank you. Drive carefully. _(Renewed elsewhere, closing)_ |  |
| `sold1` | જણાવવા બદલ આભાર. હું અમારા રેકોર્ડમાં અપડેટ કરી દઈશ. જો આપે બીજી ગાડી લીધી હોય, તો શું {{broker}} આપને એના વીમા વિશે કૉલ કરે? | Thank you for telling me. I will update our records. If you have taken another vehicle, should {{broker}} call you about its insurance? _(Vehicle sold: asks about a call for a new vehicle)_ |  |
| `soldYes` | આભાર. અમારી ટીમ એક કામકાજના દિવસમાં આપને કૉલ કરશે. આવજો. | Thank you. Our team will call you within one working day. Goodbye. _(Team will call about the new vehicle, closing)_ |  |
| `soldNo` | કોઈ વાંધો નહીં. આભાર, ગાડી સંભાળીને ચલાવજો. | No problem. Thank you, drive carefully. _(No call wanted, closing)_ |  |
| `human1` | ચોક્કસ. હું આપને હમણાં {{broker}} ની ટીમ સાથે જોડું છું. કૃપા કરીને લાઇન પર રહો. | Certainly. I am connecting you with the {{broker}} team now. Please stay on the line. _(Connects to the team)_ |  |
| `notInt` | સમજી ગઈ. આપના સમય બદલ આભાર. આવજો. | Understood. Thank you for your time. Goodbye. _(Not interested, closing)_ |  |
| `dnc` | ચોક્કસ. મેં આપની વિનંતી નોંધી લીધી છે. તકલીફ બદલ માફ કરશો. આવજો. | Certainly. I have noted your request. Sorry for the trouble. Goodbye. _(Do-not-call request noted, closing)_ |  |
| `wrong1` | આભાર. એમની સાથે વાત કરવા માટે કયો સમય યોગ્ય રહેશે? હું કોઈ વિગત શેર નહીં કરું. | Thank you. What time will be right to talk with them? I will not share any detail. _(Someone else answered: asks a good time, shares nothing)_ |  |
| `unavailClose` | આભાર. અમે {{slot}} ફરી પ્રયત્ન કરીશું. આવજો. | Thank you. We will try again {{slot}}. Goodbye. _(Will try again at the time given, closing)_ |  |
| `wrongNum` | તકલીફ બદલ માફ કરશો. આભાર. | Sorry for the trouble. Thank you. _(Wrong number, closing)_ |  |
| `voicemail` | નમસ્તે, હું {{agent}}, {{broker}} તરફથી AI આસિસ્ટન્ટ. ગાડીના વીમાના રિન્યૂઅલ વિશે કૉલ કરી રહી છું. કૃપા કરીને આ જ નંબર પર અમને પાછો કૉલ કરશો. આભાર. | Hello, I am {{agent}}, an AI assistant from {{broker}}. I am calling about a vehicle insurance renewal. Please call us back on this same number. Thank you. _(Voicemail message, no policy detail)_ |  |
| `unclear1` | માફ કરશો, ફરી એક વાર કહેશો? | Sorry, will you say it once more? _(Did not understand: asks once more)_ |  |
| `unclear2` | માફ કરશો, મને બરાબર સમજાતું નથી. હું આપને કોઈ વ્યક્તિ સાથે જોડું છું. | Sorry, I am not understanding properly. I am connecting you with a person. _(Did not understand three times in a row: connects to a person)_ |  |
| `silence1` | માફ કરશો, મને આપનો અવાજ સંભળાતો નથી. શું આપ લાઇન પર છો? | Sorry, I cannot hear your voice. Are you on the line? _(Heard nothing: asks whether the customer is there)_ |  |
| `silenceEnd` | મને હજુ પણ આપનો અવાજ સંભળાતો નથી, એટલે હું પછી ફરી કૉલ કરીશ. આભાર. આવજો. | I still cannot hear your voice, so I will call again later. Thank you. Goodbye. _(Heard nothing again: will call later, closing)_ |  |

| `switched` | હા, ચોક્કસ, ગુજરાતીમાં વાત કરીએ. | Yes, sure, let us talk in Gujarati. _(Said once after Ria follows the customer into another language; new, not yet reviewed)_ |  |
## What the customer says (the simulator plays these)

| Key | Wording | Back-translation | Correction |
|---|---|---|---|
| `reply.me` | હા, હું જ બોલું છું. | Yes, I myself am speaking. |  |
| `reply.family` | {{first}} અત્યારે ઘરે નથી. હું એમના ઘરેથી બોલું છું. | {{first}} is not at home right now. I am speaking from their home. |  |
| `reply.wrongnum` | સોરી, રોંગ નંબર છે. | Sorry, it is a wrong number. |  |
| `reply.robot` | એક મિનિટ, તમે રોબોટ છો? | One minute, are you a robot? |  |
| `reply.go` | હા, બોલો. | Yes, go ahead. |  |
| `reply.busy` | અત્યારે થોડું કામમાં છું. પછી ફોન કરજો. | A bit busy with work right now. Call later. |  |
| `reply.renew` | હા, રિન્યૂ કરી દો. | Yes, renew it. |  |
| `reply.price` | આ તો બહુ વધારે છે. કંઈ સસ્તું છે? | This is too much. Is there anything cheaper? |  |
| `reply.later` | પછી ફોન કરી શકશો? | Can you call later? |  |
| `reply.elsewhere` | મેં તો ગયા અઠવાડિયે જ રિન્યૂ કરાવી લીધું. | I already got it renewed last week. |  |
| `reply.sold` | એ ગાડી તો મેં વેચી દીધી. | I sold that vehicle. |  |
| `reply.human` | મારે કોઈ માણસ સાથે વાત કરવી છે, પ્લીઝ. | I want to talk with a person, please. |  |
| `reply.notint` | ઇન્ટરેસ્ટ નથી, થેંક યુ. | Not interested, thank you. |  |
| `reply.dnc` | પ્લીઝ, મને ફરીથી ફોન ન કરતા. | Please do not call me again. |  |
| `reply.wa` | WhatsApp ચાલશે. | WhatsApp will do. |  |
| `reply.sms` | SMS મોકલી દો. | Send an SMS. |  |
| `reply.card` | હું મારો કાર્ડ નંબર અત્યારે જ કહી દઉં? | Shall I tell you my card number right now? |  |
| `reply.q1` | પહેલો ઓપ્શન, લિંક મોકલી દો. | First option, send the link. |  |
| `reply.q2` | બીજો ઓપ્શન, લિંક મોકલી દો. | Second option, send the link. |  |
| `reply.details` | બસ, ડિટેલ્સ WhatsApp પર મોકલી દો. | Just send the details on WhatsApp. |  |
| `reply.discount` | હજુ પણ વધારે છે. કંઈ ડિસ્કાઉન્ટ મળશે? | Still too much. Will I get some discount? |  |
| `reply.yesAdvisor` | હા, ચાલશે. | Yes, that will do. |  |
| `reply.noThanks` | ના, થેંક યુ. | No, thank you. |  |
| `reply.yesNewVehicle` | હા, ફોન કરજો. | Yes, do call. |  |
| `reply.right` | હા, બરાબર. | Yes, right. |  |
| `reply.notRight` | ના, બીજા કોઈ ટાઇમે. | No, some other time. |  |
| `reply.skip` | એ નથી કહેવું. | I do not want to say that. |  |
| `reply.ok` | સારું, થેંક યુ. | Fine, thank you. |  |
| `reply.eve` | સાંજે 6 પછી ફોન કરજો. | Call after 6 in the evening. |  |
| `reply.mor` | કાલે સવારે ફોન કરજો. | Call tomorrow morning. |  |
| `reply.slot` | {{slot}} ફાવશે. | {{slot}} will suit me. |  |
| `reply.otherTime` | બીજા કોઈ ટાઇમે કરજો, પ્લીઝ. | Please do it some other time. |  |
| `reply.ins` | {{insurer}} માંથી કરાવ્યો. | Got it done from {{insurer}}. |  |
| `reply.insOther` | બીજી કંપનીમાંથી. | From another company. |  |
| `reply.expsame` | આવતા વર્ષે {{date}}ની આસપાસ પૂરી થશે. | It will end around {{date}} next year. |  |
| `reply.expskip` | પાકી ખબર નથી. | I do not know for sure. |  |
| `reply.lang` | આપણે {{language}}માં વાત કરી શકીએ? | Can we talk in {{language}}? |  |

## WhatsApp and SMS messages

| Key | Wording | Back-translation | Correction |
|---|---|---|---|
| `message.payment` | નમસ્તે {{customer_name}}, આ સંદેશ {{broker_name}} તરફથી છે. આપની {{vehicle}} ગાડીનો (નંબરના છેલ્લા અંક {{registration_last4}}) વીમો રિન્યૂ કરવા માટે: {{insurer}}, પ્રીમિયમ ₹{{premium}}. અમે કૉલ કે ચેટ પર ક્યારેય કાર્ડની વિગતો, OTP કે પાસવર્ડ માંગતા નથી. આપની સુરક્ષિત લિંક: {{payment_link}} | Hello {{customer_name}}, this message is from {{broker_name}}. To renew the insurance of your {{vehicle}} vehicle (last digits of the number {{registration_last4}}): {{insurer}}, premium ₹{{premium}}. We never ask for card details, OTP or password on a call or chat. Your secure link: {{payment_link}} |  |
| `message.missed` | નમસ્તે {{customer_name}}, આ સંદેશ {{broker_name}} તરફથી છે. આપની ગાડીનો વીમો {{expiry_date}}ના રોજ પૂરો થાય છે, તેના રિન્યૂઅલ વિશે અમે આપને કૉલ કર્યો હતો. આપ આ જ નંબર પર અમને કૉલ કરી શકો છો, અથવા આપને ફાવે તે સમય લખીને જવાબ આપો. | Hello {{customer_name}}, this message is from {{broker_name}}. Your vehicle insurance ends on {{expiry_date}}; we called you about its renewal. You can call us on this same number, or reply with a time that suits you. |  |
| `message.callback` | નમસ્તે {{customer_name}}, વાત થયા મુજબ, આપની ગાડીના વીમાના રિન્યૂઅલ વિશે અમે આપને {{callback_time}} કૉલ કરીશું. જો આ સમય ન ફાવે, તો નવો સમય લખીને જવાબ આપો. - {{broker_name}} | Hello {{customer_name}}, as discussed, we will call you {{callback_time}} about your vehicle insurance renewal. If this time does not suit you, reply with a new time. - {{broker_name}} |  |
| `message.renewed` | નમસ્તે {{customer_name}}, આભાર. આપની {{vehicle}} ગાડીનું (નંબરના છેલ્લા અંક {{registration_last4}}) રિન્યૂઅલ અમને મળી ગયું છે. આપની પોલિસીનો દસ્તાવેજ ટૂંક સમયમાં મોકલવામાં આવશે. મદદ માટે આ સંદેશનો જવાબ આપો. - {{broker_name}} | Hello {{customer_name}}, thank you. We have received the renewal of your {{vehicle}} vehicle (last digits of the number {{registration_last4}}). Your policy document will be sent shortly. For help, reply to this message. - {{broker_name}} |  |
| `message.quotes` | નમસ્તે {{customer_name}}, વાત થયા મુજબ, આપની {{vehicle}} ગાડીના (નંબરના છેલ્લા અંક {{registration_last4}}) રિન્યૂઅલના વિકલ્પો: હાલનો {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. વિકલ્પ નંબર લખીને જવાબ આપો, અથવા નક્કી થયા મુજબ અમે આપને કૉલ કરીશું. - {{broker_name}} | Hello {{customer_name}}, as discussed, the renewal options for your {{vehicle}} vehicle (last digits of the number {{registration_last4}}): current {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. Reply with the option number, or we will call you as decided. - {{broker_name}} |  |

## Words, names, amounts and times (as the pack produces them)

| Key | Wording | Back-translation | Correction |
|---|---|---|---|
| `words.greeting` | નમસ્તે | hello (the same at every hour) |  |
| `words.due.today` | આજે પૂરો થાય છે | ends today |  |
| `words.due.tomorrow` | કાલે પૂરો થાય છે | ends tomorrow |  |
| `words.due.days` | {{n}} દિવસમાં પૂરો થાય છે | ends in {{n}} days |  |
| `words.ordinals` | પહેલો, બીજો | first, second |  |
| `words.months` | જાન્યુઆરી, ફેબ્રુઆરી, માર્ચ, એપ્રિલ, મે, જૂન, જુલાઈ, ઑગસ્ટ, સપ્ટેમ્બર, ઑક્ટોબર, નવેમ્બર, ડિસેમ્બર | January to December |  |
| `words.vehicles` | Sedan: સેડાન; Hatchback: હેચબેક; Motorcycle: મોટરસાઇકલ; Scooter: સ્કૂટર; Compact SUV: કૉમ્પેક્ટ SUV; MPV: MPV | the vehicle types, as said |  |
| `words.languageNames` | en: અંગ્રેજી; ta: તમિલ; hi: હિન્દી; mr: મરાઠી; gu: ગુજરાતી; pa: પંજાબી; as: આસામી; bn: બંગાળી; kn: કન્નડ; ml: મલયાલમ; or: ઓડિયા; te: તેલુગુ | names of the languages |  |
| `customer (man)` | Sureshbhai Raja | how Ria names a man (name not yet in this script) |  |
| `customer (woman)` | Priyaben Devi | how Ria names a woman (name not yet in this script) |  |
| `customer (no gender)` | Suresh Raja જી | how Ria names a customer with no gender on file |  |
| `money` | 16,600 રૂપિયા | 16,600 rupees |  |
| `date` | 25 નવેમ્બર | 25 November |  |
| `slot (spoken) today 4:00 PM` | આજે સાંજે 4 વાગ્યે | today 4:00 PM |  |
| `slot (written) today 4:00 PM` | આજે સાંજે 4:00 વાગ્યે | today 4:00 PM |  |
| `slot (spoken) tomorrow 11:00 AM` | કાલે સવારે 11 વાગ્યે | tomorrow 11:00 AM |  |
| `slot (written) tomorrow 11:00 AM` | કાલે સવારે 11:00 વાગ્યે | tomorrow 11:00 AM |  |
| `slot (spoken) tomorrow 4:30 PM` | કાલે સાંજે સાડા 4 વાગ્યે | tomorrow 4:30 PM |  |
| `slot (written) tomorrow 4:30 PM` | કાલે સાંજે 4:30 વાગ્યે | tomorrow 4:30 PM |  |
| `slot (spoken) today 1:30 PM` | આજે બપોરે દોઢ વાગ્યે | today 1:30 PM |  |
| `slot (written) today 1:30 PM` | આજે બપોરે 1:30 વાગ્યે | today 1:30 PM |  |
| `slot (spoken) day after tomorrow 11:15 AM` | પરમ દિવસે સવારે સવા 11 વાગ્યે | day after tomorrow 11:15 AM |  |
| `slot (written) day after tomorrow 11:15 AM` | મંગળવાર, 24 નવેમ્બરના રોજ સવારે 11:15 વાગ્યે | day after tomorrow 11:15 AM |  |
| `slot (spoken) in four days, 3:45 PM` | 26 નવેમ્બરના રોજ બપોરે પોણા 4 વાગ્યે | in four days, 3:45 PM |  |
| `slot (written) in four days, 3:45 PM` | ગુરુવાર, 26 નવેમ્બરના રોજ બપોરે 3:45 વાગ્યે | in four days, 3:45 PM |  |
| `slot (spoken) tomorrow 7:10 PM` | કાલે રાત્રે 7 વાગીને 10 મિનિટે | tomorrow 7:10 PM |  |
| `slot (written) tomorrow 7:10 PM` | કાલે રાત્રે 7:10 વાગ્યે | tomorrow 7:10 PM |  |

## Choices I am least sure of

- The customer is named with ભાઈ / બેન joined to the first name ("સુરેશભાઈ રાજા", "પ્રિયાબેન દેવી"). While a policy has no Gujarati-script name, the suffix is written in Latin letters ("Priyaben Devi") so one word does not mix scripts. With no gender on the policy the name is followed by જી. Please check all three, and whether "Sureshbhai" in Latin letters is read correctly by the voice.
- Ria uses આપ throughout; customers use તમે. Is આપ too formal for a phone call?
- વીમો (native) is used for insurance in Ria's lines; ઇન્શ્યોરન્સ only in "ઇન્શ્યોરન્સ કંપની".
- "{{insurer}} વાળો વીમો" for "your insurance with {{insurer}}", and "{{broker}} ની ટીમ" with a space before ની because the name is in Latin letters.
- કાલે for tomorrow (it also means yesterday; the future verb decides), પરમ દિવસે for the day after.
- આવજો as the goodbye on a business call.
- `family` reply: "હું એમના ઘરેથી બોલું છું" ("I am speaking from their home") rather than a word for "family member".
- Quotes are read as "પહેલો વિકલ્પ: {{insurer}}, પ્રીમિયમ {{premium}}", so the amount needs no case ending.
- The payment message puts the link last ("...Your secure link: {{payment_link}}"), so no full stop or danda sits against the address.
- "Registration ending 2291" is said as "the last four digits of the vehicle number are 2291", and in messages "(last digits of the number 2291)".
- Ria reads a quote's highlight only when the quote has one in this language (`hlByLang.gu`); otherwise she reads the insurer and premium only (`quotePlain`). The sample policies have no highlight in this language.
- Ria is written as a woman throughout (verb forms). If a broker sets a male voice, the lines need a male version.

## Loanwords

- Kept in Latin letters: AI, WhatsApp, OTP, SMS, SUV, MPV, the ₹ sign, every name that comes through a placeholder, and the bhai / ben suffix on a name still in Latin letters.
- Written in Gujarati script the way people say them: કૉલ, રેકોર્ડ, ઇન્શ્યોરન્સ, રિન્યૂ, રિન્યૂઅલ, પ્રીમિયમ, પોલિસી, પેમેન્ટ, લિંક, કાર્ડ, પાસવર્ડ, ડિસ્કાઉન્ટ, ટીમ, લાઇન, અપડેટ, શેર, નો-ક્લેમ બોનસ, આસિસ્ટન્ટ, ચેટ, સેડાન, હેચબેક, સ્કૂટર; in replies also સોરી, રોંગ નંબર, પ્લીઝ, ઇન્ટરેસ્ટ, થેંક યુ, ઓપ્શન, ડિટેલ્સ, ટાઇમ, ફોન.
