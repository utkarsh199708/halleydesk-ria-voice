/* The command registry: every command of every area, by name. Owned by the lead.
   The HTTP layer exposes each one as POST /api/cmd/<name>. */
import type { CommandDef } from './kernel.js';
import { commands as callCommands } from './calls/index.js';
import { commands as peopleCommands } from './people/index.js';
import { commands as complianceCommands } from './compliance/index.js';
import { commands as dataCommands } from './data/index.js';
import { commands as agentCommands } from './agents/index.js';

export const commands: CommandDef<any, any>[] = [
  ...callCommands,
  ...peopleCommands,
  ...complianceCommands,
  ...dataCommands,
  ...agentCommands,
] as CommandDef<any, any>[];

const byName = new Map<string, CommandDef<any, any>>();
for (const c of commands) {
  if (byName.has(c.name)) throw new Error('Two commands share the name ' + c.name);
  byName.set(c.name, c);
}

export function commandByName(name: string): CommandDef<any, any> | undefined {
  return byName.get(name);
}
