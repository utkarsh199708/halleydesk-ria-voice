import { describe, expect, it } from 'vitest';
import { makeCtx } from '../testing/ctx.js';
import { MemoryStore } from '../testing/memory-store.js';
import { defaultRules } from '../types.js';
import { comparisonPlace, inComparisonGroup, setComparisonGroup } from './holdout.js';
import { policy } from './testkit.js';

const nos = Array.from({ length: 300 }, (_, i) => 'HD-MOT-2026-' + String(100 + i).padStart(5, '0'));

describe('comparison group', () => {
  it('puts close to the chosen share of a list numbered in sequence into the group, whatever its size or numbering', () => {
    const series: Array<[string, (i: number) => string]> = [
      ['HD-MOT-2026-00001...', i => 'HD-MOT-2026-' + String(i).padStart(5, '0')],
      ['HD-MOT-2026-00417...', i => 'HD-MOT-2026-' + String(416 + i).padStart(5, '0')],
      ['P1...', i => 'P' + i],
      ['100001...', i => String(100000 + i)],
      ['MOT/24/0001/TN...', i => 'MOT/24/' + String(i).padStart(4, '0') + '/TN'],
    ];
    for (const [name, no] of series) {
      for (const n of [40, 200, 2000]) {
        for (const pct of [10, 20, 30, 50]) {
          let inGroup = 0;
          for (let i = 1; i <= n; i++) if (inComparisonGroup(no(i), pct)) inGroup++;
          // the demo's hash put 14 of 46 into a 10% group; within two policies of the share now
          expect(Math.abs(inGroup - n * pct / 100), name + ' n=' + n + ' at ' + pct + '%: ' + inGroup).toBeLessThanOrEqual(2);
        }
      }
    }
  });

  it('spreads a list that is not in sequence as a fair draw would', () => {
    let seed = 12345;
    const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed; };
    const nos = Array.from({ length: 2000 }, () => 'X-' + (rnd() % 900000 + 100000));
    for (const pct of [10, 20, 30, 50]) {
      const k = nos.filter(n => inComparisonGroup(n, pct)).length, mean = 2000 * pct / 100, sd = Math.sqrt(mean * (1 - pct / 100));
      expect(Math.abs(k - mean), pct + '%: ' + k).toBeLessThan(4 * sd);
    }
  });

  it('places each policy the same way every time, and a larger share only adds policies', () => {
    expect(comparisonPlace('HD-MOT-2026-00102')).toBe(comparisonPlace('HD-MOT-2026-00102'));
    const list = Array.from({ length: 500 }, (_, i) => 'HD-MOT-2026-' + String(i).padStart(5, '0'));
    let before: string[] = [];
    for (const pct of [0, 10, 20, 30, 50, 100]) {
      const now = list.filter(n => inComparisonGroup(n, pct));
      expect(before.every(n => now.includes(n))).toBe(true);
      before = now;
    }
    expect(before).toHaveLength(500);
  });

  it('is stable: the same policies for the same share, and a larger share only adds policies', () => {
    const at20 = nos.filter(n => inComparisonGroup(n, 20));
    expect(nos.filter(n => inComparisonGroup(n, 20))).toEqual(at20);
    const at30 = nos.filter(n => inComparisonGroup(n, 30));
    expect(at20.every(n => at30.includes(n))).toBe(true);
    expect(at20.length).toBeGreaterThan(30);
    expect(at20.length).toBeLessThan(90);
    expect(nos.filter(n => inComparisonGroup(n, 0))).toEqual([]);
  });

  it('is set by an administrator to one of the allowed shares, with an Activity entry', async () => {
    expect(setComparisonGroup.allow).toEqual(['admin']);
    const store = new MemoryStore({ docs: { policy: Object.fromEntries(nos.slice(0, 20).map(n => [n, policy({ no: n })])) } });
    const t = makeCtx({ now: new Date('2026-11-02T11:00:00+05:30'), store, rules: defaultRules() });
    await expect(setComparisonGroup.run(t.ctx, { pct: 25 })).rejects.toThrow('Choose one of 0%, 10%, 20%, 30%, 50%');
    const r = await setComparisonGroup.run(t.ctx, { pct: 20 });
    expect((await store.rules()).holdoutPct).toBe(20);
    expect(t.audits.map(a => [a.action, a.text])).toEqual([['rule', 'Comparison group changed from 0% to 20% of the list']]);
    const flagged = store.dump('policy').filter(p => p.holdout).map(p => p.no);
    expect(flagged).toEqual(nos.slice(0, 20).filter(n => inComparisonGroup(n, 20)));
    expect(r.inGroup).toBe(flagged.length);
  });
});
