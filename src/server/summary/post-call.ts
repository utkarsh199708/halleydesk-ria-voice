/* The post-call summary on the server (RR-313 to RR-316).

   While a call runs, this listens to its side-channel events on the bus (RR-214): the
   qualification slots, the score changes, the per-turn latencies and the qualification decision.
   When the call ends it builds the summary (src/core/calls/post-call.ts), asks the summary model
   for three to five lines, keeps only the lines whose facts are in the transcript or the lead,
   stores the summary under the call id and pushes it to the Live call screen as `call_summary`.

   The model gets a hard time limit (8 s by default) so the summary is on screen within 10 s of
   hang-up. Without a model, or when it fails or its lines do not hold up, the lines are written
   from the call data and the screen says so once. */
import type { CallReport } from '../../core/kernel.js';
import {
  callStats, checkSummary, fallbackSummary, outcomeView, scoreLedger, slotLedger, summaryLines, summarySources,
  type PostCallSummary, type Qualification, type ScoreChange, type SlotUpdate, type TurnLatency,
} from '../../core/calls/post-call.js';
import type { ChatModel } from '../../voice/contracts.js';
import type { Bus, ServerEvent } from '../contracts.js';
import { sideEvent } from '../http/call-events.js';

export const SUMMARY_TIMEOUT_MS = 8000;
/** calls followed at once; a call that never reports is forgotten after this many newer ones */
const MAX_FOLLOWED = 200;

/** What the summary may say about the person called (only these fields are offered to the model). */
export interface LeadFacts {
  name: string;
  business?: string;
  city?: string;
  category?: string;
  source?: string;
  /** the score before the call, when the lead list has one */
  score?: number;
}

export interface PostCallDeps {
  bus: Bus;
  log: { warn(o: object, m: string): void; error(o: object, m: string): void };
  now(): Date;
  store: { put(kind: 'postCall', id: string, doc: PostCallSummary): Promise<void> };
  /** the larger model for the summary; null when none is configured */
  model: ChatModel | null;
  readLead(policyNo: string): Promise<LeadFacts | undefined>;
  timeoutMs?: number;
}

interface Followed {
  slots: SlotUpdate[];
  scores: ScoreChange[];
  latencies: TurnLatency[];
  qualification: Qualification | null;
  outcome: string | null;
  /** ms clock of the first event and of the answer, to place the qualification in the call */
  firstAt: number;
  answeredAt: number | null;
}

function rec(x: unknown): Record<string, unknown> {
  return x && typeof x === 'object' ? (x as Record<string, unknown>) : {};
}
function num(x: unknown): number | undefined {
  return typeof x === 'number' && Number.isFinite(x) ? x : undefined;
}

/** The voice-to-voice latency of a `turn_latency` event, in ms: the total when the event gives one,
    otherwise the time from the caller stopping to Ria's first audio. */
export function latencyOf(data: unknown): TurnLatency | null {
  const d = rec(data);
  const cached = d.cached === true || d.greeting === true;
  const direct = num(d.latencyMs) ?? num(d.totalMs) ?? num(d.ms);
  if (direct !== undefined) return { ms: Math.round(direct), cached };
  const stages = rec(d.stages ?? d);
  const end = num(stages.speech_end), audio = num(stages.tts_first_audio);
  if (end !== undefined && audio !== undefined && audio >= end) return { ms: Math.round(audio - end), cached };
  return null;
}

/** A qualification decision carried on a side-channel event, if any. */
export function qualificationOf(data: unknown): Qualification | null {
  const q = rec(rec(data).qualification);
  const status = q.status;
  if (status !== 'qualified' && status !== 'not_qualified' && status !== 'pending') return null;
  return {
    status,
    ...(typeof q.rule === 'string' ? { rule: q.rule } : {}),
    ...(typeof q.reason === 'string' ? { reason: q.reason } : {}),
    ...(num(q.atSec) !== undefined ? { atSec: num(q.atSec)! } : {}),
  };
}

export class PostCallSummaries {
  private readonly calls = new Map<string, Followed>();

  constructor(private readonly d: PostCallDeps) {}

  /** Follow one bus event. Only call events are looked at. */
  observe(e: ServerEvent): void {
    if (e.type !== 'call') return;
    const f = this.followed(e.callId);
    const data = rec(e.data);
    switch (e.event) {
      case 'answered': f.answeredAt ??= this.d.now().getTime(); break;
      case 'slot_updated':
        if (typeof data.slot === 'string') f.slots.push(data as unknown as SlotUpdate);
        else if (typeof data.key === 'string') f.slots.push({ ...data, slot: data.key } as unknown as SlotUpdate);
        break;
      case 'score_changed': {
        const lines = Array.isArray(data.reasons)
          ? (data.reasons as Array<Record<string, unknown>>).flatMap((r) => {
              const points = num(r.points);
              const reason = typeof r.reason === 'string' && r.reason.trim() ? r.reason.trim()
                : typeof r.text === 'string' && r.text.trim() ? r.text.trim() : null;
              return points !== undefined && reason ? [{ points, reason }] : [];
            })
          : undefined;
        f.scores.push({
          ...(num(data.score) !== undefined ? { score: num(data.score)! } : {}),
          ...(num(data.delta) !== undefined ? { delta: num(data.delta)! } : {}),
          ...(typeof data.reason === 'string' ? { reason: data.reason } : {}),
          ...(lines?.length ? { reasons: lines } : {}),
        });
        break;
      }
      case 'turn_latency': { const l = latencyOf(data); if (l) f.latencies.push(l); break; }
      default: break;
    }
    const q = qualificationOf(data);
    if (q) {
      if (q.status === 'qualified' && q.atSec === undefined) {
        q.atSec = (this.d.now().getTime() - (f.answeredAt ?? f.firstAt)) / 1000;
      }
      /* the first time the lead qualified is the time to qualify; a later reversal replaces the decision */
      const keepTime = f.qualification?.status === 'qualified' && q.status === 'qualified' ? f.qualification.atSec : undefined;
      f.qualification = keepTime !== undefined ? { ...q, atSec: keepTime } : q;
    }
    if (typeof data.outcome === 'string' && /^[A-Z_]+$/.test(data.outcome)) f.outcome = data.outcome;
  }

  private followed(callId: string): Followed {
    let f = this.calls.get(callId);
    if (!f) {
      f = { slots: [], scores: [], latencies: [], qualification: null, outcome: null, firstAt: this.d.now().getTime(), answeredAt: null };
      this.calls.set(callId, f);
      while (this.calls.size > MAX_FOLLOWED) this.calls.delete(this.calls.keys().next().value!);
    }
    return f;
  }

  /** Build, store and push the summary of a finished call. Never throws: a failure is logged. */
  async finish(r: CallReport): Promise<PostCallSummary | null> {
    const hungUp = this.d.now().getTime();
    const f = this.calls.get(r.callId) ?? this.followed(r.callId);
    this.calls.delete(r.callId);
    try {
      const lead = await this.d.readLead(r.policyNo).catch(() => undefined);
      const code = f.outcome ?? r.result?.outcome ?? (r.status === 'completed' ? 'call_failed' : r.status === 'voicemail' || r.status === 'no_answer' || r.status === 'busy' ? 'no_answer_voicemail' : 'call_failed');
      const outcome = outcomeView(code, f.qualification);
      const slots = slotLedger(f.slots);
      const stats = callStats({ durationSec: r.durationSec, transcript: r.transcript, latencies: f.latencies });
      const score = f.scores.length ? scoreLedger(f.scores, f.scores.some((s) => s.reasons) ? 0 : lead?.score ?? 0) : null;
      const customerLines = r.transcript.filter((t) => t.t === 'line' && t.who === 'cust').length;
      const fallback = fallbackSummary({ name: lead?.name ?? '', outcome, slots, stats, customerLines });

      let lines = fallback, source: PostCallSummary['source'] = 'data', notice: string | null;
      if (!this.d.model) {
        notice = 'The summary model is not connected. These lines are written from the answers and the outcome.';
      } else {
        const facts: string[] = [outcome.label, ...(outcome.reason ? [outcome.reason] : []), ...slots.map((s) => s.value), ...(outcome.timeText ? [outcome.timeText] : [])];
        const sources = summarySources(r.transcript, lead ? { ...lead } : null, [...facts, String(stats.durationSec), String(Math.round(stats.durationSec / 60))]);
        try {
          const text = await this.ask(r, lead, outcome.label, slots.map((s) => s.label + ': ' + s.value));
          const { kept, dropped } = checkSummary(summaryLines(text), sources);
          if (dropped.length) this.d.log.warn({ callId: r.callId, dropped: dropped.length }, 'summary lines naming facts not in the call were left out');
          if (kept.length >= 3) { lines = kept; source = 'model'; notice = null; }
          else notice = 'The summary model did not give a summary that matches the call. These lines are written from the answers and the outcome.';
        } catch (err) {
          this.d.log.warn({ callId: r.callId, err: err instanceof Error ? err.message : String(err) }, 'the post-call summary model failed');
          notice = 'The summary model did not answer in time. These lines are written from the answers and the outcome.';
        }
      }
      const summary: PostCallSummary = {
        callId: r.callId, policyNo: r.policyNo, lines, source, notice, outcome, score, slots, stats,
        readyAfterSec: Math.round((this.d.now().getTime() - hungUp) / 100) / 10,
      };
      await this.d.store.put('postCall', r.callId, summary).catch((err: unknown) =>
        this.d.log.error({ callId: r.callId, err: err instanceof Error ? err.message : String(err) }, 'the post-call summary could not be saved'));
      this.d.bus.publish(sideEvent(r.callId, r.policyNo, 'call_summary', summary));
      return summary;
    } catch (err) {
      this.d.log.error({ callId: r.callId, err: err instanceof Error ? err.message : String(err) }, 'the post-call summary could not be made');
      return null;
    }
  }

  private async ask(r: CallReport, lead: LeadFacts | undefined, outcome: string, slots: string[]): Promise<string> {
    const model = this.d.model!;
    const transcript = r.transcript.filter((t) => t.t === 'line')
      .map((t) => (t.who === 'agent' ? 'Agent: ' : 'Caller: ') + t.text).join('\n').slice(-6000);
    const leadText = lead ? Object.entries(lead).filter(([k, v]) => k !== 'score' && v !== undefined && v !== '').map(([k, v]) => k + ': ' + String(v)).join('\n') : 'not known';
    const req = {
      system: 'You write a short summary of a sales call for the team. Write 3 to 5 lines, one fact per line, plain English, no bullets. ' +
        'Use only facts that are in the lead details, the answers or the transcript. Do not add names, numbers, prices or promises that are not there. ' +
        'If the call was very short or the caller declined, say so plainly.',
      user: 'Lead details:\n' + leadText + '\n\nOutcome: ' + outcome + '\nAnswers:\n' + (slots.join('\n') || 'none') + '\n\nTranscript:\n' + transcript,
      maxTokens: 300,
    };
    const ms = this.d.timeoutMs ?? SUMMARY_TIMEOUT_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const out = await Promise.race([
        model.complete(req),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('no answer within ' + ms + ' ms')), ms); }),
      ]);
      return out.text;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
