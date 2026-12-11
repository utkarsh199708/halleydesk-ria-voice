/* The checks the builder shows beside each section. Publishing is refused while any 'fix' remains; a 'warn' is
   shown and does not stop publishing. Each text says what to change, in the words of the screens. */
import { listPacks } from '../langs/index.js';
import { BUILTIN_VAR_KEYS } from './catalog.js';
import { templateVars } from './config.js';
import type { AgentConfig, AgentIssue, AgentSection, ConnectionKind } from './types.js';

export interface CheckContext {
  /** every language with a pack and its script state */
  langs: ReadonlyArray<{ code: string; name: string; script: 'approved' | 'draft' | 'none' }>;
  /** the API connections that exist */
  connections: ReadonlyArray<{ id: string; name: string; kind: ConnectionKind }>;
  /** the server has its own language model (LLM_* settings) */
  serverLlm: boolean;
}

const E164 = /^\+\d{10,15}$/;
const DISCLOSURE_WORDS = /(?<![\p{L}\p{N}])(ai|artificial intelligence|virtual assistant)(?![\p{L}\p{N}])/iu;

/** the AI disclosure of each language pack's first line ('AI உதவியாளர்'), for openings written in that language */
function packDisclosures(): string[] {
  const out: string[] = [];
  for (const p of listPacks()) {
    const m = /AI\s*[^\s.,!?।]+/.exec(p.lines.open1);
    if (m) out.push(m[0].toLowerCase());
  }
  return out;
}

/** true when the line says the caller is an AI ("AI", "artificial intelligence", "virtual assistant", or a pack's own words) */
export function hasAiDisclosure(text: string): boolean {
  const t = String(text ?? '');
  if (DISCLOSURE_WORDS.test(t)) return true;
  const low = t.toLowerCase();
  return packDisclosures().some(d => low.includes(d));
}

const list = (xs: string[]): string => (xs.length <= 1 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]);
const dupes = (keys: string[]): string[] => [...new Set(keys.filter((k, i) => keys.indexOf(k) !== i))];

export function agentIssues(config: AgentConfig, ctx: CheckContext): AgentIssue[] {
  const out: AgentIssue[] = [];
  const fix = (section: AgentSection, text: string) => out.push({ section, level: 'fix', text });
  const warn = (section: AgentSection, text: string) => out.push({ section, level: 'warn', text });
  const v = config.voice;
  const prompted = config.overview.mode === 'prompted';
  const langName = (code: string): string => ctx.langs.find(l => l.code === code)?.name ?? code;
  const conn = new Map(ctx.connections.map(c => [c.id, c]));

  /* languages */
  if (!v.langs.length) fix('voice', 'Choose at least one language the agent speaks.');
  else if (!v.langs.includes(v.defaultLang)) fix('voice', 'The default language, ' + langName(v.defaultLang) + ', is not one of the agent\'s languages. Add it, or choose one of ' + list(v.langs.map(langName)) + ' as the default.');
  if (!prompted && v.approvedOnly) {
    const draft = v.langs.filter(l => ctx.langs.find(x => x.code === l)?.script !== 'approved');
    if (draft.length) {
      warn('voice', 'The ' + list(draft.map(langName)) + (draft.length > 1 ? ' scripts are' : ' script is') + ' not approved on the Script screen. Real calls are made only in languages whose script is approved; an administrator approves ' + (draft.length > 1 ? 'them' : 'it') + ' there.');
    }
  }

  /* the language model */
  if (v.llm.connectionId) {
    const c = conn.get(v.llm.connectionId);
    if (!c) fix('voice', 'The language model connection chosen no longer exists. Choose another one, or the server\'s own model.');
    else if (c.kind !== 'llm') fix('voice', c.name + ' is not a language model connection. Choose a connection of kind "language model", or the server\'s own model.');
  }
  if (prompted && !v.llm.connectionId && !ctx.serverLlm) {
    warn('voice', 'No language model is available: the server has none set (LLM_* settings) and no language model connection is chosen. A prompted agent cannot talk without one; a test call says so.');
  }

  /* the opening, the prompt and the closing */
  if (prompted) {
    if (!config.script.prompt.trim()) fix('script', 'Write the prompt: who Ria is on this call, what she helps with and what she must not do.');
    if (!config.script.opening.trim()) fix('script', 'Write the opening line. It is said first on every call and must say that Ria is an AI assistant.');
    else if (!hasAiDisclosure(config.script.opening)) fix('script', 'The opening line must say that Ria is an AI assistant, for example "this is Ria, an AI assistant from {{company}}".');
  }

  /* variables */
  const keys = config.inputs.fields.map(f => f.key);
  const known = new Set([...BUILTIN_VAR_KEYS, ...keys]);
  const texts: Array<[AgentSection, string, string]> = [
    ['conversation', 'filler line', config.conversation.fillerLine],
    ['transfer', 'line before the transfer', config.transfer.beforeLine],
    ['transfer', 'line when nobody answers', config.transfer.noAnswerLine],
  ];
  if (prompted) {
    texts.unshift(['script', 'opening line', config.script.opening], ['script', 'prompt', config.script.prompt],
      ['script', 'closing line', config.script.closing], ['script', 'feedback question', config.script.feedbackQuestion]);
  }
  for (const [section, where, text] of texts) {
    const unknown = templateVars(text).filter(k => !known.has(k));
    if (unknown.length) {
      fix(section, 'The ' + where + ' uses ' + list(unknown.map(k => '{{' + k + '}}')) + ', which ' + (unknown.length > 1 ? 'are' : 'is') +
        ' not an input or a built-in variable. Add ' + (unknown.length > 1 ? 'them' : 'it') + ' on the Inputs screen or correct the name.');
    }
  }

  /* inputs */
  const dupInputs = dupes(keys);
  if (dupInputs.length) fix('inputs', 'Two inputs share the key ' + list(dupInputs) + '. Give each input its own key.');
  const api = config.inputs.callStartApi.connectionId;
  if (api && !conn.has(api)) fix('inputs', 'The connection that fetches inputs at call start no longer exists. Choose another one or none.');

  /* tools */
  const missing = config.tools.connectionIds.filter(id => !conn.has(id));
  if (missing.length) fix('tools', (missing.length > 1 ? missing.length + ' API connections' : 'An API connection') + ' this agent uses no longer exist' + (missing.length > 1 ? '' : 's') + '. Remove ' + (missing.length > 1 ? 'them' : 'it') + ' from the tools.');

  /* transfer */
  const t = config.transfer;
  if (t.enabled && t.to === 'team' && t.number.trim() && !E164.test(t.number.trim())) {
    fix('transfer', 'The team number must be written in international form: + and 10 to 15 digits, for example +914412345678.');
  }
  if (t.enabled && t.to === 'row' && !t.rowField.trim()) fix('transfer', 'Say which column of the customer\'s row holds the number to transfer to.');

  /* after the call */
  const fields = config.afterCall.fields;
  const dupFields = dupes(fields.map(f => f.key));
  if (dupFields.length) fix('afterCall', 'Two after-call fields share the key ' + list(dupFields) + '. Give each field its own key.');
  for (const f of fields) if (f.type === 'choice' && !(f.choices ?? []).filter(c => c.trim()).length) fix('afterCall', 'The field "' + f.label + '" is a choice: list the choices.');
  const send = config.afterCall.sendToConnectionId;
  if (send && !conn.has(send)) fix('afterCall', 'The connection the results are sent to no longer exists. Choose another one or none.');

  return out;
}

/** the 'fix' issues as one sentence list, for the refusal of agents.publish */
export function fixList(issues: AgentIssue[]): string {
  return issues.filter(i => i.level === 'fix').map((i, n) => (n + 1) + ') ' + i.text).join(' ');
}
