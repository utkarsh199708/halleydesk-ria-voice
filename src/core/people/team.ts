/* The team: who works here, in which role, and who is in or away today. The administrator
   adds, changes and removes people; each person marks themselves away or in, and the
   administrator can do it for anyone. The server keeps each person's account (password and
   sessions) under the same id and disables it when the person is removed. */
import { z } from 'zod';
import { CommandError, defineCommand, type Ctx, type Role } from '../kernel.js';
import { istIso } from '../time.js';
import type { Rules } from '../types.js';
import type { StaffMember } from '../types.people.js';
import { can } from './permissions.js';
import { loadTeam } from './roster.js';
import { backupFor } from './routing.js';

const ROLE_IN_TEXT: Record<Role, string> = { admin: 'administrator', desk: 'renewal desk', posp: 'POSP' };
const roleSchema = z.enum(['admin', 'desk', 'posp']);
const nameSchema = z.string().trim().min(1, 'Write the person\'s name.').max(80);
const titleSchema = z.string().trim().max(80);

async function members(ctx: Ctx): Promise<StaffMember[]> { return ctx.store.list('teamMember'); }

async function mustMember(ctx: Ctx, id: string): Promise<StaffMember> {
  const m = await ctx.store.get('teamMember', id);
  if (!m || !m.active) throw new CommandError('not_found', 'That person is not on the team. Reload the Team screen.');
  return m;
}

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Rules keep the names of the renewal desk and the POSPs for the Rules screen (who can be the
    renewal desk or the backup); they follow the team. */
async function mirrorIntoRules(ctx: Ctx, change?: (r: Rules) => void): Promise<void> {
  const rules = await ctx.store.rules();
  const team: Rules['team'] = {};
  for (const m of (await members(ctx)).filter(x => x.active && x.role !== 'admin').sort((a, b) => a.name.localeCompare(b.name))) {
    team[m.name] = { role: m.title || (m.role === 'posp' ? 'POSP' : 'Renewal desk') };
  }
  rules.team = team;
  change?.(rules);
  await ctx.store.saveRules(rules);
  Object.assign(ctx.rules, rules);
}

function lastAdmin(all: StaffMember[], m: StaffMember): boolean {
  return m.role === 'admin' && all.filter(x => x.active && x.role === 'admin').length <= 1;
}

export const addMember = defineCommand({
  name: 'team.add',
  summary: 'Add a person to the team',
  allow: ['admin'],
  schema: z.object({
    /** the server passes the id of the account it created; otherwise one is made here */
    id: z.string().min(1).max(64).optional(),
    name: nameSchema,
    role: roleSchema,
    title: titleSchema.optional(),
  }),
  async run(ctx, a) {
    const all = await members(ctx);
    if (all.some(m => m.active && sameName(m.name, a.name))) {
      throw new CommandError('conflict', 'There is already a ' + a.name + ' on the team. Use a name that tells them apart, for example with an initial.');
    }
    const id = a.id ?? 'U' + (await ctx.store.nextId('teamMember'));
    if (await ctx.store.get('teamMember', id)) throw new CommandError('conflict', 'That account is already on the team.');
    const m: StaffMember = { id, name: a.name, role: a.role, title: a.title ?? '', away: false, active: true, addedAt: istIso(ctx.now), removedAt: null };
    await ctx.store.put('teamMember', id, m);
    await mirrorIntoRules(ctx);
    ctx.audit('team', 'Added ' + m.name + ' to the team as ' + ROLE_IN_TEXT[m.role] + (m.title ? ' (' + m.title + ')' : '') + '.');
    return { member: m };
  },
});

/** A new name is written everywhere the old one stands as an owner or a handler, so nobody's
    customers are lost; the Activity log keeps the names as they were. */
async function renameEverywhere(ctx: Ctx, from: string, to: string): Promise<void> {
  const { store } = ctx;
  for (const p of await store.list('policy', { where: { agent: from } })) { p.agent = to; await store.put('policy', p.no, p); }
  for (const l of await store.list('lead')) {
    let ch = false;
    if (l.agent === from) { l.agent = to; ch = true; }
    if (l.handler === from) { l.handler = to; ch = true; }
    if (l.handoverTo === from) { l.handoverTo = to; ch = true; }
    if (ch) await store.put('lead', l.id, l);
  }
  for (const h of await store.list('handover', { where: { status: 'waiting' } })) {
    let ch = false;
    if (h.target === from) { h.target = to; ch = true; }
    if (h.backup === from) { h.backup = to; ch = true; }
    if (h.owner === from) { h.owner = to; ch = true; }
    if (ch) await store.put('handover', h.id, h);
  }
  for (const k of await store.list('complaint')) {
    if (k.assignedTo === from && k.state !== 'resolved') { k.assignedTo = to; await store.put('complaint', k.id, k); }
  }
}

export const updateMember = defineCommand({
  name: 'team.update',
  summary: 'Change a person\'s name, role or title',
  allow: ['admin'],
  schema: z.object({ id: z.string().min(1), name: nameSchema.optional(), role: roleSchema.optional(), title: titleSchema.optional() }),
  async run(ctx, a) {
    const m = await mustMember(ctx, a.id);
    const all = await members(ctx);
    const changes: string[] = [];
    const was = m.name;
    if (a.name != null && a.name !== m.name) {
      if (all.some(x => x.active && x.id !== m.id && sameName(x.name, a.name!))) {
        throw new CommandError('conflict', 'There is already a ' + a.name + ' on the team. Use a name that tells them apart.');
      }
      changes.push('name changed from ' + m.name + ' to ' + a.name);
    }
    if (a.role != null && a.role !== m.role) {
      if (lastAdmin(all, m)) throw new CommandError('conflict', m.name + ' is the only administrator. Make someone else an administrator first.');
      changes.push('role changed from ' + ROLE_IN_TEXT[m.role] + ' to ' + ROLE_IN_TEXT[a.role]);
      m.role = a.role;
    }
    if (a.title != null && a.title !== m.title) { changes.push(a.title ? 'title set to ' + a.title : 'title removed'); m.title = a.title; }
    if (!changes.length) return { member: m, changed: false };
    if (a.name != null && a.name !== was) {
      m.name = a.name;
      await renameEverywhere(ctx, was, a.name);
    }
    await ctx.store.put('teamMember', m.id, m);
    await mirrorIntoRules(ctx, r => {
      if (r.transferDesk === was) r.transferDesk = m.name;
      if (r.transferBackup === was) r.transferBackup = m.name;
    });
    ctx.audit('team', 'Changed ' + was + ' on the team: ' + changes.join(', ') + '.');
    return { member: m, changed: true };
  },
});

/** A person already on the team without an account (a renewal owner first named in a list) gets the account the
    server has just made for them. Their team record moves to the account's id; the name stays, so every customer,
    lead and handover in their name stays theirs. One Activity entry. The server's POST /api/users/link makes the
    account and runs this. */
export const linkAccount = defineCommand({
  name: 'team.linkAccount',
  summary: 'Give a person already on the team the account made for them, keeping their customers',
  allow: ['admin'],
  schema: z.object({ memberId: z.string().min(1).max(64), accountId: z.string().min(1).max(64), role: roleSchema.optional(), title: titleSchema.optional() }),
  async run(ctx, a) {
    const m = await mustMember(ctx, a.memberId);
    if (a.memberId === a.accountId) throw new CommandError('conflict', m.name + ' already has this account.');
    if (await ctx.store.get('teamMember', a.accountId)) throw new CommandError('conflict', 'That account already belongs to someone on the team.');
    const role = a.role ?? m.role;
    if (role !== m.role && lastAdmin(await members(ctx), m)) throw new CommandError('conflict', m.name + ' is the only administrator. Make someone else an administrator first.');
    const title = a.title != null && a.title !== '' ? a.title : /no account/i.test(m.title) ? '' : m.title;
    // an owner from a list starts away because nobody could sign in as them; with an account they are in
    const linked: StaffMember = { ...m, id: a.accountId, role, title, away: /no account/i.test(m.title) ? false : m.away, active: true, removedAt: null };
    await ctx.store.put('teamMember', linked.id, linked);
    await ctx.store.remove('teamMember', m.id);
    await mirrorIntoRules(ctx);
    const owned = (await ctx.store.list('policy', { where: { agent: m.name } })).length;
    ctx.audit('team', 'Gave ' + m.name + ' an account to sign in with, as ' + ROLE_IN_TEXT[role] + '. ' +
      (owned ? 'Their ' + owned + (owned === 1 ? ' customer stays' : ' customers stay') + ' with them.' : 'They own no customers yet.'));
    return { member: linked, customers: owned };
  },
});

export const removeMember = defineCommand({
  name: 'team.remove',
  summary: 'Remove a person from the team (their account is disabled; the Activity log keeps their name)',
  allow: ['admin'],
  schema: z.object({ id: z.string().min(1), reassignTo: z.string().trim().min(1).optional() }),
  async run(ctx, a) {
    const { store, rules } = ctx;
    const m = await mustMember(ctx, a.id);
    if (m.id === ctx.actor.id) throw new CommandError('conflict', 'You cannot remove yourself. Ask another administrator.');
    const all = await members(ctx);
    if (lastAdmin(all, m)) throw new CommandError('conflict', m.name + ' is the only administrator. Make someone else an administrator first.');
    if (rules.transferDesk === m.name) throw new CommandError('conflict', m.name + ' is the renewal desk for handovers in Rules. Choose someone else there first.');
    if (rules.transferBackup === m.name) throw new CommandError('conflict', m.name + ' is the handover backup in Rules. Choose someone else, or no backup, there first.');
    const owned = await store.list('policy', { where: { agent: m.name } });
    let to: StaffMember | undefined;
    if (a.reassignTo) {
      to = all.find(x => x.active && x.name === a.reassignTo && x.id !== m.id);
      if (!to) throw new CommandError('bad_request', 'Choose a person on the team to take over ' + m.name + '\'s customers.');
    }
    if (owned.length && !to) {
      throw new CommandError('conflict', m.name + ' still owns ' + owned.length + (owned.length === 1 ? ' customer' : ' customers') + '. Choose who takes them over.');
    }
    if (to) {
      for (const p of owned) { p.agent = to.name; await store.put('policy', p.no, p); }
      for (const l of await store.list('lead', { where: { agent: m.name } })) { l.agent = to.name; await store.put('lead', l.id, l); }
    }
    m.active = false; m.away = false; m.removedAt = istIso(ctx.now);
    await store.put('teamMember', m.id, m);
    await mirrorIntoRules(ctx);
    ctx.audit('team', 'Removed ' + m.name + ' from the team.' + (to && owned.length ? ' Their ' + owned.length + (owned.length === 1 ? ' customer now belongs' : ' customers now belong') + ' to ' + to.name + '.' : ''));
    return { member: m, reassigned: to ? owned.length : 0 };
  },
});

export const setAway = defineCommand({
  name: 'team.setAway',
  summary: 'Mark a person away or in (yourself, or anyone if you are the administrator)',
  allow: 'any',
  schema: z.object({ id: z.string().min(1), away: z.boolean() }),
  async run(ctx, a) {
    const m = await mustMember(ctx, a.id);
    const self = m.id === ctx.actor.id;
    if (!self && !can(ctx.actor.role, 'setAwayOthers')) throw new CommandError('forbidden', 'You can mark only yourself away or in. Ask the administrator to change it for someone else.');
    if (m.away === a.away) return { member: m, changed: false };
    m.away = a.away;
    await ctx.store.put('teamMember', m.id, m);
    const team = await loadTeam(ctx.store, ctx.rules);
    ctx.audit('away', (self ? 'Marked themselves ' : 'Marked ' + m.name + ' ')
      + (m.away ? 'away. Handovers for their customers go to ' + backupFor(team, ctx.rules, m.name) + '.' : 'in.'));
    return { member: m, changed: true };
  },
});

export const teamCommands = [addMember, updateMember, linkAccount, removeMember, setAway];
