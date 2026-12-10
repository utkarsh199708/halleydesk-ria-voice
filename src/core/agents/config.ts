/* An agent's configuration: the one a new agent starts with, a draft update (whole sections replaced), which
   sections differ between two configurations, and the {{variables}} of a line. */
import type { LangCode } from '../kernel.js';
import { BASE_LANG } from '../langs/index.js';
import {
  AGENT_SECTIONS, agentConfigSchema, type AgentConfig, type AgentMode, type AgentPatch, type AgentPurpose, type AgentSection,
} from './types.js';

/** the first line of a prompted agent until someone writes their own: the AI disclosure and the recording notice */
export const DEFAULT_OPENING = 'Hello {{first_name}}, this is {{agent_name}}, an AI assistant from {{company}}. This call may be recorded.';

/** the configuration a new agent starts with */
export function defaultAgentConfig(purpose: AgentPurpose, mode: AgentMode, name: string, o: { langs?: LangCode[]; defaultLang?: LangCode } = {}): AgentConfig {
  const langs = o.langs && o.langs.length ? o.langs.slice() : [BASE_LANG];
  return agentConfigSchema.parse({
    overview: { name, purpose, mode, description: '', tags: [], isDefault: false },
    voice: {
      langs,
      defaultLang: o.defaultLang && langs.includes(o.defaultLang) ? o.defaultLang : langs[0],
      approvedOnly: true,
      stt: { provider: 'sarvam', model: 'saaras:v3', mode: 'transcribe', keyTerms: [] },
      understanding: { rulesFirst: true, minConfidence: 0.5 },
      llm: { connectionId: '', model: 'sarvam-105b-conversations', temperature: 0.3, maxTokens: 200 },
      tts: { provider: 'sarvam', model: 'bulbul:v3', speaker: 'ishita', pace: 1 },
    },
    inputs: { fields: [], callStartApi: {} },
    script: mode === 'prompted' ? { opening: DEFAULT_OPENING } : {},
    conversation: {},
    tools: {},
    transfer: {},
    afterCall: { fields: [] },
  });
}

/** a draft update: each section in the patch replaces the whole section; the result is checked against the schema */
export function applyPatch(config: AgentConfig, patch: AgentPatch): AgentConfig {
  const next: Record<string, unknown> = { ...config };
  for (const s of AGENT_SECTIONS) if (patch[s] !== undefined) next[s] = patch[s];
  return agentConfigSchema.parse(next);
}

/** JSON with object keys in order, so two equal configurations always compare equal */
export function stableJson(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(stableJson).join(',') + ']';
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return '{' + Object.keys(o).filter(k => o[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + stableJson(o[k])).join(',') + '}';
  }
  return JSON.stringify(v ?? null);
}

/** the sections whose content differs, in builder order */
export function diffSections(a: AgentConfig, b: AgentConfig): AgentSection[] {
  return AGENT_SECTIONS.filter(s => stableJson(a[s]) !== stableJson(b[s]));
}

const VAR = /\{\{\s*([^{}]*?)\s*\}\}/g;

/** the variables a line uses, in order of first use, as written between the braces ('customer_name') */
export function templateVars(text: string): string[] {
  const out: string[] = [];
  for (const m of String(text ?? '').matchAll(VAR)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

/** a line with each {{key}} replaced by its value; a variable without a value becomes empty */
export function fillTemplate(text: string, values: Readonly<Record<string, string>>): string {
  return String(text ?? '').replace(VAR, (_m, k: string) => (Object.prototype.hasOwnProperty.call(values, k) ? String(values[k]) : ''));
}
