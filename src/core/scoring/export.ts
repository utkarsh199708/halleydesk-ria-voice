/* The Renewal likelihood screen's "Export as CSV": one row per customer the person sees,
   ranked by the estimate, with the basis of the estimate on every row. */
import type { Actor } from '../kernel.js';
import type { CallRecord, Policy, Rules } from '../types.js';
import { daysUntil } from '../time.js';
import { seesPolicy } from '../people/permissions.js';
import { csvFile } from '../data/csv.js';
import { SCORE_MODEL } from './model.js';
import type { ScoreModel } from './model-types.js';
import { basisWords } from './engine.js';
import { payable, renewalScore } from './estimate.js';
import { directionWords } from './words.js';

export const ESTIMATES_HEAD = ['Rank', 'Customer', 'Policy', 'Owner', 'Days left', 'Premium to collect', 'Estimate (%)', 'Band', 'What moves it most',
  'Suggested handling', 'Inputs not supplied', 'Basis'] as const;

export function estimatesCsv(d: { actor: Actor; now: Date; rules: Rules; policies: readonly Policy[]; calls: readonly CallRecord[]; model?: ScoreModel }): { text: string; n: number } {
  const model = d.model ?? SCORE_MODEL;
  const days = (p: Policy): number => daysUntil(d.now, p.expiry);
  const rows = d.policies.filter((p) => seesPolicy(d.actor, p)).map((p) => ({ p, sc: renewalScore(p, { now: d.now, rules: d.rules, calls: d.calls.filter((c) => c.policyNo === p.no), model }) }));
  const scored = rows.filter((r) => r.sc.scored).sort((a, b) => ((b.sc.prob ?? 0) - (a.sc.prob ?? 0)) || (days(a.p) - days(b.p)));
  const closed = rows.filter((r) => !r.sc.scored);
  const basis = basisWords(model);
  const lines = [...scored, ...closed].map(({ p, sc }, i) => [
    sc.scored ? i + 1 : '', p.name, p.no, p.agent, days(p), payable(p),
    sc.scored ? Math.round(sc.prob * 1000) / 10 : '', sc.scored ? sc.band.label : 'Not scored: ' + sc.reason,
    sc.scored ? sc.top.map((f) => f.value + ': ' + directionWords(f.direction)).join('; ') : '',
    sc.handling.text + (sc.handling.sub ? ' (' + sc.handling.sub + ')' : ''),
    sc.scored ? sc.missing.map((f) => f.label).join('; ') : '', basis,
  ]);
  return { text: csvFile(ESTIMATES_HEAD, lines), n: lines.length };
}
