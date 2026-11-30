/* A full phone number typed or said into free text is stored only masked, however the command is called: notes,
   complaints and their updates, lost details, do-not-call notes and reasons, customer replies, import file names,
   call transcripts and the reason for a pause of all calling. (The HTTP layer masks the same fields first; this is
   the layer that holds when a command is called any other way.) */
import { describe, expect, it } from 'vitest';
import { RIA, SYSTEM } from '../kernel.js';
import { ADMIN, DEEPA, NOW, exec, leadFor, world } from '../people/fixtures.js';
import { addNote, dncAdd, dncUndo, markLost, raiseComplaint, updateComplaint } from '../people/leads.js';
import { recordReply } from '../people/tasks.js';
import { applyReport } from '../calls/outcomes.js';
import { report as testReport } from '../calls/testkit.js';
import { importLoad } from './import-load.js';
import { rulesUpdate } from './rules.js';
import { maskNumbersIn, maskTextFields } from './phone.js';

const FULL = /[6-9]\d{4}[\s-]?\d{5}/;
const said = 'Call me on 98765 43210 or +91-9123456789 after 5';

function noFullNumber(where: string, value: unknown): void {
  expect(JSON.stringify(value), where).not.toMatch(FULL);
}

describe('free text is stored masked in the core', () => {
  it('maskTextFields masks only the fields named', () => {
    expect(maskTextFields({ text: said, policyNo: '9876543210' }, ['text'])).toEqual({ text: maskNumbersIn(said), policyNo: '9876543210' });
  });

  it('notes, complaints, lost details, do-not-call notes and reasons', async () => {
    const base = world();
    const p = base.policy('00102');
    const lead = leadFor(p, 'callback_requested');
    const w = world({ leads: [lead] });
    const t = w.ctx(DEEPA);
    await exec(addNote, t, { leadId: lead.id, text: said });
    const { complaint } = await exec(raiseComplaint, t, { policyNo: p.no, leadId: lead.id, text: said }) as { complaint: { id: string } };
    await exec(updateComplaint, t, { id: complaint.id, state: 'in_progress', note: said });
    await exec(markLost, t, { leadId: lead.id, reason: 'Other', detail: said });
    await exec(dncAdd, t, { policyNo: p.no, note: said });
    await exec(dncUndo, w.ctx(ADMIN), { policyNo: p.no, reason: said });

    noFullNumber('lead', await w.store.get('lead', lead.id));
    noFullNumber('complaint', await w.store.get('complaint', complaint.id));
    noFullNumber('policy', await w.store.get('policy', p.no));
    noFullNumber('consent', await w.store.list('consentChange'));
    noFullNumber('activity', t.audits);
    noFullNumber('effects', t.effects);
    expect(JSON.stringify(await w.store.get('lead', lead.id))).toContain('98XXX XX210');
  });

  it('a customer reply', async () => {
    const w = world();
    const p = w.policy('00102');
    const t = w.ctx(SYSTEM);
    const { reply } = await exec(recordReply, t, { policyNo: p.no, kind: 'whatsapp', text: said }) as { reply: { id: string; text: string } };
    expect(reply.text).toBe('Call me on 98XXX XX210 or 91XXX XX789 after 5');
    noFullNumber('reply', await w.store.get('inboundReply', reply.id));
    noFullNumber('activity', t.audits);
    noFullNumber('effects', t.effects);
  });

  it('the file name of an imported list', async () => {
    const w = world({ policies: [] });
    const t = w.ctx(ADMIN);
    const csv = 'policy_no,customer_name,phone,registration,insurer,expiry_date,last_premium,renewal_premium,do_not_call,owner\n' +
      'HD-1,Asha Rao,9876500001,TN 10 AB 1234,A,2026-12-05,9000,9500,N,Deepa Rani\n';
    const r = await exec(importLoad, t, { csvText: csv, fileName: 'list from 9876543210.csv' }) as Record<string, unknown>;
    noFullNumber('result', { ...r, secrets: undefined });
    noFullNumber('activity', t.audits);
    noFullNumber('batches', await w.store.list('importBatch' as never));
  });

  it('a call transcript', async () => {
    const w = world();
    const p = w.policy('00102');
    const t = w.ctx(RIA, new Date(NOW.getTime() + 60_000));
    const r = testReport(p.no, '2026-11-22T11:00:00+05:30', {
      transcript: [{ t: 'line', who: 'agent', text: 'Vanakkam' }, { t: 'line', who: 'cust', text: said, heard: 'my number is 9876543210' }],
    });
    await applyReport(t.ctx, r);
    const call = await w.store.get('call', r.callId);
    expect(call?.log[1]).toMatchObject({ text: 'Call me on 98XXX XX210 or 91XXX XX789 after 5', heard: 'my number is 98XXX XX210' });
    noFullNumber('call', call);
  });

  it('the reason for a pause of all calling', async () => {
    const w = world();
    const t = w.ctx(ADMIN);
    const { rules } = await exec(rulesUpdate, t, { callingPaused: true, callingPausedReason: 'carrier asked, call 9876543210' }) as { rules: { callingPausedReason: string } };
    expect(rules.callingPausedReason).toBe('carrier asked, call 98XXX XX210');
    noFullNumber('activity', t.audits);
  });
});
