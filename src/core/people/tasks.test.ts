import { describe, expect, it } from 'vitest';
import { istIso, slotAt } from '../time.js';
import type { Handover, InboundReply } from '../types.people.js';
import { bookCallback, buildTasks, loadTaskInput, markDone, recordReply, reopenTask, taskView, wantedTime } from './tasks.js';
import { raiseComplaint } from './leads.js';
import { isStopReply } from './stop-words.js';
import { ADMIN, ARUN, DEEPA, NOW, SYSTEM_ACTOR, VASANTH, code, exec, leadFor, world } from './fixtures.js';

const H = 3600_000;
const ago = (hours: number): string => istIso(NOW.getTime() - hours * H);

async function scenario() {
  const w0 = world();
  const P = (n: string) => w0.policy(n);
  P('00105').callbackAt = slotAt(NOW, 1, 11 * 60);
  const leads = [
    leadFor(P('00105'), 'human_followup_needed'),
    leadFor(P('00102'), 'transferred_to_human', { handoverTo: 'Vasanth Raj' }),
    leadFor(P('00103'), 'renewal_agreed', { at: ago(48) }),
    leadFor(P('00106'), 'wrong_person', { at: ago(20) }),
    leadFor(P('00116'), 'not_interested'),
    leadFor(P('00120'), 'renewal_agreed', { paid: true }),
  ];
  const w = world({ leads, policies: w0.policies });
  const h: Handover = {
    id: 'H1', leadId: leads[1].id, policyNo: P('00102').no, callId: 'C1', name: 'Priya Devi', target: 'Vasanth Raj', owner: 'Vasanth Raj', backup: 'Kowsalya Ravi',
    raisedAt: ago(1), wait: 60, expiresAt: istIso(NOW.getTime() - H + 60_000), status: 'missed', by: null, doneAt: istIso(NOW.getTime() - H + 60_000),
  };
  await w.store.put('handover', h.id, h);
  const replies: InboundReply[] = [
    { id: 'IN1', kind: 'whatsapp', policyNo: P('00107').no, name: 'Revathi Chellappa', at: '2026-11-21T19:48:00+05:30', text: 'Call me after 6 pm', wantMins: 18 * 60, stop: false, done: null },
    { id: 'IN2', kind: 'missed', policyNo: P('00111').no, name: 'Prakash Subramani', at: '2026-11-22T09:40:00+05:30', text: 'Rang back on the calling number. Nobody answered.', wantMins: null, stop: false, done: null },
  ];
  for (const m of replies) await w.store.put('inboundReply', m.id, m);
  await exec(raiseComplaint, w.ctx(DEEPA), { policyNo: P('00101').no, text: 'Called during a funeral' });
  return { w, P, leads };
}

describe('team tasks', () => {
  it('derives and words every task as the demo does, overdue first', async () => {
    const { w } = await scenario();
    const tasks = buildTasks(await loadTaskInput(w.store, w.rules, NOW));
    const by = Object.fromEntries(tasks.map(t => [t.id, t]));
    expect(tasks[0].id).toBe('talk:L-102');
    expect(by['talk:L-102']).toMatchObject({ what: 'Call Priya back now', owner: 'Kowsalya Ravi', urgent: true, overdue: true, dueWords: 'Now',
      why: 'Asked for a person today at 10:00 AM IST. Vasanth Raj did not accept the handover within 60 seconds. Vasanth Raj stays the owner.' });
    expect(by['call:L-105']).toMatchObject({ what: 'Call Karthik about the price', dueWords: 'Tomorrow, 11:00 AM', overdue: false,
      why: 'Asked for a discount. Ria offered none and booked a call from Arun Kumar Pandian, the customer’s own advisor.' });
    expect(by['pay:L-103']).toMatchObject({ what: 'Help Ilayaraja complete the payment', dueWords: 'Today',
      why: 'Agreed to renew and the payment link is still unpaid. The policy expires in 4 days.' });
    expect(by['num:L-106']).toMatchObject({ what: 'Correct the phone number for Anitha Dharshini', dueWords: 'Today' });
    expect(by['rev:L-116']).toMatchObject({ what: 'Decide whether to call Vignesh yourself', dueWords: 'This week', due: null });
    expect(by['own:HD-MOT-2026-00117']).toMatchObject({ what: 'Be ready if Gopinath gets in touch', dueWords: 'By 10 Dec' });
    expect(by['in:IN1']).toMatchObject({ what: 'Call Revathi back after 6 PM', dueWords: 'Yesterday, after 6:00 PM', overdue: true,
      why: 'WhatsApp reply yesterday at 7:48 PM IST: “Call me after 6 pm”' });
    expect(by['in:IN2']).toMatchObject({ what: 'Call Prakash back', dueWords: 'Today',
      why: 'Called back on the calling number today at 9:40 AM IST after Ria’s missed call. Nobody answered.' });
    expect(by['cmp:CP1']).toMatchObject({ what: 'Complaint from Suresh', owner: 'Lalitha Sekar', customerOwner: 'Deepa Rani', dueWords: 'Today' });
    expect(by['pay:L-120']).toBeUndefined(); // paid
  });

  it('groups into Overdue, Due today, Later and Done', async () => {
    const { w } = await scenario();
    await exec(markDone, w.ctx(DEEPA), { taskId: 'num:L-106' });
    const input = await loadTaskInput(w.store, w.rules, NOW);
    const v = taskView(buildTasks(input), input.policies, DEEPA, NOW);
    expect(v.groups.map(g => [g.title, g.tasks.map(t => t.id)])).toEqual([
      ['Overdue', ['talk:L-102', 'in:IN1']],
      ['Due today', ['pay:L-103', 'in:IN2', 'cmp:CP1']],
      ['Later', ['call:L-105', 'rev:L-116', 'own:HD-MOT-2026-00117']],
      ['Done', ['num:L-106']],
    ]);
    expect(v.groups[0].note).toBe('Past their time, or a handover nobody took');
    expect(v.open).toBe(8);
    const kow = taskView(buildTasks(input), input.policies, DEEPA, NOW, 'Kowsalya Ravi');
    expect(kow.groups.flatMap(g => g.tasks.map(t => t.id))).toEqual(['talk:L-102', 'in:IN1', 'num:L-106']);
  });

  it('a POSP sees the tasks on their own customers only, whatever owner filter is asked for', async () => {
    const { w } = await scenario();
    const input = await loadTaskInput(w.store, w.rules, NOW);
    const ids = (a: typeof VASANTH) => taskView(buildTasks(input), input.policies, a, NOW, 'Deepa Rani').groups.flatMap(g => g.tasks.map(t => t.id)).sort();
    expect(ids(VASANTH)).toEqual(['in:IN2', 'own:HD-MOT-2026-00117', 'rev:L-116', 'talk:L-102']);
    expect(ids(ARUN)).toEqual(['call:L-105']);
    expect(await code(exec(markDone, w.ctx(ARUN), { taskId: 'talk:L-102' }))).toBe('forbidden');
  });

  it('marks done and reopens with the Activity wording; a done mark does not carry over to a new event', async () => {
    const { w, leads } = await scenario();
    const tc = w.ctx(VASANTH);
    await exec(markDone, tc, { taskId: 'rev:L-116' });
    expect(tc.audits[0]).toMatchObject({ action: 'task', text: 'Marked done: Decide whether to call Vignesh yourself.' });
    expect(await code(exec(markDone, w.ctx(VASANTH), { taskId: 'rev:L-116' }))).toBe('conflict');
    const t2 = w.ctx(VASANTH);
    await exec(reopenTask, t2, { taskId: 'rev:L-116' });
    expect(t2.audits[0].text).toBe('Reopened: Decide whether to call Vignesh yourself.');
    await exec(markDone, w.ctx(VASANTH), { taskId: 'rev:L-116' });
    // a later call on the same lead is a new event: the task is open again
    const l = (await w.store.get('lead', leads[4].id))!;
    l.at = istIso(NOW.getTime() - 60_000);
    await w.store.put('lead', l.id, l);
    const t = buildTasks(await loadTaskInput(w.store, w.rules, NOW)).find(x => x.id === 'rev:L-116');
    expect(t?.done).toBeNull();
  });

  it('books Ria’s call back inside calling hours for a reply', async () => {
    const { w, P } = await scenario();
    expect(await code(exec(bookCallback, w.ctx(DEEPA), { inboundId: 'IN1', at: '2026-11-22T20:30:00+05:30' }))).toBe('bad_request');
    const tc = w.ctx(DEEPA);
    const { slot } = await exec(bookCallback, tc, { inboundId: 'IN1' });
    expect(slot.at).toBe('2026-11-22T18:30:00+05:30');
    expect(tc.effects).toContainEqual({ type: 'schedule_call', policyNo: P('00107').no, at: '2026-11-22T18:30:00+05:30', reason: 'callback' });
    expect(tc.audits[0]).toMatchObject({ action: 'callback', text: 'Booked Ria’s call back to Revathi Chellappa for today, 6:30 PM, after the customer replied on WhatsApp.' });
    const p = await w.store.get('policy', P('00107').no);
    expect(p?.callbackAt?.at).toBe(slot.at);
    expect(p?.status).toBe('Callback requested');
    const t = buildTasks(await loadTaskInput(w.store, w.rules, NOW)).find(x => x.id === 'in:IN1');
    expect(t?.done?.by).toBe('Deepa Rani');
    expect(await code(exec(bookCallback, w.ctx(DEEPA), { inboundId: 'IN1' }))).toBe('conflict');
  });

  it('will not book a call back for a customer on the do-not-call list or paused', async () => {
    const { w, P } = await scenario();
    await w.store.put('inboundReply', 'IN9', { id: 'IN9', kind: 'sms', policyNo: P('00117').no, name: 'Gopinath Kumar', at: ago(2), text: 'call me', wantMins: null, stop: false, done: null });
    const tc = w.ctx(DEEPA);
    expect(await code(exec(bookCallback, tc, { inboundId: 'IN9' }))).toBe('blocked');
    expect(tc.effects).toHaveLength(0);
  });
});

describe('customer replies', () => {
  it('records a reply and tells the owner', async () => {
    const w = world();
    const p = w.policy('00110');
    const tc = w.ctx(SYSTEM_ACTOR);
    const { reply } = await exec(recordReply, tc, { policyNo: p.no, kind: 'whatsapp', text: 'Call me after 6 pm' });
    expect(reply).toMatchObject({ wantMins: 18 * 60, stop: false, done: null });
    expect(tc.audits[0]).toMatchObject({ action: 'inbound', text: 'WhatsApp reply from Dinesh Narayanan: “Call me after 6 pm”' });
    expect(tc.effects).toContainEqual(expect.objectContaining({ type: 'notify', to: 'Vasanth Raj', kind: 'task' }));
    expect(await code(exec(recordReply, w.ctx(DEEPA), { policyNo: p.no, kind: 'sms', text: 'hi' }))).toBe('forbidden');
  });

  it('a STOP reply puts the customer on the do-not-call list, on every channel', async () => {
    const w = world();
    const p = w.policy('00110');
    const tc = w.ctx(SYSTEM_ACTOR);
    await exec(recordReply, tc, { policyNo: p.no, kind: 'sms', text: 'STOP' });
    const saved = await w.store.get('policy', p.no);
    expect(saved?.dnc).toBe(true);
    expect(saved?.consent?.sms?.state).toBe('n');
    expect(saved?.consent?.call?.source).toBe('Customer replied STOP by SMS');
    expect(tc.audits.map(a => a.action)).toEqual(['inbound', 'dnc']);
    expect(tc.audits[1].text).toBe('Dinesh Narayanan replied “STOP” by SMS and was added to the do-not-call list. No calls or messages on any channel from now on.');
    expect(tc.effects).toContainEqual({ type: 'cancel_scheduled', policyNo: p.no, reason: 'do not call' });
    expect(tc.effects.some(e => e.type === 'notify')).toBe(false);
    // no call-back task comes from a stop reply
    const tasks = buildTasks(await loadTaskInput(w.store, w.rules, NOW));
    expect(tasks.some(t => t.kind === 'inbound')).toBe(false);
  });

  it('knows STOP in its common spellings, and does not stop on a reply that only mentions the word', () => {
    for (const s of ['STOP', 'stop', 'Stop.', 'S T O P', 'STOP!!!', ' stop ', 'Stopp', 'Unsubscribe', 'please stop', 'pls stop', 'Stop calling me', 'STOP 2291',
      'Don\'t call me', 'do not call', 'opt out', 'band karo', 'बंद करो', 'நிறுத்துங்கள்']) expect(isStopReply(s), s).toBe(true);
    for (const s of ['Call me after 6 pm', 'Don\'t stop the renewal, call me after 6', 'I will stop by the branch tomorrow to pay', 'Please stop by and collect the cheque this week', '', 'ok']) {
      expect(isStopReply(s), s).toBe(false);
    }
  });

  it('reads a time the customer asked for', () => {
    expect(wantedTime('Call me after 6 pm')).toBe(18 * 60);
    expect(wantedTime('after 6')).toBe(18 * 60);
    expect(wantedTime('call at 11:30 am')).toBe(11 * 60 + 30);
    expect(wantedTime('7.30pm please')).toBe(19 * 60 + 30);
    expect(wantedTime('my reg ends 2291')).toBeNull();
    expect(wantedTime('busy now')).toBeNull();
  });
});

void ADMIN;
