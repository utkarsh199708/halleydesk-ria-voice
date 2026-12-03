/* =====================================================================================
   Agent builder: the shared contract. Owned by the lead; the area owners build against it.

   An AGENT is a configured voice agent (for example "Motor renewals" or "Customer support").
   Each agent has one editable DRAFT (an AgentConfig) and numbered, frozen PUBLISHED VERSIONS.
   Exactly one published version is LIVE; real calls use the live version, a test call from
   the builder may use the draft. Rolling back makes an older version live again.

   Modes:
     scripted  Ria says only the approved lines of the language pack (src/core/script): how
               renewals work today. The agent sets languages, voice, timing, transfer, inputs.
     prompted  Ria talks from a prompt with a language model (support processes). Guardrails
               stay in code: the fixed opening line with the AI disclosure is always said first,
               every sentence the model writes is checked before it is spoken, and the model can
               only call the tools (API connections) the agent lists.

   An API CONNECTION is an HTTP endpoint defined once (method, URL, headers, auth, parameters)
   that agents use: as a TOOL in prompted mode, to FETCH INPUTS at call start, or to SEND
   RESULTS after a call. A connection of kind 'llm' holds a language-model endpoint
   (OpenAI-compatible: base URL, model, key). Secrets are stored sealed (AES-256-GCM, server
   key) and never leave the server: the screens see only `secretSet`.
   ===================================================================================== */
import { z } from 'zod';
import type { LangCode } from '../kernel.js';

/* ---------- Sections of the builder, in call order (ids used by checks, the menu and diffs) ---------- */
export const AGENT_SECTIONS = ['overview', 'voice', 'inputs', 'script', 'conversation', 'tools', 'transfer', 'afterCall'] as const;
export type AgentSection = (typeof AGENT_SECTIONS)[number];

export const AGENT_PURPOSES = ['renewals', 'support', 'collections', 'other'] as const;
export type AgentPurpose = (typeof AGENT_PURPOSES)[number];
export const AGENT_MODES = ['scripted', 'prompted'] as const;
export type AgentMode = (typeof AGENT_MODES)[number];

const key = z.string().regex(/^[a-z][a-zA-Z0-9_]{0,39}$/, 'Use letters, digits and _ , starting with a small letter');
const shortText = (max: number) => z.string().max(max);

/* ---------- The configuration (one draft, or one frozen version) ---------- */
export const inputSchema = z.object({
  key,
  label: shortText(60).min(1),
  type: z.enum(['text', 'name', 'vehicle', 'date', 'amount', 'phone', 'number']),
  required: z.boolean(),
  /** where the value comes from: a column of the uploaded list, the call-start API, or a fixed value */
  source: z.enum(['list', 'api', 'fixed']),
  /** list column (source list) or JSON field of the call-start API answer (source api) */
  field: shortText(80).optional(),
  /** source fixed */
  value: shortText(500).optional(),
  sample: shortText(200).optional(),
  /** how it is spoken: 'digits' reads 2291 as two two nine one; 'amount' as rupees; 'date' as a date */
  spokenAs: z.enum(['as_is', 'digits', 'amount', 'date']).default('as_is'),
});
export type AgentInput = z.infer<typeof inputSchema>;

export const extractFieldSchema = z.object({
  key,
  label: shortText(60).min(1),
  type: z.enum(['text', 'yesno', 'number', 'date', 'choice']),
  /** 'said': what the customer said; 'assessment': the model's judgement */
  group: z.enum(['said', 'assessment']),
  choices: z.array(shortText(40)).max(20).optional(),
  description: shortText(300).default(''),
});
export type ExtractField = z.infer<typeof extractFieldSchema>;

export const agentConfigSchema = z.object({
  overview: z.object({
    name: shortText(60).min(1),
    purpose: z.enum(AGENT_PURPOSES),
    mode: z.enum(AGENT_MODES),
    description: shortText(500).default(''),
    tags: z.array(shortText(30)).max(10).default([]),
    /** the agent the scheduler uses for renewal calls (one per purpose) */
    isDefault: z.boolean().default(false),
  }),
  voice: z.object({
    langs: z.array(z.string().min(2).max(8)).min(1),
    defaultLang: z.string().min(2).max(8),
    /** call only in languages whose script is approved (scripted) or reviewed (prompted) */
    approvedOnly: z.boolean().default(true),
    stt: z.object({
      provider: z.enum(['sarvam', 'browser']),
      model: shortText(40),            // 'saaras:v3', 'saarika:v2.5'
      mode: z.enum(['transcribe', 'translate', 'codemix']),
      keyTerms: z.array(shortText(60)).max(50).default([]),
    }),
    understanding: z.object({
      /** rules first, a model only when the rules cannot decide (scripted mode) */
      rulesFirst: z.boolean().default(true),
      minConfidence: z.number().min(0).max(1).default(0.5),
    }),
    llm: z.object({
      /** an API connection of kind 'llm'; empty = the server's own (LLM_* settings) */
      connectionId: shortText(40).default(''),
      model: shortText(80),            // 'sarvam-m', 'gpt-4o-mini' ...
      temperature: z.number().min(0).max(1.5).default(0.3),
      maxTokens: z.number().int().min(32).max(1024).default(200),
    }),
    tts: z.object({
      provider: z.enum(['sarvam', 'recorded']),
      model: shortText(40),            // 'bulbul:v3'
      speaker: shortText(40),          // 'ishita', 'anushka' ...
      pace: z.number().min(0.5).max(2).default(1),
    }),
  }),
  inputs: z.object({
    fields: z.array(inputSchema).max(40),
    /** fetch extra inputs at call start */
    callStartApi: z.object({
      connectionId: shortText(40).default(''),
      timeoutMs: z.number().int().min(200).max(10_000).default(2_000),
      /** what happens when it fails or is slow: skip the call, or call with the list's values */
      onFail: z.enum(['skip', 'fallback']).default('fallback'),
    }),
  }),
  script: z.object({
    /** scripted: the script pack id (today the motor renewal script) */
    pack: shortText(40).default('renewal'),
    /** prompted: the fixed first line, said before anything else; must contain the AI disclosure. {{var}} allowed */
    opening: shortText(600).default(''),
    /** prompted: the prompt (role, goal, what to say and not say). {{var}} allowed */
    prompt: shortText(12_000).default(''),
    /** prompted: said when the call ends normally */
    closing: shortText(400).default(''),
    feedbackQuestion: shortText(300).default(''),
  }),
  conversation: z.object({
    /** silence after the customer stops before Ria answers */
    endPauseMs: z.number().int().min(300).max(2_000).default(700),
    allowInterrupt: z.boolean().default(true),
    /** how long the customer must speak to interrupt Ria */
    interruptMs: z.number().int().min(150).max(1_500).default(500),
    /** silence before Ria checks the customer is there */
    silencePromptSec: z.number().int().min(3).max(30).default(8),
    /** silence prompts before the call ends */
    silenceEndAfter: z.number().int().min(1).max(5).default(2),
    maxCallMin: z.number().int().min(1).max(30).default(10),
    /** prompted: a short line while a tool runs longer than a second */
    fillerWhileTool: z.boolean().default(true),
    fillerLine: shortText(200).default('One moment, let me check that.'),
    /** when the customer speaks another of the agent's languages (Hindi, Hinglish ...), Ria switches with them after
        one answer in it, after two in a row, or never by herself (she still switches when they ask for a language) */
    followLanguage: z.enum(['after1', 'after2', 'never']).default('after1'),
  }),
  tools: z.object({
    /** prompted: API connections the model may call */
    connectionIds: z.array(shortText(40)).max(20).default([]),
    /** prompted: the model may end the call and hand over to a person (always allowed for safety) */
    allowTransfer: z.boolean().default(true),
  }),
  transfer: z.object({
    enabled: z.boolean().default(true),
    kind: z.enum(['warm', 'cold']).default('cold'),
    /** who takes the call: the team number, or a number from the customer's row */
    to: z.enum(['team', 'row']).default('team'),
    /** team number (E.164) when to = team; empty = the server's TRANSFER_TO */
    number: shortText(20).default(''),
    rowField: shortText(80).default(''),
    beforeLine: shortText(300).default(''),
    noAnswerLine: shortText(300).default(''),
    /** when nobody takes it: book a callback, or end with the no-answer line */
    fallback: z.enum(['callback', 'end']).default('callback'),
  }),
  afterCall: z.object({
    fields: z.array(extractFieldSchema).max(30),
    /** API connection the results are POSTed to after every call (signed); empty = none */
    sendToConnectionId: shortText(40).default(''),
  }),
});
export type AgentConfig = z.infer<typeof agentConfigSchema>;

/** a draft update replaces whole sections */
export const agentPatchSchema = agentConfigSchema.partial();
export type AgentPatch = z.infer<typeof agentPatchSchema>;

/* ---------- Stored records ---------- */
export interface AgentDoc {
  id: string;                 // 'ag-1', 'ag-2' ...
  status: 'active' | 'archived';
  draft: AgentConfig;
  /** increases on every draft save; agents.update must send the rev it edited (conflict otherwise) */
  draftRev: number;
  draftEditedAt: string;
  draftEditedBy: string;
  /** published version that real calls use; null until first publish */
  liveVersion: number | null;
  /** highest version number published so far */
  lastVersion: number;
  createdAt: string;
  createdBy: string;
}
export interface AgentVersionDoc {
  id: string;                 // `${agentId}:v${version}`
  agentId: string;
  version: number;
  config: AgentConfig;
  publishedAt: string;
  publishedBy: string;
  note: string;
}

export const CONNECTION_KINDS = ['http', 'llm'] as const;
export type ConnectionKind = (typeof CONNECTION_KINDS)[number];
export const connectionParamSchema = z.object({
  key,
  type: z.enum(['string', 'number', 'boolean']),
  required: z.boolean(),
  description: shortText(200).default(''),
});
export const connectionFieldsSchema = z.object({
  name: shortText(60).min(1),
  kind: z.enum(CONNECTION_KINDS),
  /** shown to the language model when this connection is a tool: what it does and when to use it */
  description: shortText(600).default(''),
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH']).default('POST'),
  /** https only outside demo mode; for kind llm the base URL ('https://api.sarvam.ai/v1') */
  url: shortText(500).url(),
  /** non-secret headers */
  headers: z.record(shortText(60), shortText(300)).default({}),
  auth: z.object({
    type: z.enum(['none', 'bearer', 'header', 'basic']),
    /** header name for type 'header' (e.g. 'api-subscription-key') */
    headerName: shortText(60).default(''),
  }),
  timeoutMs: z.number().int().min(200).max(15_000).default(3_000),
  /** parameters the caller fills (tool arguments, or the call-start inputs sent) */
  params: z.array(connectionParamSchema).max(20).default([]),
  /** kind llm: default model name */
  model: shortText(80).default(''),
});
export type ConnectionFields = z.infer<typeof connectionFieldsSchema>;
export interface ConnectionDoc extends ConnectionFields {
  id: string;                 // 'cn-1' ...
  /** sealed secret (bearer token, header value, or 'user:password'); never sent to the screens */
  secretSealed: string | null;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  lastTest: ConnectionTest | null;
}
export interface ConnectionTest { at: string; ok: boolean; status: number | null; ms: number; detail: string }

declare module '../kernel.js' {
  interface DocKinds { agent: AgentDoc; agentVersion: AgentVersionDoc; connection: ConnectionDoc }
}

/* ---------- The agent a call runs with (put on DialogueInput.agent) ---------- */
export interface ResolvedAgent {
  id: string;
  name: string;
  /** published version, or 'draft' for a test call from the builder */
  version: number | 'draft';
  config: AgentConfig;
  /** input values for this call, by input key (already fetched/filled; never a full phone number) */
  values: Record<string, string>;
}

/* ---------- Checks (pure; the builder shows them, publish refuses while any 'fix' remains) ---------- */
export interface AgentIssue { section: AgentSection; level: 'fix' | 'warn'; text: string }

/* ---------- Commands (names and arguments; implemented in src/core/agents/commands.ts) ----------
   agents.create      { name, purpose, mode, fromAgentId? }              -> { id }          admin
   agents.update      { id, rev, patch: AgentPatch }                     -> { rev }         admin   (conflict when rev is stale)
   agents.publish     { id, note? }                                      -> { version }     admin   (blocked while checks have a 'fix')
   agents.rollback    { id, version }                                    -> { liveVersion } admin
   agents.discard     { id }   draft := live version's config            -> { rev }         admin
   agents.duplicate   { id, name }                                       -> { id }          admin
   agents.archive     { id, archived: boolean }                          -> {}              admin
   connections.create { fields: ConnectionFields, secret? }              -> { id }          admin
   connections.update { id, fields: ConnectionFields, secret?: string | null (null clears, absent keeps) } -> {} admin
   connections.remove { id }  (refused while an agent's draft or live version uses it)    admin
   connections.recordTest { id, test: ConnectionTest }  (server only: system actor)
   calls.start gains  { agentId?, useDraft? }  (useDraft only by admin, only for browser test calls)

   HTTP (server):
   POST /api/connections/test { id } | { fields, secret? }  -> ConnectionTest   admin; runs the request with sample params
   ---------------------------------------------------------------------------------------------------- */

/* ---------- What the screens receive in GET /api/state (added by the state builder) ----------
   S.agents:       AgentView[]   (admins and desk; POSPs get [])
   S.integrations: ConnectionView[]
   S.agentCatalog: AgentCatalog                                                                       */
export interface AgentView {
  id: string;
  status: AgentDoc['status'];
  draft: AgentConfig;
  draftRev: number;
  draftEditedAt: string;
  draftEditedBy: string;
  liveVersion: number | null;
  lastVersion: number;
  /** the live version's config (null before first publish), for "View changes" */
  live: AgentConfig | null;
  versions: Array<{ version: number; publishedAt: string; publishedBy: string; note: string }>;
  issues: AgentIssue[];
  /** sections whose draft differs from the live version */
  changed: AgentSection[];
  /** last 7 days */
  stats: { calls: number; connected: number; transferred: number };
}
export type ConnectionView = Omit<ConnectionDoc, 'secretSealed'> & {
  secretSet: boolean;
  /** agents (draft or live) that use it */
  usedBy: Array<{ agentId: string; name: string }>;
};
export interface AgentCatalog {
  purposes: Array<{ id: AgentPurpose; label: string }>;
  modes: Array<{ id: AgentMode; label: string; hint: string }>;
  /** every language with a pack, with its script status */
  langs: Array<{ code: LangCode; name: string; script: 'approved' | 'draft' | 'none'; voice: boolean }>;
  stt: Array<{ provider: string; label: string; models: Array<{ id: string; label: string; modes: string[]; latencyMs: number; costPerMin: number }> }>;
  tts: Array<{ provider: string; label: string; models: Array<{ id: string; label: string; speakers: Array<{ id: string; label: string; langs: string[] }>; latencyMs: number; costPer1kChars: number }> }>;
  llm: Array<{ id: string; label: string; latencyMs: number; note: string }>;
  inputTypes: string[];
  /** variables any prompt may use besides the agent's inputs: {{customer_name}}, {{agent_name}}, {{company}} ... */
  builtinVars: Array<{ key: string; label: string; sample: string }>;
  /** whether the server has its own language model configured (LLM_* settings) */
  serverLlm: boolean;
  /** which speech the server runs now: 'offline' (recorded pack + browser words) or 'sarvam' */
  speech: 'offline' | 'sarvam' | 'none';
}
