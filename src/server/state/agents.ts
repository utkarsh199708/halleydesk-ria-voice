/* The agent builder's part of GET /api/state: the agents with their checks, changes and last-week figures, the API
   connections without their secrets, and the catalog of what can be chosen. Administrators and the renewal desk see
   agents and connections (the desk read only); a POSP gets empty lists. */
import type { AgentConfig } from '../../core/agents/types.js';
import { maskPhoneNumbers } from '../vault.js';
import { promptGuardrailsView } from '../../voice/prompted/guardrails.js';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Actor, Store } from '../../core/kernel.js';
import type { CallRecord, Policy, Rules } from '../../core/types.js';
import {
  agentCatalog, agentIssues, agentLangs, diffSections, usesConnection, versionId,
  type AgentCatalog, type AgentVersionDoc, type AgentView, type ConnectionView,
} from '../../core/agents/index.js';
import { SARVAM_TTS_LANGS } from '../../voice/providers/sarvam/languages.js';
import { SARVAM_PRICES_NOV_2026 } from '../../voice/providers/sarvam/prices.js';
import { loadPack } from '../../voice/offline/pack.js';
import type { AppConfig } from '../contracts.js';
import { LIST_PRICES } from './prices.js';

/** what the state needs to know of the server's settings for the builder */
export interface AgentEnv {
  /** the server has its own language model (LLM_BASE_URL, LLM_API_KEY, LLM_MODEL) */
  serverLlm: boolean;
  serverLlmModel?: string;
  speech: AgentCatalog['speech'];
}
export const NO_AGENT_ENV: AgentEnv = { serverLlm: false, speech: 'none' };

export function agentEnvOf(config: Pick<AppConfig, 'voice'>): AgentEnv {
  const v = config.voice;
  const llm = v.llm && v.llm.apiKey ? v.llm : undefined;
  const speech: AgentCatalog['speech'] = v.mode !== 'native' ? 'none' : v.speech === 'offline' ? 'offline' : v.sarvamApiKey ? 'sarvam' : 'none';
  return { serverLlm: !!llm, ...(llm ? { serverLlmModel: llm.model } : {}), speech };
}

/* the languages recorded in the voice pack, read once */
let recorded: string[] | null = null;
function recordedLangs(): string[] {
  if (recorded) return recorded;
  const dir = ['../../web/dist/voice', '../../../src/web/dist/voice', '../../../web-src/voice']
    .map((rel) => fileURLToPath(new URL(rel, import.meta.url)))
    .find((d) => existsSync(join(d, 'index.json')));
  const loaded = dir ? loadPack(dir) : null;
  recorded = loaded && loaded.ok ? [...loaded.pack.langs.entries()].filter(([, l]) => l.clips.size > 0).map(([k]) => k) : [];
  return recorded;
}

const DAY_MS = 86_400_000;

export interface AgentStateInput {
  store: Store; rules: Rules; actor: Actor; now: Date;
  policies: readonly Policy[]; calls: readonly CallRecord[];
  env: AgentEnv;
}

export async function agentState(i: AgentStateInput): Promise<{ agents: AgentView[]; integrations: ConnectionView[]; agentCatalog: AgentCatalog }> {
  const langs = await agentLangs({ store: i.store, rules: i.rules }, i.policies);
  const agentCatalogView = agentCatalog({
    langs,
    voiceLangs: { sarvam: SARVAM_TTS_LANGS, recorded: recordedLangs() },
    serverLlm: i.env.serverLlm,
    ...(i.env.serverLlmModel ? { serverLlmModel: i.env.serverLlmModel } : {}),
    speech: i.env.speech,
    prices: {
      /* the server's list price of Sarvam speech to text (one rate for its models); Bulbul by model where the table has it */
      sttPerMinute: { 'saaras:v3': LIST_PRICES.sttPerMinute, 'saaras:v4': LIST_PRICES.sttPerMinute, 'saarika:v2.5': LIST_PRICES.sttPerMinute },
      ttsPer1000Chars: { ...SARVAM_PRICES_NOV_2026.ttsPer1000Chars },
    },
    names: { agent: i.rules.agentName || 'Ria', company: i.rules.brokerName },
  });
  /* the rules added to every prompt, shown read-only in the Prompt section (the same text the voice runtime sends) */
  Object.assign(agentCatalogView, { guardrails: promptGuardrailsView().rules });
  if (i.actor.role !== 'admin' && i.actor.role !== 'desk') return { agents: [], integrations: [], agentCatalog: agentCatalogView };

  const [docs, versions, connections] = await Promise.all([i.store.list('agent'), i.store.list('agentVersion'), i.store.list('connection')]);
  const byAgent = new Map<string, AgentVersionDoc[]>();
  for (const v of versions) { const l = byAgent.get(v.agentId); if (l) l.push(v); else byAgent.set(v.agentId, [v]); }
  const checkCtx = { langs, connections: connections.map(c => ({ id: c.id, name: c.name, kind: c.kind })), serverLlm: i.env.serverLlm };

  const since = i.now.getTime() - 7 * DAY_MS;
  const stats = new Map<string, AgentView['stats']>();
  for (const c of i.calls) {
    if (!c.agentId || Date.parse(c.at) < since) continue;
    const s = stats.get(c.agentId) ?? { calls: 0, connected: 0, transferred: 0 };
    s.calls += 1;
    if (c.connected) s.connected += 1;
    if (c.outcome === 'transferred_to_human' || !!c.result?.handover) s.transferred += 1;
    stats.set(c.agentId, s);
  }

  const agents: AgentView[] = docs.map((a) => {
    const own = (byAgent.get(a.id) ?? []).sort((x, y) => y.version - x.version);
    const liveDoc = a.liveVersion != null ? own.find(v => v.id === versionId(a.id, a.liveVersion!)) ?? null : null;
    const live = liveDoc ? liveDoc.config : null;
    return {
      id: a.id, status: a.status, draft: hideTeamNumber(a.draft), draftRev: a.draftRev, draftEditedAt: a.draftEditedAt, draftEditedBy: a.draftEditedBy,
      liveVersion: a.liveVersion, lastVersion: a.lastVersion, live: live ? hideTeamNumber(live) : null,
      versions: own.map(v => ({ version: v.version, publishedAt: v.publishedAt, publishedBy: v.publishedBy, note: v.note })),
      issues: agentIssues(a.draft, checkCtx),
      changed: live ? diffSections(live, a.draft) : [],
      stats: stats.get(a.id) ?? { calls: 0, connected: 0, transferred: 0 },
    };
  }).sort((x, y) => (x.status === y.status ? x.draft.overview.name.localeCompare(y.draft.overview.name) : x.status === 'active' ? -1 : 1));

  const integrations: ConnectionView[] = connections.map(({ secretSealed, ...c }) => {
    const usedBy: ConnectionView['usedBy'] = [];
    for (const a of agents) {
      if (usesConnection(a.draft, c.id) || (a.live && usesConnection(a.live, c.id))) usedBy.push({ agentId: a.id, name: a.draft.overview.name });
    }
    return { ...c, secretSet: !!secretSealed, usedBy };
  }).sort((x, y) => x.name.localeCompare(y.name));

  return { agents, integrations, agentCatalog: agentCatalogView };
}

/** the transfer team number is shown hidden like every number the screens get (agents.update keeps the stored one
    when the hidden form comes back unchanged) */
function hideTeamNumber(c: AgentConfig): AgentConfig {
  const n = c.transfer.number;
  return n ? { ...c, transfer: { ...c.transfer, number: maskPhoneNumbers(n) } } : c;
}
