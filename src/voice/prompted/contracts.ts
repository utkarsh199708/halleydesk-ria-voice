/* What a prompted agent needs from outside: a chat model that can call tools, and something that runs those
   tools (API connections). The server builds both; tests use the fakes in fakes.ts.

   The messages are this product's own shape, not a provider's wire format: the chat client (for example
   providers/openai-tools.ts) translates them. */
import type { ConnectionDoc } from '../../core/agents/types.js';

export interface ToolCall {
  /** the model's own id for this call, echoed back with the result */
  id: string;
  name: string;
  /** the arguments as the model wrote them: a JSON object, unchecked */
  arguments: string;
}

export type ChatMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string | null; toolCalls?: ToolCall[] }
  | { role: 'tool'; toolCallId: string; content: string };

/** a function the model may call; `parameters` is a JSON Schema object */
export interface ToolSpec {
  name: string;
  description: string;
  parameters: { type: 'object'; properties: Record<string, unknown>; required: string[]; additionalProperties?: boolean };
}

export interface ToolChatRequest {
  messages: ChatMessage[];
  /** empty: the model must answer in words */
  tools: ToolSpec[];
  maxTokens: number;
  temperature: number;
}

export interface ToolChatReply {
  /** words for the customer (may be empty when the model only calls tools) */
  text: string;
  toolCalls: ToolCall[];
  ms: number;
}

export interface ToolChat {
  readonly name: string;
  chat(req: ToolChatRequest): Promise<ToolChatReply>;
}

/** what running one API connection gave back; never holds the connection's secret */
export interface ToolRunResult {
  ok: boolean;
  /** HTTP status, when a response came */
  status: number | null;
  ms: number;
  /** the parsed answer (JSON) or its text, when ok */
  data?: unknown;
  /** what went wrong, in plain words, when not ok */
  error?: string;
}

/** runs API connections for the model (implemented by the server's integrations) */
export interface ToolRunner {
  run(connectionId: string, args: Record<string, unknown>, o: { callId: string }): Promise<ToolRunResult>;
}

/** the parts the runtime gathers before a prompted call is dialled */
export interface PromptedDeps {
  chat: ToolChat;
  tools: ToolRunner;
  /** the API connections the agent lists as tools (kind http), already loaded */
  connections: ConnectionDoc[];
}
