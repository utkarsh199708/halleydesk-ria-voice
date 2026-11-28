import { describe, expect, it } from 'vitest';
import { addNote, dncAdd, dncUndo, markLost, pause, raiseComplaint, reassign, reopen, resume, updateComplaint } from './leads.js';
import { ADMIN, ARUN, DEEPA, VASANTH, code, exec, leadFor, world } from './fixtures.js';

function setup() {
  const w0 = world();
  const priya = w0.policy('00102'); // Vasanth Raj's customer
  const karthik = w0.policy('00105'); // Arun Kumar Pandian's customer
  const leads = [leadFor(priya, 'callback_requested'), leadFor(karthik, 'human_followup_needed')];
  const w = world({ leads, policies: w0.policies });
  return { w, priya, karthik, lp: leads[0], lk: leads[1] };
}

describe('lead actions', () => {
  it('adds a note with the Activity wording', async () => {
    const { w, lp } = setup();
    const tc = w.ctx(VASANTH);
    await exec(addNote, tc, { leadId: lp.id, text: '  Will pay on Monday  ' });
    const l = await w.store.get('lead', lp.id);
    expect(l?.notes?.[0]).toMatchObject({ by: 'Vasanth Raj', text: 'Will pay on Monday' });
    expect(tc.audits[0]).toMatchObject({ action: 'note', text: 'Added a note: “Will pay on Monday”', policyNo: lp.policyNo });
    expect(await code(exec(addNote, w.ctx(VASANTH), { leadId: lp.id, text: '   ' }))).toBe('bad_request');
  });

  it('a POSP cannot see or act on another advisor\'s customer', async () => {
    const { w, lk, karthik } = setup();
    const t = w.ctx(VASANTH);
    expect(await code(exec(addNote, t, { leadId: lk.id, text: 'x' }))).toBe('forbidden');
    expect(await code(exec(pause, t, { leadId: lk.id }))).toBe('forbidden');
    expect(await code(exec(markLost, t, { leadId: lk.id, reason: 'Price too high' }))).toBe('forbidden');
    expect(await code(exec(dncAdd, t, { policyNo: karthik.no }))).toBe('forbidden');
    expect(await code(exec(raiseComplaint, t, { policyNo: karthik.no, text: 'Rude' }))).toBe('forbidden');
    expect(t.audits).toHaveLength(0);
    expect((await w.store.get('lead', lk.id))?.notes).toEqual([]);
  });

  it('changes the owner (desk and administrator only)', async () => {
    const { w, lp, priya } = setup();
    expect(await code(exec(reassign, w.ctx(VASANTH), { leadId: lp.id, to: 'Arun Kumar Pandian' }))).toBe('forbidden');
    expect(await code(exec(reassign, w.ctx(DEEPA), { leadId: lp.id, to: 'Nobody Here' }))).toBe('bad_request');
    expect(await code(exec(reassign, w.ctx(DEEPA), { leadId: lp.id, to: 'Vasanth Raj' }))).toBe('conflict');
    const tc = w.ctx(DEEPA);
    await exec(reassign, tc, { leadId: lp.id, to: 'Arun Kumar Pandian' });
    expect((await w.store.get('lead', lp.id))?.agent).toBe('Arun Kumar Pandian');
    expect((await w.store.get('policy', priya.no))?.agent).toBe('Arun Kumar Pandian');
    expect(tc.audits[0].text).toBe('Changed the owner of Priya Devi from Vasanth Raj to Arun Kumar Pandian.');
    // Vasanth no longer sees her
    expect(await code(exec(addNote, w.ctx(VASANTH), { leadId: lp.id, text: 'x' }))).toBe('forbidden');
  });

  it('pauses and resumes Ria', async () => {
    const { w, lp, priya } = setup();
    const tc = w.ctx(VASANTH);
    await exec(pause, tc, { leadId: lp.id });
    expect((await w.store.get('policy', priya.no))?.paused).toMatchObject({ by: 'Vasanth Raj' });
    expect(tc.audits[0]).toMatchObject({ action: 'pause', text: 'Paused Ria for Priya Devi.' });
    expect(tc.effects).toContainEqual({ type: 'cancel_scheduled', policyNo: priya.no, reason: 'paused' });
    expect(await code(exec(pause, w.ctx(VASANTH), { leadId: lp.id }))).toBe('conflict');
    const t2 = w.ctx(DEEPA);
    await exec(resume, t2, { leadId: lp.id });
    expect((await w.store.get('policy', priya.no))?.paused).toBeNull();
    expect(t2.audits[0]).toMatchObject({ action: 'resume', text: 'Resumed Ria for Priya Devi.' });
  });

  it('marks lost with a reason, and reopens', async () => {
    const { w, lp, priya } = setup();
    expect(await code(exec(markLost, w.ctx(VASANTH), { leadId: lp.id, reason: 'Other' }))).toBe('bad_request');
    const tc = w.ctx(VASANTH);
    await exec(markLost, tc, { leadId: lp.id, reason: 'Price too high', detail: 'found it cheaper online' });
    const l = await w.store.get('lead', lp.id);
    expect(l?.lost).toMatchObject({ reason: 'Price too high: found it cheaper online', by: 'Vasanth Raj' });
    expect(l?.temp).toBe('closed');
    expect(l?.badge).toBe('Lost: Price too high');
    expect(l?.next).toBe('No more calls this cycle. Reminders start again before next year\'s expiry.');
    expect(l?.history).toHaveLength(1);
    const p = await w.store.get('policy', priya.no);
    expect(p?.status).toBe('Not interested');
    expect(p?.closed).toBe('Lost: Price too high');
    expect(tc.audits[0]).toMatchObject({ action: 'lost', text: 'Marked Priya Devi as lost: Price too high: found it cheaper online.' });
    expect(tc.effects).toContainEqual(expect.objectContaining({ type: 'cancel_scheduled', policyNo: priya.no }));
    expect(await code(exec(markLost, w.ctx(VASANTH), { leadId: lp.id, reason: 'Price too high' }))).toBe('conflict');
    // pause makes no sense on a lost lead
    expect(await code(exec(pause, w.ctx(VASANTH), { leadId: lp.id }))).toBe('conflict');

    const t2 = w.ctx(VASANTH);
    await exec(reopen, t2, { leadId: lp.id });
    const back = await w.store.get('lead', lp.id);
    expect(back?.lost).toBeNull();
    expect(back?.temp).toBe('warm');
    expect(back?.badge).toBe('Called today');
    expect((await w.store.get('policy', priya.no))?.status).toBe('Not contacted');
    expect(t2.audits[0].text).toBe('Reopened Priya Devi. It was marked lost by Vasanth Raj: Price too high: found it cheaper online.');
  });

  it('maps the lost reason to the policy status as the demo does', async () => {
    const { w, lk, karthik } = setup();
    await exec(markLost, w.ctx(ARUN), { leadId: lk.id, reason: 'Renewed with another broker or insurer' });
    expect((await w.store.get('policy', karthik.no))?.status).toBe('Renewed elsewhere');
  });

  it('records a do-not-call request from the team: every channel stops', async () => {
    const { w, lp, priya } = setup();
    const tc = w.ctx(VASANTH);
    await exec(dncAdd, tc, { policyNo: priya.no });
    const p = await w.store.get('policy', priya.no);
    expect(p?.dnc).toBe(true);
    expect(p?.status).toBe('Do not call');
    expect(p?.consent?.call?.state).toBe('n');
    expect(p?.consent?.whatsapp?.state).toBe('n');
    expect(p?.consent?.sms?.state).toBe('n');
    expect(p?.dncReason).toContain('No calls or messages from Ria or the team, on any channel; Vasanth Raj renews only if the customer gets in touch.');
    expect(tc.effects).toContainEqual({ type: 'cancel_scheduled', policyNo: priya.no, reason: 'do not call' });
    expect(tc.audits[0]).toMatchObject({ action: 'dnc', text: 'Added Priya Devi to the do-not-call list: the customer asked not to be contacted. No calls or messages on any channel from now on.' });
    const l = await w.store.get('lead', lp.id);
    expect(l?.outcome).toBe('do_not_call_requested');
    expect(l?.temp).toBe('closed');
    expect((await w.store.list('consentChange', { where: { policyNo: priya.no } }))).toHaveLength(1);
    expect(await code(exec(dncAdd, w.ctx(DEEPA), { policyNo: priya.no }))).toBe('conflict');
  });

  it('only the administrator can undo do not call, with a reason, and consent is as before', async () => {
    const { w, lp, priya } = setup();
    await exec(dncAdd, w.ctx(VASANTH), { policyNo: priya.no });
    expect(await code(exec(dncUndo, w.ctx(VASANTH), { policyNo: priya.no, reason: 'Asked us to call' }))).toBe('forbidden');
    expect(await code(exec(dncUndo, w.ctx(DEEPA), { policyNo: priya.no, reason: 'Asked us to call' }))).toBe('forbidden');
    expect(await code(exec(dncUndo, w.ctx(ADMIN), { policyNo: priya.no, reason: '' }))).toBe('bad_request');
    const tc = w.ctx(ADMIN);
    await exec(dncUndo, tc, { policyNo: priya.no, reason: 'Customer phoned the branch and asked for the renewal' });
    const p = await w.store.get('policy', priya.no);
    expect(p?.dnc).toBe(false);
    expect(p?.status).toBe('Not contacted');
    expect(p?.consent ?? null).toEqual(priya.consent ?? null);
    expect(tc.audits[0]).toMatchObject({ action: 'dnc', text: 'Took Priya Devi off the do-not-call list. Reason: Customer phoned the branch and asked for the renewal.' });
    const l = await w.store.get('lead', lp.id);
    expect(l?.temp).toBe('warm');
    expect(l?.next).toBe('Ria may call again at the next reminder. Vasanth Raj to confirm the customer agreed.');
    expect(await code(exec(dncUndo, w.ctx(ADMIN), { policyNo: priya.no, reason: 'again' }))).toBe('conflict');
  });

  it('raises a complaint: it goes to the administrator, with a note on the lead', async () => {
    const { w, lp, priya } = setup();
    const tc = w.ctx(VASANTH);
    const { complaint } = await exec(raiseComplaint, tc, { policyNo: priya.no, text: 'Was called twice in one hour' });
    expect(complaint).toMatchObject({ kind: 'complaint', state: 'open', assignedTo: 'Lalitha Sekar', by: 'Vasanth Raj', leadId: lp.id });
    expect(tc.audits[0]).toMatchObject({ action: 'complaint', text: 'Recorded a complaint from Priya Devi and sent it to Lalitha Sekar: “Was called twice in one hour”' });
    expect(tc.effects).toContainEqual(expect.objectContaining({ type: 'notify', to: 'Lalitha Sekar', kind: 'complaint' }));
    expect((await w.store.get('lead', lp.id))?.notes?.[0].text).toBe('Complaint: Was called twice in one hour');
    expect(await code(exec(raiseComplaint, w.ctx(VASANTH), { policyNo: priya.no, text: '' }))).toBe('bad_request');
  });

  it('logs an incident and moves it to resolved with a note', async () => {
    const { w, priya } = setup();
    const t1 = w.ctx(DEEPA);
    const { complaint } = await exec(raiseComplaint, t1, { policyNo: priya.no, kind: 'wrong_figure', text: 'Ria read last year\'s premium.' });
    expect(t1.audits[0]).toMatchObject({ action: 'incident', text: 'Wrong figure spoken: Ria read last year\'s premium. Logged by Deepa Rani.' });
    expect(await code(exec(updateComplaint, w.ctx(VASANTH), { id: complaint.id, state: 'resolved', note: 'x' }))).toBe('forbidden');
    expect(await code(exec(updateComplaint, w.ctx(DEEPA), { id: complaint.id, state: 'resolved' }))).toBe('bad_request');
    const t2 = w.ctx(DEEPA);
    await exec(updateComplaint, t2, { id: complaint.id, state: 'in_progress' });
    const t3 = w.ctx(ADMIN);
    await exec(updateComplaint, t3, { id: complaint.id, state: 'resolved', note: 'List corrected and customer called back' });
    const k = await w.store.get('complaint', complaint.id);
    expect(k?.state).toBe('resolved');
    expect(k?.updates.map(u => u.state)).toEqual(['in_progress', 'resolved']);
    expect(t2.audits[0].text).toBe('Marked the wrong figure spoken entry for Priya Devi as in progress.');
    expect(t3.audits[0].text).toBe('Marked the wrong figure spoken entry for Priya Devi as resolved: List corrected and customer called back.');
  });
});
