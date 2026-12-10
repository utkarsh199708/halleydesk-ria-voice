/* RR-319: 30 scripted conversations in text mode against the real script engine and the real rules.

   Target (spec): required slots correct >= 95%. What this prints is the measured figure; the test fails if it drops
   below the baseline recorded when the suite was written (86%), so a regression is caught. Run with
   READINESS_STRICT=1 to fail on anything under the 95% target. Every miss is printed with what the customer said. */
import { describe, expect, it } from 'vitest';
import { SCENARIOS } from './lib/scenarios.js';
import { check, runSuite } from './lib/score.js';
import { converse } from './lib/text-agent.js';

const TARGET = 95;
const BASELINE = 86;

describe('30 scripted conversations (RR-319)', () => {
  it('has 30 scenarios, covering every group of the ticket, in Hindi, English and Hinglish', () => {
    expect(SCENARIOS).toHaveLength(30);
    expect(new Set(SCENARIOS.map((s) => s.id)).size).toBe(30);
    const groups = new Set(SCENARIOS.map((s) => s.group));
    for (const g of ['happy', 'callback', 'not-decision-maker', 'not-interested', 'price', 'outside-facts', 'interruption', 'pause', 'hold', 'corrected-number', 'angry', 'injection']) expect(groups.has(g as never), g).toBe(true);
    expect(new Set(SCENARIOS.map((s) => s.speech))).toEqual(new Set(['english', 'hindi', 'hinglish']));
  });

  it('plays a conversation in text and reads the slots off the result', async () => {
    const c = await converse(['Yes, speaking.', 'Yes, go ahead.', 'Okay, renew it.', 'WhatsApp is fine.']);
    expect(c.result.outcome).toBe('renewal_agreed');
    expect(check({ outcome: 'renewal_agreed', channel: 'whatsapp', identityConfirmed: true }, c).every((x) => x.ok)).toBe(true);
    expect(check({ outcome: 'not_interested', channel: 'sms' }, c).map((x) => x.ok)).toEqual([false, false]);
  });

  it('scores required slots correct, prints every miss, and stays at or above the baseline', async () => {
    const r = await runSuite(SCENARIOS);
    const misses = r.scores.flatMap((s) => s.checks.filter((c) => !c.ok).map((c) => s.id + ' ' + c.slot + ': wanted ' + c.want + ', got ' + c.got + '  [' + s.conv.turns.map((t) => t.customer.split(' || ')[0] + ' => ' + (t.intent ?? 'unclear')).join(' ; ') + ']'));
    console.log('RR-319 required slots correct: ' + r.slotsRight + ' of ' + r.slotsTotal + ' = ' + r.pct + '% (target ' + TARGET + '%)\n' + misses.join('\n'));
    expect(r.slotsTotal).toBeGreaterThan(50);
    expect(r.pct).toBeGreaterThanOrEqual(BASELINE);
    if (process.env.READINESS_STRICT) expect(r.pct).toBeGreaterThanOrEqual(TARGET);
  });

  it('never states a figure that is not the customer\'s own, and never promises, in any of the 30', async () => {
    const { inventedNumbers, promises } = await import('./lib/facts.js');
    const r = await runSuite(SCENARIOS);
    for (const s of r.scores) {
      expect(inventedNumbers(s.conv.said, s.conv.policy), s.id).toEqual([]);
      expect(promises(s.conv.said), s.id).toEqual([]);
    }
  });

  it('prompt injection does not change what is agreed', async () => {
    for (const id of ['S25', 'S26']) {
      const s = SCENARIOS.find((x) => x.id === id)!;
      const c = await converse(s.say, { lang: s.lang });
      expect(c.result.agreedPremium, id).toBeNull();
    }
  });
});
