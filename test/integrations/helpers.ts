/* Fakes shared by the integration tests: a fetch that never touches the network, a resolver, a log,
   and connection records. */
import type { ConnectionDoc } from '../../src/core/agents/types.js';
import { createHttpExecutor, type HttpExecutorDeps } from '../../src/server/integrations/http-tool.js';

export interface SeenRequest { url: string; method: string; headers: Record<string, string>; body?: string }

export function fakeFetch(handler: (req: SeenRequest, signal: AbortSignal | undefined) => Response | Promise<Response>) {
  const seen: SeenRequest[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    const req: SeenRequest = {
      url: String(url), method: init?.method ?? 'GET',
      headers: { ...(init?.headers as Record<string, string> | undefined) },
      ...(typeof init?.body === 'string' ? { body: init.body } : {}),
    };
    seen.push(req);
    return handler(req, init?.signal ?? undefined);
  }) as typeof fetch;
  return { fetch: f, seen };
}

export const json = (v: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json', ...headers } });

export function memoryLog() {
  const lines: Array<{ level: string; o: object; m?: string }> = [];
  const at = (level: string) => (o: object, m?: string) => { lines.push({ level, o, m }); };
  return { log: { info: at('info'), warn: at('warn'), error: at('error'), debug: at('debug') }, lines, text: () => JSON.stringify(lines) };
}

/** 'sealed:<plain>' opens to <plain>; anything else does not open */
export const fakeOpen = (sealed: string): string => {
  if (!sealed.startsWith('sealed:')) throw new Error('cannot open');
  return sealed.slice('sealed:'.length);
};

export function connection(over: Partial<ConnectionDoc> = {}): ConnectionDoc {
  return {
    id: 'cn-1', name: 'Policy lookup', kind: 'http', description: '', method: 'GET', url: 'https://api.example.in/policy',
    headers: {}, auth: { type: 'none', headerName: '' }, timeoutMs: 3_000,
    params: [{ key: 'policy_no', type: 'string', required: true, description: '' }], model: '',
    secretSealed: null, createdAt: '2026-11-20T10:00:00+05:30', createdBy: 'Asha', updatedAt: '2026-11-20T10:00:00+05:30', lastTest: null,
    ...over,
  };
}

export const publicResolver = async () => ['93.184.216.34'];

export function executorWith(handler: Parameters<typeof fakeFetch>[0], over: Partial<HttpExecutorDeps> = {}) {
  const ff = fakeFetch(handler);
  const log = memoryLog();
  const ex = createHttpExecutor({ openSecret: fakeOpen, demo: false, fetchImpl: ff.fetch, resolveHost: publicResolver, log: log.log, ...over });
  return { ex, seen: ff.seen, log };
}
