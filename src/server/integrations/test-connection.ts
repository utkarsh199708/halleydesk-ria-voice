/* The Test button of a connection: one real request with sample values.
   An http connection is called with every parameter filled ('sample', 1, true). A language-model
   connection (kind llm) is asked for a five-token chat completion at <base URL>/chat/completions
   with its model, which checks the address, the key and the model name together. */
import type { ConnectionFields } from '../../core/agents/types.js';
import type { ExecConnection, ExecResult, HttpExecutor } from './http-tool.js';

export function sampleArgs(params: ConnectionFields['params']): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const p of params) out[p.key] = p.type === 'number' ? 1 : p.type === 'boolean' ? true : 'sample';
  return out;
}

export async function testConnection(executor: HttpExecutor, conn: ExecConnection, plainSecret?: string): Promise<ExecResult> {
  const secret = plainSecret ? { plainSecret } : {};
  if (conn.kind === 'llm') {
    if (!conn.model.trim()) return { ok: false, status: null, ms: 0, body: null, text: '', detail: 'Give the model name, then test again.', refused: true };
    const url = conn.url.replace(/\/+$/, '') + '/chat/completions';
    const body = JSON.stringify({ model: conn.model, messages: [{ role: 'user', content: 'Reply with the word OK.' }], max_tokens: 5, temperature: 0 });
    return executor.run({ ...conn, url, method: 'POST', params: [] }, {}, { ...secret, jsonBody: body });
  }
  return executor.run(conn, sampleArgs(conn.params), secret);
}
