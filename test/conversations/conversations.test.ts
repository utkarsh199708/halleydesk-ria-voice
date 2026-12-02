/* The conversation suite: every renewal-call scenario through the real call session (offline browser words, rules
   understanding, script engine). A scenario that fails prints its failures and the whole transcript. Scenarios that
   need a feature of this round (their `needs`) are expected to fail until it lands; none is skipped.
   The same scenarios make the report: node tools/conversations-report.mjs -> data/conversations-report.md */
import { describe, expect, it } from 'vitest';
import { runScenario } from './runner.js';
import { SCENARIOS } from './scenarios/index.js';

describe('the scenario table', () => {
  it('has at least 100 scenarios with unique ids, each with a customer turn', () => {
    expect(SCENARIOS.length).toBeGreaterThanOrEqual(100);
    expect(new Set(SCENARIOS.map((s) => s.id)).size).toBe(SCENARIOS.length);
    for (const s of SCENARIOS) expect(s.turns.length, s.id).toBeGreaterThan(0);
  });
});

describe('renewal calls, business view', () => {
  for (const s of SCENARIOS) {
    const tag = s.needs.length ? ' {needs ' + s.needs.join(', ') + '}' : '';
    it('[' + s.category + '] ' + s.id + ': ' + s.title + tag, async () => {
      const r = await runScenario(s);
      expect(r.failures, r.failures.join('\n') + '\n' + r.transcript).toEqual([]);
    });
  }
});
