/* Handovers: a customer asked Ria for a person. The handover goes to the right member of the
   team and waits for them to accept it. If nobody accepts in time it becomes an urgent task
   for the backup, so a customer who asked for a person is never dropped. */
import { z } from 'zod';
import { CommandError, defineCommand, type Ctx, type Store } from '../kernel.js';
import { istIso } from '../time.js';
import type { Handover } from '../types.people.js';
import { firstName, handoverWait, waitWords } from './common.js';
import { seesPolicy } from './permissions.js';
import { loadTeam } from './roster.js';
import { backupFor, pickTarget } from './routing.js';
import '../types.outcomes.js';

export interface RaisedHandover { id: string; target: string }

/** A customer asked for a person on a call: create the handover for the right member of the
    team, start its wait, and return who it went to. */
export async function raiseHandover(ctx: Ctx, a: { policyNo: string; leadId: string; callId: string }): Promise<RaisedHandover> {
  const { store, rules, now } = ctx;
  const policy = await store.get('policy', a.policyNo);
  const lead = a.leadId ? await store.get('lead', a.leadId) : undefined;
  const team = await loadTeam(store, rules);
  const owner = policy?.agent ?? lead?.agent ?? '';
  const target = pickTarget(team, rules, owner);
  const backup = backupFor(team, rules, target);
  const wait = handoverWait(rules.handoverWaitSecs);
  const name = policy?.name ?? lead?.name ?? a.policyNo;
  const h: Handover = {
    id: 'H' + (await store.nextId('handover')),
    leadId: a.leadId, policyNo: a.policyNo, callId: a.callId, name, target, owner, backup,
    raisedAt: istIso(now), wait, expiresAt: istIso(now.getTime() + wait * 1000),
    status: 'waiting', by: null, doneAt: null,
  };
  await store.put('handover', h.id, h);
  if (lead) {
    // nobody has it until someone accepts
    lead.handler = null; lead.handoverTo = target; lead.handledAt = null;
    await store.put('lead', lead.id, lead);
  }
  const call = a.callId ? await store.get('call', a.callId) : undefined;
  if (call) { call.handoverTo = target; call.handler = null; await store.put('call', call.id, call); }
  ctx.audit('handover', 'Handover raised for ' + target + ': ' + name + ' asked for a person. It waits ' + waitWords(wait) + ' for someone to accept it.', a.policyNo);
  ctx.effect({ type: 'notify', to: target, kind: 'handover', policyNo: a.policyNo,
    text: 'Handover for you: ' + name + ' asked for a person. Accept it within ' + waitWords(wait) + ', or it goes to ' + backup + ' as an urgent task.' });
  return { id: h.id, target };
}

/** Waiting handovers whose time is up, for the scheduler to expire. */
export async function dueHandovers(store: Pick<Store, 'list'>, now: Date): Promise<Handover[]> {
  const waiting = await store.list('handover', { where: { status: 'waiting' } });
  return waiting.filter(h => Date.parse(h.expiresAt) <= now.getTime());
}

async function mustHandover(store: Store, id: string): Promise<Handover> {
  const h = await store.get('handover', id);
  if (!h) throw new CommandError('not_found', 'That handover is no longer there. Reload the screen.');
  return h;
}

const secondsWords = (n: number): string => n + (n === 1 ? ' second' : ' seconds');

export const acceptHandover = defineCommand({
  name: 'handover.accept',
  summary: 'Take a handover: you have the customer, the owner stays the owner',
  allow: 'any',
  schema: z.object({ id: z.string().min(1) }),
  async run(ctx, { id }) {
    const { store, actor, now } = ctx;
    const h = await mustHandover(store, id);
    const policy = await store.get('policy', h.policyNo);
    const mine = h.target === actor.name || h.backup === actor.name;
    if (!mine && !seesPolicy(actor, policy ?? { agent: h.owner })) {
      throw new CommandError('forbidden', 'This handover is for ' + h.target + '. Only the people who see this customer can accept it.');
    }
    if (h.status === 'accepted') throw new CommandError('conflict', h.by + ' already accepted this handover.');
    if (h.status === 'missed') throw new CommandError('conflict', 'Nobody accepted this handover in time. It is now an urgent task for ' + h.backup + ' on Team tasks.');
    const at = istIso(now);
    h.status = 'accepted'; h.by = actor.name; h.doneAt = at;
    await store.put('handover', h.id, h);
    const lead = await store.get('lead', h.leadId);
    if (lead) {
      lead.handler = actor.name; lead.handledAt = at;
      if (lead.outcome === 'transferred_to_human') {
        lead.next = actor.name + ' has the conversation' + (actor.name !== lead.agent ? '; ' + lead.agent + ' stays the owner' : '') + '. ' + ctx.rules.agentName + ' makes no more calls unless asked.';
      }
      await store.put('lead', lead.id, lead);
    }
    const call = h.callId ? await store.get('call', h.callId) : undefined;
    if (call && !call.handler) { call.handler = actor.name; await store.put('call', call.id, call); }
    const secs = Math.max(1, Math.round((now.getTime() - Date.parse(h.raisedAt)) / 1000));
    ctx.audit('handover', 'Accepted the handover for ' + h.name + (h.target !== actor.name ? ' (it was for ' + h.target + ')' : '') + ', ' + secondsWords(secs) + ' after it was raised.', h.policyNo);
    // outcome fact: a person took the customer over from the call
    if (h.callId && (actor.role === 'admin' || actor.role === 'desk' || actor.role === 'posp')) {
      ctx.outcome?.({ event: 'case.person_action', callId: h.callId, at, action: 'takeover', actorRole: actor.role, ref: h.id });
    }
    return { handover: h };
  },
});

export const expireHandover = defineCommand({
  name: 'handover.expire',
  summary: 'Nobody accepted a handover in time: it becomes an urgent task for the backup',
  allow: [],
  schema: z.object({ id: z.string().min(1) }),
  async run(ctx, { id }) {
    const { store, rules, now } = ctx;
    const h = await mustHandover(store, id);
    if (h.status !== 'waiting') return { handover: h, changed: false };
    if (Date.parse(h.expiresAt) > now.getTime()) throw new CommandError('conflict', 'This handover is still waiting for someone to accept it.');
    // the backup as it stands now: the one named when it was raised may have gone away since
    const team = await loadTeam(store, rules);
    h.backup = backupFor(team, rules, h.target);
    h.status = 'missed'; h.doneAt = istIso(now);
    await store.put('handover', h.id, h);
    const lead = await store.get('lead', h.leadId);
    if (lead && lead.outcome === 'transferred_to_human' && !lead.handler) {
      lead.next = h.backup + ' calls ' + firstName(h.name) + ' back now: nobody accepted the handover within ' + waitWords(h.wait) + '. ' + lead.agent + ' stays the owner.';
      await store.put('lead', lead.id, lead);
    }
    ctx.audit('handover', 'Handover for ' + h.name + ' was not accepted within ' + waitWords(h.wait) + '. It is now an urgent task for ' + h.backup + '.', h.policyNo);
    ctx.effect({ type: 'notify', to: h.backup, kind: 'task', policyNo: h.policyNo,
      text: 'Urgent: call ' + h.name + ' back now. Nobody accepted the handover within ' + waitWords(h.wait) + '.' });
    return { handover: h, changed: true };
  },
});

export const handoverCommands = [acceptHandover, expireHandover];
