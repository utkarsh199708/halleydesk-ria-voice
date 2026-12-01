/* API connections as tools of a prompted agent: the language model asks for a connection by id
   with arguments, and gets back a short text it can read. The answer is cut to 4,000 characters
   (a model turn has little room) and any phone number in it is masked, because what the model
   reads can end up in what Ria says and in the transcript. A full mobile number in the model's
   arguments is masked before the request is made. */
import type { ConnectionDoc } from '../../core/agents/types.js';
import { maskPhoneNumbers, scrubPhones } from '../vault.js';
import type { HttpExecutor } from './http-tool.js';

export const MAX_TOOL_RESULT_CHARS = 4_000;

export interface ToolRunResult {
  ok: boolean;
  /** compact JSON or text, at most 4,000 characters, phone numbers masked; on failure the plain sentence */
  result: string;
  /** the same in the shape src/voice/prompted reads: HTTP status, time taken, the answer or the error */
  status: number | null;
  ms: number;
  data?: unknown;
  error?: string;
}

/** matches the ToolRunner that src/voice/prompted (owner B) calls */
export interface ToolRunner {
  run(connectionId: string, args: Record<string, unknown>, opts?: { callId?: string }): Promise<ToolRunResult>;
}

export interface ToolRunnerDeps {
  executor: HttpExecutor;
  loadConnection(id: string): Promise<ConnectionDoc | undefined>;
}

/** at most `max` characters, with a marker saying it was cut */
export function clip(text: string, max = MAX_TOOL_RESULT_CHARS): string {
  if (text.length <= max) return text;
  const tail = ' …(cut)';
  return text.slice(0, max - tail.length) + tail;
}

export function createToolRunner(deps: ToolRunnerDeps): ToolRunner {
  return {
    async run(connectionId, args, opts = {}) {
      let conn: ConnectionDoc | undefined;
      try { conn = await deps.loadConnection(connectionId); } catch { conn = undefined; }
      if (!conn || conn.kind !== 'http') return { ok: false, result: 'This tool is not available.', status: null, ms: 0, error: 'This tool is not available.' };
      // the model's arguments may carry what the customer read out: a full mobile number never leaves the server
      const r = await deps.executor.run(conn, scrubPhones(args ?? {}), opts.callId ? { callId: opts.callId } : {});
      if (!r.ok) { const why = clip(maskPhoneNumbers(r.detail)); return { ok: false, result: why, status: r.status, ms: r.ms, error: why }; }
      const text = r.body !== null && r.body !== undefined ? JSON.stringify(scrubPhones(r.body)) : maskPhoneNumbers(r.text.trim());
      const out = clip(text || '(empty answer)');
      return { ok: true, result: out, status: r.status, ms: r.ms, data: out };
    },
  };
}
