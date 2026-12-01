/* API connections made real: one executor for every request, built once from the configuration,
   and the three uses of it (tools of a prompted agent, inputs at call start, results after a
   call). The HTTP routes for testing a connection are in src/server/http/integrations-routes.ts. */
import type { Store } from '../../core/kernel.js';
import type { CallReport } from '../../core/kernel.js';
import type { ConnectionDoc } from '../../core/agents/types.js';
import { NotConfiguredError } from '../../voice/contracts.js';
import type { AppConfig } from '../contracts.js';
import { createAfterCallHook } from './after-call.js';
import type { CallStartDeps } from './call-start.js';
import { createGuardedFetch, createHttpExecutor, type ExecLog, type HttpExecutor } from './http-tool.js';
import { createToolRunner, type ToolRunner } from './tool-runner.js';

export { createHttpExecutor, createGuardedFetch, checkArgs, MAX_RESPONSE_BYTES, RefusedAddressError } from './http-tool.js';
export type { ExecConnection, ExecOptions, ExecResult, HttpExecutor, HttpExecutorDeps } from './http-tool.js';
export { createToolRunner, MAX_TOOL_RESULT_CHARS } from './tool-runner.js';
export type { ToolRunner, ToolRunResult } from './tool-runner.js';
export { applyCallStartInputs, builtinValues, fetchCallStartInputs, readPath } from './call-start.js';
export type { CallStartResult } from './call-start.js';
export { afterCallPayload, afterCallSigningKey, createAfterCallHook, findCallAgent, sendCallResults, signBody } from './after-call.js';
export type { AfterCallPayload } from './after-call.js';
export { blockedReason, isBlockedAddress } from './address-guard.js';


/* Sealed keys are opened with src/server/secrets.ts (createSecrets(dataKey).open), written by the agent
   builder's core owner. It is loaded by name at start so this module builds before that file exists; without
   it, a connection with a saved key answers that the key cannot be opened. */
export async function loadSecretOpener(dataKey: string | undefined): Promise<(sealed: string) => string> {
  const spec = '../secrets.js';
  let create: ((k: string) => { open(s: string): string }) | undefined;
  try {
    const mod = (await import(spec)) as { createSecrets?: (k: string) => { open(s: string): string } };
    create = typeof mod.createSecrets === 'function' ? mod.createSecrets : undefined;
  } catch { create = undefined; }
  if (!create || !dataKey) {
    const what = !dataKey ? 'DATA_KEY (needed to open saved connection keys)' : 'The key store for API connections (src/server/secrets.ts)';
    return () => { throw new NotConfiguredError(what); };
  }
  const secrets = create(dataKey);
  return (sealed) => secrets.open(sealed);
}

export interface IntegrationOptions {
  config: Pick<AppConfig, 'demo' | 'port' | 'publicUrl' | 'dataKey'>;
  log: ExecLog & { error(o: object, m?: string): void };
  /** a read of the records (the runner's read) */
  read<T>(fn: (store: Store) => Promise<T>): Promise<T>;
  now: () => Date;
  /** writes one Activity entry as the system (after-call failures) */
  record?: (text: string) => Promise<void>;
  /** default: loadSecretOpener(config.dataKey) */
  openSecret?: (sealed: string) => string;
  fetchImpl?: typeof fetch;
  resolveHost?: (host: string) => Promise<string[]>;
  sleep?: (ms: number) => Promise<void>;
}

export interface Integrations extends CallStartDeps {
  executor: HttpExecutor;
  /** what src/voice/prompted calls to run a tool */
  tools: ToolRunner;
  /** call once a finished call's record is saved; never throws */
  afterCall(r: CallReport): Promise<void>;
  loadConnection(id: string): Promise<ConnectionDoc | undefined>;
  /** opens a connection's sealed key (for the voice runtime's language-model connections) */
  openSecret(sealed: string): string;
  /** fetch under the executor's address rules, for a prompted agent's language-model connection */
  guardedFetch: typeof fetch;
}

/** where this server answers itself (the demo sample endpoint), and the host names that mean it */
export function selfAddress(config: Pick<AppConfig, 'port' | 'publicUrl'>): { selfBase: string; selfHosts: string[] } {
  let host = '';
  try { host = new URL(config.publicUrl).hostname; } catch { host = ''; }
  return { selfBase: 'http://127.0.0.1:' + config.port, selfHosts: host ? [host] : [] };
}

export async function createIntegrations(o: IntegrationOptions): Promise<Integrations> {
  const openSecret = o.openSecret ?? (await loadSecretOpener(o.config.dataKey));
  const executor = createHttpExecutor({
    openSecret, demo: o.config.demo, log: o.log, ...selfAddress(o.config),
    ...(o.fetchImpl ? { fetchImpl: o.fetchImpl } : {}), ...(o.resolveHost ? { resolveHost: o.resolveHost } : {}),
  });
  const loadConnection = (id: string) => o.read((s) => s.get('connection', id));
  const afterCall = o.config.dataKey
    ? createAfterCallHook({ executor, read: o.read, dataKey: o.config.dataKey, log: o.log, now: o.now, ...(o.record ? { record: o.record } : {}), ...(o.sleep ? { sleep: o.sleep } : {}) })
    : async () => undefined;
  const guardedFetch = createGuardedFetch({ demo: o.config.demo, ...(o.resolveHost ? { resolveHost: o.resolveHost } : {}), ...(o.fetchImpl ? { fetchImpl: o.fetchImpl } : {}) });
  return { executor, tools: createToolRunner({ executor, loadConnection }), afterCall, loadConnection, openSecret, guardedFetch };
}
