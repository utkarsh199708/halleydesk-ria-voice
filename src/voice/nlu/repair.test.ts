/* Repair and strict endings, at the real script's points, rules only (no model).

   - Repair: "you're not listening", "wait", "say that again", "slowly", "hello? are you there?", "I don't understand"
     in English, Hinglish (Roman), Hindi (Devanagari) and English written in Devanagari (the hi-IN recogniser). When
     the script offers the `rep_*` intent it wins over every other reading; do not call, a request for a person and a
     named language still come first. A lead-in ("ek minute, ...", "listen, ...") yields to a clear answer said with it.
   - Strict endings: not interested, do not call, sold, renewed elsewhere and wrong number need their own clear words;
     a "not", "no" or "nahi" inside a longer sentence is never one of them.
   - Honest confidence: an ending carries `data.confidence`; a bare "no" or an ending said after a repair lead-in is
     below 0.8, so the script confirms it before closing the call.

   The rep_* options come from the script's INTENT_META when it has them; until then they are built here from the same
   ids (hint and two examples), and `bare` runs give them no examples at all: detection carries them. The script
   offers all six at every point, the identity check too (they say nothing about the policy), so each repair is its
   own intent there as well. */
import { describe, expect, it } from 'vitest';
import type { ChatModel } from '../contracts.js';
import type { IntentOption, Turn } from '../../core/kernel.js';
import { hasPack } from '../../core/langs/index.js';
import { samplePolicies } from '../../core/sample/index.js';
import { createDialogue } from '../../core/script/index.js';
import { FAQ_INTENTS, INTENT_META, SOFT_OBJECTIONS } from '../../core/script/intents.js';
import { buildSlots, istMoment } from '../../core/time.js';
import { defaultRules, type DialogueInput } from '../../core/types.js';
import { createNlu, detectRepair, repairText } from './index.js';

const now = istMoment('2026-11-23', 11 * 60); // Monday 11:00 AM India time
const rules = defaultRules();
const policy = samplePolicies(now).find(p => p.no === 'HD-MOT-2026-00101')!;
const nlu = createNlu({ clock: () => now });
const HG = hasPack('hg') ? 'hg' : 'en';

const REP_STAND_IN: Record<string, [string, string[]]> = {
  rep_notlistening: ['Says Ria is not listening or asks her to listen', ['You are not listening', 'Listen to me']],
  rep_wait: ['Asks Ria to wait a moment', ['Wait', 'One minute']],
  rep_repeat: ['Asks Ria to say it again', ['Can you repeat that?', 'What did you say?']],
  rep_slow: ['Asks Ria to speak more slowly', ['Speak slowly', 'Too fast']],
  rep_hello: ['Checks whether Ria is still there', ['Hello?', 'Are you there?']],
  rep_confused: ['Says they did not understand', ['I do not understand', 'What do you mean?']],
};
const REP = Object.keys(REP_STAND_IN);

function repOption(id: string, bare: boolean): IntentOption {
  const meta = (INTENT_META as Record<string, { hint: string; examples: string[] } | undefined>)[id];
  const [hint, examples] = REP_STAND_IN[id];
  return { id, label: meta?.examples[0] ?? examples[0], hint: meta?.hint ?? hint, examples: bare ? [] : [...(meta?.examples ?? examples)] };
}

const PATHS = {
  identity: [], goAhead: ['me'], offer: ['me', 'go'], channel: ['me', 'go', 'renew'], quotes: ['me', 'go', 'price'],
  advisorAsk: ['me', 'go', 'price', 'discount'], callbackTime: ['me', 'go', 'later'], elseIns: ['me', 'go', 'elsewhere'], family: ['family'],
} as const satisfies Record<string, readonly string[]>;
type Point = keyof typeof PATHS;

interface At { turn: Turn; options: IntentOption[] }
function at(point: Point, o: { rep?: boolean; bare?: boolean; lang?: string } = {}): At {
  const input: DialogueInput = {
    policy, rules, lang: o.lang ?? 'en', now, attempt: 1, reason: 'first', slots: buildSlots(now, rules),
    handoverTo: 'Kowsalya Ravi', langs: ['en', 'hi', 'hg', 'ta'].filter(hasPack), checks: { dnc: true, window: true },
  };
  const d = createDialogue(input);
  let turn = d.start();
  for (const id of PATHS[point]) turn = d.handle(id);
  const before = point === 'identity' || point === 'family';
  // the script's own rep_* options when it offers them; otherwise the stand-ins, where the script will offer them
  let options = turn.expect.filter(x => o.rep !== false || !/^rep_/.test(x.id));
  const have = new Set(options.map(x => x.id));
  const side = before ? ['faq_who', 'faq_number', 'faq_fraud'] : [...FAQ_INTENTS, ...(['offer', 'goAhead', 'quotes'].includes(point) ? SOFT_OBJECTIONS : [])];
  for (const id of side) if (!have.has(id) && INTENT_META[id]) options.push({ id, label: INTENT_META[id].examples[0], hint: INTENT_META[id].hint, examples: [...INTENT_META[id].examples] });
  if (o.rep !== false) for (const id of REP) if (!have.has(id)) options.push(repOption(id, !!o.bare));
  if (o.bare) options = options.map(x => (/^rep_/.test(x.id) ? { ...x, examples: [] } : x));
  return { turn, options };
}

async function understand(point: Point, said: string, o: { rep?: boolean; bare?: boolean; lang?: string } = {}) {
  const { turn, options } = at(point, o);
  const last = turn.say.map(l => l.text).join(' ');
  return nlu.classify({ heard: { text: said, english: said, audioSec: 1, ms: 1 }, options, lang: o.lang ?? 'hg', lastLineEnglish: last });
}

/** [point, heard, expected intent] */
type Case = [Point, string, string | null];

/* ---------- the PO's call C-261203-1238-00122, verbatim ---------- */
describe("the product owner's call, as the recogniser wrote it", () => {
  it('the echo of her own sentence followed by "yes are you talking to Neha Gupta" is the customer confirming', async () => {
    const r = await understand('identity', 'यह कॉल रिकॉर्ड हो सकती है क्या मेरी बात नेहा गुप्ता जी से हो रही है एस यू आर टॉकिंग टू नेहा गुप्ता', { lang: HG });
    expect(r.intent).toBe('me');
  });
  it('"talk to me in English" (Devanagari) asks for English', async () => {
    const r = await understand('goAhead', 'टॉक टू मी इन इंग्लिश', { lang: HG });
    expect(r.intent).toBe('lang:en');
    expect(r.data?.lang).toBe('en');
  });
  it('"so tell me what is the matter" (English in Devanagari) is go ahead, not a repair', async () => {
    const r = await understand('goAhead', 'सो टेल मी व्हाट इस थे मैटर');
    expect(r.intent).toBe('go');
    expect(detectRepair('सो टेल मी व्हाट इस थे मैटर')).toBeNull();
  });
  it('"why were you not listening to me" is the not-listening repair, never not interested', async () => {
    const said = 'व्हाय वेयर यू नॉट लिसनिंग टू में';
    expect((await understand('offer', said)).intent).toBe('rep_notlistening');
    expect((await understand('offer', said, { bare: true })).intent).toBe('rep_notlistening');
    expect((await understand('offer', said, { lang: HG })).intent).toBe('rep_notlistening');
    // where the script offers no repair, it is not understood (the old reading was "not interested")
    const old = await understand('offer', said, { rep: false });
    expect(old.intent).toBeNull();
    expect(repairText(said)).toBe('why were you not listening to mein');
  });
  it('the same in Roman letters, at every point after identity', async () => {
    for (const point of ['goAhead', 'offer', 'channel', 'quotes', 'advisorAsk', 'callbackTime', 'elseIns'] as Point[]) {
      expect([point, (await understand(point, 'why were you not listening to me')).intent]).toEqual([point, 'rep_notlistening']);
      expect([point, (await understand(point, 'why were you not listening to me', { rep: false })).intent]).toEqual([point, null]);
    }
  });
});

/* ---------- repair: every intent, every language, many points ---------- */
const REPAIRS: Case[] = [
  /* not listening: English */
  ['offer', 'you are not listening', 'rep_notlistening'],
  ['offer', 'you are not listening to me', 'rep_notlistening'],
  ['offer', "you're not listening to me at all", 'rep_notlistening'],
  ['offer', 'why are you not listening', 'rep_notlistening'],
  ['offer', 'you never listen', 'rep_notlistening'],
  ['offer', "you don't listen to what i say", 'rep_notlistening'],
  ['offer', 'are you even listening', 'rep_notlistening'],
  ['offer', 'are you listening to me', 'rep_notlistening'],
  ['offer', 'listen to me', 'rep_notlistening'],
  ['offer', 'listen', 'rep_notlistening'],
  ['offer', 'please listen first', 'rep_notlistening'],
  ['offer', 'just listen', 'rep_notlistening'],
  ['offer', 'hear me out', 'rep_notlistening'],
  ['offer', 'let me finish', 'rep_notlistening'],
  ['offer', 'let me speak', 'rep_notlistening'],
  ['offer', 'stop talking', 'rep_notlistening'],
  ['offer', "you keep talking, don't interrupt me", 'rep_notlistening'],
  ['offer', 'i told you already', 'rep_notlistening'],
  ['channel', 'you are not hearing me', 'rep_notlistening'],
  ['quotes', 'did you not hear me', 'rep_notlistening'],
  ['goAhead', 'excuse me', 'rep_notlistening'],
  /* not listening: Hinglish */
  ['offer', 'aap sun nahi rahi', 'rep_notlistening'],
  ['offer', 'aap meri baat sun hi nahi rahi ho', 'rep_notlistening'],
  ['offer', 'aap meri baat kyun nahi sun rahi', 'rep_notlistening'],
  ['offer', 'meri baat nahi sun rahi aap', 'rep_notlistening'],
  ['offer', 'suno', 'rep_notlistening'],
  ['offer', 'suniye', 'rep_notlistening'],
  ['offer', 'arre suniye toh', 'rep_notlistening'],
  ['offer', 'meri baat suniye', 'rep_notlistening'],
  ['offer', 'pehle meri baat suno', 'rep_notlistening'],
  ['offer', 'mujhe bolne do', 'rep_notlistening'],
  ['offer', 'aap sunti hi nahi ho', 'rep_notlistening'],
  ['offer', 'aap sun rahi ho ya nahi', 'rep_notlistening'],
  ['offer', 'beech mein mat boliye', 'rep_notlistening'],
  ['offer', 'maine bola na', 'rep_notlistening'],
  ['channel', 'aapne suna nahi maine kya kaha', 'rep_notlistening'],
  ['offer', 'kya aap meri baat sun rahi hain', 'rep_notlistening'],
  ['quotes', 'aap samajh nahi rahi ho', 'rep_notlistening'],
  /* not listening: Hindi and English in Devanagari */
  ['offer', 'आप सुन नहीं रही हो', 'rep_notlistening'],
  ['offer', 'आप मेरी बात नहीं सुन रही', 'rep_notlistening'],
  ['offer', 'सुनिए', 'rep_notlistening'],
  ['offer', 'मेरी बात सुनो', 'rep_notlistening'],
  ['offer', 'यू आर नॉट लिसनिंग', 'rep_notlistening'],
  ['offer', 'लिसन टू मी', 'rep_notlistening'],
  ['goAhead', 'व्हाय आर यू नॉट लिसनिंग', 'rep_notlistening'],

  /* wait */
  ['offer', 'wait', 'rep_wait'],
  ['offer', 'wait a minute', 'rep_wait'],
  ['offer', 'wait wait wait', 'rep_wait'],
  ['offer', 'hold on', 'rep_wait'],
  ['offer', 'hold on please', 'rep_wait'],
  ['offer', 'one second', 'rep_wait'],
  ['offer', 'just a moment', 'rep_wait'],
  ['offer', 'give me a minute', 'rep_wait'],
  ['channel', 'one minute please', 'rep_wait'],
  ['quotes', 'hang on', 'rep_wait'],
  ['offer', 'ek minute', 'rep_wait'],
  ['offer', 'ek minute ruko', 'rep_wait'],
  ['offer', 'ruko', 'rep_wait'],
  ['offer', 'ruko ruko', 'rep_wait'],
  ['offer', 'ruko ruko suniye', 'rep_wait'],
  ['offer', 'zara rukiye', 'rep_wait'],
  ['offer', 'thoda ruko', 'rep_wait'],
  ['offer', 'ek second', 'rep_wait'],
  ['offer', 'haan ek minute', 'rep_wait'],
  ['offer', 'line pe rahiye', 'rep_wait'],
  ['offer', 'wait one minute', 'rep_wait'],
  ['offer', "hold on hold on, i'm getting into the car", 'rep_wait'],
  ['offer', 'ek minute haan, main gaadi side pe lagata hoon', 'rep_wait'],
  ['offer', 'एक मिनट', 'rep_wait'],
  ['offer', 'एक मिनट रुकिए', 'rep_wait'],
  ['offer', 'रुको रुको', 'rep_wait'],
  ['offer', 'वेट', 'rep_wait'],
  ['offer', 'वेट अ मिनट', 'rep_wait'],
  ['offer', 'होल्ड ऑन', 'rep_wait'],
  ['identity', 'wait', 'rep_wait'],
  ['identity', 'ek minute', 'rep_wait'],
  ['identity', 'एक मिनट', 'rep_wait'],

  /* repeat */
  ['offer', 'repeat', 'rep_repeat'],
  ['offer', 'can you repeat that', 'rep_repeat'],
  ['offer', 'please repeat', 'rep_repeat'],
  ['offer', 'say that again', 'rep_repeat'],
  ['offer', 'come again', 'rep_repeat'],
  ['offer', 'pardon', 'rep_repeat'],
  ['offer', 'sorry?', 'rep_repeat'],
  ['offer', 'what?', 'rep_repeat'],
  ['offer', 'what did you say', 'rep_repeat'],
  ['offer', 'sorry i did not catch that', 'rep_repeat'],
  ['offer', 'i could not hear you', 'rep_repeat'],
  ['offer', 'your voice is breaking', 'rep_repeat'],
  ['offer', 'phir se boliye', 'rep_repeat'],
  ['offer', 'dobara bataiye', 'rep_repeat'],
  ['offer', 'ek baar aur boliye', 'rep_repeat'],
  ['offer', 'kya bola aapne', 'rep_repeat'],
  ['offer', 'kya kaha', 'rep_repeat'],
  ['offer', 'kya?', 'rep_repeat'],
  ['offer', 'awaaz nahi aa rahi', 'rep_repeat'],
  ['offer', 'sunai nahi diya', 'rep_repeat'],
  ['offer', 'maine suna nahi', 'rep_repeat'],
  ['offer', 'फिर से बोलिए', 'rep_repeat'],
  ['offer', 'दोबारा बोलो', 'rep_repeat'],
  ['offer', 'क्या बोला', 'rep_repeat'],
  ['offer', 'आवाज़ नहीं आ रही', 'rep_repeat'],
  ['offer', 'सुनाई नहीं दिया', 'rep_repeat'],
  ['offer', 'कैन यू रिपीट', 'rep_repeat'],
  ['offer', 'प्लीज रिपीट', 'rep_repeat'],
  ['offer', 'सॉरी', 'rep_repeat'],
  ['channel', 'what was that', 'rep_repeat'],
  ['quotes', 'repeat the amounts please', 'rep_repeat'],
  ['identity', 'sorry?', 'rep_repeat'],
  ['identity', 'kya bola', 'rep_repeat'],
  ['identity', 'can you repeat', 'rep_repeat'],
  ['identity', 'फिर से बोलिए', 'rep_repeat'],
  ['offer', 'wait, tell me the amount again', 'rep_repeat'],
  ['offer', 'tell me that again', 'rep_repeat'],
  ['offer', 'thirumba sollunga', 'rep_repeat'],
  ['offer', 'திரும்ப சொல்லுங்க', 'rep_repeat'],

  /* slowly */
  ['offer', 'slowly', 'rep_slow'],
  ['offer', 'speak slowly please', 'rep_slow'],
  ['offer', 'you are speaking too fast', 'rep_slow'],
  ['offer', 'slow down', 'rep_slow'],
  ['offer', 'can you speak a bit slower', 'rep_slow'],
  ['offer', 'dheere boliye', 'rep_slow'],
  ['offer', 'thoda dheere', 'rep_slow'],
  ['offer', 'itna fast mat boliye', 'rep_slow'],
  ['offer', 'aaram se boliye', 'rep_slow'],
  ['offer', 'jaldi jaldi mat bolo', 'rep_slow'],
  ['offer', 'धीरे बोलिए', 'rep_slow'],
  ['offer', 'थोड़ा धीरे बोलो', 'rep_slow'],
  ['offer', 'स्लोली प्लीज', 'rep_slow'],
  ['offer', 'மெதுவா பேசுங்க', 'rep_slow'],
  ['channel', 'please speak slowly i am old', 'rep_slow'],
  ['quotes', 'too fast, say the amounts slowly', 'rep_slow'],

  /* hello */
  ['offer', 'hello', 'rep_hello'],
  ['offer', 'hello?', 'rep_hello'],
  ['offer', 'hello hello', 'rep_hello'],
  ['offer', 'haan hello', 'rep_hello'],
  ['offer', 'hello ji', 'rep_hello'],
  ['offer', 'haan haan hello hello', 'rep_hello'],
  ['offer', 'are you there', 'rep_hello'],
  ['offer', 'hello are you there', 'rep_hello'],
  ['offer', 'are you still there', 'rep_hello'],
  ['offer', 'can you hear me', 'rep_hello'],
  ['offer', 'hello can you hear me', 'rep_hello'],
  ['offer', 'aap line pe ho', 'rep_hello'],
  ['offer', 'meri awaaz aa rahi hai', 'rep_hello'],
  ['offer', 'aap sun rahi ho', 'rep_hello'],
  ['offer', 'sun rahe ho kya', 'rep_hello'],
  ['offer', 'हेलो', 'rep_hello'],
  ['offer', 'हेलो हेलो', 'rep_hello'],
  ['offer', 'हैलो आर यू देयर', 'rep_hello'],
  ['offer', 'कैन यू हियर मी', 'rep_hello'],
  ['offer', 'मेरी आवाज़ आ रही है', 'rep_hello'],
  ['offer', 'आप सुन रही हो', 'rep_hello'],
  ['offer', 'கேக்குதா', 'rep_hello'],
  ['channel', 'hello?', 'rep_hello'],
  ['quotes', 'hello hello', 'rep_hello'],
  ['identity', 'hello?', 'rep_hello'],
  ['identity', 'haan hello', 'rep_hello'],
  ['identity', 'are you there', 'rep_hello'],
  ['offer', 'Hello? Sun rahi ho?', 'rep_hello'],
  ['offer', 'हेलो सुन रही हो', 'rep_hello'],

  /* confused */
  ['offer', "i don't understand", 'rep_confused'],
  ['offer', 'i did not understand', 'rep_confused'],
  ['offer', 'what do you mean', 'rep_confused'],
  ['offer', 'i am confused', 'rep_confused'],
  ['offer', 'what does that mean', 'rep_confused'],
  ['offer', 'can you explain again', 'rep_confused'],
  ['offer', 'samajh nahi aaya', 'rep_confused'],
  ['offer', 'kuch samajh nahi aa raha', 'rep_confused'],
  ['offer', 'main samjha nahi', 'rep_confused'],
  ['offer', 'kya matlab', 'rep_confused'],
  ['offer', 'aap kya bol rahi ho', 'rep_confused'],
  ['offer', 'समझ नहीं आया', 'rep_confused'],
  ['offer', 'मैं समझा नहीं', 'rep_confused'],
  ['offer', 'क्या मतलब', 'rep_confused'],
  ['offer', 'आई डोंट अंडरस्टैंड', 'rep_confused'],
  ['offer', 'व्हाट डू यू मीन', 'rep_confused'],
  ['offer', 'puriyala', 'rep_confused'],
  ['offer', 'புரியல', 'rep_confused'],
  ['channel', 'samajh nahi aaya kaunsa', 'rep_confused'],
  ['quotes', 'i am confused which one', 'rep_confused'],
  ['goAhead', 'i did not understand what you said', 'rep_confused'],

  /* two repairs in one: the strongest, in the order a person answers them */
  ['offer', 'hello hello you are not listening', 'rep_notlistening'],
  ['offer', 'wait wait what did you say', 'rep_repeat'],
  ['offer', "i don't understand, please repeat slowly", 'rep_confused'],
  ['offer', 'please repeat slowly', 'rep_slow'],
  ['offer', 'ruko, phir se boliye', 'rep_repeat'],
];

describe('repair is understood, and beats every other reading', () => {
  it('has at least 150 cases', () => { expect(REPAIRS.length).toBeGreaterThanOrEqual(150); });
  it.each(REPAIRS)('[%s] %s -> %s', async (point, said, intent) => {
    const r = await understand(point, said);
    expect([said, r.intent]).toEqual([said, intent]);
    expect(r.source).toBe('rules');
    expect(r.confidence).toBeGreaterThanOrEqual(0.85);
  });
  it.each(REPAIRS.filter((_, i) => i % 3 === 0))('with no examples on the rep_* options: [%s] %s', async (point, said, intent) => {
    expect([said, (await understand(point, said, { bare: true })).intent]).toEqual([said, intent]);
  });
  it.each(REPAIRS)('never an ending where the script offers no repair: [%s] %s', async (point, said) => {
    const r = await understand(point, said, { rep: false });
    expect([said, r.intent && /^(notint|dnc|sold|elsewhere|wrongnum)$/.test(r.intent) ? r.intent : 'fine']).toEqual([said, 'fine']);
  });
});

describe('during the identity check every repair is offered and is its own intent (no fallback needed)', () => {
  const cases: Case[] = [
    ['identity', 'speak slowly please', 'rep_slow'],
    ['identity', 'dheere boliye', 'rep_slow'],
    ['identity', 'samajh nahi aaya', 'rep_confused'],
    ['identity', 'you are not listening', 'rep_notlistening'],
    ['identity', 'आप सुन नहीं रही', 'rep_notlistening'],
    ['family', 'what do you mean', 'rep_confused'],
  ];
  it.each(cases)('[%s] %s', async (point, said, intent) => {
    expect([said, (await understand(point, said)).intent]).toEqual([said, intent]);
  });
});

/* ---------- what comes first, and what yields ---------- */
const PRECEDENCE: Case[] = [
  // compliance first: do not call and a person
  ['offer', 'you are not listening, stop calling me', 'dnc'],
  ['offer', 'aap sun nahi rahi, mujhe dobara call mat karna', 'dnc'],
  ['offer', 'wait, connect me to a person', 'human'],
  ['offer', 'you are not listening, i want to talk to a human', 'human'],
  // a named language is followed
  ['goAhead', "i don't understand hindi, talk in english", 'lang:en'],
  ['goAhead', 'samajh nahi aa raha english mein bolo', 'lang:en'],
  ['offer', 'slowly in english please', 'lang:en'],
  // a specific question asked with "I don't understand" / "again" is the question
  ['offer', 'what do you mean by idv', 'faq_idv'],
  ['offer', 'i did not understand why the premium is higher than last year', 'faq_price_up'],
  // a lead-in followed by a clear answer: the answer
  ['identity', 'ek minute haan main hi bol raha hoon', 'me'],
  ['identity', 'hello haan main hi hoon', 'me'],
  ['identity', 'hello yes speaking', 'me'],
  ['goAhead', 'listen, i am driving right now', 'busy'],
  ['goAhead', 'suniye abhi main meeting mein hoon', 'busy'],
  ['goAhead', 'hello haan bolo', 'go'],
  ['offer', 'hello? haan renew kar do', 'renew'],
  ['offer', 'hold on, is the link safe', 'faq_link'],
  ['offer', 'one second, what is the idv', 'faq_idv'],
  ['offer', 'hold on let me check', 'think'],
  ['offer', 'i told you i am busy, call me later', 'later'],
  ['offer', 'maine bola na mehenga hai', 'price'],
  ['offer', 'i said yes', 'renew'],
  ['offer', 'maine kaha nahi chahiye', 'notint'],
  ['channel', 'ek minute, whatsapp pe bhej do', 'wa'],
  // a bare yes or no after "hello" or "wait" is a backchannel, not a decision
  ['offer', 'haan hello', 'rep_hello'],
  ['offer', 'nahi nahi ruko', 'rep_wait'],
  ['offer', 'yes yes one second', 'rep_wait'],
];
describe('compliance, language and clear answers come before a repair; a bare yes or no does not', () => {
  it.each(PRECEDENCE)('[%s] %s -> %s', async (point, said, intent) => {
    const r = await understand(point, said, { lang: /hindi|english|angrezi/.test(said) ? HG : undefined });
    expect([said, r.intent]).toEqual([said, intent]);
  });
});

/* ---------- strict endings ---------- */
/** "not", "no", "nahi" inside a longer sentence: never an ending, at the offer and at the other points */
const NOT_ENDINGS: Array<[Point, string]> = [
  ['offer', 'why were you not listening to me'],
  ['offer', 'why did you not call me back'],
  ['offer', 'you did not tell me the premium'],
  ['offer', 'i am not sure what to do'],
  ['offer', 'not bad'],
  ['offer', 'i do not know much about insurance'],
  ['offer', 'no i was asking about something else'],
  ['offer', 'no no what i mean is something else'],
  ['offer', 'nahi nahi mera matlab kuch aur tha'],
  ['offer', 'nahi woh baat nahi hai'],
  ['offer', 'aapne phir se call nahi kiya'],
  ['offer', 'pichli baar kisi ne call nahi kiya'],
  ['offer', 'mujhe pata nahi tha ki policy khatam ho rahi hai'],
  ['offer', 'maine abhi tak renew nahi kiya hai'],
  ['offer', 'i have not renewed it yet'],
  ['offer', 'i have not sold the car'],
  ['offer', 'gaadi bechi nahi hai abhi'],
  ['offer', 'my car is not new'],
  ['offer', 'i already told you'],
  ['offer', 'maine pehle hi bola tha'],
  ['offer', 'no one called me last year'],
  ['offer', 'the car is fine nothing happened'],
  ['offer', 'no claim this year'],
  ['offer', 'नहीं मेरा मतलब वो नहीं था'],
  ['offer', 'मैंने अभी तक रिन्यू नहीं किया'],
  ['offer', 'नॉट श्योर'],
  ['offer', 'व्हाय डिड यू नॉट कॉल'],
  ['offer', 'my wife is not at home but i can talk'],
  ['offer', 'not now, tell me the price first'],
  ['offer', 'it is not too costly'],
  ['goAhead', 'no no you are not disturbing tell me'],
  ['goAhead', 'nahi nahi bataiye'],
  ['channel', 'no i do not mind either'],
  ['quotes', 'no not this one'],
  ['quotes', 'nahi woh wala nahi'],
  ['advisorAsk', 'no i did not get the details'],
  ['callbackTime', 'not today, tomorrow'],
  ['elseIns', 'i do not remember the company name'],
];
describe('a "not", "no" or "nahi" inside a longer sentence is never an ending', () => {
  it('has at least 35 cases', () => { expect(NOT_ENDINGS.length).toBeGreaterThanOrEqual(35); });
  it.each(NOT_ENDINGS)('[%s] %s', async (point, said) => {
    for (const rep of [true, false]) {
      const r = await understand(point, said, { rep });
      expect([said, rep, r.intent && /^(notint|not_interested|dnc|sold|elsewhere|wrongnum)$/.test(r.intent) ? r.intent : 'not an ending']).toEqual([said, rep, 'not an ending']);
    }
  });
});

/** endings said in their own clear words are still endings, and carry their confidence */
const ENDINGS: Array<[Point, string, string, number, number]> = [
  // [point, heard, intent, confidence at least, confidence at most]
  ['offer', 'not interested', 'notint', 0.85, 0.99],
  ['offer', 'nahi chahiye', 'notint', 0.85, 0.99],
  ['offer', 'mujhe renew nahi karna', 'notint', 0.85, 0.99],
  ['offer', 'मुझे नहीं करना', 'notint', 0.85, 0.99],
  ['offer', 'नॉट इंटरेस्टेड', 'notint', 0.85, 0.99],
  ['offer', 'no thanks i will do it myself', 'notint', 0.85, 0.99],
  ['offer', 'i will never renew with you', 'notint', 0.85, 0.99],
  ['offer', 'renew mat karo', 'notint', 0.85, 0.99],
  ['offer', 'not interested this time', 'notint', 0.7, 0.85],
  ['offer', 'no', 'notint', 0.7, 0.79],
  ['offer', 'nahi', 'notint', 0.7, 0.79],
  ['offer', 'नहीं', 'notint', 0.7, 0.79],
  ['offer', 'i sold the car last month', 'sold', 0.85, 0.99],
  ['offer', 'gaadi bech di', 'sold', 0.85, 0.99],
  ['offer', 'i already renewed it', 'elsewhere', 0.85, 0.99],
  ['offer', 'no i already renewed it', 'elsewhere', 0.85, 0.99],
  ['offer', 'dusri company se karwa liya', 'elsewhere', 0.85, 0.99],
  ['offer', 'do not call me again', 'dnc', 0.9, 0.99],
  ['identity', 'wrong number', 'wrongnum', 0.85, 0.99],
  // an ending after a repair lead-in: taken, and confirmed by the script
  ['offer', 'listen, i am not interested', 'notint', 0.7, 0.79],
  ['offer', 'suniye mujhe nahi chahiye', 'notint', 0.7, 0.79],
  ['offer', 'wait i already renewed it', 'elsewhere', 0.7, 0.79],
  ['offer', 'hello? are you there? i sold the car', 'sold', 0.7, 0.79],
  ['offer', 'i said no', 'notint', 0.7, 0.79],
  ['offer', 'i told you, not interested', 'notint', 0.7, 0.79],
  // an ending said with a hedge ("I think", "not sure", "shayad"): taken, and confirmed by the script
  ['offer', 'I think my brother sold that car, not sure', 'sold', 0.7, 0.79],
  ['offer', 'shayad gaadi bech di', 'sold', 0.7, 0.79],
];
describe('endings in their own words are understood, with honest confidence in their data', () => {
  it.each(ENDINGS)('[%s] %s -> %s', async (point, said, intent, lo, hi) => {
    const r = await understand(point, said);
    expect([said, r.intent]).toEqual([said, intent]);
    expect(r.confidence).toBeGreaterThanOrEqual(lo);
    expect(r.confidence).toBeLessThanOrEqual(hi);
    expect((r.data as { confidence?: number } | undefined)?.confidence).toBe(r.confidence);
  });
  it('an answer that is not an ending carries no confidence in its data', async () => {
    const r = await understand('offer', 'haan renew kar do');
    expect(r.intent).toBe('renew');
    expect((r.data as { confidence?: number } | undefined)?.confidence).toBeUndefined();
  });
});

/* ---------- look-alikes that are not repairs ---------- */
const NOT_REPAIRS: Case[] = [
  ['goAhead', 'i am listening go ahead', 'go'],
  // a complaint about calls is not a request to stop them; the "nahi" belongs to "sunte hi nahi" (a repair)
  ['offer', 'Aap log baar baar call karte ho, sunte hi nahi ho', 'rep_notlistening'],
  ['channel', 'Haan haan, but WhatsApp pe mat bhejo, SMS karo', 'sms'],
  ['offer', 'baar baar call mat karo', 'dnc'],
  ['goAhead', 'haan sun raha hoon bataiye', 'go'],
  ['goAhead', 'हाँ बताइए', 'go'],
  ['quotes', 'the second one', 'q2'],
  ['quotes', 'second option please', 'q2'],
  ['offer', 'i will wait for my salary', 'salary'],
  ['offer', 'give me some time to think', 'think'],
  ['offer', 'what is the idv', 'faq_idv'],
  ['offer', 'what is it about', null],
  ['identity', 'yes speaking', 'me'],
  ['identity', 'who is this', 'faq_who'],
  ['identity', 'hello who is this', 'faq_who'],
  ['identity', 'hello hello kaun bol raha hai', 'faq_who'],
  ['identity', 'wait who is this', 'faq_who'],
  ['identity', 'haan ji main hi bol raha hoon', 'me'],
  ['offer', 'kyun nahi, renew kar do', 'renew'],
  ['offer', 'why not, go ahead', 'renew'],
  ['offer', 'ek minute baad call karna', 'later'],
  ['goAhead', 'yes i have a minute', 'go'],
  ['goAhead', 'haan ek minute hai bolo', 'go'],
  ['offer', 'let me talk to my family', 'ask_family'],
  ['callbackTime', 'call me after 5 minutes', null],
];
describe('look-alikes are read as what they are', () => {
  it.each(NOT_REPAIRS)('[%s] %s', async (point, said, intent) => {
    const r = await understand(point, said);
    if (intent === null) expect([said, r.intent && /^rep_/.test(r.intent) ? r.intent : 'no repair']).toEqual([said, 'no repair']);
    else expect([said, r.intent]).toEqual([said, intent]);
  });
});

/* ---------- the language model is never asked to turn a complaint into an ending ---------- */
describe('with a language model', () => {
  const offer = at('offer', { rep: false });
  const notint: ChatModel = { async complete() { calls++; return { text: '{"intent":"notint"}' }; } } as unknown as ChatModel;
  let calls = 0;
  const withModel = createNlu({ clock: () => now, model: notint });
  it('a strong repair with nothing on offer for it is not sent to the model', async () => {
    calls = 0;
    const r = await withModel.classify({ heard: { text: 'why were you not listening to me', english: 'why were you not listening to me', audioSec: 1, ms: 1 }, options: offer.options, lang: 'en', lastLineEnglish: '' });
    expect(r.intent).toBeNull();
    expect(calls).toBe(0);
  });
  it('an ending the model picks for an answer that held a repair is not taken', async () => {
    calls = 0;
    const r = await withModel.classify({ heard: { text: 'hello hello', english: 'hello hello', audioSec: 1, ms: 1 }, options: offer.options, lang: 'en', lastLineEnglish: '' });
    expect(r.intent).toBeNull();
  });
  it('an ending the model picks otherwise carries the model confidence, below the bar for closing without confirming', async () => {
    const r = await withModel.classify({ heard: { text: 'mmm the thing is the money', english: 'mmm the thing is the money', audioSec: 1, ms: 1 }, options: offer.options, lang: 'en', lastLineEnglish: '' });
    if (r.intent === 'notint') {
      expect(r.source).toBe('model');
      expect((r.data as { confidence?: number }).confidence).toBeLessThan(0.8);
    }
  });
});

/* ---------- detectRepair itself ---------- */
describe('detectRepair', () => {
  it('tells strong from weak, and keeps the answer said with a lead-in', () => {
    expect(detectRepair('you are not listening')).toMatchObject({ id: 'rep_notlistening', weak: false });
    expect(detectRepair('listen, i am busy')).toMatchObject({ id: 'rep_notlistening', weak: true, residue: 'i am busy' });
    expect(detectRepair('ek minute ruko haan main hi hoon')).toMatchObject({ id: 'rep_wait', weak: true, residue: 'haan main hi hoon' });
    expect(detectRepair('hello hello')).toMatchObject({ id: 'rep_hello', weak: true, residue: '' });
    expect(detectRepair('wait, can you repeat')).toMatchObject({ id: 'rep_repeat', weak: false });
  });
  it('is not a repair when a language is named or nothing of the kind was said', () => {
    expect(detectRepair("i don't understand tamil")).toBeNull();
    expect(detectRepair('talk to me in english')).toBeNull();
    expect(detectRepair('haan renew kar do')).toBeNull();
    expect(detectRepair('i am listening')).toBeNull();
    expect(detectRepair('second option')).toBeNull();
    expect(detectRepair('wait for my salary')).toBeNull();
    expect(detectRepair('my internet is slow')).toBeNull();
  });
  it('reads the customer\'s own script separately (Tamil)', () => {
    expect(detectRepair('please say again', 'திரும்ப சொல்லுங்க')?.id).toBe('rep_repeat');
    expect(detectRepair('', 'ஒரு நிமிஷம்')?.id).toBe('rep_wait');
  });
});
