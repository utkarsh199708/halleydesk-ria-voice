/* Pronunciation dictionary (RR-279): words the voice gets wrong (the broker's name, plan names,
   the customer's name, Indian place names) are replaced by a respelling before synthesis.

   Entries live in configuration, not in code. A respelling changes the text the provider
   receives, so it changes the audio cache key: an edited entry regenerates the clip and no
   clip made with the old spelling is played. Matching is on whole words only, so "Ria" does not
   touch "Maria" or "Riaan". The respellings themselves are only as good as a listen-back:
   this module does not know how a voice pronounces anything. */
import { z } from 'zod';

export const PronunciationEntrySchema = z.object({
  /** the word as it appears in the line */
  word: z.string().trim().min(1).max(80),
  /** what the voice should be given instead */
  say: z.string().trim().min(1).max(160),
  /** only for this language (ISO 639 code); absent: every language */
  lang: z.string().trim().min(2).max(8).optional(),
  /** match upper and lower case exactly; default is to ignore case */
  caseSensitive: z.boolean().optional(),
}).strict();
export type PronunciationEntry = z.infer<typeof PronunciationEntrySchema>;

export const PronunciationConfigSchema = z.array(PronunciationEntrySchema).max(2000);

/** validate the entries read from configuration; the message names the entry that is wrong */
export function parsePronunciations(input: unknown): PronunciationEntry[] {
  const r = PronunciationConfigSchema.safeParse(input);
  if (r.success) return r.data;
  const i = r.error.issues[0];
  throw new RangeError('pronunciation dictionary: entry ' + (typeof i.path[0] === 'number' ? i.path[0] + 1 : '?') + ': ' + i.message);
}

const baseLang = (l: string) => l.toLowerCase().split(/[-_]/)[0];
const WORD = String.raw`[\p{L}\p{M}\p{N}_]`;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export type Pronouncer = (text: string, lang: string) => string;

/** build the replacer; longer words are tried first so "Star Health" wins over "Star" */
export function createPronouncer(entries: readonly PronunciationEntry[]): Pronouncer {
  const rules = [...entries]
    .sort((a, b) => b.word.length - a.word.length)
    .map(e => ({
      lang: e.lang ? baseLang(e.lang) : undefined,
      say: e.say,
      re: new RegExp(String.raw`(?<!${WORD})${escape(e.word)}(?!${WORD})`, e.caseSensitive ? 'gu' : 'giu'),
    }));
  return (text, lang) => {
    if (!rules.length) return text;
    const b = baseLang(lang);
    // one pass over the original text: a respelling is never itself respelled
    const hits: Array<{ start: number; end: number; say: string }> = [];
    for (const r of rules) {
      if (r.lang && r.lang !== b) continue;
      for (const m of text.matchAll(r.re)) {
        const start = m.index ?? 0;
        const end = start + m[0].length;
        if (!hits.some(h => start < h.end && end > h.start)) hits.push({ start, end, say: r.say });
      }
    }
    hits.sort((a, b2) => a.start - b2.start);
    let out = '', at = 0;
    for (const h of hits) { out += text.slice(at, h.start) + h.say; at = h.end; }
    return out + text.slice(at);
  };
}

/** a customer's own name, added for one call without editing the configured dictionary */
export function withCustomerName(entries: readonly PronunciationEntry[], name: string, say: string, lang?: string): PronunciationEntry[] {
  return [...entries, { word: name, say, ...(lang ? { lang } : {}), caseSensitive: true }];
}
