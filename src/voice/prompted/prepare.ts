/* Gathering what a prompted call needs before anyone is dialled: the agent's API connections and a chat model.

   This is async (the connections are read from the store), while the kernel's CreateDialogue is not, so the
   runtime does it in start(), before it dials, and keeps the result for the dialogue it creates when the call
   is answered. When no model can be had, the call is reported as failed with NO_MODEL_REASON and nobody is
   dialled. */
import type { ConnectionDoc, ResolvedAgent } from '../../core/agents/types.js';
import type { ToolChat, ToolRunner } from './contracts.js';
import { NO_MODEL_REASON } from './dialogue.js';

export interface PromptedSetup {
  /** the connections with these ids that exist (wiring reads them from the store) */
  loadConnections?: (ids: string[]) => Promise<ConnectionDoc[]>;
  /** the chat model for this agent: from its own connection of kind llm, else the server's; null when none */
  chatFor?: (agent: ResolvedAgent, llm: ConnectionDoc | null) => ToolChat | null;
  /** runs the agent's connections as tools */
  toolRunner?: ToolRunner;
}

export interface PreparedPrompted { chat: ToolChat; tools: ToolRunner; connections: ConnectionDoc[]; missing: string[] }

/** a model or tool part a prompted call could not get; the message is what the call record shows */
export class PromptedSetupError extends Error {
  constructor(message: string) { super(message); this.name = 'PromptedSetupError'; }
}

/** answers every tool call with "not connected", for a server whose integrations are not wired */
export const unconnectedTools: ToolRunner = {
  async run() { return { ok: false, status: null, ms: 0, error: 'API connections are not connected on this server' }; },
};

export function isPrompted(agent: ResolvedAgent | undefined): agent is ResolvedAgent {
  return !!agent && agent.config?.overview?.mode === 'prompted';
}

export async function preparePrompted(agent: ResolvedAgent, setup: PromptedSetup): Promise<PreparedPrompted> {
  const cfg = agent.config;
  const llmId = cfg.voice.llm.connectionId.trim();
  const toolIds = [...new Set(cfg.tools.connectionIds.filter(Boolean))];
  const ids = [...new Set([...toolIds, ...(llmId ? [llmId] : [])])];
  let docs: ConnectionDoc[] = [];
  if (ids.length) {
    if (!setup.loadConnections) {
      if (llmId) throw new PromptedSetupError('The language model connection of this agent cannot be read on this server.');
    } else {
      try { docs = await setup.loadConnections(ids); } catch (e) {
        throw new PromptedSetupError('The API connections of this agent could not be read: ' + (e instanceof Error ? e.message : String(e)));
      }
    }
  }
  let llm: ConnectionDoc | null = null;
  if (llmId) {
    llm = docs.find((d) => d.id === llmId) ?? null;
    if (!llm) throw new PromptedSetupError('The language model connection of this agent (' + llmId + ') no longer exists. Choose another under Voice and models.');
    if (llm.kind !== 'llm') throw new PromptedSetupError('The connection ' + llm.name + ' is not a language model. Choose one of kind Language model under Voice and models.');
  }
  let chat: ToolChat | null = null;
  try { chat = setup.chatFor?.(agent, llm) ?? null; } catch (e) {
    throw new PromptedSetupError('The language model of this agent could not be set up: ' + (e instanceof Error ? e.message : String(e)));
  }
  if (!chat) throw new PromptedSetupError(NO_MODEL_REASON);
  const connections = docs.filter((d) => toolIds.includes(d.id) && d.kind === 'http');
  const missing = toolIds.filter((id) => !connections.some((c) => c.id === id));
  return { chat, tools: setup.toolRunner ?? unconnectedTools, connections, missing };
}
