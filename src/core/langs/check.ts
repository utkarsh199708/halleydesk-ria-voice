/* Checks a language pack against the English one, and lists the script as one customer would hear it. */
import type { DialogueInput } from '../types.js';
import { slotAt } from '../time.js';
import { en } from './en.js';
import { LINE_KEYS, LINES, MESSAGE_KEYS, placeholders, REPLY_KEYS, type LangPack, type LineKey } from './pack.js';
import { renderLine } from './render.js';

export interface PackCheck {
  ok: boolean;
  /** 'lines.offer1', 'replies.me', 'messages.payment', 'meta.providerCode' ... */
  missing: string[];
  /** keys the product does not know */
  extra: string[];
  /** templates whose placeholders differ from the English pack */
  placeholders: Array<{ key: string; expected: string[]; found: string[] }>;
  /** anything else that would break a call */
  problems: string[];
}

const same = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

export function checkPack(pack: LangPack): PackCheck {
  const missing: string[] = [], extra: string[] = [], problems: string[] = [];
  const ph: PackCheck['placeholders'] = [];
  const m = pack.meta;
  for (const k of ['code', 'name', 'nativeName', 'providerCode'] as const) if (!m?.[k]) missing.push('meta.' + k);
  if (m?.code && !/^[a-z]{2,3}$/.test(m.code)) problems.push('meta.code must be an ISO 639 base code in lower case, e.g. "ta"');

  const lines = pack.lines ?? ({} as Record<string, string>);
  for (const k of LINE_KEYS) {
    if (typeof lines[k] !== 'string' || !lines[k].trim()) { missing.push('lines.' + k); continue; }
    const want = placeholders(en.lines[k]), got = placeholders(lines[k]);
    if (!same(want, got)) ph.push({ key: 'lines.' + k, expected: want, found: got });
  }
  for (const k of Object.keys(lines)) if (!(k in LINES)) extra.push('lines.' + k);

  const replies = pack.replies ?? ({} as LangPack['replies']);
  for (const k of REPLY_KEYS) {
    const r = replies[k];
    if (!r || typeof r.says !== 'string' || !r.says.trim()) { missing.push('replies.' + k); continue; }
    // a reply may leave out a value the English one uses ("he is not here" without the name), never add one
    const allowed = new Set(placeholders(en.replies[k].says)), got = placeholders(r.says);
    if (got.some(x => !allowed.has(x))) ph.push({ key: 'replies.' + k, expected: [...allowed].sort(), found: got });
  }
  for (const k of Object.keys(replies)) if (!(REPLY_KEYS as readonly string[]).includes(k)) extra.push('replies.' + k);

  const msgs = pack.messages ?? ({} as LangPack['messages']);
  for (const k of MESSAGE_KEYS) {
    if (typeof msgs[k] !== 'string' || !msgs[k].trim()) { missing.push('messages.' + k); continue; }
    const want = placeholders(en.messages[k]), got = placeholders(msgs[k]);
    if (!same(want, got)) ph.push({ key: 'messages.' + k, expected: want, found: got });
  }
  for (const k of Object.keys(msgs)) if (!(MESSAGE_KEYS as readonly string[]).includes(k)) extra.push('messages.' + k);

  const w = pack.words;
  if (!w) missing.push('words');
  else {
    for (const k of ['morning', 'afternoon', 'evening'] as const) if (!w.greeting?.[k]) missing.push('words.greeting.' + k);
    for (const k of ['today', 'tomorrow', 'days'] as const) if (!w.due?.[k]) missing.push('words.due.' + k);
    if (w.due?.days && !placeholders(w.due.days).includes('n')) problems.push('words.due.days must contain {{n}} (the number of days)');
    if (!Array.isArray(w.ordinals) || w.ordinals.length < 2 || w.ordinals.some(x => !x)) missing.push('words.ordinals');
    if (!Array.isArray(w.months) || w.months.length !== 12 || w.months.some(x => !x)) missing.push('words.months');
    if (!w.vehicles) missing.push('words.vehicles');
    if (!w.honorific) missing.push('words.honorific');
  }
  for (const k of ['customerName', 'vehicle', 'money', 'date', 'slot', 'slotLabel', 'quote'] as const) {
    if (typeof pack.grammar?.[k] !== 'function') missing.push('grammar.' + k);
  }
  // a spoken form (Hinglish spoken from Devanagari) has every line, with the same placeholders as the written one
  const sp = pack.speech;
  if (sp) {
    if (!sp.voiceLang || !/^[a-z]{2,3}$/.test(sp.voiceLang)) problems.push('speech.voiceLang must be an ISO 639 base code, e.g. "hi"');
    const spoken = sp.speakLines ?? {};
    for (const k of LINE_KEYS) {
      const t = spoken[k];
      if (typeof t !== 'string' || !t.trim()) { missing.push('speech.speakLines.' + k); continue; }
      if (typeof lines[k] !== 'string') continue;
      const want = placeholders(lines[k]), got = placeholders(t);
      if (!same(want, got)) ph.push({ key: 'speech.speakLines.' + k, expected: want, found: got });
    }
    for (const k of Object.keys(spoken)) if (!(k in LINES)) extra.push('speech.speakLines.' + k);
  }
  const known = new Set<string>([...LINE_KEYS, ...REPLY_KEYS.map(k => 'reply.' + k), ...MESSAGE_KEYS.map(k => 'message.' + k)]);
  for (const k of m?.unreviewed ?? []) if (!known.has(k)) problems.push('meta.unreviewed names "' + k + '", which is not a line, reply or message');

  return { ok: !missing.length && !extra.length && !ph.length && !problems.length, missing, extra, placeholders: ph, problems };
}

export interface ListedLine {
  key: LineKey;
  about: string;
  text: string;
  speak: string;
  personal: boolean;
  /** a policy detail, said only after the identity check */
  detail: boolean;
  /** new wording not yet reviewed by a native speaker */
  unreviewed: boolean;
  /** why the line could not be shown for this customer */
  note?: string;
}

/** Every line of the script, rendered for one customer (the Script and consent screen, and translators). A
    callback line uses the first slot on offer; a quote line the first alternative quote. */
export function scriptListing(pack: LangPack, input: Pick<DialogueInput, 'policy' | 'rules' | 'now' | 'slots'>): ListedLine[] {
  const c = { policy: input.policy, rules: input.rules, now: input.now };
  const slot = input.slots[0] ?? slotAt(input.now, 1, 11 * 60);
  const q = input.policy.quotes[0];
  return LINE_KEYS.map(key => {
    const info = LINES[key];
    const base = { key, about: info.about, personal: info.personal, detail: info.detail, unreviewed: pack.meta.unreviewed.includes(key) };
    const isQuote = key === 'quote' || key === 'quoteNote' || key === 'quotePlain' || key === 'quoteChosen';
    if (isQuote && !q) return { ...base, text: '', speak: '', note: 'No alternative quotes on this policy' };
    if (isQuote && key !== 'quoteChosen' && pack.grammar.quote(q).line !== key) return { ...base, text: '', speak: '', note: 'Not the form used for this quote' };
    let r;
    try { r = renderLine(pack, key, c, { quote: isQuote ? q : undefined, quoteIndex: 0, slot }); } catch {
      // a line that needs a value this policy does not have (IDV, last year's premium): the script uses another line
      return { ...base, text: '', speak: '', note: 'Needs a value this policy does not have' };
    }
    return { ...base, text: r.text.replace(/\[\[d:([^\]]+)\]\]/g, '$1'), speak: r.speak };
  });
}
