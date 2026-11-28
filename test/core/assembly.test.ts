/* Checks on the seams between the areas of the core (owned by the lead). */
import { describe, expect, it } from 'vitest';
import { commands, commandByName } from '../../src/core/commands.js';
import { MemoryStore } from '../../src/core/testing/memory-store.js';
import { makeCtx } from '../../src/core/testing/ctx.js';
import { defaultRules } from '../../src/core/types.js';

const NOW = new Date('2026-11-23T05:30:00Z'); // 11:00 AM India time
const HEAD = 'policy_no,customer_name,phone,registration_no,insurer,expiry_date,last_year_premium,renewal_premium,assigned_agent,do_not_call,status';
const row = (no: string, dnc: string): string => [no, 'Ravi Kumar', '98765432' + no.slice(-2), 'TN 10 AB ' + no.slice(-4), 'Insurer A', '2026-12-01', '15000', '16000', 'Vasanth Raj', dnc, 'not contacted'].join(',');

describe('command registry', () => {
  it('has every command once, with a summary, a schema and an allow list', () => {
    expect(commands.length).toBeGreaterThan(30);
    const names = commands.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    for (const c of commands) {
      expect(c.name).toMatch(/^[a-z]+\.[a-zA-Z]+$/);
      expect(c.summary.length).toBeGreaterThan(5);
      expect(typeof c.schema.parse).toBe('function');
      expect(c.allow === 'any' || Array.isArray(c.allow)).toBe(true);
    }
    for (const n of ['calls.start', 'calls.applyReport', 'calls.runPlanned', 'payments.record', 'payments.confirm', 'handover.accept', 'handover.expire', 'replies.record', 'import.load', 'rules.update', 'dnc.add', 'dnc.undo', 'script.approve', 'pilot.setComparisonGroup']) {
      expect(commandByName(n), n).toBeDefined();
    }
  });
});

describe('do not call across the import and the people areas', () => {
  it("a customer's own request is recorded even when a list had already marked them, and then no list can lift it", async () => {
    const store = new MemoryStore({ rules: defaultRules() });
    const load = async (text: string) => { const t = makeCtx({ now: NOW, store }); await commandByName('import.load')!.run(t.ctx, { csvText: text, fileName: 'list.csv' }); await t.flush(); };
    // the first list has no do-not-call column: everyone is loaded as do not call
    await load([HEAD.replace(',do_not_call', ''), row('P-0011', 'N').replace(',N,', ',')].join('\n'));
    let p = (await store.get('policy', 'P-0011'))!;
    expect(p.dnc).toBe(true);
    expect(p.dncFromList).toBe(true);
    // the customer then asks the team not to be contacted
    const t = makeCtx({ now: NOW, store });
    await commandByName('dnc.add')!.run(t.ctx, { policyNo: 'P-0011' });
    await t.flush();
    p = (await store.get('policy', 'P-0011'))!;
    expect(p.dnc).toBe(true);
    expect(p.dncFromList).toBe(false);
    // a corrected list that says the customer may be called does not lift the customer's own request
    await load([HEAD, row('P-0011', 'N')].join('\n'));
    p = (await store.get('policy', 'P-0011'))!;
    expect(p.dnc).toBe(true);
    expect(p.status).toBe('Do not call');
  });
});
