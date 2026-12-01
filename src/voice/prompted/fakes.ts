/* Stand-ins for the chat model and the tool runner of a prompted call, for tests (no network). */
import type { ToolCall, ToolChat, ToolChatReply, ToolChatRequest, ToolRunner, ToolRunResult } from './contracts.js';

export type FakeReply =
  | string
  | { text?: string; calls?: Array<{ name: string; args?: Record<string, unknown> | string }> }
  | ((req: ToolChatRequest) => ToolChatReply | Promise<ToolChatReply>)
  | Error;

/** answers each request with the next scripted reply; with none left, a fixed sentence */
export class FakeToolChat implements ToolChat {
  readonly name = 'fake-tool-chat';
  readonly requests: ToolChatRequest[] = [];
  private n = 0;

  constructor(private readonly replies: FakeReply[] = [], private readonly ms = 5) {}

  push(...r: FakeReply[]): void { this.replies.push(...r); }

  async chat(req: ToolChatRequest): Promise<ToolChatReply> {
    this.requests.push({ ...req, messages: req.messages.map((m) => ({ ...m })) });
    const r = this.replies.shift();
    if (r instanceof Error) throw r;
    if (typeof r === 'function') return r(req);
    if (r === undefined) return { text: 'Okay.', toolCalls: [], ms: this.ms };
    if (typeof r === 'string') return { text: r, toolCalls: [], ms: this.ms };
    const toolCalls: ToolCall[] = (r.calls ?? []).map((c) => ({
      id: 'call_' + ++this.n, name: c.name, arguments: typeof c.args === 'string' ? c.args : JSON.stringify(c.args ?? {}),
    }));
    return { text: r.text ?? '', toolCalls, ms: this.ms };
  }
}

/** answers every connection with a fixed result (or one per connection id) and keeps what it was asked */
export class FakeToolRunner implements ToolRunner {
  readonly runs: Array<{ connectionId: string; args: Record<string, unknown>; callId: string }> = [];
  constructor(private readonly answers: Record<string, ToolRunResult | Error> = {}) {}

  async run(connectionId: string, args: Record<string, unknown>, o: { callId: string }): Promise<ToolRunResult> {
    this.runs.push({ connectionId, args: { ...args }, callId: o.callId });
    const a = this.answers[connectionId];
    if (a instanceof Error) throw a;
    return a ?? { ok: true, status: 200, ms: 10, data: { ok: true } };
  }
}
