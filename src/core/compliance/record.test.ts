import { describe, expect, it } from 'vitest';
import { eraseRecord, exportRecord, forgetCustomer, forgetRecord } from './record.js';
import { appendTurn, readProgress } from '../calls/turns.js';
import { incidentsView } from './incidents.js';
import { complianceSummary } from './summary.js';
import { defaultStatus } from './status.js';
import { addNote, dncAdd, raiseComplaint, updateComplaint } from '../people/leads.js';
import { ADMIN, ARUN, DEEPA, VASANTH, callFor, code, exec, leadFor, world } from '../people/fixtures.js';
import { hasPack } from '../langs/index.js';
import { defaultRules } from '../types.js';

async function setup() {
  const w0 = world();
  const p = w0.policy('00102');
  const lead = leadFor(p, 'callback_requested');
  const w = world({ leads: [lead], calls: [callFor(p, { recordingRef: 'rec-1' })], policies: w0.policies });
  await exec(addNote, w.ctx(VASANTH), { leadId: lead.id, text: 'Prefers evenings' });
  const tc = w.ctx(VASANTH);
  await exec(raiseComplaint, tc, { policyNo: p.no, text: 'Too many calls' });
  await tc.flush();
  return { w, p, lead };
}

describe('customer record', () => {
  it('erasing a customer also removes the transcript of a call still in progress', async () => {
    const { w, p } = await setup();
    await appendTurn(w.store, { callId: 'live-1', policyNo: p.no, startedAt: '2026-11-20T10:00:00.000+05:30' },
      { t: 'line', who: 'cust', text: 'my address is 4 Beach Road' }, '2026-11-20T10:00:05.000+05:30');
    expect((await forgetCustomer(w.store, p.no)).remove).toContainEqual(expect.objectContaining({ kind: 'callProgress', id: 'live-1' }));
    await exec(eraseRecord, w.ctx(ADMIN), { policyNo: p.no, confirm: true });
    expect(await readProgress(w.store, 'live-1')).toBeUndefined();
  });

  it('holds everything about one customer, with masked phone, and logs the export', async () => {
    const { w, p } = await setup();
    const tc = w.ctx(VASANTH);
    const { record, csv } = await exec(exportRecord, tc, { policyNo: p.no });
    expect(record.facts).toContainEqual(['Phone', p.phone + ' (number hidden)']);
    expect(record.calls).toHaveLength(1);
    expect(record.calls[0].recording).toBe('Not connected');
    expect(record.notes.map(n => n.text)).toEqual(['Prefers evenings', 'Complaint: Too many calls']);
    expect(record.complaints).toHaveLength(1);
    expect(record.activity.map(a => a.action)).toContain('complaint');
    expect(csv).toContain('"Transcript"');
    expect(csv).toContain('"Call audio"');
    expect(csv).not.toMatch(/\b\d{10}\b/);
    expect(tc.audits[0]).toMatchObject({ action: 'export', text: 'Exported everything held about Priya Devi.' });
  });

  it('a POSP cannot export another advisor\'s customer', async () => {
    const { w, p } = await setup();
    const tc = w.ctx(ARUN);
    expect(await code(exec(exportRecord, tc, { policyNo: p.no }))).toBe('forbidden');
    expect(tc.audits).toHaveLength(0);
  });

  it('plans what is removed and what is kept when a customer asks to be forgotten', async () => {
    const { w, p, lead } = await setup();
    await exec(dncAdd, w.ctx(DEEPA), { policyNo: p.no });
    const plan = await forgetCustomer(w.store, p.no);
    expect(plan.redact).toContainEqual(expect.objectContaining({ kind: 'lead', id: lead.id }));
    expect(plan.outside).toContainEqual(expect.objectContaining({ kind: 'recording', id: 'rec-1' }));
    expect(plan.outside).toContainEqual(expect.objectContaining({ kind: 'phone', id: p.no }));
    expect(plan.outside).toContainEqual(expect.objectContaining({ kind: 'audio_cache', id: p.no }));
    expect(plan.activity).toMatch(/kept as they were written, including the customer's name/);
    expect(plan.redact.find(r => r.kind === 'policy')?.fields).toEqual(expect.arrayContaining(['name', 'phone', 'reg', 'vehicle']));
    expect(plan.redact.find(r => r.kind === 'call')?.fields).toContain('log');
    expect(plan.keep.map(k => k.kind)).toEqual(expect.arrayContaining(['complaint', 'consentChange', 'audit']));
    expect(plan.suppress.policyNo).toBe(p.no);
    // nothing changed yet: records.erase carries the plan out
    expect(await w.store.get('lead', lead.id)).toBeDefined();
    expect(await code(exec(forgetRecord, w.ctx(DEEPA), { policyNo: p.no }))).toBe('forbidden');
    const tc = w.ctx(ADMIN);
    await exec(forgetRecord, tc, { policyNo: p.no });
    expect(tc.audits[0].text).not.toContain('Priya');
  });
});

describe('complaints and incidents', () => {
  it('lists them with their states, open first, for the people who see the customer', async () => {
    const { w, p } = await setup();
    const t = w.ctx(DEEPA);
    const { complaint } = await exec(raiseComplaint, t, { policyNo: w.policy('00105').no, kind: 'wrong_person', text: 'Reached a neighbour.' });
    const first = (await w.store.list('complaint')).find(k => k.policyNo === p.no)!;
    await exec(updateComplaint, w.ctx(ADMIN), { id: first.id, state: 'resolved', note: 'Calls spaced out' });
    const pol = await w.store.list('policy');
    const v = incidentsView(await w.store.list('complaint'), pol, DEEPA, defaultStatus());
    expect(v.rows.map(r => [r.id, r.kind, r.stateWord])).toEqual([[complaint.id, 'Wrong person reached', 'open'], [first.id, 'Complaint', 'resolved']]);
    expect(v.counts).toEqual({ all: 2, open: 1, in_progress: 0, resolved: 1 });
    expect(v.rows[1].lastNote).toBe('Calls spaced out');
    expect(v.routing).toBe('Routing to your grievance officer: not connected. Each entry goes to your administrator as a task.');
    expect(incidentsView(await w.store.list('complaint'), pol, VASANTH, defaultStatus()).rows.map(r => r.id)).toEqual([first.id]);
  });

  it('feeds the summary figures', async () => {
    const { w } = await setup();
    const s = await complianceSummary(w.store, w.rules, DEEPA);
    expect(s).toEqual({
      script: { approved: 0, languages: defaultRules().languages.enabled.filter(hasPack).length, words: 'Draft until your compliance lead approves' },
      checks: { exceptions: 0, calls: 1 },
      consent: { dnc: 1, gap: 11 },
      incidents: { all: 1, open: 1 },
    });
  });
});
