/* RR-221: the Renewal likelihood screen names the new-lead bonus, which is not one of the model's inputs. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../../web-src/js/score.js', import.meta.url), 'utf8');

describe('RR-221 new-lead factor on screen', () => {
  it('has words and a group, not the bare key', () => {
    const ctx = vm.createContext({ document: { addEventListener() {} }, SCORE_MODEL: { factors: [] } });
    vm.runInContext(source, ctx, { filename: 'score.js' });
    const sc = vm.runInContext(
      'renewalScore({score:{scored:true,prob:0.7,band:{},factors:[["speed_to_lead","Added under a minute ago",15,"up","policy"]],missing:[]}})', ctx,
    ) as { factors: { label: string; group: string }[] };
    expect(sc.factors[0]).toMatchObject({ label: 'New lead, rung within minutes', group: 'timing' });
  });
});
