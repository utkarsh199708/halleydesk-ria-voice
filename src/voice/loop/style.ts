/* Spoken style and acknowledgement-first replies (RR-275).

   Three parts:
     - the instruction given to a model that writes the reply, so it writes the way people talk
     - an acknowledgement ("Ji,", "Achha,", "Got it,") chosen to fit what the caller said and not
       repeated from the last replies, which the streaming loop speaks first, while the model is
       still writing the rest
     - a clean-up that turns anything written-style that slips through (bullets, abbreviations,
       symbols) into words, applied to every sentence before it is spoken

   The acknowledgements are new spoken words. BRIEF.md says Ria says only approved lines, so they
   are short backchannels in ACK_UNREVIEWED and must be approved by the broker, and read by a
   native speaker for Tamil, before a live call uses them. */
export type AckKind = 'agree' | 'neutral' | 'concern';

export const ACKS: Readonly<Record<string, Readonly<Record<AckKind, readonly string[]>>>> = {
  en: {
    agree: ['Great,', 'Sure,', 'Got it,'],
    neutral: ['Got it,', 'Alright,', 'Okay,', 'I see,'],
    concern: ['I understand,', 'Sorry about that,', 'I see,'],
  },
  hi: {
    agree: ['Ji,', 'Achha,', 'Theek hai,'],
    neutral: ['Ji,', 'Achha,', 'Samajh gayi,'],
    concern: ['Ji, main samajhti hoon,', 'Maaf kijiye,'],
  },
};
export const ACK_UNREVIEWED = 'every entry of ACKS';

const baseLang = (l: string) => l.toLowerCase().split(/[-_]/)[0];

const AGREE = /\b(yes|yeah|yep|sure|ok(?:ay)?|fine|go ahead|haan|han|ji|theek|thik|sounds good|please do|send it)\b/i;
const CONCERN = /\b(expensive|too (?:high|much)|costly|angry|annoyed|problem|complain|wrong|not happy|upset|waste|why|mehenga|zyada)\b/i;

/** what kind of acknowledgement fits what the caller just said (English or romanised) */
export function ackKindFor(callerText: string): AckKind {
  if (CONCERN.test(callerText)) return 'concern';
  if (AGREE.test(callerText)) return 'agree';
  return 'neutral';
}

/** choose an acknowledgement that is not one of the `recent` ones; rotates through the rest */
export function pickAck(lang: string, kind: AckKind, recent: readonly string[], counter = 0): string | undefined {
  const bank = ACKS[baseLang(lang)]?.[kind];
  if (!bank?.length) return undefined;
  const fresh = bank.filter(a => !recent.includes(a));
  const pool = fresh.length ? fresh : bank.filter(a => a !== recent[recent.length - 1]);
  return (pool.length ? pool : bank)[counter % (pool.length ? pool.length : bank.length)];
}

export function startsWithAck(text: string, lang: string): boolean {
  const t = text.trim().toLowerCase();
  const all = Object.values(ACKS[baseLang(lang)] ?? {}).flat();
  return all.some(a => t.startsWith(a.toLowerCase().replace(/,$/, '')));
}

/** The instruction for the model that writes a reply. The facts and the wording of anything the
    script must say still come from the script; this only shapes how free text is written. */
export function spokenStylePrompt(lang: string): string {
  return [
    'You are writing what a person will hear on a phone call, not text to be read.',
    'Write short sentences, one idea each, the way people talk.',
    'Do not use bullet points, numbered lists, headings, tables, emoji or markdown.',
    'Do not use abbreviations such as e.g., i.e., etc., approx. or w/, and no symbols such as &, @, # or arrows: say the words.',
    'Say amounts and times as you would say them aloud, for example "twelve thousand five hundred rupees", "half past five in the evening".',
    'Do not start the reply with a greeting or an acknowledgement: one is added for you.',
    'Reply in ' + (baseLang(lang) === 'hi' ? 'Hindi in Roman script, mixing English words the way callers do' : baseLang(lang) === 'ta' ? 'Tamil' : 'English') + '.',
  ].join(' ');
}

const ABBREV: Array<[RegExp, string]> = [
  [/\be\.g\.,?/gi, 'for example,'], [/\bi\.e\.,?/gi, 'that is,'], [/\betc\.?/gi, 'and so on'], [/\bapprox\.?/gi, 'about'],
  [/\bw\//gi, 'with '], [/\bvs\.?(?=\s)/gi, 'versus'], [/\s&\s/g, ' and '], [/\s@\s/g, ' at '], [/\bN\/A\b/g, 'not available'],
];

/** Turn written-style text into speakable words. Does not change what is said, only its form. */
export function toSpokenStyle(text: string): string {
  let t = text.replace(/\r/g, '');
  // list markers at the start of a line become separate short sentences
  t = t.split('\n').map(l => l.replace(/^\s*(?:[-*•–]|\d{1,2}[.)])\s+/, '').trim()).filter(Boolean)
    .map(l => (/[.!?।]$/.test(l) ? l : l + '.')).join(' ');
  t = t.replace(/^#+\s*/gm, '').replace(/[*_`~]+/g, '').replace(/\[([^\]]+)\]\((?:https?:)?[^)]*\)/g, '$1');
  t = t.replace(/https?:\/\/\S+/g, 'the link');
  for (const [re, to] of ABBREV) t = t.replace(re, to);
  t = t.replace(/\s*[→⇒➜]\s*/g, ', ').replace(/\s*[—–]\s*/g, ', ').replace(/…/g, '...').replace(/#(\d)/g, 'number $1');
  return t.replace(/\s+([,.!?])/g, '$1').replace(/\s+/g, ' ').trim();
}

/** what in a reply is still written-style; empty when it can be spoken as it is */
export function findWrittenStyle(text: string): string[] {
  const found: string[] = [];
  const add = (label: string, re: RegExp) => { if (re.test(text)) found.push(label); };
  add('bullet or list marker', /(?:^|\n)\s*(?:[-*•–]|\d{1,2}[.)])\s+/);
  add('markdown', /[*_`~]{1,}\S|^#+\s|\]\(/m);
  add('abbreviation', /\b(?:e\.g|i\.e|etc|approx|vs)\.?(?=[\s,.]|$)|\bw\//i);
  add('symbol', /[&@→⇒➜—–…#]/);
  add('web address', /https?:\/\//);
  return found;
}

/** `ack` first as its own chunk, then the model's tokens. A duplicate leading acknowledgement
    written by the model is dropped. */
export async function* acknowledgementFirst(ack: string | undefined, tokens: AsyncIterable<string>, lang: string): AsyncGenerator<string> {
  if (ack) yield ack + ' ';
  let head = '';
  let decided = !ack;
  for await (const tk of tokens) {
    if (decided) { yield tk; continue; }
    head += tk;
    // wait for enough text to tell whether the model repeated an acknowledgement
    if (head.length < 12 && !/[.!?,]/.test(head)) continue;
    decided = true;
    const stripped = startsWithAck(head, lang) ? head.replace(/^\s*[^,.!?]{1,20}[,.!?]\s*/, '') : head;
    if (stripped) yield stripped;
  }
  if (!decided && head) yield head;
}
