/* Team tasks: what the broker's own people need to do after Ria's calls and customers'
   replies. Every task is worked out from a lead, a policy, a handover, a reply or a
   complaint, so nothing is typed twice; it closes when someone marks it done. Overdue tasks
   come first. A POSP sees the tasks on their own customers and the ones given to them. */
import { z } from 'zod';
import { CommandError, defineCommand, type Actor, type Ctx, type Store } from '../kernel.js';
import { fmtHourShort, fmtShort, fmtTime, lowerFirst, slotWords } from '../format.js';
import { addDays, buildSlots, dayWords, diffDays, istDate, istIso, istMins, parseHM, slotAt, slotFromTime } from '../time.js';
import type { CallbackSlot, Lead, Policy, Rules } from '../types.js';
import type { ByAt, Complaint, Handover, InboundReply, StaffMember, TaskState } from '../types.people.js';
import { clip, dncRule, firstName, mustPolicy, snapshot, waitWords, handoverWait } from './common.js';
import { complaintKindWord } from './leads.js';
import { can, seesPolicy } from './permissions.js';
import { backupFor } from './routing.js';
import { putOnDnc } from './dnc.js';
import { maskTextFields } from '../data/phone.js';
import { isStopReply } from './stop-words.js';
import { isDoNotCall, noCallReason } from '../calls/eligibility.js';

export type TaskKind = 'lead' | 'policy' | 'inbound' | 'complaint';
export interface Task {
  /** stable: 'call:L3', 'talk:L3', 'pay:L3', 'num:L3', 'dnc:L3', 'rev:L3', 'veh:L3', 'own:<policy>', 'in:<reply>', 'cmp:<complaint>' */
  id: string;
  /** the event the task comes from; a done mark applies only while the task comes from the same event */
  stamp: string;
  kind: TaskKind;
  what: string;
  why: string;
  name: string;
  reg: string;
  policyNo: string;
  /** who does it */
  owner: string;
  /** whose customer it is, when that is not the task's owner (complaints go to the administrator) */
  customerOwner?: string;
  premium: number;
  leadId: string | null;
  inId?: string;
  complaintId?: string;
  /** India date it is due, or null for "this week" */
  due: string | null;
  /** minutes after midnight on the due date, when a time was asked for */
  dueMins: number | null;
  /** a moment from which it is overdue (a handover nobody took) */
  dueAt: string | null;
  dueWords: string;
  urgent: boolean;
  overdue: boolean;
  done: ByAt | null;
}

export interface TaskInput {
  now: Date;
  rules: Pick<Rules, 'agentName' | 'transferBackup' | 'transferDesk' | 'handoverWaitSecs'>;
  leads: Lead[];
  policies: Policy[];
  handovers: Handover[];
  inbound: InboundReply[];
  complaints: Complaint[];
  states: TaskState[];
}

/** 'Today', 'Tomorrow', 'Yesterday', '20 Nov' (past), 'By 25 Nov' (later), 'This week' (no date); with a time when given */
export function taskDueWords(today: string, d: string | null, time = ''): string {
  if (!d) return 'This week';
  const n = diffDays(today, d);
  const day = n < 0 ? (n === -1 ? 'Yesterday' : fmtShort(d)) : n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : 'By ' + fmtShort(d);
  return day + (time ? ', ' + time : '');
}
/** inside a sentence: 'today at 4:05 PM IST', 'yesterday at 7:48 PM IST', 'on 20 Nov at 11:00 AM IST' */
export function whenLower(at: string, now: Date): string {
  const w = dayWords(at, now);
  return (w === 'Today' || w === 'Yesterday' ? w.toLowerCase() : 'on ' + w) + ' at ' + fmtTime(...hm(at)) + ' IST';
}
function hm(at: string): [number, number] { const m = istMins(at); return [Math.floor(m / 60), m % 60]; }
const expiresWords = (n: number): string => n <= 0 ? 'today' : n === 1 ? 'tomorrow' : 'in ' + n + ' days';

export function buildTasks(input: TaskInput): Task[] {
  const { now, rules } = input;
  const today = istDate(now);
  const ria = rules.agentName;
  const pol = new Map(input.policies.map(p => [p.no, p]));
  const states = new Map(input.states.map(s => [s.id, s]));
  const out: Task[] = [];
  const add = (t: Omit<Task, 'done' | 'overdue' | 'urgent' | 'dueAt' | 'dueMins'> & Partial<Pick<Task, 'urgent' | 'dueAt' | 'dueMins' | 'done'>>): void => {
    const st = states.get(t.id);
    const done = t.done ?? (st && st.stamp === t.stamp ? st.done : null);
    out.push({ urgent: false, dueAt: null, dueMins: null, ...t, done, overdue: false });
  };
  const handoversOf = (leadId: string): Handover | undefined =>
    input.handovers.filter(h => h.leadId === leadId).sort((a, b) => b.raisedAt.localeCompare(a.raisedAt))[0];

  for (const l of input.leads) {
    if (l.paid || l.lost) continue;
    const p = pol.get(l.policyNo);
    /* nobody contacts a customer on the do-not-call list: only the tasks that are not contact stay */
    if (p && isDoNotCall(p) && l.outcome !== 'do_not_call_requested' && l.outcome !== 'wrong_person') continue;
    const first = firstName(l.name);
    // a later list may give the policy to another owner: the task goes to whoever owns the customer now
    const owner = p?.agent || l.agent;
    const base = { kind: 'lead' as const, name: l.name, reg: l.reg, policyNo: l.policyNo, owner, premium: l.premium, leadId: l.id, stamp: l.at };
    const daysLeft = p ? diffDays(today, p.expiry) : null;
    const leadDay = l.at ? istDate(l.at) : today;
    switch (l.outcome) {
      case 'human_followup_needed': {
        const sl = p?.callbackAt ?? null;
        const due = sl ? sl.date : leadDay;
        add({ ...base, id: 'call:' + l.id, what: 'Call ' + first + ' about the price',
          why: 'Asked for a discount. ' + ria + ' offered none and booked a call from ' + l.agent + ', the customer’s own advisor.',
          due, dueMins: sl ? sl.h * 60 + sl.m : null, dueWords: taskDueWords(today, due, sl ? fmtTime(sl.h, sl.m) : '') });
        break;
      }
      case 'transferred_to_human': {
        const h = handoversOf(l.id);
        if (h && h.status === 'missed' && !l.handler) {
          add({ ...base, id: 'talk:' + l.id, stamp: h.id, owner: h.backup, urgent: true, dueAt: h.doneAt, what: 'Call ' + first + ' back now',
            why: 'Asked for a person ' + whenLower(h.raisedAt, now) + '. ' + h.target + ' did not accept the handover within ' + waitWords(h.wait) + '. ' + l.agent + ' stays the owner.',
            due: today, dueWords: 'Now' });
        } else {
          const who = l.handler || (h ? h.target : l.agent);
          add({ ...base, id: 'talk:' + l.id, stamp: h ? h.id : l.at, owner: who, what: 'Finish the conversation with ' + first,
            why: 'Asked to speak to a person. The call was transferred with what was said so far'
              + (l.handler ? ', and ' + l.handler + ' took it ' + whenLower(l.handledAt || l.at, now) : h && h.status === 'waiting' ? '. Waiting for ' + h.target + ' to accept' : '') + '.',
            due: leadDay, dueWords: taskDueWords(today, leadDay) });
        }
        break;
      }
      case 'renewal_agreed': case 'alternative_quote_chosen': {
        const sinceCall = diffDays(leadDay, today);
        if ((daysLeft != null && daysLeft <= 3) || sinceCall >= 2) {
          add({ ...base, id: 'pay:' + l.id, what: 'Help ' + first + ' complete the payment',
            why: 'Agreed to renew and the payment link is still unpaid.' + (daysLeft != null ? ' The policy expires ' + expiresWords(daysLeft) + '.' : ''),
            due: today, dueWords: 'Today' });
        }
        break;
      }
      case 'wrong_person': {
        const due = addDays(leadDay, 1);
        add({ ...base, id: 'num:' + l.id, what: 'Correct the phone number for ' + l.name,
          why: 'The number on file reached someone else. No policy detail was shared.', due, dueWords: taskDueWords(today, due) });
        break;
      }
      case 'do_not_call_requested': {
        if (p && !p.dnc) break; // taken off the list again
        const due = addDays(leadDay, 1);
        add({ ...base, id: 'dnc:' + l.id, what: 'Confirm the do-not-call request from ' + first,
          why: 'Asked not to be called again. ' + dncRule(l.agent, ria), due, dueWords: taskDueWords(today, due) });
        break;
      }
      case 'not_interested':
        add({ ...base, id: 'rev:' + l.id, what: 'Decide whether to call ' + first + ' yourself',
          why: 'Declined the renewal on the call. ' + ria + ' will not call again this cycle.', due: null, dueWords: 'This week' });
        break;
      case 'vehicle_sold':
        if (/new vehicle/i.test(l.next || '') && !/declined/i.test(l.summary || '')) {
          const due = addDays(leadDay, 1);
          add({ ...base, id: 'veh:' + l.id, what: 'Call ' + first + ' about the new vehicle',
            why: 'Sold the insured vehicle and asked for a call about insurance for a new one.', due, dueWords: taskDueWords(today, due) });
        }
        break;
      default: break;
    }
  }

  // customers on the do-not-call list are renewed by their own advisor
  for (const p of input.policies) {
    if (!p.dnc || p.leadId || p.status === 'Renewed') continue;
    const left = diffDays(today, p.expiry);
    const due = left > 7 ? addDays(p.expiry, -7) : today;
    add({ kind: 'policy', id: 'own:' + p.no, stamp: p.dncReason || 'dnc', name: p.name, reg: p.reg, policyNo: p.no, owner: p.agent, premium: p.renewal, leadId: null,
      what: 'Be ready if ' + firstName(p.name) + ' gets in touch',
      why: 'On the do-not-call list. ' + dncRule(p.agent, ria) + ' The policy expires ' + expiresWords(left) + '.', due, dueWords: taskDueWords(today, due) });
  }

  // replies and call backs that reached the calling number
  for (const m of input.inbound) {
    const p = pol.get(m.policyNo);
    if (!p || m.stop) continue;
    const first = firstName(m.name);
    const ago = whenLower(m.at, now);
    const day = istDate(m.at);
    const o = { kind: 'inbound' as const, id: 'in:' + m.id, stamp: m.id, inId: m.id, name: m.name, reg: p.reg, policyNo: p.no, owner: p.agent, premium: p.renewal, leadId: p.leadId,
      done: m.done ?? undefined };
    if (m.kind === 'missed') {
      add({ ...o, what: 'Call ' + first + ' back', why: 'Called back on the calling number ' + ago + ' after ' + ria + '’s missed call. Nobody answered.',
        due: day, dueWords: taskDueWords(today, day) });
    } else {
      const channel = m.kind === 'whatsapp' ? 'WhatsApp' : 'SMS';
      const wm = m.wantMins;
      add({ ...o, what: 'Call ' + first + ' back' + (wm != null ? ' after ' + fmtHourShort(wm) : ''), why: channel + ' reply ' + ago + ': “' + m.text + '”',
        due: day, dueMins: wm, dueWords: taskDueWords(today, day) + (wm != null ? ', after ' + fmtTime(Math.floor(wm / 60), wm % 60) : '') });
    }
  }

  // complaints and incidents go to the administrator
  for (const k of input.complaints) {
    const p = pol.get(k.policyNo);
    const last = k.updates[k.updates.length - 1];
    const day = istDate(k.at);
    add({ kind: 'complaint', id: 'cmp:' + k.id, stamp: k.id, complaintId: k.id, name: k.name, reg: k.reg, policyNo: k.policyNo, owner: k.assignedTo, premium: 0,
      leadId: k.leadId, customerOwner: p?.agent,
      what: (k.kind === 'complaint' ? 'Complaint from ' : complaintKindWord(k.kind) + ', ') + firstName(k.name),
      why: '“' + k.text + '” Recorded by ' + k.by + ' ' + whenLower(k.at, now) + '.',
      due: day, dueWords: taskDueWords(today, day),
      done: k.state === 'resolved' && last ? { by: last.by, at: last.at } : undefined });
  }

  const nowMins = istMins(now);
  for (const t of out) t.overdue = !t.done && isOverdue(t, today, nowMins, now);
  const rank = (t: Task): number => (t.urgent ? -100 : 0) + (t.dueAt ? -50 : 0)
    + (t.due ? diffDays(today, t.due) * 10 + (t.dueMins != null ? t.dueMins / 1440 : 0.5) : 50);
  return out.sort((a, b) => rank(a) - rank(b));
}

function isOverdue(t: Task, today: string, nowMins: number, now: Date): boolean {
  if (t.dueAt) return now.getTime() >= Date.parse(t.dueAt);
  if (!t.due) return false;
  const n = diffDays(today, t.due);
  if (n < 0) return true;
  return n === 0 && t.dueMins != null && nowMins > t.dueMins;
}

/** A POSP sees the tasks on their own customers and the ones given to them. */
export function seesTask(actor: Actor, t: Task, policy: Policy | undefined): boolean {
  if (can(actor.role, 'seeAll')) return true;
  if (t.owner === actor.name) return true;
  return seesPolicy(actor, policy ?? { agent: t.customerOwner || t.owner });
}

export interface TaskGroup { key: 'overdue' | 'today' | 'later' | 'done'; title: string; note: string; tasks: Task[] }
export interface TaskView { groups: TaskGroup[]; open: number; seeAll: boolean; owner: string }

/** The Team tasks screen for one person: what they may see, filtered by owner (desk and administrator only), in the
    demo's four groups. Empty groups are left out. */
export function taskView(tasks: Task[], policies: Policy[], actor: Actor, now: Date, owner = 'all'): TaskView {
  const today = istDate(now);
  const pol = new Map(policies.map(p => [p.no, p]));
  const seeAll = can(actor.role, 'seeAll');
  const who = seeAll ? owner : 'all';
  const mine = tasks.filter(t => seesTask(actor, t, pol.get(t.policyNo)) && (who === 'all' || t.owner === who));
  const open = mine.filter(t => !t.done), done = mine.filter(t => t.done);
  const over = open.filter(t => t.overdue);
  const dueToday = open.filter(t => !t.overdue && t.due != null && diffDays(today, t.due) <= 0);
  const later = open.filter(t => !t.overdue && !(t.due != null && diffDays(today, t.due) <= 0));
  const groups: TaskGroup[] = [
    { key: 'overdue', title: 'Overdue', note: 'Past their time, or a handover nobody took', tasks: over },
    { key: 'today', title: 'Due today', note: '', tasks: dueToday },
    { key: 'later', title: 'Later', note: '', tasks: later },
    { key: 'done', title: 'Done', note: '', tasks: done },
  ];
  return { groups: groups.filter(g => g.tasks.length), open: open.length, seeAll, owner: who };
}

/** The line under "Who is in today". */
export function handoverRuleText(team: StaffMember[], rules: Pick<Rules, 'transferBackup' | 'transferDesk' | 'handoverWaitSecs'>): string {
  return 'A customer who asks for a person goes to their own advisor. If the advisor is away, or nobody accepts within '
    + waitWords(handoverWait(rules.handoverWaitSecs)) + ', it goes to ' + backupFor(team, rules, null) + '.';
}

export async function loadTaskInput(store: Store, rules: TaskInput['rules'], now: Date): Promise<TaskInput> {
  const [leads, policies, handovers, inbound, complaints, states] = await Promise.all([
    store.list('lead'), store.list('policy'), store.list('handover'), store.list('inboundReply'), store.list('complaint'), store.list('taskState'),
  ]);
  return { now, rules, leads, policies, handovers, inbound, complaints, states };
}

async function mustTask(ctx: Ctx, taskId: string): Promise<{ task: Task; input: TaskInput }> {
  const input = await loadTaskInput(ctx.store, ctx.rules, ctx.now);
  const task = buildTasks(input).find(t => t.id === taskId);
  if (!task) throw new CommandError('not_found', 'That task is no longer on the list. Reload Team tasks.');
  if (!seesTask(ctx.actor, task, input.policies.find(p => p.no === task.policyNo))) {
    throw new CommandError('forbidden', 'This task is on a customer who is not one of yours.');
  }
  return { task, input };
}

export const markDone = defineCommand({
  name: 'tasks.markDone',
  summary: 'Mark a team task done',
  allow: 'any',
  schema: z.object({ taskId: z.string().min(1) }),
  async run(ctx, a) {
    const { task } = await mustTask(ctx, a.taskId);
    if (task.done) throw new CommandError('conflict', 'This task is already done.');
    const done = { by: ctx.actor.name, at: istIso(ctx.now) };
    await ctx.store.put('taskState', task.id, { id: task.id, stamp: task.stamp, done });
    if (task.inId) {
      const m = await ctx.store.get('inboundReply', task.inId);
      if (m) { m.done = done; await ctx.store.put('inboundReply', m.id, m); }
    }
    ctx.audit('task', 'Marked done: ' + task.what + '.', task.policyNo);
    return { task: { ...task, done, overdue: false } };
  },
});

export const reopenTask = defineCommand({
  name: 'tasks.reopen',
  summary: 'Reopen a team task that was marked done',
  allow: 'any',
  schema: z.object({ taskId: z.string().min(1) }),
  async run(ctx, a) {
    const { task } = await mustTask(ctx, a.taskId);
    if (!task.done) throw new CommandError('conflict', 'This task is not done.');
    if (task.kind === 'complaint') {
      const k = task.complaintId ? await ctx.store.get('complaint', task.complaintId) : undefined;
      if (k && k.state === 'resolved') throw new CommandError('conflict', 'This complaint is resolved. Move the complaint back to open to reopen the task.');
    }
    await ctx.store.remove('taskState', task.id);
    if (task.inId) {
      const m = await ctx.store.get('inboundReply', task.inId);
      if (m) { m.done = null; await ctx.store.put('inboundReply', m.id, m); }
    }
    ctx.audit('task', 'Reopened: ' + task.what + '.', task.policyNo);
    return { task: { ...task, done: null } };
  },
});

/** The time to book for a reply: the time asked for ("after 6 pm" gives 6:30 PM, as the demo
    books it) kept inside calling hours, or the first slot Ria offers on a call. */
export function callbackSlotFor(now: Date, rules: Pick<Rules, 'callingWindow'>, wantMins: number | null): CallbackSlot {
  if (wantMins == null) return buildSlots(now, rules)[0];
  const w0 = parseHM(rules.callingWindow.start), w1 = parseHM(rules.callingWindow.end);
  const want = Math.max(w0, Math.min(wantMins + 30, w1 - 30));
  return slotAt(now, istMins(now) < want - 15 ? 0 : 1, want);
}

export const bookCallback = defineCommand({
  name: 'tasks.bookCallback',
  summary: 'Book Ria’s call back for a customer who replied or rang back, at a time inside calling hours',
  allow: 'any',
  schema: z.object({ inboundId: z.string().min(1), at: z.string().min(1).optional() }),
  async run(ctx, a) {
    const m = await ctx.store.get('inboundReply', a.inboundId);
    if (!m) throw new CommandError('not_found', 'That reply is no longer there. Reload Team tasks.');
    const p = await mustPolicy(ctx, m.policyNo);
    const ria = ctx.rules.agentName;
    if (isDoNotCall(p)) throw new CommandError('blocked', p.name + ' is on the do-not-call list. ' + ria + ' does not call them.');
    if (p.paused) throw new CommandError('blocked', ria + ' is paused for ' + p.name + '. Resume her on the lead first.');
    if (m.done) throw new CommandError('conflict', 'This reply was already dealt with by ' + m.done.by + '.');
    /* the same reasons Ria would not call now (paid, comparison group, closed this cycle, call limit, calling paused) */
    const why = noCallReason(p, ctx.rules, ctx.now, await ctx.store.list('call', { where: { policyNo: p.no } }));
    if (why) throw new CommandError('blocked', why.explain, { code: why.code, word: why.word });
    let slot: CallbackSlot | null;
    if (a.at) {
      slot = slotFromTime(ctx.now, a.at, ctx.rules);
      if (!slot) throw new CommandError('bad_request', 'Choose a time still to come, inside calling hours (' + ctx.rules.callingWindow.start + ' to ' + ctx.rules.callingWindow.end + ' IST), at least half an hour before they close.');
    } else {
      slot = callbackSlotFor(ctx.now, ctx.rules, m.wantMins);
    }
    p.callbackAt = slot; p.status = 'Callback requested'; p.closed = null;
    await ctx.store.put('policy', p.no, p);
    const lead = p.leadId ? await ctx.store.get('lead', p.leadId) : undefined;
    if (lead) {
      (lead.history ??= []).push(snapshot(lead));
      lead.outcome = 'callback_requested'; lead.temp = 'warm';
      lead.badge = 'Callback booked ' + slotWords(slot);
      lead.next = ria + ' calls back ' + slotWords(slot) + ', as the customer asked.';
      await ctx.store.put('lead', lead.id, lead);
    }
    const done = { by: ctx.actor.name, at: istIso(ctx.now) };
    m.done = done;
    await ctx.store.put('inboundReply', m.id, m);
    await ctx.store.put('taskState', 'in:' + m.id, { id: 'in:' + m.id, stamp: m.id, done });
    ctx.effect({ type: 'schedule_call', policyNo: p.no, at: slot.at, reason: 'callback' });
    ctx.audit('callback', 'Booked ' + ria + '’s call back to ' + p.name + ' for ' + lowerFirst(slot.en) + ', after the customer '
      + (m.kind === 'whatsapp' ? 'replied on WhatsApp' : m.kind === 'sms' ? 'replied by SMS' : 'rang back') + '.', p.no);
    return { slot };
  },
});

/** "after 6 pm", "after 6:30", "6pm" in a reply: minutes after midnight, or null. A bare hour
    under 9 is read as evening, because calls are never made before 9 AM. */
export function wantedTime(text: string): number | null {
  const m = /\b(?:after|at|around|by)\s+(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/i.exec(text)
    ?? /\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)/i.exec(text);
  if (!m) return null;
  let h = Number(m[1]);
  const mi = m[2] ? Number(m[2]) : 0;
  if (h > 23 || mi > 59) return null;
  const ap = (m[3] || '').toLowerCase().replace(/\./g, '');
  if (ap === 'pm' && h < 12) h += 12;
  else if (ap === 'am' && h === 12) h = 0;
  else if (!ap && h < 9) h += 12;
  return h * 60 + mi;
}

export const recordReply = defineCommand({
  name: 'replies.record',
  summary: 'A customer’s WhatsApp or SMS reply, or a missed call back, reached the calling number',
  allow: [],
  schema: z.object({
    policyNo: z.string().min(1),
    kind: z.enum(['whatsapp', 'sms', 'missed']),
    text: z.string().max(2000).optional(),
    at: z.string().min(1).optional(),
  }),
  async run(ctx, a) {
    a = maskTextFields(a, ['text']);
    const p = await ctx.store.get('policy', a.policyNo);
    if (!p) throw new CommandError('not_found', 'No policy ' + a.policyNo + ' on the list.');
    const at = a.at && Number.isFinite(Date.parse(a.at)) ? istIso(a.at) : istIso(ctx.now);
    const text = a.kind === 'missed' ? 'Rang back on the calling number. Nobody answered.' : (a.text ?? '').trim();
    const stop = a.kind !== 'missed' && isStopReply(text);
    const m: InboundReply = {
      id: 'IN' + (await ctx.store.nextId('inboundReply')), kind: a.kind, policyNo: p.no, name: p.name, at, text,
      wantMins: a.kind === 'missed' || stop ? null : wantedTime(text), stop, done: null,
    };
    const channel = a.kind === 'whatsapp' ? 'WhatsApp' : 'SMS';
    if (a.kind === 'missed') ctx.audit('inbound', p.name + ' called back on the calling number. Nobody answered.', p.no);
    else ctx.audit('inbound', channel + ' reply from ' + p.name + ': “' + clip(text) + '”', p.no);
    if (stop) {
      m.done = { by: 'Automatic', at: istIso(ctx.now) };
      const added = await putOnDnc(ctx, p, { source: 'Customer replied ' + clip(text, 40) + ' by ' + channel, reason: 'Customer replied ' + clip(text, 40) + ' by ' + channel });
      if (added) ctx.audit('dnc', p.name + ' replied “' + clip(text, 40) + '” by ' + channel + ' and was added to the do-not-call list. No calls or messages on any channel from now on.', p.no);
    } else {
      ctx.effect({ type: 'notify', to: p.agent, kind: 'task', policyNo: p.no,
        text: a.kind === 'missed' ? p.name + ' rang back on the calling number. Nobody answered.' : p.name + ' replied by ' + channel + ': “' + clip(text) + '”' });
    }
    await ctx.store.put('inboundReply', m.id, m);
    return { reply: m };
  },
});

export const taskCommands = [markDone, reopenTask, bookCallback, recordReply];

