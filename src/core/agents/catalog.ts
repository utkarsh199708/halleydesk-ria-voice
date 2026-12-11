/* What the agent builder offers to choose from: purposes, modes, languages with their script state, speech
   and voice models, language models, input types and the variables a prompt may use.

   Only models this product already uses or the lead named are listed. Prices are never invented: a figure is
   given only where the server's price table has one (the caller passes it in); 0 means "price not set" for a
   paid model, and "no charge" for the browser's own speech and the recorded voice pack. Latency is given only
   where it was measured on a real account (docs/VOICE-PROVIDERS.md, 23 November 2026); 0 means "not measured". */
import type { LangCode } from '../kernel.js';
import { inputSchema, type AgentCatalog, type AgentMode, type AgentPurpose } from './types.js';

export const PURPOSE_LABELS: Readonly<Record<AgentPurpose, string>> = {
  renewals: 'Motor renewals',
  support: 'Customer support',
  collections: 'Payment follow-up',
  other: 'Other',
};

export const MODE_INFO: Readonly<Record<AgentMode, { label: string; hint: string }>> = {
  scripted: { label: 'Approved script', hint: 'Ria says only the approved lines of the script, in the languages whose script is approved. Used for renewal calls.' },
  prompted: { label: 'Prompt', hint: 'Ria talks from your prompt with a language model. The opening line with the AI disclosure is always said first, and every sentence is checked before it is spoken.' },
};

/** variables any prompt or line may use besides the agent's own inputs ({{customer_name}} ...) */
export const BUILTIN_VARS: ReadonlyArray<{ key: string; label: string; sample: string }> = [
  { key: 'customer_name', label: 'Customer name', sample: 'Priya Devi' },
  { key: 'first_name', label: 'First name', sample: 'Priya' },
  { key: 'policy_no', label: 'Policy number', sample: 'HD-MOT-2026-00102' },
  { key: 'vehicle_no', label: 'Vehicle registration', sample: 'TN 09 CE 2291' },
  { key: 'insurer', label: 'Insurer', sample: 'Insurer B' },
  { key: 'premium', label: 'Renewal premium', sample: '₹16,600' },
  { key: 'expiry_date', label: 'Policy end date', sample: '2 Dec 2026' },
  { key: 'agent_name', label: 'AI assistant name', sample: 'Ria' },
  { key: 'company', label: 'Broker name', sample: 'SSG Insurance Brokers' },
];
export const BUILTIN_VAR_KEYS: ReadonlySet<string> = new Set(BUILTIN_VARS.map(v => v.key));

/** measured on a real account (docs/VOICE-PROVIDERS.md); anything else is 0, "not measured" */
const MEASURED_MS: Readonly<Record<string, number>> = {
  'saaras:v4': 1800,
  'bulbul:v3': 2400,
  'sarvam-105b-conversations': 375,
};
const ms = (id: string): number => MEASURED_MS[id] ?? 0;

/** Sarvam models the product names; speakers are the provider's own lists. Bulbul v3: the 37 speakers on Sarvam's
    Bulbul page (docs.sarvam.ai, read 1 Dec 2026), Ishita first (Ria's voice in every language and in the recorded
    pack; Sarvam recommends her for English and Tamil), then Priya and Suhani (Sarvam's picks for Hindi), then the rest */
const BULBUL_V3_SPEAKERS = [
  'ishita', 'priya', 'suhani', 'shreya', 'neha', 'ritu', 'pooja', 'simran', 'kavya', 'roopa', 'tanya', 'shruti', 'kavitha', 'rupali',
  'shubh', 'aditya', 'rahul', 'rohan', 'amit', 'dev', 'ratan', 'varun', 'manan', 'sumit', 'kabir', 'aayan', 'ashutosh', 'advait', 'anand',
  'tarun', 'sunny', 'mani', 'gokul', 'vijay', 'mohit', 'rehan', 'soham',
];
const BULBUL_V2_SPEAKERS = ['anushka', 'manisha', 'vidya', 'arya', 'abhilash', 'karun', 'hitesh'];
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export interface CatalogLang { code: LangCode; name: string; script: 'approved' | 'draft' | 'none' }

export interface CatalogOptions {
  /** every language with a pack and its script state (agentLangs in langs.ts) */
  langs: CatalogLang[];
  /** languages each voice can speak: Sarvam's list, and the languages recorded in the voice pack */
  voiceLangs: { sarvam: readonly string[]; recorded: readonly string[] };
  serverLlm: boolean;
  /** the model of the server's own language model (LLM_MODEL), listed when it is not already */
  serverLlmModel?: string;
  speech: AgentCatalog['speech'];
  /** from the server's price table; a model without a figure gets 0 ("price not set") */
  prices?: { sttPerMinute?: Record<string, number>; ttsPer1000Chars?: Record<string, number> };
  /** for the samples of {{agent_name}} and {{company}} */
  names?: { agent: string; company: string };
}

export function agentCatalog(o: CatalogOptions): AgentCatalog {
  const stt = o.prices?.sttPerMinute ?? {};
  const tts = o.prices?.ttsPer1000Chars ?? {};
  const voiceFor = (code: string): boolean =>
    o.speech === 'sarvam' ? o.voiceLangs.sarvam.includes(code) : o.speech === 'offline' ? o.voiceLangs.recorded.includes(code) : false;
  const sarvamSpeakers = (ids: string[]) => ids.map(id => ({ id, label: cap(id), langs: [...o.voiceLangs.sarvam] }));
  const llm: AgentCatalog['llm'] = [
    { id: 'sarvam-105b-conversations', label: 'Sarvam 105B (conversations)', latencyMs: ms('sarvam-105b-conversations'), note: 'Made for live dialogue; answers without a hidden reasoning step. The server uses it to understand answers.' },
    { id: 'sarvam-105b', label: 'Sarvam 105B', latencyMs: ms('sarvam-105b'), note: 'Reasons before it answers by default, which is slower on a call.' },
  ];
  if (o.serverLlmModel && !llm.some(m => m.id === o.serverLlmModel)) {
    llm.unshift({ id: o.serverLlmModel, label: o.serverLlmModel, latencyMs: ms(o.serverLlmModel), note: 'The server\'s own language model (LLM_MODEL).' });
  }
  return {
    purposes: (Object.keys(PURPOSE_LABELS) as AgentPurpose[]).map(id => ({ id, label: PURPOSE_LABELS[id] })),
    modes: (Object.keys(MODE_INFO) as AgentMode[]).map(id => ({ id, ...MODE_INFO[id] })),
    langs: o.langs.map(l => ({ code: l.code, name: l.name, script: l.script, voice: voiceFor(l.code) })),
    stt: [
      {
        provider: 'sarvam', label: 'Sarvam',
        models: [
          { id: 'saaras:v3', label: 'Saaras v3', modes: ['transcribe', 'translate', 'codemix'], latencyMs: ms('saaras:v3'), costPerMin: stt['saaras:v3'] ?? 0 },
          { id: 'saaras:v4', label: 'Saaras v4', modes: ['transcribe', 'translate'], latencyMs: ms('saaras:v4'), costPerMin: stt['saaras:v4'] ?? 0 },
          { id: 'saarika:v2.5', label: 'Saarika v2.5', modes: ['transcribe'], latencyMs: ms('saarika:v2.5'), costPerMin: stt['saarika:v2.5'] ?? 0 },
        ],
      },
      {
        provider: 'browser', label: 'Browser speech (Chrome, demo only)',
        models: [{ id: 'chrome', label: 'Chrome speech recognition', modes: ['transcribe'], latencyMs: 0, costPerMin: 0 }],
      },
    ],
    tts: [
      {
        provider: 'sarvam', label: 'Sarvam',
        models: [
          { id: 'bulbul:v3', label: 'Bulbul v3', speakers: sarvamSpeakers(BULBUL_V3_SPEAKERS), latencyMs: ms('bulbul:v3'), costPer1kChars: tts['bulbul:v3'] ?? 0 },
          { id: 'bulbul:v2', label: 'Bulbul v2', speakers: sarvamSpeakers(BULBUL_V2_SPEAKERS), latencyMs: ms('bulbul:v2'), costPer1kChars: tts['bulbul:v2'] ?? 0 },
        ],
      },
      {
        provider: 'recorded', label: 'Recorded voice pack',
        models: [{ id: 'pack', label: 'Recorded lines of the approved script', speakers: [{ id: 'ria', label: 'Ria', langs: [...o.voiceLangs.recorded] }], latencyMs: 0, costPer1kChars: 0 }],
      },
    ],
    llm,
    inputTypes: [...inputSchema.shape.type.options],
    builtinVars: BUILTIN_VARS.map(v =>
      v.key === 'agent_name' && o.names ? { ...v, sample: o.names.agent } : v.key === 'company' && o.names ? { ...v, sample: o.names.company } : { ...v }),
    serverLlm: o.serverLlm,
    speech: o.speech,
  };
}
