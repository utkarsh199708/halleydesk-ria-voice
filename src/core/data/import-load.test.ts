import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { makeCtx } from '../testing/ctx.js';
import { MemoryStore } from '../testing/memory-store.js';
import { defaultRules } from '../types.js';
import { inComparisonGroup } from '../calls/holdout.js';
import { importLoad } from './import-load.js';
import { call, lead, NOW } from './test/fixtures.js';

const HEAD = 'policy_no,customer_name,phone,registration_no,insurer,expiry_date,last_year_premium,renewal_premium,assigned_agent,do_not_call,status';
const line = (no: string, dnc = 'N', extra: Partial<{ name: string; renewal: string; status: string; insurer: string; agent: string }> = {}): string =>
  [no, extra.name ?? 'Ravi Kumar', '98765432' + no.slice(-2), 'TN 10 AB ' + no.slice(-4), extra.insurer ?? 'Insurer A', '2026-12-01', '15000', extra.renewal ?? '16000', extra.agent ?? 'Vasanth Raj', dnc, extra.status ?? 'not contacted'].join(',');
const csv = (...rows: string[]): string => [HEAD, ...rows].join('\n');

async function load(store: MemoryStore, text: string, rules = defaultRules()) {
  const t = makeCtx({ now: NOW, store, rules });
  const r = await importLoad.run(t.ctx, { csvText: text, fileName: 'list.csv' });
  await t.flush();
  return { r, t };
}

describe('import.load', () => {
  it('is for administrators only', () => {
    expect(importLoad.allow).toEqual(['admin']);
  });

  it('stores policies with masked phones, returns the full numbers only in the result, and writes the Activity entry', async () => {
    const store = new MemoryStore();
    const { r, t } = await load(store, csv(line('P-0011'), line('P-0012')));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.inserted).toBe(2);
    expect(r.secrets).toEqual([{ policyNo: 'P-0011', phoneE164: '+919876543211' }, { policyNo: 'P-0012', phoneE164: '+919876543212' }]);
    const stored = JSON.stringify([store.dump('policy'), store.dump('importBatch'), await store.listAudit(), await store.rules()]);
    expect(stored).not.toContain('9876543211');
    expect(stored).not.toContain('+91');
    expect(store.dump('policy')[0].phone).toBe('98XXX XX211');
    const audit = await store.listAudit();
    expect(audit[0].action).toBe('import');
    expect(audit[0].text).toBe('Renewal list loaded: list.csv. 2 loaded, 0 rejected, 0 outside 30 days, 0 do not call.');
    expect(t.effects).toEqual([]);
  });

  it('records a refused file in the Activity log and stores nothing', async () => {
    const store = new MemoryStore();
    const { r } = await load(store, 'policy_no\nP-1');
    expect(r.ok).toBe(false);
    expect(store.dump('policy')).toEqual([]);
    expect((await store.listAudit())[0].text).toMatch(/^Renewal list refused: list.csv\. The file is missing required columns/);
  });

  it('a later list never lifts a do-not-call the customer asked for, and never loses leads, calls or history', async () => {
    const store = new MemoryStore();
    await load(store, csv(line('P-0011'), line('P-0012'), line('P-0013')));
    // the customer on P-0011 asked on a call not to be contacted; P-0012 agreed on a call and has a lead and a link
    const p1 = (await store.get('policy', 'P-0011'))!;
    Object.assign(p1, { dnc: true, dncReason: 'Customer asked not to be contacted on a call', status: 'Do not call', dncCallId: 'C-1', dncFromList: false });
    p1.consent = { call: { state: 'n', source: 'Customer asked on a call', at: '2026-11-21' }, callId: 'C-1' };
    await store.put('policy', 'P-0011', p1);
    const p2 = (await store.get('policy', 'P-0012'))!;
    Object.assign(p2, { status: 'Link sent', leadId: 'L-P-0012', link: { id: 'ABC123', amount: 16000, ins: 'A', sentAt: '2026-11-21T10:31:00+05:30', status: 'open', channel: 'whatsapp', by: 'Ria' } });
    p2.events.push({ type: 'call', at: '2026-11-21T10:30:00+05:30', outcome: 'renewal_agreed' });
    p2.counted.reached = true;
    await store.put('policy', 'P-0012', p2);
    await store.put('lead', 'L-P-0012', lead('P-0012'));
    await store.put('call', 'C-2', call('C-2', 'P-0012'));

    const { r } = await load(store, csv(line('P-0011', 'N'), line('P-0012', 'N', { renewal: '16500', status: 'not contacted' }), line('P-0013', 'Y'), line('P-0014')));
    expect(r.ok && r.updated).toBe(3);
    expect(r.ok && r.inserted).toBe(1);
    const a = (await store.get('policy', 'P-0011'))!;
    expect(a.dnc).toBe(true);
    expect(a.status).toBe('Do not call');
    expect(a.dncReason).toMatch(/asked not to be contacted/);
    expect(a.consent?.call?.state).toBe('n');
    const b = (await store.get('policy', 'P-0012'))!;
    expect(b.status).toBe('Link sent');
    expect(b.link?.id).toBe('ABC123');
    expect(b.events).toHaveLength(1);
    expect(b.leadId).toBe('L-P-0012');
    expect(b.counted.reached).toBe(true);
    expect(b.renewal).toBe(16500);
    expect(store.dump('lead')).toHaveLength(1);
    expect(store.dump('call')).toHaveLength(1);
    const c = (await store.get('policy', 'P-0013'))!;
    expect(c.dnc).toBe(true);
    expect(c.status).toBe('Do not call');
  });

  it('a list with no do-not-call column loads everyone as do not call, and a corrected list replaces those marks', async () => {
    const store = new MemoryStore();
    await load(store, [HEAD.replace(',do_not_call', ''), line('P-0011').replace(',N,', ',')].join('\n'));
    const first = (await store.get('policy', 'P-0011'))!;
    expect(first.dnc).toBe(true);
    expect(first.dncListCause).toBe('no_column');
    await load(store, csv(line('P-0011', 'N')));
    const p = (await store.get('policy', 'P-0011'))!;
    expect(p.dnc).toBe(false);
    expect(p.status).not.toBe('Do not call');
    expect(p.dncFromList).toBe(false);
    expect(p.dncReason).toBe('');
  });

  it('a later list never lifts a do-not-call that an earlier list stated explicitly', async () => {
    const store = new MemoryStore();
    await load(store, csv(line('P-0011', 'Y')));
    const first = (await store.get('policy', 'P-0011'))!;
    expect(first.dnc).toBe(true);
    expect(first.dncListCause).toBe('marked');
    await load(store, csv(line('P-0011', 'N')));
    const p = (await store.get('policy', 'P-0011'))!;
    expect(p.dnc).toBe(true);
    expect(p.status).toBe('Do not call');
    expect(p.dncReason).toMatch(/Marked do not call/);
  });

  it('cancels scheduled contact when a later list marks a customer do not call', async () => {
    const store = new MemoryStore();
    await load(store, csv(line('P-0011')));
    const { t } = await load(store, csv(line('P-0011', 'Y')));
    expect(t.effects).toEqual([{ type: 'cancel_scheduled', policyNo: 'P-0011', reason: 'Marked do not call in the renewal list' }]);
  });

  it('applies the comparison group', async () => {
    const rules = { ...defaultRules(), holdoutPct: 50 };
    const store = new MemoryStore({ rules });
    const nos = Array.from({ length: 20 }, (_, i) => 'P-' + String(1000 + i));
    await load(store, csv(...nos.map((n) => line(n))), rules);
    for (const p of store.dump('policy')) expect(p.holdout).toBe(inComparisonGroup(p.no, 50));
    expect(store.dump('policy').some((p) => p.holdout)).toBe(true);
  });

  it('adds new insurer names and owners to Rules', async () => {
    const store = new MemoryStore();
    await load(store, csv(line('P-0011', 'N', { insurer: 'New India Assurance', agent: 'Meena S' })));
    const rules = await store.rules();
    expect(Object.values(rules.insurers)).toContain('New India Assurance');
    expect(rules.team['Meena S']).toEqual({ role: 'Renewal owner' });
    expect((await store.get('policy', 'P-0011'))!.ins).toBe('I1');
  });

  it('loads the demo sample list', async () => {
    const store = new MemoryStore();
    const { r } = await load(store, readFileSync(new URL('./test/sample-list.csv', import.meta.url), 'utf8'));
    expect(r.ok && r.inserted).toBe(20);
    expect(store.dump('importBatch')[0].loaded).toBe(20);
  });
});
