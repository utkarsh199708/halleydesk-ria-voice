/* lookup_facts (RR-267): find the two or three passages of the fact documents that answer a question,
   answer only from them, and log which passage was used. Built for longer documents than the fact sheet
   on the Rules screen; the same code reads that sheet as four documents.

   Retrieval is word overlap weighted by how rare a word is across passages (no outside service). Below a
   minimum score nothing is returned, and the caller says the safe line. A lookup slower than 700 ms plays
   a filler (withFiller), once. */
import type { Facts } from '../../core/types.js';
import type { VoiceLogger } from '../providers/http.js';
import { tokenize } from '../nlu/normalize.js';

export interface Passage { id: string; text: string }
export interface LookupHit { id: string; text: string; score: number }

/** the fact sheet as passages: each field split into sentences, ids like 'plans#2' */
export function passagesFromFacts(facts: Facts, docs: Record<string, string> = {}): Passage[] {
  const out: Passage[] = [];
  const all: Record<string, string> = { company: facts.company, plans: facts.plans, offerTerms: facts.offerTerms, neverPromise: facts.neverPromise, ...docs };
  for (const [name, text] of Object.entries(all)) {
    const parts = (text ?? '').split(/(?<=[.!?।])\s+|\n+/u).map(s => s.trim()).filter(Boolean);
    parts.forEach((t, i) => out.push({ id: name + '#' + (i + 1), text: t }));
  }
  return out;
}

const words = (s: string): string[] => [...new Set(tokenize(s).tokens.filter(t => !t.startsWith('n')))];

export interface FactLookup {
  find(question: string, k?: number): LookupHit[];
}

export function createFactLookup(passages: Passage[], o: { minScore?: number; log?: VoiceLogger } = {}): FactLookup {
  const min = o.minScore ?? 0.5;
  const index = passages.map(p => ({ p, w: new Set(words(p.text)) }));
  const df = new Map<string, number>();
  for (const { w } of index) for (const t of w) df.set(t, (df.get(t) ?? 0) + 1);
  const idf = (t: string): number => Math.log(1 + index.length / (df.get(t) ?? 0.5));
  return {
    find(question, k = 3) {
      const q = words(question);
      const qWeight = q.reduce((a, t) => a + idf(t), 0) || 1;
      const hits = index.map(({ p, w }) => ({ id: p.id, text: p.text, score: q.filter(t => w.has(t)).reduce((a, t) => a + idf(t), 0) / qWeight }))
        .filter(h => h.score >= min)
        .sort((a, b) => b.score - a.score)
        .slice(0, Math.max(1, Math.min(3, k)));
      o.log?.info?.({ passages: hits.map(h => h.id), found: hits.length > 0 }, hits.length ? 'facts looked up' : 'no passage answers the question; safe line');
      return hits;
    },
  };
}

/** Run a slow step; if it takes longer than `afterMs`, play the filler once while it finishes. */
export async function withFiller<T>(work: Promise<T>, o: { afterMs?: number; play: () => void; timers?: { set: typeof setTimeout; clear: typeof clearTimeout } }): Promise<T> {
  const set = o.timers?.set ?? setTimeout, clear = o.timers?.clear ?? clearTimeout;
  const timer = set(() => o.play(), o.afterMs ?? 700);
  try { return await work; } finally { clear(timer); }
}
