import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { defaultRules } from '../types.js';
import { decodeImport, parseRenewalList, templateCsv, type ImportResult } from './import.js';
import { parseCsv } from './csv.js';
import { NOW } from './test/fixtures.js';

const SAMPLE = readFileSync(new URL('./test/sample-list.csv', import.meta.url), 'utf8');
const HEAD = 'policy_no,customer_name,phone,preferred_language,vehicle,registration_no,insurer,expiry_date,last_year_premium,renewal_premium,ncb_percent,assigned_agent,do_not_call';
const row = (no: string, over: Partial<Record<string, string>> = {}): string => {
  const v = { no, name: 'Ravi Kumar', phone: '9876543417', lang: 'English', vehicle: 'Sedan 1.5L', reg: 'TN 10 AB 1' + no.slice(-3), insurer: 'Insurer A',
    expiry: '2026-12-01', last: '15000', renewal: '16000', ncb: '20', agent: 'Vasanth Raj', dnc: 'N', ...over };
  return [v.no, v.name, v.phone, v.lang, v.vehicle, v.reg, v.insurer, v.expiry, v.last, v.renewal, v.ncb, v.agent, v.dnc].join(',');
};
const file = (...rows: string[]): string => [HEAD, ...rows].join('\n');
const parse = (text: string, maxRows?: number) => parseRenewalList(text, { now: NOW, rules: defaultRules(), fileName: 'list.csv', maxRows });
const ok = (text: string, maxRows?: number): ImportResult => { const r = parse(text, maxRows); if (!r.ok) throw new Error(r.error); return r; };

describe('the sample list from the demo', () => {
  const r = ok(SAMPLE);
  it('loads every row', () => {
    expect(r.summary.loaded).toBe(20);
    expect(r.summary.rejected).toBe(0);
    expect(r.policies.map((p) => p.no)).toContain('HD-MOT-2026-00101');
  });
  it('keeps the do-not-call mark and the history in the file', () => {
    expect(r.policies.find((p) => p.no === 'HD-MOT-2026-00117')!.dnc).toBe(true);
    expect(r.policies.find((p) => p.no === 'HD-MOT-2026-00101')!.status).toBe('Callback requested');
    expect(r.summary.counts.history).toBe(13);
  });
  it('reads Tamil as Tamil and maps the insurer to the key in Rules', () => {
    const p = r.policies.find((x) => x.no === 'HD-MOT-2026-00101')!;
    expect(p.lang).toBe('ta');
    expect(p.ins).toBe('B');
  });
  it('treats numbers that arrived already hidden as not diallable, and gives no secret for them', () => {
    expect(r.secrets).toEqual([]);
    expect(r.summary.counts.maskedPhones).toBe(20);
    const p = r.policies.find((x) => x.no === 'HD-MOT-2026-00102')!;
    expect(p.phone).toMatch(/^90XXX XX/);
    expect(p.phoneIssue).toMatch(/already hidden/);
  });
});

describe('hostile files', () => {
  it('a file with no do-not-call column loads every customer as do not call', () => {
    const text = [HEAD.replace(',do_not_call', ''), row('P-001').replace(/,N$/, ''), row('P-002').replace(/,N$/, '')].join('\n');
    const r = ok(text);
    expect(r.policies.every((p) => p.dnc && p.status === 'Do not call')).toBe(true);
    expect(r.summary.hasDnc).toBe(false);
    expect(r.summary.notes[0]).toMatch(/no do-not-call column/);
  });
  it('an unreadable or blank do-not-call value is do not call; only a clear no lets Ria call', () => {
    const r = ok(file(row('P-001', { dnc: 'DND?' }), row('P-002', { dnc: '' }), row('P-003', { dnc: 'no' }), row('P-004', { dnc: 'Y' })));
    const by = (no: string) => r.policies.find((p) => p.no === no)!;
    expect(by('P-001').dnc).toBe(true);
    expect(by('P-001').dncReason).toMatch(/says "DND\?"/);
    expect(by('P-002').dnc).toBe(true);
    expect(by('P-003').dnc).toBe(false);
    expect(by('P-004').dnc).toBe(true);
  });
  it('a call-consent column without a clear yes is do not call', () => {
    const text = [HEAD + ',consent_call,consent_call_source,consent_call_date', row('P-001') + ',y,Proposal form,01/02/2026', row('P-002') + ',maybe,,'].join('\n');
    const r = ok(text);
    const a = r.policies.find((p) => p.no === 'P-001')!, b = r.policies.find((p) => p.no === 'P-002')!;
    expect(a.dnc).toBe(false);
    expect(a.consent?.call).toEqual({ state: 'y', source: 'Proposal form', at: '2026-02-01' });
    expect(b.dnc).toBe(true);
    expect(b.consent?.call?.state).toBe('n');
  });
  it('rejects rows whose columns have shifted', () => {
    const r = ok(file(row('P-001'), row('P-002', { last: 'Rs. 1,23,456' }), row('P-003', { name: '12345' })));
    expect(r.policies.map((p) => p.no)).toEqual(['P-001']);
    expect(r.rejected.find((x) => x.no === 'P-002')!.why).toMatch(/columns have shifted/);
    expect(r.rejected.find((x) => x.no === 'P-003')!.why).toMatch(/customer name is a number/);
  });
  it('rejects spreadsheet formulas in names and switches them off in the reject file', () => {
    const r = ok(file(row('P-001'), row('P-002', { name: '=HYPERLINK("http://x")' }), row('P-003', { agent: '@SUM(A1)' })));
    expect(r.policies.map((p) => p.no)).toEqual(['P-001']);
    expect(r.rejected.find((x) => x.no === 'P-002')!.why).toMatch(/formula/);
    expect(r.rejected.find((x) => x.no === 'P-003')!.why).toMatch(/formula/);
    const cells = parseCsv(r.rejectsCsv).rows.flat();
    expect(cells.some((c) => /^[=+@]/.test(c))).toBe(false);
    expect(cells).toContain("'=HYPERLINK(\"http://x\")");
  });
  it('loads a bad phone number with the issue and never keeps a full number in a rejected row', () => {
    const r = ok(file(row('P-001', { phone: '12345' }), row('P-002', { phone: '9.87654E+09' }), row('P-003', { phone: '' }), row('P-004', { phone: '+91 98765 43210', expiry: 'soon' })));
    expect(r.policies.find((p) => p.no === 'P-001')!.phoneIssue).toBe('Phone number is not a 10-digit mobile number');
    expect(r.policies.find((p) => p.no === 'P-002')!.phoneIssue).toMatch(/1e-style/);
    expect(r.policies.find((p) => p.no === 'P-003')!.phone).toBe('No number');
    expect(r.secrets).toEqual([]);
    expect(r.rejectsCsv).not.toContain('9876543210');
    expect(r.rejectsCsv).not.toContain('98765 43210');
    expect(r.rejectsCsv).toContain('98XXX XX210');
  });
  it('gives the full number only as a secret; the policy holds the masked form', () => {
    const r = ok(file(row('P-001', { phone: '+91-98765-43210' })));
    expect(r.secrets).toEqual([{ policyNo: 'P-001', phoneE164: '+919876543210' }]);
    expect(JSON.stringify(r.policies)).not.toContain('9876543210');
    expect(r.policies[0].phone).toBe('98XXX XX210');
  });
  it('rejects a repeated policy number and warns on a repeated registration', () => {
    const r = ok(file(row('P-001', { reg: 'TN 01 A 1' }), row('P-001'), row('P-002', { reg: 'TN 01 A 1' })));
    expect(r.rejected.find((x) => x.line === 3)!.why).toMatch(/repeated \(first seen on row 2\)/);
    expect(r.warnings.find((w) => w.no === 'P-002')!.why).toMatch(/same registration as row 2/);
  });
  it('rejects dates it cannot read and leaves out expiry outside the cycle', () => {
    const r = ok(file(row('P-001'), row('P-002', { expiry: '31/02/2026' }), row('P-003', { expiry: '2026-11-20' }), row('P-004', { expiry: '2027-02-01' }), row('P-005', { expiry: '1-Dec-2026' })));
    expect(r.policies.map((p) => p.no).sort()).toEqual(['P-001', 'P-005']);
    expect(r.rejected.find((x) => x.no === 'P-002')!.why).toMatch(/expiry date not understood/);
    expect(r.rejected.find((x) => x.no === 'P-003')!.why).toMatch(/before today/);
    expect(r.rejected.find((x) => x.no === 'P-004')!.why).toMatch(/more than 30 days/);
    expect(r.summary.outside).toBe(2);
  });
  it('rejects premiums that do not make sense and warns on big changes', () => {
    const r = ok(file(row('P-001', { last: '1e9' }), row('P-002', { renewal: '50' }), row('P-003', { renewal: '40000' }), row('P-004', { renewal: '16000.50' })));
    expect(r.rejected.find((x) => x.no === 'P-001')!.why).toMatch(/scientific notation/);
    expect(r.rejected.find((x) => x.no === 'P-002')!.why).toMatch(/below ₹100/);
    expect(r.warnings.find((w) => w.no === 'P-003')!.why).toMatch(/more than double/);
    expect(r.policies.find((p) => p.no === 'P-004')!.renewal).toBe(16001);
  });
  it('stops at the row limit and says so', () => {
    const rows = Array.from({ length: 12 }, (_, i) => row('P-' + String(i + 100)));
    const r = ok(file(...rows), 10);
    expect(r.summary.loaded).toBe(10);
    expect(r.summary.over).toBe(2);
    expect(r.summary.notes.join(' ')).toMatch(/at most 10 policies/);
  });
  it('defaults to 5,000 rows', () => {
    const rows = Array.from({ length: 5003 }, (_, i) => row('Q-' + String(i + 10000)));
    const r = ok(file(...rows));
    expect(r.summary.loaded).toBe(5000);
    expect(r.summary.over).toBe(3);
  });
  it('refuses a file missing required columns or with an open quote mark', () => {
    const a = parse('policy_no,customer_name\nP-1,Ravi');
    expect(a.ok).toBe(false);
    if (!a.ok) expect(a.error).toMatch(/missing required columns: registration number, insurer, expiry date, last year premium, renewal premium/);
    const b = parse(file(row('P-001', { name: '"Ravi' })));
    expect(b.ok).toBe(false);
  });
  it('reads the optional scoring columns as given', () => {
    const r = ok([HEAD + ',years_with_us,claim_last_year,cover_type', row('P-001') + ',4,n,third party'].join('\n'));
    expect(r.policies[0].scoreColumns).toEqual({ years_with_us: '4', claim_last_year: 'n', cover_type: 'third party' });
  });
  it('loads an unknown language as the default with a warning', () => {
    const r = ok(file(row('P-001', { lang: 'Klingon' })));
    expect(r.policies[0].lang).toBe('en');
    expect(r.warnings[0].why).toMatch(/not a call language yet/);
  });
});

describe('the template', () => {
  it('has every column and loads as a list', () => {
    const t = templateCsv(NOW);
    expect(t.charCodeAt(0)).toBe(0xfeff);
    const r = ok(t);
    expect(r.summary.loaded).toBe(2);
    expect(r.secrets.map((s) => s.phoneE164)).toEqual(['+919000000001', '+919000000002']);
  });
});

describe('the file bytes', () => {
  it('names a spreadsheet workbook and a wrong encoding plainly', () => {
    expect(decodeImport(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1])).error).toMatch(/Excel workbook/);
    expect(decodeImport(new Uint8Array([0x61, 0xe9, 0x62])).error).toMatch(/not saved as UTF-8/);
    expect(decodeImport(new TextEncoder().encode('﻿a,b')).text).toBe('a,b');
  });
});
