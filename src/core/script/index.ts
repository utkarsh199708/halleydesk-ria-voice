/* The script engine: one call's conversation, deterministic, no IO. */
export { createDialogue, LISTEN_MS, LISTEN_TIME_MS } from './dialogue.js';
export type { ScriptDialogue, SwitchingDialogue, SwitchWhy } from './dialogue.js';
export { INTENT_META } from './intents.js';
export type { IntentMeta } from './intents.js';
