/* The 20 test lines a clone must pass, how they are rated, and the blind comparison of an
   instant clone with a professional clone (RR-272, RR-273).

   Code here fixes the list, checks it covers what the ticket asks for, records ratings, and says
   which lines fail. The ratings themselves come from people listening; nothing here scores
   audio. */
import { z } from 'zod';
import type { CloneLang } from './recording-check.js';

export type TestCategory = 'greeting' | 'price' | 'question' | 'apology' | 'hinglish' | 'time' | 'closing';
export interface TestLine { id: string; category: TestCategory; lang: CloneLang; text: string }

export const CLONE_TEST_LINES: readonly TestLine[] = [
  { id: 'g1', category: 'greeting', lang: 'en', text: 'Good morning, this is Ria, an AI assistant calling for the broker.' },
  { id: 'g2', category: 'greeting', lang: 'hi', text: 'Namaste, main Ria bol rahi hoon, ek AI assistant.' },
  { id: 'g3', category: 'greeting', lang: 'hinglish', text: 'Hello, main Ria bol rahi hoon, aapki policy ke renewal ke baare mein.' },
  { id: 'p1', category: 'price', lang: 'en', text: 'Your premium is ₹12,500 for the year.' },
  { id: 'p2', category: 'price', lang: 'hi', text: 'Aapka premium ₹12,500 hai.' },
  { id: 'p3', category: 'price', lang: 'en', text: 'That is ₹1,44,170 including all add-ons.' },
  { id: 'p4', category: 'price', lang: 'hinglish', text: 'Quote ₹9,800 ka hai, aur 20% NCB milega.' },
  { id: 'q1', category: 'question', lang: 'en', text: 'Is this a good time to talk?' },
  { id: 'q2', category: 'question', lang: 'hi', text: 'Kya aap abhi baat kar sakte hain?' },
  { id: 'q3', category: 'question', lang: 'hinglish', text: 'Aap renewal online karenge ya main link bhej doon?' },
  { id: 'q4', category: 'question', lang: 'en', text: 'Shall I send the details on WhatsApp?' },
  { id: 'a1', category: 'apology', lang: 'en', text: 'Sorry about that, let me say it again more slowly.' },
  { id: 'a2', category: 'apology', lang: 'hi', text: 'Maaf kijiye, main dobara samjha deti hoon.' },
  { id: 'a3', category: 'apology', lang: 'hinglish', text: 'Sorry, aapko wait karna pada, main abhi check karti hoon.' },
  { id: 'h1', category: 'hinglish', lang: 'hinglish', text: 'Policy expire hone se pehle renewal kar lena better rahega.' },
  { id: 'h2', category: 'hinglish', lang: 'hinglish', text: 'Main aapko WhatsApp par payment link bhej deti hoon.' },
  { id: 't1', category: 'time', lang: 'hi', text: 'Main kal 5:30 PM par call karungi.' },
  { id: 't2', category: 'time', lang: 'en', text: 'Your policy ends on 15/01/2027.' },
  { id: 'c1', category: 'closing', lang: 'en', text: 'Thank you for your time, have a good day.' },
  { id: 'c2', category: 'closing', lang: 'hi', text: 'Dhanyavaad, aapka din shubh ho.' },
];

/** what the ticket asks the 20 lines to include */
export const REQUIRED_CATEGORIES: readonly TestCategory[] = ['greeting', 'price', 'question', 'apology', 'hinglish'];

export function checkTestLines(lines: readonly TestLine[] = CLONE_TEST_LINES): string[] {
  const problems: string[] = [];
  if (lines.length !== 20) problems.push('the test set has ' + lines.length + ' lines; it must have 20');
  for (const c of REQUIRED_CATEGORIES) if (!lines.some(l => l.category === c)) problems.push('no ' + c + ' line');
  if (new Set(lines.map(l => l.id)).size !== lines.length) problems.push('a line id is used twice');
  for (const lang of ['en', 'hi', 'hinglish'] as const) if (!lines.some(l => l.lang === lang)) problems.push('no ' + lang + ' line');
  return problems;
}

export const RatingSchema = z.object({
  lineId: z.string().min(1),
  rater: z.string().trim().min(1),
  /** 1 (robotic) to 5 (a person) */
  naturalness: z.number().int().min(1).max(5),
  /** 1 (wrong accent) to 5 (right accent for the language) */
  accent: z.number().int().min(1).max(5),
  flat: z.boolean(),
  notes: z.string().max(500).optional(),
}).strict();
export type Rating = z.infer<typeof RatingSchema>;

export interface CloneVerdict {
  /** every line rated and none failing */
  passed: boolean;
  unrated: string[];
  failing: Array<{ lineId: string; reasons: string[] }>;
  /** failing lines mean: re-record the owner's samples, then run all 20 lines again */
  action: 'accept' | 'rate_remaining_lines' | 're_record_and_retest';
}

export function evaluateRatings(ratings: readonly Rating[], lines: readonly TestLine[] = CLONE_TEST_LINES): CloneVerdict {
  const parsed = ratings.map(r => RatingSchema.parse(r));
  const unrated = lines.filter(l => !parsed.some(r => r.lineId === l.id)).map(l => l.id);
  const failing: CloneVerdict['failing'] = [];
  for (const l of lines) {
    const mine = parsed.filter(r => r.lineId === l.id);
    const reasons: string[] = [];
    if (mine.some(r => r.flat)) reasons.push('sounds flat');
    if (mine.some(r => r.accent <= 2)) reasons.push('wrong accent');
    if (mine.some(r => r.naturalness <= 2)) reasons.push('sounds robotic');
    if (reasons.length) failing.push({ lineId: l.id, reasons });
  }
  const action = failing.length ? 're_record_and_retest' : unrated.length ? 'rate_remaining_lines' : 'accept';
  return { passed: action === 'accept', unrated, failing, action };
}

/* ---------- blind comparison: professional clone against instant clone (RR-273) ---------- */

export interface BlindPair { lineId: string; /** which of the two clips (A or B) is the professional clone */ professionalIs: 'A' | 'B' }

/** random A/B assignment, from a source of randomness the caller supplies */
export function blindPairs(lines: readonly TestLine[], rand: () => number): BlindPair[] {
  return lines.map(l => ({ lineId: l.id, professionalIs: rand() < 0.5 ? 'A' : 'B' }));
}

export interface BlindChoice { lineId: string; rater: string; closerToPerson: 'A' | 'B' }

export function scoreBlind(pairs: readonly BlindPair[], choices: readonly BlindChoice[]): { votes: number; professionalWins: number; share: number; closer: boolean } {
  let wins = 0, votes = 0;
  for (const c of choices) {
    const p = pairs.find(x => x.lineId === c.lineId);
    if (!p) continue;
    votes++;
    if (c.closerToPerson === p.professionalIs) wins++;
  }
  const share = votes ? wins / votes : 0;
  return { votes, professionalWins: wins, share, closer: votes >= 20 && share > 0.5 };
}

/* ---------- first-audio latency ---------- */

export function percentile(values: readonly number[], q: number): number {
  if (!values.length) return NaN;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))];
}

export const FIRST_AUDIO_BUDGET_MS = 150;

export function firstAudioVerdict(samplesMs: readonly number[]): { n: number; p50: number; p95: number; withinBudget: boolean } {
  const p50 = percentile(samplesMs, 0.5);
  return { n: samplesMs.length, p50, p95: percentile(samplesMs, 0.95), withinBudget: samplesMs.length > 0 && p50 <= FIRST_AUDIO_BUDGET_MS };
}
