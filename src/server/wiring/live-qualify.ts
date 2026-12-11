/* The live qualification of calls in progress (RR-294, RR-296, RR-297): each understood answer the voice runtime
   reports ("heard" with an intent) updates that call's slots, and the change goes to the Live call screen as the
   side-channel events slot_updated and score_changed, on the same tick as the answer. The Live call screen
   (another owner) draws them; nothing here is stored: the lead's qualification is worked out again from the
   transcript when the call is applied. */
import type { Policy, Rules } from '../../core/types.js';
import type { ServerEvent } from '../contracts.js';
import { sideEvent } from '../http/call-events.js';
import { maskNumbersIn } from '../../core/data/phone.js';
import { LiveQualifier, evaluate, leadScore, leadScoreWeights, qualifyConfig, type LeadScore } from '../../core/scoring/index.js';

interface Live { q: LiveQualifier; policy: Policy | null; last: LeadScore | null }

export interface LiveQualifyDeps {
  publish(e: ServerEvent): void;
  policyNoOf(callId: string): string | undefined;
  /** the policy and rules for a call's customer; read once per call */
  load(policyNo: string): Promise<{ policy: Policy | null; rules: Rules }>;
  now(): Date;
}

export class LiveQualify {
  private readonly calls = new Map<string, Live>();
  private readonly pending = new Map<string, Promise<void>>();
  private rules: Rules | null = null;
  constructor(private readonly d: LiveQualifyDeps) {}

  /** a runtime event; returns once the call's policy is known (immediately after the first event of a call) */
  async onEvent(e: { callId: string; type: string; data: unknown }): Promise<void> {
    if (e.type === 'ended') { this.calls.delete(e.callId); return; }
    if (e.type !== 'line' && e.type !== 'heard') return;
    let live = this.calls.get(e.callId);
    if (!live) {
      const no = this.d.policyNoOf(e.callId);
      if (!no) return;
      let wait = this.pending.get(e.callId);
      if (!wait) {
        wait = this.d.load(no).then(({ policy, rules }) => {
          this.rules = rules;
          if (!this.calls.has(e.callId)) this.calls.set(e.callId, { q: new LiveQualifier(qualifyConfig(rules), policy), policy, last: null });
        }).catch(() => { /* a call whose policy cannot be read gets no live slots; the call itself goes on */ })
          .finally(() => this.pending.delete(e.callId));
        this.pending.set(e.callId, wait);
      }
      await wait;
      live = this.calls.get(e.callId);
      if (!live || !this.rules) return;
    }
    const data = (e.data ?? {}) as Record<string, unknown>;
    if (e.type === 'line') { live.q.line(typeof data.key === 'string' ? data.key : undefined); return; }
    const changed = live.q.heard({
      intent: typeof data.intent === 'string' ? data.intent : null,
      confidence: typeof data.confidence === 'number' ? data.confidence : 0,
      /* a customer may read a number out: the words kept as evidence are masked like the stored transcript */
      text: typeof data.text === 'string' ? maskNumbersIn(data.text) : '',
      ...(typeof data.at === 'number' ? { at: data.at } : {}),
    });
    if (!changed.length || !this.rules) return;
    const policyNo = live.policy?.no ?? this.d.policyNoOf(e.callId) ?? '';
    const cfg = qualifyConfig(this.rules);
    for (const c of changed) {
      const v = live.q.state.slots[c.key];
      this.d.publish(sideEvent(e.callId, policyNo, 'slot_updated', {
        key: c.key, slot: c.key, label: cfg.slots.find((s) => s.key === c.key)?.label ?? c.key, value: v.value, confidence: v.confidence,
        turn: v.evidence.turn, quote: v.evidence.quote, action: c.action, low: !!v.low,
      }));
    }
    const ev = evaluate(live.q.state, cfg, live.policy);
    const score = leadScore({ policy: live.policy ?? {}, now: this.d.now(), qual: live.q.state, evaluation: ev, weights: leadScoreWeights(this.rules) });
    const was = live.last?.score ?? null;
    live.last = score;
    this.d.publish(sideEvent(e.callId, policyNo, 'score_changed', {
      score: score.score, label: score.label, was, ...(was !== null ? { delta: score.score - was } : {}),
      /* scoreLedger / the Live board expect `reason`; leadScore names the same field `text` */
      reasons: score.reasons.map((r) => ({ key: r.key, points: r.points, reason: r.text, text: r.text })),
      qualified: ev.state, missing: ev.missing,
      qualification: { status: ev.state },
    }));
  }
}
