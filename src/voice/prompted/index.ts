/* Prompted agents: Ria talks from the agent's prompt with a language model and API connections as tools,
   inside fixed guardrails. See dialogue.ts. */
export { createPromptedDialogue, PromptedDialogue, NO_MODEL_REASON, PROMPTED_LINES, FREE_ANSWER, END_OUTCOME_CODES, MAX_TOOL_ROUNDS, SupersededAnswer } from './dialogue.js';
export { PROMPT_GUARDRAILS, PROMPT_GUARDRAIL_RULES, PROMPT_GUARDRAILS_TITLE, promptGuardrailsView, checkSentence, checkReply, spokenSentences, hasAiDisclosure, GUARD_REASON_WORDS } from './guardrails.js';
export type { GuardReason, Checked } from './guardrails.js';
export { builtinVars, callVars, fillTemplate, BUILTIN_VAR_KEYS } from './template.js';
export { connectionTools, builtinTools, toolName, END_CALL, TRANSFER, END_OUTCOMES } from './tools.js';
export type { EndOutcome, ConnectionTool } from './tools.js';
export { preparePrompted, isPrompted, unconnectedTools, PromptedSetupError } from './prepare.js';
export type { PromptedSetup, PreparedPrompted } from './prepare.js';
export type { ChatMessage, ToolCall, ToolSpec, ToolChat, ToolChatRequest, ToolChatReply, ToolRunner, ToolRunResult, PromptedDeps } from './contracts.js';
