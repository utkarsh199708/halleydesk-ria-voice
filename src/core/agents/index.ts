/* The agent builder's core: catalog, configuration, checks, resolution for calls, and its commands. */
import type { CommandDef } from '../kernel.js';
import { agentCommands } from './commands.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the registry holds commands of every argument type
export const commands: CommandDef<any, any>[] = agentCommands;

export { agentCatalog, BUILTIN_VARS, BUILTIN_VAR_KEYS, PURPOSE_LABELS, MODE_INFO } from './catalog.js';
export type { CatalogLang, CatalogOptions } from './catalog.js';
export { defaultAgentConfig, applyPatch, diffSections, templateVars, fillTemplate, stableJson, DEFAULT_OPENING } from './config.js';
export { agentIssues, hasAiDisclosure, fixList } from './checks.js';
export type { CheckContext } from './checks.js';
export { agentLangs } from './langs.js';
export { checkContext, connectionUsers, usesConnection } from './commands.js';
export { defaultAgentFor, agentConfigFor, liveVersionOf, builtinValues, inputValues, resolvedAgent, versionId } from './resolve.js';
export { sampleAgents, SAMPLE_CONNECTION_URL } from './sample.js';
export * from './types.js';
