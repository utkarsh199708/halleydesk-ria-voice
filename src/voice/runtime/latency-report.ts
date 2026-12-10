/* Per-stage latency summary over turn records (RR-285, RR-286). Pure: reads records, returns
   numbers. tools/latency-report.ts prints it.

   What is and is not measured: every figure is taken on the server, from the recogniser's
   end-of-speech mark to the first audio frame handed to the carrier. Network time to and from
   the caller is not in these numbers, and the recogniser's mark is later than the caller's last
   sound by its own end-pause. A figure from here is a lower bound on what the caller hears. */
import type { TurnLatencyRecord } from './turn-log.js';

export interface StageSpec {
  id: string;
  label: string;
  from: keyof TurnLatencyRecord['t'];
  to: keyof TurnLatencyRecord['t'];
  /** the p50 budget from the spec, upper end, in ms */
  budgetP50Ms: number;
}

/* Budget from the latency spec (RR-286), p50, upper end of each range. The network (30 to 80 ms
   each way) and "first clause to TTS" are not separate stamps in this runtime. */
export const STAGES: StageSpec[] = [
  { id: 'stt_final', label: 'Speech end to final words', from: 'speech_end', to: 'stt_final', budgetP50Ms: 200 },
  { id: 'llm_first_token', label: 'Final words to model reply', from: 'stt_final', to: 'llm_first_token', budgetP50Ms: 300 },
  { id: 'turn_decision', label: 'Final words to answer decided', from: 'stt_final', to: 'turn_decided', budgetP50Ms: 400 },
  { id: 'tts_first_audio', label: 'Answer decided to first audio out', from: 'turn_decided', to: 'tts_first_audio', budgetP50Ms: 150 },
  { id: 'voice_to_voice', label: 'Speech end to first audio out', from: 'speech_end', to: 'tts_first_audio', budgetP50Ms: 700 },
];
export const VOICE_TO_VOICE_P95_BUDGET_MS = 1100;

export interface StageSummary {
  id: string;
  label: string;
  samples: number;
  p50: number | null;
  p95: number | null;
  budgetP50Ms: number;
  /** true when p50 is above its budget; null when there are no samples */
  overBudget: boolean | null;
}

/** nearest-rank percentile; null for no samples */
export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]!;
}

export function summarize(records: TurnLatencyRecord[]): { stages: StageSummary[]; turns: number; bargeIns: number; voiceToVoiceP95OverBudget: boolean | null } {
  const stages = STAGES.map((s): StageSummary => {
    const v: number[] = [];
    for (const r of records) {
      const a = r.t[s.from];
      const b = r.t[s.to];
      if (typeof a === 'number' && typeof b === 'number' && b >= a) v.push(b - a);
    }
    const p50 = percentile(v, 50);
    return { id: s.id, label: s.label, samples: v.length, p50, p95: percentile(v, 95), budgetP50Ms: s.budgetP50Ms, overBudget: p50 === null ? null : p50 > s.budgetP50Ms };
  });
  const v2v = stages.find((s) => s.id === 'voice_to_voice')!;
  return {
    stages, turns: records.length, bargeIns: records.filter((r) => r.barge_in).length,
    voiceToVoiceP95OverBudget: v2v.p95 === null ? null : v2v.p95 > VOICE_TO_VOICE_P95_BUDGET_MS,
  };
}

/** parse JSON lines, skipping anything that is not a turn record; the log may also hold other entries */
export function parseRecords(text: string): TurnLatencyRecord[] {
  const out: TurnLatencyRecord[] = [];
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t.startsWith('{')) continue;
    try {
      const j = JSON.parse(t) as Partial<TurnLatencyRecord>;
      if (j.kind === 'turn_latency' && j.t && typeof j.t === 'object') out.push(j as TurnLatencyRecord);
    } catch { /* not a record */ }
  }
  return out;
}

export function formatReport(records: TurnLatencyRecord[]): string {
  const r = summarize(records);
  const cell = (n: number | null) => (n === null ? '-' : String(Math.round(n))).padStart(7);
  const lines = ['Stage                                  samples     p50     p95  budget p50'];
  for (const s of r.stages) {
    lines.push(s.label.padEnd(38) + String(s.samples).padStart(7) + cell(s.p50) + cell(s.p95) + String(s.budgetP50Ms).padStart(9) + (s.overBudget ? '  OVER' : ''));
  }
  lines.push('', r.turns + ' turns, ' + r.bargeIns + ' interrupted.');
  lines.push('Voice to voice p95 budget ' + VOICE_TO_VOICE_P95_BUDGET_MS + ' ms: ' + (r.voiceToVoiceP95OverBudget === null ? 'no samples' : r.voiceToVoiceP95OverBudget ? 'OVER' : 'within'));
  lines.push('Server-side figures only: network time and the recogniser\'s end-pause are not included.');
  return lines.join('\n');
}
