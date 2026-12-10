/* Agents, connections and call inputs for tests of prompted calls. */
import { agentConfigSchema, type AgentConfig, type ConnectionDoc, type ResolvedAgent } from '../../core/agents/types.js';
import { samplePolicies } from '../../core/sample/index.js';
import { defaultRules, type DialogueInput } from '../../core/types.js';

export const TEST_NOW = new Date(Date.UTC(2026, 10, 23, 5, 0, 0));

type Over = { [K in keyof AgentConfig]?: Partial<AgentConfig[K]> };

export function promptedConfig(over: Over = {}): AgentConfig {
  const base = {
    overview: { name: 'Customer support', purpose: 'support', mode: 'prompted' },
    voice: {
      langs: ['en'], defaultLang: 'en',
      stt: { provider: 'sarvam', model: 'saaras:v3', mode: 'transcribe' },
      understanding: {},
      llm: { connectionId: '', model: 'test-model' },
      tts: { provider: 'sarvam', model: 'bulbul:v3', speaker: 'ishita' },
    },
    inputs: { fields: [], callStartApi: {} },
    script: {
      opening: 'Hello {{first_name}}, I am {{agent_name}}, an AI assistant from {{company}}. This call may be recorded.',
      prompt: 'You help {{customer_name}} with questions about policy {{policy_no}}.',
      closing: '',
    },
    conversation: {},
    tools: { connectionIds: [] },
    transfer: {},
    afterCall: { fields: [] },
  };
  const merged: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(over)) merged[k] = { ...(base as Record<string, object>)[k], ...v };
  return agentConfigSchema.parse(merged);
}

export function promptedAgent(over: Over = {}, values: Record<string, string> = {}): ResolvedAgent {
  return { id: 'ag-2', name: 'Customer support', version: 'draft', config: promptedConfig(over), values };
}

export function promptedInput(agent: ResolvedAgent = promptedAgent(), lang = 'en'): DialogueInput {
  const policy = samplePolicies(TEST_NOW)[0]!;
  return {
    callId: 'CALL-1', policy, rules: defaultRules(), lang, now: TEST_NOW, attempt: 1, reason: 'first',
    slots: [], handoverTo: 'Deepa Rani', langs: ['en', 'ta'], checks: { dnc: true, window: true }, agent,
  };
}

export function httpConnection(id: string, name: string, over: Partial<ConnectionDoc> = {}): ConnectionDoc {
  return {
    id, name, kind: 'http', description: 'Looks up a policy by its number', method: 'GET', url: 'https://api.example.in/policy',
    headers: {}, auth: { type: 'none', headerName: '' }, timeoutMs: 3000,
    params: [{ key: 'policy_no', type: 'string', required: true, description: 'The policy number' }],
    model: '', secretSealed: null, createdAt: '2026-11-20T10:00:00+05:30', createdBy: 'Admin', updatedAt: '2026-11-20T10:00:00+05:30', lastTest: null,
    ...over,
  };
}

export function llmConnection(id: string, over: Partial<ConnectionDoc> = {}): ConnectionDoc {
  return httpConnection(id, 'Our model', {
    kind: 'llm', url: 'https://llm.example.in/v1', method: 'POST', params: [], model: 'conn-model',
    auth: { type: 'bearer', headerName: '' }, secretSealed: 'sealed:sk-test', ...over,
  });
}
