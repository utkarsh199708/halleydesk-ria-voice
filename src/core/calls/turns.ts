/* Per-turn call metrics and crash-safe transcript progress (RR-215).

   The ticket's gaps: transcript turns lack confidence, an interrupted flag and
   latency; there are no per-call averages; and the transcript is saved only when
   the call ends, so a server crash loses it.

   - The three per-turn fields live on `TranscriptItem` as optional fields
     (declared here by merging, the way area files extend the shared records),
     so every existing transcript still reads.
   - `CallProgress` is a new store record, written after every turn: a crash
     loses at most the turn in progress, and the finished call report replaces
     it with the final record.
   - `turnStats` gives the per-call average and p95 turn latency for the
     post-call stats. */
import type { Store } from '../kernel.js';
import type { TranscriptItem } from '../types.js';

declare module '../types.js' {
  interface TranscriptItem {
    /** what the recogniser thought of this customer turn, 0-1; absent when unknown */
    confidence?: number;
    /** Ria stopped this line because the customer interrupted */
    interrupted?: boolean;
    /** ms from the customer stopping to Ria's first audio on this turn */
    latencyMs?: number;
  }
}

declare module '../kernel.js' {
  interface DocKinds { callProgress: CallProgress }
}

/** The transcript as it stands mid-call, rewritten after every turn. */
export interface CallProgress {
  id: string;
  callId: string;
  policyNo: string;
  startedAt: string;
  updatedAt: string;
  transcript: TranscriptItem[];
}

/* The record is read, extended and written back, so two appends of one call must not
   overlap or one turn is lost. This queues them inside the one server process. */
const appending = new Map<string, Promise<unknown>>();

/** Append one turn to the in-progress transcript (creates the record on the first turn). */
export function appendTurn(
  store: Store,
  call: { callId: string; policyNo: string; startedAt: string },
  item: TranscriptItem,
  now: string,
): Promise<CallProgress> {
  const run = () => writeTurn(store, call, item, now);
  const next = (appending.get(call.callId) ?? Promise.resolve()).then(run, run);
  appending.set(call.callId, next);
  const done = () => { if (appending.get(call.callId) === next) appending.delete(call.callId); };
  next.then(done, done);
  return next;
}

async function writeTurn(
  store: Store,
  call: { callId: string; policyNo: string; startedAt: string },
  item: TranscriptItem,
  now: string,
): Promise<CallProgress> {
  const prev = await store.get('callProgress', call.callId);
  const transcript = [...(prev?.transcript ?? []), item];
  const next: CallProgress = {
    id: call.callId, callId: call.callId, policyNo: call.policyNo,
    startedAt: prev?.startedAt ?? call.startedAt, updatedAt: now, transcript,
  };
  await store.put('callProgress', call.callId, next);
  return next;
}

/** Read the in-progress transcript of a call, if any. */
export async function readProgress(store: Store, callId: string): Promise<CallProgress | undefined> {
  return store.get('callProgress', callId);
}

/** Drop the progress record once the finished call report has been applied. */
export async function clearProgress(store: Store, callId: string): Promise<void> {
  await store.remove('callProgress', callId);
}

export interface TurnStats {
  turns: number;
  interrupted: number;
  /** mean over turns that report latencyMs */
  avgLatencyMs: number | null;
  /** p95 over turns that report latencyMs (nearest-rank) */
  p95LatencyMs: number | null;
}

export function turnStats(transcript: TranscriptItem[]): TurnStats {
  const lines = transcript.filter((t) => t.t === 'line');
  const lat = lines.map((t) => t.latencyMs).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const sorted = [...lat].sort((a, b) => a - b);
  return {
    turns: lines.length,
    interrupted: lines.filter((t) => t.interrupted).length,
    avgLatencyMs: lat.length ? Math.round(lat.reduce((a, b) => a + b, 0) / lat.length) : null,
    p95LatencyMs: sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)]! : null,
  };
}
