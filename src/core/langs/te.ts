/* Telugu. A draft translated from the English pack, not yet reviewed by a native speaker: every line, reply and
   message is listed in meta.unreviewed until that review. Insurer and brand names stay in English, as in the
   Tamil pack. Ria uses the respectful మీరు form and గారు after the customer's name throughout. */
import { LINE_KEYS, MESSAGE_KEYS, REPLY_KEYS, type LangPack } from './pack.js';
import { CONV_LINES_EN, CONV_REPLIES_EN, HUMAN_LINES_EN, HUMAN_REPLIES_EN } from './en.js';
import { grp } from '../format.js';
import { diffDays, istDate } from '../time.js';

const MONTHS = ['జనవరి', 'ఫిబ్రవరి', 'మార్చి', 'ఏప్రిల్', 'మే', 'జూన్', 'జులై', 'ఆగస్టు', 'సెప్టెంబర్', 'అక్టోబర్', 'నవంబర్', 'డిసెంబర్'];
/* Telugu says the month first: 'నవంబర్ 22' */
const spokenDate = (date: string): string => { const [, mo, d] = date.split('-').map(Number); return MONTHS[mo - 1] + ' ' + d; };
/* part of the day said before the hour, with the same boundaries as the Tamil pack */
const period = (h: number): string => h < 12 ? 'ఉదయం' : h < 16 ? 'మధ్యాహ్నం' : h < 19 ? 'సాయంత్రం' : 'రాత్రి';
const spokenSlot = (date: string, h: number, m: number, now: Date): string => {
  const d = diffDays(istDate(now), date);
  // a later date takes -న ('నవంబర్ 25న'), which attaches to the digit as Telugu writes it
  const day = d === 0 ? 'ఈరోజు' : d === 1 ? 'రేపు' : d === 2 ? 'ఎల్లుండి' : spokenDate(date) + 'న';
  const hh = ((h + 11) % 12) + 1;
  // one o'clock is singular: '1 గంటకు', otherwise '11 గంటలకు'
  const hours = hh === 1 && !m ? ' గంటకు' : ' గంటలకు';
  return day + ' ' + period(h) + ' ' + hh + (m ? ':' + String(m).padStart(2, '0') : '') + hours;
};

export const te: LangPack = {
  meta: {
    code: 'te', name: 'Telugu', nativeName: 'తెలుగు', providerCode: 'te-IN', status: 'draft',
    unreviewed: [...LINE_KEYS, ...REPLY_KEYS.map(k => 'reply.' + k), ...MESSAGE_KEYS.map(k => 'message.' + k)],
  },
  words: {
    greeting: { morning: 'నమస్కారం', afternoon: 'నమస్కారం', evening: 'నమస్కారం' },
    due: { today: 'ఈరోజుతో ముగుస్తుంది', tomorrow: 'రేపటితో ముగుస్తుంది', days: 'ఇంకా {{n}} రోజుల్లో ముగుస్తుంది' },
    honorific: { M: '', F: '' },
    ordinals: ['మొదటి', 'రెండో'],
    months: MONTHS,
    vehicles: { Sedan: 'సెడాన్', Hatchback: 'హ్యాచ్‌బ్యాక్', MPV: 'MPV', Motorcycle: 'మోటార్ సైకిల్', Scooter: 'స్కూటర్', 'Compact SUV': 'కాంపాక్ట్ SUV' },
    languageNames: { en: 'English', hi: 'హిందీ', ta: 'తమిళం', te: 'తెలుగు', kn: 'కన్నడ', ml: 'మలయాళం' },
  },
  lines: {
    open1: '{{greeting}}, నేను {{agent}}. {{broker}} తరఫున కాల్ చేస్తున్న AI అసిస్టెంట్‌ని.',
    open2: 'ఈ కాల్ రికార్డ్ కావచ్చు. నేను {{customer}} గారితో మాట్లాడుతున్నానా?',
    robot: 'అవునండి, నేను {{agent}}, {{broker}} నుంచి AI అసిస్టెంట్‌ని. మీకు కావాలంటే ఒక వ్యక్తితో కనెక్ట్ చేస్తాను. నేను {{customer}} గారితో మాట్లాడుతున్నానా?',
    confirmed: 'ధన్యవాదాలు. మీ వాహన ఇన్సూరెన్స్ రెన్యూవల్ గురించి కాల్ చేశాను. మీకు ఒక్క నిమిషం సమయం ఉందా?',
    confirmedCallback: 'ధన్యవాదాలు. చెప్పినట్టుగా, మీ వాహన ఇన్సూరెన్స్ రెన్యూవల్ గురించి మళ్ళీ కాల్ చేస్తున్నాను. మీకు ఒక్క నిమిషం సమయం ఉందా?',
    offer1: 'మీ {{vehicle}} వాహనానికి ఉన్న {{insurer}} ఇన్సూరెన్స్ {{due}}. రిజిస్ట్రేషన్ నంబర్ చివరి నాలుగు అంకెలు {{reg_last4}}.',
    offer2Premium: 'రెన్యూవల్ ప్రీమియం {{premium}}.',
    offer2Ncb: 'మీ {{ncb}} శాతం నో-క్లెయిమ్ బోనస్ ఈ ప్రీమియంలో కొనసాగుతుంది.',
    offer2Ask: 'రెన్యూ చేసుకుంటారా?',
    renew1: 'మంచిది. ఈ నంబర్‌కి WhatsApp-లో సురక్షితమైన పేమెంట్ లింక్ పంపిస్తాను.',
    renew2: 'దయచేసి ఈ కాల్‌లో కార్డ్ వివరాలు, OTP లేదా పాస్‌వర్డ్ చెప్పకండి. WhatsApp సరిపోతుందా, లేదా SMS కావాలా?',
    cardStop: 'దయచేసి అది ఈ కాల్‌లో చెప్పకండి. అది సురక్షితం కాదు. బదులుగా సురక్షితమైన పేమెంట్ లింక్ పంపిస్తాను. WhatsApp సరిపోతుందా, లేదా SMS కావాలా?',
    linkDone: 'పంపించాను. ఒక్క నిమిషంలో లింక్ వస్తుంది. ధన్యవాదాలు, మీ రోజు బాగా గడవాలి.',
    price1: 'అర్థమైంది. మీ కోసం వేరే ఆప్షన్లు కూడా ఉన్నాయి.',
    quote: '{{ordinal}} ఆప్షన్: {{insurer}}, {{premium}}. {{highlight}}.',
    quoteNote: '{{ordinal}} ఆప్షన్: {{insurer}}, {{premium}}. {{highlight}}.',
    quotePlain: '{{ordinal}} ఆప్షన్: {{insurer}}, {{premium}}.',
    priceAsk: 'వీటిలో ఒకటి తీసుకుంటారా? లేదా వివరాలు WhatsApp-లో పంపించమంటారా?',
    quoteChosen: 'సరే. {{insurer}}, {{premium}} ఆప్షన్‌కి పేమెంట్ లింక్ WhatsApp-లో పంపిస్తాను. దయచేసి ఈ కాల్‌లో కార్డ్ వివరాలు లేదా OTP చెప్పకండి.',
    discount: 'ఈ కాల్‌లో నేను డిస్కౌంట్ ఇవ్వలేను. నేను ఖచ్చితంగా చెప్పలేని విషయానికి హామీ ఇవ్వాలనుకోవడం లేదు. మా అడ్వైజర్‌ని మీకు కాల్ చేయమని చెప్పగలను. చెప్పమంటారా?',
    askTime: 'మీకు ఏ సమయం వీలవుతుంది?',
    advisorBooked: 'సరే, {{slot}} మా అడ్వైజర్ మీకు కాల్ చేస్తారు. ధన్యవాదాలు, మీ రోజు బాగా గడవాలి.',
    sendDetails: 'సరే. రెన్యూవల్ వివరాలు, ఆప్షన్లు WhatsApp-లో పంపిస్తాను. మళ్ళీ ఎప్పుడు కాల్ చేయమంటారు?',
    later1: 'పర్వాలేదు. మీకు ఏ సమయం వీలవుతుంది?',
    laterConfirm: 'అంటే, {{slot}} మీకు కాల్ చేస్తాను. సరేనా?',
    laterClose: 'ధన్యవాదాలు. అప్పుడు మాట్లాడదాం.',
    else1: 'తెలియజేసినందుకు ధన్యవాదాలు. మా రికార్డులు అప్‌డేట్ చేస్తాను. ఏ ఇన్సూరెన్స్ కంపెనీలో రెన్యూ చేశారో చెప్పగలరా? ఇష్టం లేకపోతే చెప్పనవసరం లేదు.',
    else2: 'ధన్యవాదాలు. కొత్త పాలసీ ఎప్పుడు ముగుస్తుందో మీకు తెలుసా? ఇది కూడా చెప్పనవసరం లేదు.',
    elseClose: 'ధన్యవాదాలు. జాగ్రత్తగా వాహనం నడపండి.',
    sold1: 'చెప్పినందుకు ధన్యవాదాలు. మా రికార్డులు అప్‌డేట్ చేస్తాను. మీరు వేరే వాహనం కొన్నట్లయితే, దాని ఇన్సూరెన్స్ గురించి {{broker}} నుంచి మీకు కాల్ చేయమంటారా?',
    soldYes: 'ధన్యవాదాలు. మా టీమ్ ఒక పని రోజు లోపు మీకు కాల్ చేస్తుంది. నమస్కారం.',
    soldNo: 'పర్వాలేదు. ధన్యవాదాలు, జాగ్రత్తగా వాహనం నడపండి.',
    human1: 'సరే. ఇప్పుడే మిమ్మల్ని {{broker}} టీమ్‌కి కనెక్ట్ చేస్తాను. దయచేసి లైన్‌లో ఉండండి.',
    notInt: 'అర్థమైంది. మీ సమయానికి ధన్యవాదాలు. నమస్కారం.',
    dnc: 'తప్పకుండా. మీ అభ్యర్థన నోట్ చేసుకున్నాను. ఇబ్బంది కలిగించినందుకు క్షమించండి. నమస్కారం.',
    wrong1: 'ధన్యవాదాలు. వారికి ఎప్పుడు కాల్ చేస్తే బాగుంటుందో చెప్పగలరా? నేను ఏ వివరాలూ చెప్పను.',
    unavailClose: 'ధన్యవాదాలు. {{slot}} మళ్ళీ ప్రయత్నిస్తాం. నమస్కారం.',
    wrongNum: 'ఇబ్బంది కలిగించినందుకు క్షమించండి. ధన్యవాదాలు.',
    voicemail: 'నమస్కారం, నేను {{agent}}, {{broker}} నుంచి AI అసిస్టెంట్‌ని. వాహన ఇన్సూరెన్స్ రెన్యూవల్ గురించి కాల్ చేశాను. దయచేసి ఇదే నంబర్‌కి మాకు తిరిగి కాల్ చేయండి. ధన్యవాదాలు.',
    unclear1: 'క్షమించండి, మళ్ళీ ఒకసారి చెప్తారా?',
    unclear2: 'క్షమించండి, నాకు సరిగ్గా అర్థం కావడం లేదు. మిమ్మల్ని ఒక వ్యక్తితో కనెక్ట్ చేస్తాను.',
    silence1: 'క్షమించండి, మీ మాట వినిపించడం లేదు. లైన్‌లో ఉన్నారా?',
    silenceEnd: 'ఇంకా మీ మాట వినిపించడం లేదు. తర్వాత మళ్ళీ కాల్ చేస్తాను. ధన్యవాదాలు. నమస్కారం.',
    endEarly: 'క్షమించండి, ఈ కాల్‌ను ఇప్పుడే ముగించాల్సి వస్తోంది. మేము మళ్ళీ కాల్ చేస్తాము. ధన్యవాదాలు.',
    aiAgain: 'అవును, నేను {{agent}}, {{broker}} తరఫున AI అసిస్టెంట్‌ని, మనిషిని కాదు. మీరు కావాలంటే మిమ్మల్ని ఒక వ్యక్తితో కలుపుతాను.',
    holdOn: 'తప్పకుండా, నిదానంగా రండి. నేను లైన్‌లోనే ఉన్నాను.',
    sorry: 'అందుకు క్షమించండి. మీరు కావాలంటే ఇప్పుడే మిమ్మల్ని ఒక వ్యక్తితో కలుపుతాను.',
    offTopic: 'క్షమించండి, ఈ కాల్‌లో నేను మీ వాహన బీమా రెన్యూవల్ విషయంలో మాత్రమే సహాయం చేయగలను.',
    defer: 'దీనికి సరైన సమాధానం మా అడ్వైజర్‌తో నిర్ధారించి చెబుతాము.',
    clarify: 'నిర్ధారించుకోవడానికి అడుగుతున్నాను, మీ సమాధానం అవునా కాదా?',
    trust: 'ఇది న్యాయమైన ప్రశ్న. ఈ కాల్‌లో నేను ఎప్పుడూ కార్డ్ వివరాలు, OTP లేదా పాస్‌వర్డ్ అడగను, మీరు {{broker}} సాధారణ నంబర్‌కు కాల్ చేసి కూడా తనిఖీ చేసుకోవచ్చు.',
    switched: 'సరే, తప్పకుండా, తెలుగులో మాట్లాడదాం.',
    rephraseIdentity: 'క్షమించండి, మళ్ళీ ఒకసారి చెప్తారా? నేను {{customer}} గారితో మాట్లాడుతున్నానా?',
    rephraseYesNo: 'క్షమించండి, మళ్ళీ ఒకసారి చెప్తారా?',
    rephraseRenew: 'క్షమించండి, మళ్ళీ ఒకసారి చెప్తారా?',
    rephraseChannel: 'క్షమించండి, మళ్ళీ ఒకసారి చెప్తారా?',
    rephraseTime: 'క్షమించండి, మళ్ళీ ఒకసారి చెప్తారా?',
    rephraseQuote: 'క్షమించండి, మళ్ళీ ఒకసారి చెప్తారా?',
    choicesYesNo: 'క్షమించండి, మళ్ళీ ఒకసారి చెప్తారా?',
    choicesChannel: 'క్షమించండి, మళ్ళీ ఒకసారి చెప్తారా?',
    choicesTime: 'క్షమించండి, మళ్ళీ ఒకసారి చెప్తారా?',
    choicesQuote: 'క్షమించండి, మళ్ళీ ఒకసారి చెప్తారా?',
    choicesSkip: 'క్షమించండి, మళ్ళీ ఒకసారి చెప్తారా?',
    /* not translated yet: the English wording, listed as unreviewed */
    ...CONV_LINES_EN,
    ...HUMAN_LINES_EN,
  },
  replies: {
    me: { says: 'అవునండి, నేనే మాట్లాడుతున్నాను.' },
    family: { says: 'వాళ్ళు ఇప్పుడు ఇంట్లో లేరండి. నేను వాళ్ళ ఫ్యామిలీ మెంబర్‌ని.' },
    wrongnum: { says: 'సారీ, ఇది రాంగ్ నంబర్ అండి.' },
    robot: { says: 'ఆగండి, మీరు రోబోనా?' },
    go: { says: 'సరే, చెప్పండి.' },
    busy: { says: 'ఇప్పుడు కొంచెం బిజీగా ఉన్నాను. తర్వాత కాల్ చేయండి.' },
    renew: { says: 'సరే, renew చేసేద్దాం.' },
    price: { says: 'ప్రీమియం చాలా ఎక్కువగా ఉంది. ఇంకా తక్కువది ఏమైనా ఉందా?' },
    later: { says: 'తర్వాత కాల్ చేస్తారా?' },
    elsewhere: { says: 'నేను పోయిన వారమే వేరే చోట renew చేసేశాను.' },
    sold: { says: 'ఆ బండి అమ్మేశానండి.' },
    human: { says: 'నేను ఎవరైనా మనిషితో మాట్లాడాలండి.' },
    notint: { says: 'వద్దండి, interest లేదు.' },
    dnc: { says: 'దయచేసి మళ్ళీ కాల్ చేయకండి.' },
    wa: { says: 'WhatsApp-లోనే పంపండి.' },
    sms: { says: 'SMS పంపండి.' },
    card: { says: 'నా కార్డ్ నంబర్ ఇప్పుడే చెప్పేయనా?' },
    q1: { says: 'మొదటి ఆప్షన్ ఓకే, లింక్ పంపండి.' },
    q2: { says: 'రెండో ఆప్షన్ ఓకే, లింక్ పంపండి.' },
    details: { says: 'వివరాలు WhatsApp-లో పంపండి చాలు.' },
    discount: { says: 'ఇంకా ఎక్కువే ఉంది. ఏమైనా discount ఇవ్వగలరా?' },
    yesAdvisor: { says: 'సరే, అలాగే చేయండి.' },
    noThanks: { says: 'వద్దు, థ్యాంక్స్.' },
    yesNewVehicle: { says: 'సరే, అలాగే చేయండి.' },
    right: { says: 'అవును, కరెక్ట్.' },
    notRight: { says: 'లేదు, వేరే టైమ్ చెప్తాను.' },
    skip: { says: 'అది చెప్పాలని లేదండి.' },
    ok: { says: 'సరే, థ్యాంక్స్.' },
    eve: { says: 'సాయంత్రం 6 తర్వాత కాల్ చేయండి.' },
    mor: { says: 'రేపు పొద్దున కాల్ చేయండి.' },
    slot: { says: '{{slot}} కాల్ చేయండి.' },
    otherTime: { says: 'వేరే టైమ్‌లో కాల్ చేయండి.' },
    ins: { says: '{{insurer}}-లో తీసుకున్నాను.' },
    insOther: { says: 'వేరే కంపెనీలో తీసుకున్నాను.' },
    expsame: { says: 'వచ్చే సంవత్సరం {{date}} వరకు ఉంటుంది.' },
    expskip: { says: 'సరిగ్గా తెలియదండి.' },
    lang: { says: '{{language}}లో మాట్లాడొచ్చా?' },
    hold: { says: 'ఒక్క నిమిషం ఆగండి.' },
    angry: { says: 'మీరు మళ్ళీ మళ్ళీ విసిగిస్తున్నారు, చాలా కోపంగా ఉంది.' },
    offtopic: { says: 'అది వదిలేయండి, ఒక జోక్ చెప్పండి.' },
    question: { says: 'ఈ పాలసీలో వరద నష్టం కవర్ అవుతుందా?' },
    trust: { says: 'ఇది మోసం కాల్ కాదని నాకెలా తెలుస్తుంది?' },
    unsure: { says: 'చూద్దాం.' },
    priceq: { says: 'ఎంత అవుతుంది?' },
    ...CONV_REPLIES_EN,
    ...HUMAN_REPLIES_EN,
  },
  messages: {
    payment: 'నమస్కారం {{customer_name}} గారు, ఇది {{broker_name}}. మీ {{vehicle}} వాహనం (నంబర్ చివర {{registration_last4}}) ఇన్సూరెన్స్ రెన్యూ చేయడానికి సురక్షితమైన లింక్: {{payment_link}}. {{insurer}}, ప్రీమియం ₹{{premium}}. కాల్‌లో గానీ చాట్‌లో గానీ మేము కార్డ్ వివరాలు, OTP లేదా పాస్‌వర్డ్ ఎప్పుడూ అడగము.',
    missed: 'నమస్కారం {{customer_name}} గారు, ఇది {{broker_name}}. {{expiry_date}}న ముగిసే మీ వాహన ఇన్సూరెన్స్ రెన్యూవల్ గురించి మీకు కాల్ చేయడానికి ప్రయత్నించాము. ఇదే నంబర్‌కి మాకు తిరిగి కాల్ చేయవచ్చు, లేదా మీకు వీలైన సమయాన్ని రిప్లై చేయండి.',
    callback: 'నమస్కారం {{customer_name}} గారు, మాట్లాడినట్టుగా, మీ వాహన ఇన్సూరెన్స్ రెన్యూవల్ గురించి {{callback_time}} మీకు కాల్ చేస్తాము. ఈ సమయం మీకు వీలు కాకపోతే, కొత్త సమయాన్ని రిప్లై చేయండి. - {{broker_name}}',
    renewed: 'నమస్కారం {{customer_name}} గారు, ధన్యవాదాలు. మీ {{vehicle}} వాహనం (నంబర్ చివర {{registration_last4}}) రెన్యూవల్ మాకు అందింది. మీ పాలసీ డాక్యుమెంట్ త్వరలో పంపిస్తాము. సహాయం కోసం ఈ మెసేజ్‌కి రిప్లై చేయండి. - {{broker_name}}',
    quotes: 'నమస్కారం {{customer_name}} గారు, మాట్లాడినట్టుగా, మీ {{vehicle}} వాహనం (నంబర్ చివర {{registration_last4}}) రెన్యూవల్ ఆప్షన్లు: ప్రస్తుతం {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. ఆప్షన్ నంబర్‌తో రిప్లై చేయండి, లేదా అనుకున్నట్టుగా మేము మీకు కాల్ చేస్తాము. - {{broker_name}}',
    reminder: 'నమస్కారం {{customer_name}} గారు, ఇది {{broker_name}}. గుర్తుచేస్తున్నాము: మీ {{vehicle}} వాహనం (నంబర్ చివర {{registration_last4}}) ఇన్సూరెన్స్ రెన్యూవల్ చెల్లింపు ఇంకా పూర్తి కాలేదు. సురక్షితమైన లింక్: {{payment_link}}. {{insurer}}, ప్రీమియం ₹{{premium}}. ఇప్పటికే చెల్లించి ఉంటే, ఈ మెసేజ్‌ను పట్టించుకోకండి. కాల్‌లో గానీ చాట్‌లో గానీ మేము కార్డ్ వివరాలు, OTP లేదా పాస్‌వర్డ్ ఎప్పుడూ అడగము.',
  },
  grammar: {
    customerName: p => p.nameByLang?.te ?? p.name,
    vehicle: vt => te.words.vehicles[vt] ?? vt,
    money: n => grp(n) + ' రూపాయలు',
    date: spokenDate,
    slot: (sl, now) => spokenSlot(sl.date, sl.h, sl.m, now),
    slotLabel: (sl, now) => spokenSlot(sl.date, sl.h, sl.m, now),
    quote: q => {
      const hl = q.hlByLang?.te;
      return hl ? { line: 'quote', highlight: hl } : { line: 'quotePlain', highlight: '' };
    },
  },
};
