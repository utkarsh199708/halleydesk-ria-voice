/* RR-290 demo lead list, RR-291 a call uses the picked lead's facts, RR-292 order by score, RR-293 CSV leads. */
import { describe, expect, it } from 'vitest';
import { defaultRules, type DialogueInput, type Policy } from '../types.js';
import { buildSlots, istMoment } from '../time.js';
import { samplePolicies } from '../sample/index.js';
import { walkDialogue } from '../testing/walk.js';
import { createDialogue } from '../script/index.js';
import { lead as mkLead } from '../calls/testkit.js';
import { qualifyCall } from '../scoring/lead-qual.js';
import { leadList, leadRow, MASKED_PHONE, stateOfReg } from './lead-list.js';
import { parseRenewalList } from './import.js';

const now = istMoment('2026-11-22', 10 * 60 + 30);
const rules = defaultRules();
const sample = samplePolicies(now);
const FIELDS = ['lead_id', 'name', 'business', 'phone', 'city', 'state', 'category', 'language_pref', 'source', 'last_event', 'current_plan', 'score', 'slots'];

describe('RR-290 demo lead list', () => {
  it('has 5 to 20 fictional leads, all loading with every field', () => {
    const { rows, problems } = leadList(sample, { rules, now, demo: true });
    expect(problems).toEqual([]);
    expect(rows.length).toBeGreaterThanOrEqual(5);
    expect(rows.length).toBeLessThanOrEqual(20);
    for (const r of rows) {
      expect(Object.keys(r).sort()).toEqual([...FIELDS].sort());
      expect(r.source).toBe('sample');
      expect(r.state).toBe('Tamil Nadu');
      expect(r.current_plan).toMatch(/^Insurer [ABC], ₹/);
      expect(typeof r.score.score).toBe('number');
    }
  });
  it('a malformed lead is reported by its id and the rest still load', () => {
    const broken = { ...sample[2], name: '' };
    const noId = { foo: 1 };
    const fullPhone = { ...sample[3], phone: '9876543210' };
    const { rows, problems } = leadList([sample[0], broken, noId, fullPhone, sample[4]], { rules, now });
    expect(rows.map((r) => r.lead_id)).toEqual(expect.arrayContaining([sample[0].no, sample[4].no]));
    expect(rows).toHaveLength(2);
    expect(problems).toEqual([
      { id: sample[2].no, why: 'missing name' },
      { id: '(no id)', why: 'missing name, phone, language, vehicle type, insurer, renewal premium' },
      { id: sample[3].no, why: 'phone number is not in the masked form' },
    ]);
  });
  it('carries no real phone number: every phone is masked', () => {
    for (const p of sample) expect(p.phone).toMatch(MASKED_PHONE);
    expect(JSON.stringify(leadList(sample, { rules, now }).rows)).not.toMatch(/\b[6-9]\d{9}\b/);
  });
  it('reads the state from the registration and leaves the city unknown', () => {
    expect(stateOfReg('KA 01 AB 1234')).toBe('Karnataka');
    expect(stateOfReg('ZZ 01')).toBeNull();
    expect(leadRow(sample[0], { rules, now }).city).toBeNull();
  });
});

describe('RR-291 pick a lead and call with its facts', () => {
  const input = (p: Policy): DialogueInput => ({ policy: p, rules, lang: 'en', now, attempt: 1, reason: 'first', slots: buildSlots(now, rules), handoverTo: 'Kowsalya Ravi', langs: ['en'], checks: { dnc: true, window: true } });
  it('the call uses the picked lead\'s name, and two leads in a row carry nothing over', () => {
    const [a, b] = [sample[0], sample[1]];
    const da = createDialogue(input(a)); da.start(); da.handle('me');
    const db = createDialogue(input(b)); const t = db.start(); db.handle('me'); db.handle('go');
    const said = db.transcript().map((x) => x.text).join(' ');
    expect(t.say.map((l) => l.text).join(' ')).toContain(b.name);
    expect(said).not.toContain(a.name);
    expect(said).not.toContain(a.reg);
    expect(said).not.toContain(a.reg.replace(/\s/g, '').slice(-4) + ' ');
  });
  it('a lead missing optional fields never makes Ria say "undefined"', () => {
    const bare: Policy = { ...sample[1], nameTa: undefined, last: null, idv: null, g: '', ncb: 0, quotes: [], lastContact: null };
    let lines = 0;
    walkDialogue(input(bare), (t) => {
      for (const l of t.say) { lines++; expect(l.text).not.toMatch(/undefined|null|NaN|\{\{/); }
    }, { maxDepth: 6 });
    expect(lines).toBeGreaterThan(20);
  });
});

describe('RR-292 priority queue', () => {
  it('lists the highest score first and re-orders after a call', () => {
    const before = leadList(sample, { rules, now }).rows;
    for (let i = 1; i < before.length; i++) expect(before[i - 1].score.score).toBeGreaterThanOrEqual(before[i].score.score);
    const last = before[before.length - 1].lead_id;
    const p = { ...sample.find((x) => x.no === last)!, leadId: 'L9' };
    const log = [
      { t: 'line' as const, who: 'cust' as const, text: 'Yes speaking', intent: 'me' },
      { t: 'line' as const, who: 'cust' as const, text: 'Renew it', intent: 'renew' },
    ];
    const q = qualifyCall({ id: 'C-1', log, result: null, outcome: 'renewal_agreed' }, { policy: p, rules, now });
    const after = leadList(sample.map((x) => (x.no === last ? p : x)), { rules, now, leads: [mkLead({ id: 'L9', policyNo: last, qualification: q })] }).rows;
    expect(after[0].lead_id).toBe(last);
  });
  it('equal scores keep the list\'s order', () => {
    const rows = leadList(sample, { rules, now }).rows;
    const order = new Map(sample.map((p, i) => [p.no, i]));
    for (let i = 1; i < rows.length; i++) {
      if (rows[i - 1].score.score === rows[i].score.score) expect(order.get(rows[i - 1].lead_id)!).toBeLessThan(order.get(rows[i].lead_id)!);
    }
  });
});

describe('RR-293 CSV of sample leads', () => {
  const HEAD = 'policy_no,customer_name,phone,preferred_language,vehicle,registration_no,insurer,expiry_date,last_year_premium,renewal_premium,ncb_percent,assigned_agent,do_not_call';
  const parse = (t: string) => parseRenewalList(t, { now, rules: { ...rules, languages: { ...rules.languages, enabled: ['en', 'ta', 'hi'] } }, fileName: 'leads.csv' });
  it('loads every row; commas, quotes and Hindi text survive; phones are masked', () => {
    const csv = [HEAD,
      'P-001,"Sharma, Ravi",9876543417,Hindi,"Sedan 1.5L, ""Diesel""",TN 10 AB 1001,Insurer A,2026-12-01,15000,16000,20,Vasanth Raj,N',
      'P-002,रवि शर्मा,9876543418,Hindi,Hatchback,TN 10 AB 1002,Insurer B,2026-12-02,9000,9500,0,Deepa Rani,N',
    ].join('\n');
    const r = parse(csv);
    if (!r.ok) throw new Error(r.error);
    expect(r.policies).toHaveLength(2);
    expect(r.policies[0].name).toBe('Sharma, Ravi');
    expect(r.policies[0].vehicle).toBe('Sedan 1.5L, "Diesel"');
    expect(r.policies[1].name).toBe('रवि शर्मा');
    expect(r.policies.map((p) => p.phone)).toEqual(['98XXX XX417', '98XXX XX418']);
    const rows = leadList(r.policies.map((p) => ({ ...p, importBatch: 'B1' })), { rules, now }).rows;
    expect(rows.every((x) => x.source === 'your_list' && MASKED_PHONE.test(x.phone))).toBe(true);
  });
  it('a missing required column is a clear error and nothing is half-loaded', () => {
    const r = parse('policy_no,customer_name,phone\nP-001,Ravi,9876543417');
    expect(r.ok).toBe(false);
    if (!r.ok) { expect(r.error).toMatch(/missing required columns/); expect('policies' in r).toBe(false); }
  });
});
