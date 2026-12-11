/* Commands of the agent builder: agents (draft, publish, roll back, discard, duplicate, archive) and the API
   connections they use. Only an administrator changes them. Secrets of connections are sealed with the server's
   key before they are stored and never come back out of a command. */
import { z } from 'zod';
import { CommandError, defineCommand, type CommandDef, type Ctx } from '../kernel.js';
import { istIso } from '../time.js';
import { agentIssues, fixList, type CheckContext } from './checks.js';
import { applyPatch, defaultAgentConfig, diffSections } from './config.js';
import { agentLangs } from './langs.js';
import { versionId } from './resolve.js';
import {
  AGENT_MODES, AGENT_PURPOSES, agentConfigSchema, agentPatchSchema, connectionFieldsSchema,
  type AgentConfig, type AgentDoc, type AgentPatch, type AgentSection, type AgentVersionDoc, type ConnectionDoc, type ConnectionFields,
} from './types.js';

const SECTION_WORDS: Record<AgentSection, string> = {
  overview: 'overview', voice: 'languages and voice', inputs: 'inputs', script: 'script', conversation: 'conversation',
  tools: 'tools', transfer: 'transfer', afterCall: 'after the call',
};
const id40 = z.string().min(1).max(40);
/* a schema whose defaults fill fields that are optional on the way in: the command sees the parsed (output) type */
const parsedAs = <T>(s: z.ZodTypeAny): z.ZodType<T> => s as unknown as z.ZodType<T>;
const nameText = z.string().trim().min(1, 'Give it a name').max(60);

async function getAgent(ctx: Ctx, id: string): Promise<AgentDoc> {
  const a = await ctx.store.get('agent', id);
  if (!a) throw new CommandError('not_found', 'There is no agent ' + id + '. Reload the Agents screen.');
  return a;
}
async function getConnection(ctx: Ctx, id: string): Promise<ConnectionDoc> {
  const c = await ctx.store.get('connection', id);
  if (!c) throw new CommandError('not_found', 'There is no API connection ' + id + '. Reload the Integrations screen.');
  return c;
}
const nameOf = (a: AgentDoc): string => a.draft.overview.name;

/** no two active agents share a name, so the Activity screen and the call records say which one was meant */
async function nameFree(ctx: Ctx, name: string, except?: string): Promise<void> {
  const want = name.trim().toLowerCase();
  const clash = (await ctx.store.list('agent')).find(a => a.id !== except && a.status === 'active' && nameOf(a).trim().toLowerCase() === want);
  if (clash) throw new CommandError('conflict', 'There is already an agent called ' + nameOf(clash) + '. Choose another name.');
}

/** the checks as publish runs them; whether the server has a language model is only a warning, so it is not needed */
export async function checkContext(ctx: Pick<Ctx, 'store' | 'rules'>, serverLlm = true): Promise<CheckContext> {
  const [langs, connections] = await Promise.all([agentLangs(ctx), ctx.store.list('connection')]);
  return { langs, connections: connections.map(c => ({ id: c.id, name: c.name, kind: c.kind })), serverLlm };
}

async function newAgent(ctx: Ctx, draft: AgentConfig): Promise<AgentDoc> {
  const id = 'ag-' + (await ctx.store.nextId('agent'));
  const at = istIso(ctx.now);
  const doc: AgentDoc = {
    id, status: 'active', draft, draftRev: 1, draftEditedAt: at, draftEditedBy: ctx.actor.name,
    liveVersion: null, lastVersion: 0, createdAt: at, createdBy: ctx.actor.name,
  };
  await ctx.store.put('agent', id, doc);
  return doc;
}

async function saveDraft(ctx: Ctx, a: AgentDoc, draft: AgentConfig): Promise<number> {
  a.draft = draft;
  a.draftRev += 1;
  a.draftEditedAt = istIso(ctx.now);
  a.draftEditedBy = ctx.actor.name;
  await ctx.store.put('agent', a.id, a);
  return a.draftRev;
}

/* ---------- agents ---------- */

export const createAgent = defineCommand({
  name: 'agents.create',
  summary: 'Add a voice agent (administrator)',
  allow: ['admin'],
  schema: z.object({ name: nameText, purpose: z.enum(AGENT_PURPOSES), mode: z.enum(AGENT_MODES), fromAgentId: id40.optional() }),
  async run(ctx, a): Promise<{ id: string }> {
    await nameFree(ctx, a.name);
    let draft: AgentConfig;
    if (a.fromAgentId) {
      const from = await getAgent(ctx, a.fromAgentId);
      draft = agentConfigSchema.parse({ ...structuredClone(from.draft), overview: { ...from.draft.overview, name: a.name, purpose: a.purpose, mode: a.mode, isDefault: false } });
    } else {
      const rules = ctx.rules.languages;
      const langs = rules.default ? [rules.default] : undefined;
      draft = defaultAgentConfig(a.purpose, a.mode, a.name, langs ? { langs } : {});
    }
    const doc = await newAgent(ctx, draft);
    ctx.audit('agent', 'Added the agent ' + a.name + (a.fromAgentId ? ', starting from a copy of another agent' : '') + '. It is a draft until it is published.');
    return { id: doc.id };
  },
});

export const updateAgent = defineCommand({
  name: 'agents.update',
  summary: 'Save changes to an agent\'s draft (administrator)',
  allow: ['admin'],
  schema: parsedAs<{ id: string; rev: number; patch: AgentPatch }>(z.object({ id: id40, rev: z.number().int().min(0), patch: agentPatchSchema })),
  async run(ctx, a): Promise<{ rev: number }> {
    const doc = await getAgent(ctx, a.id);
    if (doc.status === 'archived') throw new CommandError('blocked', nameOf(doc) + ' is archived. Restore it before changing it.');
    if (a.rev !== doc.draftRev) {
      throw new CommandError('conflict', doc.draftEditedBy + ' saved changes to ' + nameOf(doc) + ' after you opened it. Reload the agent to see them, then make your changes again.', { rev: doc.draftRev });
    }
    const next = keepHiddenTeamNumber(applyPatch(doc.draft, a.patch), doc.draft);
    const changed = diffSections(doc.draft, next);
    if (!changed.length) return { rev: doc.draftRev };
    if (changed.includes('overview') && next.overview.name.trim().toLowerCase() !== nameOf(doc).trim().toLowerCase()) await nameFree(ctx, next.overview.name, doc.id);
    const was = nameOf(doc);
    const rev = await saveDraft(ctx, doc, next);
    ctx.audit('agent', 'Changed the draft of ' + (was !== next.overview.name ? was + ' (now ' + next.overview.name + ')' : was) + ': ' + changed.map(s => SECTION_WORDS[s]).join(', ') + '.');
    return { rev };
  },
});

export const publishAgent = defineCommand({
  name: 'agents.publish',
  summary: 'Publish an agent\'s draft as its new live version (administrator)',
  allow: ['admin'],
  schema: z.object({ id: id40, note: z.string().trim().max(300).optional() }),
  async run(ctx, a): Promise<{ version: number }> {
    const doc = await getAgent(ctx, a.id);
    if (doc.status === 'archived') throw new CommandError('blocked', nameOf(doc) + ' is archived. Restore it before publishing.');
    const issues = agentIssues(doc.draft, await checkContext(ctx));
    if (issues.some(i => i.level === 'fix')) {
      throw new CommandError('blocked', nameOf(doc) + ' cannot be published yet. Fix these first: ' + fixList(issues), { issues: issues.filter(i => i.level === 'fix') });
    }
    if (doc.liveVersion != null) {
      const live = await ctx.store.get('agentVersion', versionId(doc.id, doc.liveVersion));
      if (live && !diffSections(live.config, doc.draft).length) {
        throw new CommandError('blocked', 'The draft of ' + nameOf(doc) + ' is the same as live version ' + doc.liveVersion + '. Change something before publishing.');
      }
    }
    const version = doc.lastVersion + 1;
    const v: AgentVersionDoc = {
      id: versionId(doc.id, version), agentId: doc.id, version, config: structuredClone(doc.draft),
      publishedAt: istIso(ctx.now), publishedBy: ctx.actor.name, note: a.note ?? '',
    };
    await ctx.store.put('agentVersion', v.id, v);
    doc.lastVersion = version;
    doc.liveVersion = version;
    await ctx.store.put('agent', doc.id, doc);
    ctx.audit('agent', 'Published ' + nameOf(doc) + ' version ' + version + (a.note ? ': ' + a.note : '') + '. Calls use it from now on.');
    return { version };
  },
});

export const rollbackAgent = defineCommand({
  name: 'agents.rollback',
  summary: 'Make an earlier published version of an agent live again (administrator)',
  allow: ['admin'],
  schema: z.object({ id: id40, version: z.number().int().min(1) }),
  async run(ctx, a): Promise<{ liveVersion: number }> {
    const doc = await getAgent(ctx, a.id);
    const v = await ctx.store.get('agentVersion', versionId(doc.id, a.version));
    if (!v) throw new CommandError('not_found', nameOf(doc) + ' has no version ' + a.version + '. Choose one of its published versions.');
    if (doc.liveVersion === a.version) return { liveVersion: a.version };
    if (doc.status === 'archived') throw new CommandError('blocked', nameOf(doc) + ' is archived. Restore it before choosing its live version.');
    /* an API connection the older version uses may have been removed since (removal checks only the draft and the
       live version): such a version cannot run, so it is not made live */
    const missing: string[] = [];
    for (const id of connectionIdsOf(v.config)) if (!(await ctx.store.get('connection', id))) missing.push(id);
    if (missing.length) {
      throw new CommandError('blocked', 'Version ' + a.version + ' of ' + nameOf(doc) + ' uses ' + (missing.length > 1 ? 'API connections that were' : 'an API connection that was') +
        ' removed since (' + missing.join(', ') + '), so it cannot be made live. Choose another version, or change the draft and publish it.', { missing });
    }
    const was = doc.liveVersion;
    doc.liveVersion = a.version;
    await ctx.store.put('agent', doc.id, doc);
    ctx.audit('agent', 'Made version ' + a.version + ' of ' + nameOf(doc) + ' live again' + (was != null ? ' (it was version ' + was + ')' : '') + '. The draft is unchanged.');
    return { liveVersion: a.version };
  },
});

export const discardDraft = defineCommand({
  name: 'agents.discard',
  summary: 'Throw away the draft changes of an agent and start again from its live version (administrator)',
  allow: ['admin'],
  schema: z.object({ id: id40 }),
  async run(ctx, a): Promise<{ rev: number }> {
    const doc = await getAgent(ctx, a.id);
    if (doc.liveVersion == null) throw new CommandError('blocked', nameOf(doc) + ' has never been published, so there is no live version to go back to.');
    const live = await ctx.store.get('agentVersion', versionId(doc.id, doc.liveVersion));
    if (!live) throw new CommandError('blocked', 'The live version of ' + nameOf(doc) + ' could not be found. Publish the agent again.');
    if (!diffSections(live.config, doc.draft).length) return { rev: doc.draftRev };
    const rev = await saveDraft(ctx, doc, structuredClone(live.config));
    ctx.audit('agent', 'Discarded the draft changes of ' + nameOf(doc) + '; the draft is live version ' + live.version + ' again.');
    return { rev };
  },
});

export const duplicateAgent = defineCommand({
  name: 'agents.duplicate',
  summary: 'Copy an agent\'s draft into a new agent (administrator)',
  allow: ['admin'],
  schema: z.object({ id: id40, name: nameText }),
  async run(ctx, a): Promise<{ id: string }> {
    const from = await getAgent(ctx, a.id);
    await nameFree(ctx, a.name);
    const draft = agentConfigSchema.parse({ ...structuredClone(from.draft), overview: { ...from.draft.overview, name: a.name, isDefault: false } });
    const doc = await newAgent(ctx, draft);
    ctx.audit('agent', 'Copied ' + nameOf(from) + ' into a new agent, ' + a.name + '. It is a draft until it is published.');
    return { id: doc.id };
  },
});

export const archiveAgent = defineCommand({
  name: 'agents.archive',
  summary: 'Archive an agent, or restore it (administrator)',
  allow: ['admin'],
  schema: z.object({ id: id40, archived: z.boolean() }),
  async run(ctx, a): Promise<Record<string, never>> {
    const doc = await getAgent(ctx, a.id);
    const status = a.archived ? 'archived' : 'active';
    if (doc.status === status) return {};
    if (!a.archived) await nameFree(ctx, nameOf(doc), doc.id);
    doc.status = status;
    await ctx.store.put('agent', doc.id, doc);
    ctx.audit('agent', a.archived ? 'Archived ' + nameOf(doc) + '. No call uses it until it is restored.' : 'Restored ' + nameOf(doc) + '.');
    return {};
  },
});

/* ---------- API connections ---------- */

const secretText = z.string().min(1, 'The secret is empty').max(4000);

function sealOrRefuse(ctx: Ctx, secret: string): string {
  if (!ctx.secrets) throw new CommandError('blocked', 'This server cannot store secrets: its data key is not available. Ask whoever runs the server to set DATA_KEY, then try again.');
  return ctx.secrets.seal(secret);
}

/** a connection's own checks: its name is free, and a sign-in that needs a header name has one */
async function checkFields(ctx: Ctx, f: ConnectionFields, except?: string): Promise<void> {
  const want = f.name.trim().toLowerCase();
  const clash = (await ctx.store.list('connection')).find(c => c.id !== except && c.name.trim().toLowerCase() === want);
  if (clash) throw new CommandError('conflict', 'There is already an API connection called ' + clash.name + '. Choose another name.');
  if (f.auth.type === 'header' && !f.auth.headerName.trim()) throw new CommandError('bad_request', 'Give the name of the header the key goes in, for example api-subscription-key.');
}

/** the agents (draft or live version) that use a connection, with where */
export async function connectionUsers(store: Ctx['store'], connectionId: string): Promise<Array<{ agentId: string; name: string; where: 'draft' | 'live'; version: number | null; archived: boolean }>> {
  const out: Array<{ agentId: string; name: string; where: 'draft' | 'live'; version: number | null; archived: boolean }> = [];
  for (const a of await store.list('agent')) {
    const archived = a.status === 'archived';
    if (usesConnection(a.draft, connectionId)) out.push({ agentId: a.id, name: a.draft.overview.name, where: 'draft', version: null, archived });
    if (a.liveVersion != null) {
      const v = await store.get('agentVersion', versionId(a.id, a.liveVersion));
      if (v && usesConnection(v.config, connectionId)) out.push({ agentId: a.id, name: a.draft.overview.name, where: 'live', version: a.liveVersion, archived });
    }
  }
  return out;
}

/** every API connection a configuration names */
export function connectionIdsOf(c: AgentConfig): string[] {
  return [...new Set([c.voice.llm.connectionId, c.inputs.callStartApi.connectionId, c.afterCall.sendToConnectionId, ...c.tools.connectionIds].filter(Boolean))];
}

export function usesConnection(c: AgentConfig, id: string): boolean {
  return c.voice.llm.connectionId === id || c.inputs.callStartApi.connectionId === id || c.afterCall.sendToConnectionId === id || c.tools.connectionIds.includes(id);
}

export const createConnection = defineCommand({
  name: 'connections.create',
  summary: 'Add an API connection (administrator)',
  allow: ['admin'],
  schema: parsedAs<{ fields: ConnectionFields; secret?: string }>(z.object({ fields: connectionFieldsSchema, secret: secretText.optional() })),
  async run(ctx, a): Promise<{ id: string }> {
    await checkFields(ctx, a.fields);
    const sealed = a.secret ? sealOrRefuse(ctx, a.secret) : null;
    const id = 'cn-' + (await ctx.store.nextId('connection'));
    const at = istIso(ctx.now);
    const doc: ConnectionDoc = { ...a.fields, id, secretSealed: sealed, createdAt: at, createdBy: ctx.actor.name, updatedAt: at, lastTest: null };
    await ctx.store.put('connection', id, doc);
    ctx.audit('agent', 'Added the API connection ' + a.fields.name + (sealed ? ', with its secret stored sealed' : '') + '.');
    return { id };
  },
});

export const updateConnection = defineCommand({
  name: 'connections.update',
  summary: 'Change an API connection (administrator)',
  allow: ['admin'],
  schema: parsedAs<{ id: string; fields: ConnectionFields; secret?: string | null }>(z.object({ id: id40, fields: connectionFieldsSchema, secret: secretText.nullable().optional() })),
  async run(ctx, a): Promise<Record<string, never>> {
    const doc = await getConnection(ctx, a.id);
    await checkFields(ctx, a.fields, doc.id);
    const secretSealed = a.secret === undefined ? doc.secretSealed : a.secret === null ? null : sealOrRefuse(ctx, a.secret);
    const was = doc.name;
    const next: ConnectionDoc = { ...doc, ...a.fields, secretSealed, updatedAt: istIso(ctx.now) };
    await ctx.store.put('connection', doc.id, next);
    const secretWords = a.secret === undefined ? '' : a.secret === null ? ' Its secret was removed.' : ' A new secret was stored sealed.';
    ctx.audit('agent', 'Changed the API connection ' + was + (was !== a.fields.name ? ' (now ' + a.fields.name + ')' : '') + '.' + secretWords);
    return {};
  },
});

export const removeConnection = defineCommand({
  name: 'connections.remove',
  summary: 'Remove an API connection no agent uses (administrator)',
  allow: ['admin'],
  schema: z.object({ id: id40 }),
  async run(ctx, a): Promise<Record<string, never>> {
    const doc = await getConnection(ctx, a.id);
    const users = await connectionUsers(ctx.store, doc.id);
    if (users.length) {
      const words = users.map(u => u.name + (u.where === 'draft' ? ' (draft)' : ' (live version ' + u.version + ')') + (u.archived ? ', archived' : ''));
      throw new CommandError('blocked', doc.name + ' is used by ' + words.join(', ') + '. Take it out of ' + (users.length > 1 ? 'those agents' : 'that agent') + ' and publish, then remove it.', { usedBy: users });
    }
    await ctx.store.remove('connection', doc.id);
    ctx.audit('agent', 'Removed the API connection ' + doc.name + '.');
    return {};
  },
});

const testSchema = z.object({
  at: z.string().min(1).max(40), ok: z.boolean(), status: z.number().int().min(0).max(999).nullable(),
  ms: z.number().min(0).max(600_000), detail: z.string().max(500),
});

export const recordConnectionTest = defineCommand({
  name: 'connections.recordTest',
  summary: 'Keep the result of testing an API connection (server only)',
  allow: [],
  schema: z.object({ id: id40, test: testSchema }),
  async run(ctx, a): Promise<Record<string, never>> {
    if (ctx.actor.role !== 'system') throw new CommandError('forbidden', 'Only the server records connection tests. Use Test on the Integrations screen.');
    const doc = await getConnection(ctx, a.id);
    doc.lastTest = { ...a.test, ms: Math.round(a.test.ms) };
    await ctx.store.put('connection', doc.id, doc);
    ctx.audit('agent', 'Tested the API connection ' + doc.name + ': ' + (a.test.ok ? 'it answered' : 'it failed') + (a.test.status != null ? ' with status ' + a.test.status : '') + ' in ' + Math.round(a.test.ms) + ' ms.');
    return {};
  },
});

export const agentCommands: CommandDef<any, any>[] = [
  createAgent, updateAgent, publishAgent, rollbackAgent, discardDraft, duplicateAgent, archiveAgent,
  createConnection, updateConnection, removeConnection, recordConnectionTest,
] as CommandDef<any, any>[];

/* The screens get the team number hidden (98XXX XX000, +44XXXXXXX789); when that hidden form comes back unchanged
   with an edit to another field, the stored number stays. */
export function keepHiddenTeamNumber(next: AgentConfig, before: AgentConfig): AgentConfig {
  const sent = next.transfer.number, stored = before.transfer.number;
  if (!sent || !stored || !/X/i.test(sent)) return next;
  return matchesHidden(sent, stored) ? { ...next, transfer: { ...next.transfer, number: stored } } : next;
}
function matchesHidden(hidden: string, full: string): boolean {
  const h = hidden.replace(/[\s-]/g, '').toUpperCase();
  const tails = [full.replace(/[\s-]/g, ''), full.replace(/[\s-]/g, '').replace(/^\+91/, '')];
  return tails.some((f) => {
    const hh = h.startsWith('+') === f.startsWith('+') ? h : h.replace(/^\+91/, '');
    return hh.length === f.length && [...hh].every((ch, i) => ch === 'X' || ch === f[i]);
  });
}
