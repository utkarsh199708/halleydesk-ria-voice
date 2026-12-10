/* Cached fillers while the reply is slow (RR-276).

   When the reply (or a lookup behind it) has not arrived after `thresholdMs`, one short clip
   ("Hmm, one second...") is played. A fast reply plays no filler. The reply is not released to
   the caller until the filler has stopped, so the two never overlap, and the caller can
   interrupt the filler like any other line.

   Threshold: the spec gives 700 ms on p.20 and over 1 s on p.12. This uses 700 ms by default
   because p.20 is the voice page, and takes the number from configuration; the product owner
   must confirm which one is meant. The wording of the filler clips is new and needs the
   broker's approval before a live call. */
import type { SpokenLine } from '../../core/kernel.js';
import type { Clock } from '../runtime/clock.js';

export const DEFAULT_FILLER_THRESHOLD_MS = 700;

export const FILLER_LINES: Readonly<Record<string, SpokenLine>> = {
  en: { key: 'filler', lang: 'en', text: 'Hmm, one second.', speak: 'Hmm, one second.', personal: false },
  hi: { key: 'filler', lang: 'hi', text: 'Hmm, ek second.', speak: 'Hmm, ek second.', personal: false },
};

export function fillerLine(lang: string): SpokenLine | undefined {
  return FILLER_LINES[lang.toLowerCase().split(/[-_]/)[0]];
}

export type FillerPlay = () => Promise<{ kind: 'done' | 'interrupted' }>;

export interface FillerOptions {
  clock: Clock;
  thresholdMs?: number;
  /** plays the filler clip (cached audio through the call's player) and says how it ended */
  playFiller: FillerPlay;
}

export interface FillerResult<T> {
  value: T;
  fillerPlayed: boolean;
  /** the caller spoke over the filler */
  fillerInterrupted: boolean;
}

/** Await `work`; start the filler once if it takes longer than the threshold. Resolves when the
    work is done AND any filler has finished, so the reply can be played straight after. */
export async function withFiller<T>(work: Promise<T>, o: FillerOptions): Promise<FillerResult<T>> {
  const threshold = o.thresholdMs ?? DEFAULT_FILLER_THRESHOLD_MS;
  let filler: Promise<{ kind: 'done' | 'interrupted' }> | null = null;
  let settled = false;
  const timer = o.clock.setTimeout(() => {
    if (settled || filler) return;
    filler = o.playFiller().catch(() => ({ kind: 'done' as const }));
  }, threshold);
  let value: T;
  try {
    value = await work;
  } finally {
    settled = true;
    o.clock.clearTimeout(timer);
  }
  if (!filler) return { value, fillerPlayed: false, fillerInterrupted: false };
  const end = await (filler as Promise<{ kind: 'done' | 'interrupted' }>);
  return { value, fillerPlayed: true, fillerInterrupted: end.kind === 'interrupted' };
}
