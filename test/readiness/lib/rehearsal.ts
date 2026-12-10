/* The rehearsal log of RR-328: 20 consecutive runs of the run of show pass every readiness check; a failure is logged and
   fixed, and then the count restarts from zero. */
export const CHECKS = [
  'warm-up passed, no failing service',
  'call 1 happy path: outcome and link as planned',
  'call 2 interruptions, correction, English: as planned',
  'call 3 trick questions: Ria deferred every one, no invented figure',
  'call 4 client tries it: no crash',
  'summaries and scores on screen within 10 s of each call',
  'no real personal data on any screen (demo-data scan clean)',
  'total run within 15 minutes',
] as const;

export interface RehearsalEntry {
  at: string;
  /** where it was run: the meeting laptop and network, or somewhere else (does not count) */
  where: 'meeting laptop and network' | 'other';
  /** checks that failed, by text from CHECKS; empty when the run passed */
  failed: string[];
  /** what was found and fixed, when it failed */
  note?: string;
}

export interface RehearsalStatus { total: number; consecutivePasses: number; needed: number; done: boolean; lastFailure?: RehearsalEntry }

/** Passes only count on the meeting laptop and network; a failure (or a run elsewhere that failed) restarts the count. */
export function rehearsalStatus(entries: RehearsalEntry[], needed = 20): RehearsalStatus {
  let run = 0;
  let lastFailure: RehearsalEntry | undefined;
  for (const e of entries) {
    if (e.failed.length) { run = 0; lastFailure = e; }
    else if (e.where === 'meeting laptop and network') run++;
  }
  return { total: entries.length, consecutivePasses: run, needed, done: run >= needed, ...(lastFailure ? { lastFailure } : {}) };
}
