/* What a person does on a lead card: a note, a new owner, pausing or resuming Ria, marking
   it lost and reopening it, a do-not-call request, a complaint. Every action checks that the
   person sees the customer and is written to the Activity log in the screen's words. */
import { z } from 'zod';
import { CommandError, defineCommand, type Ctx } from '../kernel.js';
import { istIso } from '../time.js';
import type { Lead, Policy, PolicyStatus } from '../types.js';
import type { Complaint, ComplaintKind, ComplaintState } from '../types.people.js';
import { clip, mustLead, mustPolicy, snapshot } from './common.js';
import { putOnDnc, takeOffDnc } from './dnc.js';
import { cancelQueuedCalls } from '../calls/queued.js';
import { adminFor, loadTeam } from './roster.js';
import { maskTextFields } from '../data/phone.js';
import { lostReasonFor } from '../calls/facts.js';

export const LOST_REASONS = ['Renewed with another broker or insurer', 'Price too high', 'Vehicle sold', 'Could not reach the customer', 'Customer declined', 'Other'] as const;
export const COMPLAINT_KINDS: ReadonlyArray<readonly [ComplaintKind, string]> = [
  ['complaint', 'Complaint'], ['wrong_figure', 'Wrong figure spoken'], ['wrong_person', 'Wrong person reached'], ['other', 'Other'],
];
export const COMPLAINT_STATE_WORD: Record<ComplaintState, string> = { open: 'open', in_progress: 'in progress', resolved: 'resolved' };
export function complaintKindWord(k: ComplaintKind): string { return COMPLAINT_KINDS.find(x => x[0] === k)?.[1] ?? 'Other'; }

const leadId = z.string().min(1);
const policyRef = (l: Lead): string => l.policyNo;

export const addNote = defineCommand({
  name: 'leads.addNote',
  summary: 'Add a note to a lead: what was said or agreed',
  allow: 'any',
  schema: z.object({ leadId, text: z.string().trim().min(1, 'Write the note first.').max(500) }),
  async run(ctx, a) {
    a = maskTextFields(a, ['text']);
    const { lead } = await mustLead(ctx, a.leadId);
    const note = { by: ctx.actor.name, at: istIso(ctx.now), text: a.text };
    (lead.notes ??= []).push(note);
    await ctx.store.put('lead', lead.id, lead);
    ctx.audit('note', 'Added a note: “' + clip(a.text) + '”', policyRef(lead));
    return { lead };
  },
});

export const reassign = defineCommand({
  name: 'leads.reassign',
  summary: 'Change the owner of a lead and its policy',
  allow: ['admin', 'desk'],
  schema: z.object({ leadId, to: z.string().trim().min(1, 'Choose a person.') }),
  async run(ctx, a) {
    const { lead, policy } = await mustLead(ctx, a.leadId);
    const team = await loadTeam(ctx.store, ctx.rules);
    if (!team.some(m => m.name === a.to)) throw new CommandError('bad_request', 'Choose a person on the team.');
    if (a.to === lead.agent) throw new CommandError('conflict', lead.name + ' is already with ' + a.to + '.');
    const was = lead.agent;
    lead.agent = a.to;
    await ctx.store.put('lead', lead.id, lead);
    if (policy) { policy.agent = a.to; await ctx.store.put('policy', policy.no, policy); }
    ctx.audit('reassign', 'Changed the owner of ' + lead.name + ' from ' + was + ' to ' + a.to + '.', policyRef(lead));
    return { lead };
  },
});

function pausable(lead: Lead, p: Policy | undefined): Policy {
  if (!p) throw new CommandError('conflict', lead.name + ' is no longer on the renewal list, so there is nothing to pause.');
  if (p.dnc) throw new CommandError('conflict', p.name + ' is on the do-not-call list. Nobody calls them.');
  if (p.status === 'Renewed') throw new CommandError('conflict', p.name + ' has renewed. No more calls are made this cycle.');
  if (lead.lost) throw new CommandError('conflict', lead.name + ' is marked lost. No more calls are made this cycle.');
  return p;
}

export const pause = defineCommand({
  name: 'leads.pause',
  summary: 'Pause Ria for this customer: no calls until someone resumes her',
  allow: 'any',
  schema: z.object({ leadId }),
  async run(ctx, a) {
    const { lead, policy } = await mustLead(ctx, a.leadId);
    const p = pausable(lead, policy);
    const ria = ctx.rules.agentName;
    if (p.paused) throw new CommandError('conflict', ria + ' is already paused for ' + p.name + ' by ' + p.paused.by + '.');
    p.paused = { by: ctx.actor.name, at: istIso(ctx.now) };
    await ctx.store.put('policy', p.no, p);
    ctx.effect({ type: 'cancel_scheduled', policyNo: p.no, reason: 'paused' });
    await cancelQueuedCalls(ctx, p.no, ria + ' was paused for this customer by ' + ctx.actor.name, p.name);
    ctx.audit('pause', 'Paused ' + ria + ' for ' + p.name + '.', p.no);
    return { policy: p };
  },
});

export const resume = defineCommand({
  name: 'leads.resume',
  summary: 'Resume Ria for this customer',
  allow: 'any',
  schema: z.object({ leadId }),
  async run(ctx, a) {
    const { lead, policy } = await mustLead(ctx, a.leadId);
    const p = pausable(lead, policy);
    const ria = ctx.rules.agentName;
    if (!p.paused) throw new CommandError('conflict', ria + ' is not paused for ' + p.name + '.');
    p.paused = null;
    await ctx.store.put('policy', p.no, p);
    ctx.audit('resume', 'Resumed ' + ria + ' for ' + p.name + '.', p.no);
    return { policy: p };
  },
});

function lostStatus(reason: string): PolicyStatus {
  return /another broker/.test(reason) ? 'Renewed elsewhere' : reason === 'Vehicle sold' ? 'Vehicle sold' : 'Not interested';
}

export const markLost = defineCommand({
  name: 'leads.markLost',
  summary: 'Mark a lead lost, with the reason',
  allow: 'any',
  schema: z.object({ leadId, reason: z.enum(LOST_REASONS), detail: z.string().trim().max(160).optional() }),
  async run(ctx, a) {
    a = maskTextFields(a, ['detail']);
    const { lead, policy } = await mustLead(ctx, a.leadId);
    if (lead.paid) throw new CommandError('conflict', lead.name + ' has paid. A renewed lead cannot be marked lost.');
    if (lead.lost) throw new CommandError('conflict', lead.name + ' is already marked lost.');
    if (lead.temp === 'closed') throw new CommandError('conflict', lead.name + ' is already closed.');
    const detail = a.detail ?? '';
    if (a.reason === 'Other' && !detail) throw new CommandError('bad_request', 'Say why in the details.');
    const text = a.reason + (detail ? ': ' + detail : '');
    (lead.history ??= []).push(snapshot(lead));
    lead.lost = {
      reason: text, by: ctx.actor.name, at: istIso(ctx.now),
      was: { temp: lead.temp, badge: lead.badge, next: lead.next, policyStatus: policy?.status, policyClosed: policy?.closed ?? null },
    };
    lead.temp = 'closed';
    lead.badge = 'Lost: ' + a.reason;
    lead.next = 'No more calls this cycle. Reminders start again before next year\'s expiry.';
    await ctx.store.put('lead', lead.id, lead);
    if (policy) {
      policy.status = lostStatus(a.reason); policy.closed = 'Lost: ' + a.reason; policy.callbackAt = null;
      await ctx.store.put('policy', policy.no, policy);
      ctx.effect({ type: 'cancel_scheduled', policyNo: policy.no, reason: 'marked lost' });
      await cancelQueuedCalls(ctx, policy.no, 'the lead was marked lost', policy.name);
      // outcome fact: the journey ends, when the reason is one a journey can end with
      const why = lostReasonFor(a.reason);
      if (why) ctx.outcome?.({ event: 'renewal.closed', policyNo: policy.no, endDate: policy.expiry, at: istIso(ctx.now), reason: why });
    }
    ctx.audit('lost', 'Marked ' + lead.name + ' as lost: ' + text + '.', policyRef(lead));
    return { lead };
  },
});

export const reopen = defineCommand({
  name: 'leads.reopen',
  summary: 'Reopen a lead that was marked lost',
  allow: 'any',
  schema: z.object({ leadId }),
  async run(ctx, a) {
    const { lead, policy } = await mustLead(ctx, a.leadId);
    const lost = lead.lost;
    if (!lost) throw new CommandError('conflict', lead.name + ' is not marked lost.');
    (lead.history ??= []).push(snapshot(lead));
    lead.temp = lost.was?.temp ?? 'warm';
    lead.badge = lost.was?.badge ?? 'Reopened';
    lead.next = lost.was?.next ?? ctx.rules.agentName + ' may call again at the next reminder.';
    lead.lost = null;
    await ctx.store.put('lead', lead.id, lead);
    if (policy && !policy.dnc) {
      policy.status = (lost.was?.policyStatus as PolicyStatus | undefined) ?? 'Not contacted';
      policy.closed = lost.was?.policyClosed ?? null;
      await ctx.store.put('policy', policy.no, policy);
    }
    ctx.audit('lost', 'Reopened ' + lead.name + '. It was marked lost by ' + lost.by + ': ' + lost.reason + '.', policyRef(lead));
    return { lead };
  },
});

export const dncAdd = defineCommand({
  name: 'dnc.add',
  summary: 'Record that the customer asked not to be contacted: no contact on any channel from now on',
  allow: 'any',
  schema: z.object({ policyNo: z.string().min(1), note: z.string().trim().max(300).optional() }),
  async run(ctx, a) {
    a = maskTextFields(a, ['note']);
    const p = await mustPolicy(ctx, a.policyNo);
    // a mark that came only from a renewal list does not stop the customer's own request being recorded
    if (p.dnc && !p.dncFromList) throw new CommandError('conflict', p.name + ' is already on the do-not-call list.');
    await putOnDnc(ctx, p, { source: 'Customer asked the team, recorded by ' + ctx.actor.name, reason: 'Customer asked not to be contacted, recorded by ' + ctx.actor.name });
    ctx.audit('dnc', 'Added ' + p.name + ' to the do-not-call list: the customer asked not to be contacted. No calls or messages on any channel from now on.' + (a.note ? ' Note: ' + clip(a.note) : ''), p.no);
    return { policy: p };
  },
});

export const dncUndo = defineCommand({
  name: 'dnc.undo',
  summary: 'Take a customer off the do-not-call list (administrator only), with the reason',
  allow: ['admin'],
  schema: z.object({ policyNo: z.string().min(1), reason: z.string().trim().min(1, 'Say why the customer comes off the list, for example what they said and when.').max(300) }),
  async run(ctx, a) {
    a = maskTextFields(a, ['reason']);
    const p = await mustPolicy(ctx, a.policyNo);
    if (!p.dnc) throw new CommandError('conflict', p.name + ' is not on the do-not-call list.');
    await takeOffDnc(ctx, p, a.reason);
    ctx.audit('dnc', 'Took ' + p.name + ' off the do-not-call list. Reason: ' + clip(a.reason) + '.', p.no);
    return { policy: p };
  },
});

export const raiseComplaint = defineCommand({
  name: 'complaints.raise',
  summary: 'Record a complaint from a customer, or an incident on a call; it goes to the administrator',
  allow: 'any',
  schema: z.object({
    policyNo: z.string().min(1),
    leadId: z.string().min(1).optional(),
    kind: z.enum(['complaint', 'wrong_figure', 'wrong_person', 'other']).optional(),
    text: z.string().trim().min(1, 'Write what the customer said.').max(1000),
  }),
  async run(ctx, a) {
    a = maskTextFields(a, ['text']);
    const p = await mustPolicy(ctx, a.policyNo);
    const kind: ComplaintKind = a.kind ?? 'complaint';
    const leadIdUsed = a.leadId ?? p.leadId ?? null;
    const lead = leadIdUsed ? await ctx.store.get('lead', leadIdUsed) : undefined;
    const team = await loadTeam(ctx.store, ctx.rules);
    const admin = adminFor(team)?.name ?? 'the administrator';
    const at = istIso(ctx.now);
    const k: Complaint = {
      id: 'CP' + (await ctx.store.nextId('complaint')), kind, policyNo: p.no, leadId: lead?.id ?? null, name: p.name, reg: p.reg,
      text: a.text, by: ctx.actor.name, byRole: ctx.actor.role, at, assignedTo: admin, state: 'open', updates: [],
    };
    await ctx.store.put('complaint', k.id, k);
    if (lead) {
      (lead.notes ??= []).push({ by: ctx.actor.name, at, text: (kind === 'complaint' ? 'Complaint: ' : complaintKindWord(kind) + ': ') + a.text });
      await ctx.store.put('lead', lead.id, lead);
    }
    if (kind === 'complaint') {
      ctx.audit('complaint', 'Recorded a complaint from ' + p.name + ' and sent it to ' + admin + ': “' + clip(a.text) + '”', p.no);
    } else {
      ctx.audit('incident', complaintKindWord(kind) + ': ' + a.text + ' Logged by ' + ctx.actor.name + '.', p.no);
    }
    ctx.effect({ type: 'notify', to: admin, kind: 'complaint', policyNo: p.no,
      text: (kind === 'complaint' ? 'Complaint from ' + p.name : complaintKindWord(kind) + ', ' + p.name) + ': “' + clip(a.text) + '” Recorded by ' + ctx.actor.name + '.' });
    return { complaint: k };
  },
});

export const updateComplaint = defineCommand({
  name: 'complaints.update',
  summary: 'Move a complaint or incident on: in progress or resolved, with a note',
  allow: ['admin', 'desk'],
  schema: z.object({ id: z.string().min(1), state: z.enum(['open', 'in_progress', 'resolved']), note: z.string().trim().max(1000).optional() }),
  async run(ctx: Ctx, a) {
    a = maskTextFields(a, ['note']);
    const k = await ctx.store.get('complaint', a.id);
    if (!k) throw new CommandError('not_found', 'That complaint is no longer there. Reload the screen.');
    await mustPolicy(ctx, k.policyNo);
    const note = a.note ?? '';
    if (a.state === 'resolved' && !note) throw new CommandError('bad_request', 'Say how it was resolved.');
    if (a.state === k.state && !note) throw new CommandError('conflict', 'It is already ' + COMPLAINT_STATE_WORD[k.state] + '.');
    const was = k.state;
    k.state = a.state;
    k.updates.push({ at: istIso(ctx.now), by: ctx.actor.name, state: a.state, note });
    await ctx.store.put('complaint', k.id, k);
    const what = k.kind === 'complaint' ? 'the complaint from ' + k.name : 'the ' + complaintKindWord(k.kind).toLowerCase() + ' entry for ' + k.name;
    const text = was === a.state
      ? 'Added to ' + what + ': ' + clip(note) + '.'
      : 'Marked ' + what + ' as ' + COMPLAINT_STATE_WORD[a.state] + (note ? ': ' + clip(note) : '') + '.';
    ctx.audit(k.kind === 'complaint' ? 'complaint' : 'incident', text, k.policyNo);
    return { complaint: k };
  },
});

export const leadCommands = [addNote, reassign, pause, resume, markLost, reopen, dncAdd, dncUndo, raiseComplaint, updateComplaint];
