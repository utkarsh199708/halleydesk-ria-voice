/* Walks every branch of a call for tests: replays the conversation from the start for each path of answers
   and calls `visit` on every turn. Other times, language changes, the "no, another time" loop and the answers on
   offer at every point (FAQ and soft objections, which come back to the same question) are skipped unless asked
   for. */
import type { Turn } from '../kernel.js';
import type { DialogueInput } from '../types.js';
import { createDialogue } from '../script/index.js';
import type { ScriptDialogue } from '../script/index.js';
import { isSideIntent } from '../script/intents.js';

export interface WalkOpts { maxDepth?: number; withLanguage?: boolean; withSide?: boolean; withHandlers?: boolean; skip?: (id: string, t: Turn) => boolean }

/** answers of the any-time handlers (RR-254) */
export const HANDLER_IDS: ReadonlySet<string> = new Set(['robot', 'priceq', 'hold', 'angry', 'offtopic', 'question', 'trust', 'unsure']);

export function walkDialogue(input: DialogueInput, visit: (t: Turn, d: ScriptDialogue, path: string[]) => void, opts: WalkOpts = {}): number {
  const max = opts.maxDepth ?? 12;
  let paths = 0;
  const run = (path: string[]): void => {
    const d = createDialogue(input) as ScriptDialogue;
    paths++;
    let t = d.start();
    visit(t, d, []);
    for (let i = 0; i < path.length; i++) { t = d.handle(path[i]); visit(t, d, path.slice(0, i + 1)); }
    if (t.end || path.length >= max) return;
    for (const o of t.expect) {
      if (o.id === 'time') continue;
      if (o.id.startsWith('lang:') && (!opts.withLanguage || path.some(x => x.startsWith('lang:')))) continue;
      if (o.id === 'no' && t.expect.some(x => x.id === 'right')) continue;
      if (isSideIntent(o.id) && !opts.withSide) continue;
      // any-time handlers come back to the same point: walked only when asked for, once per path
      if (HANDLER_IDS.has(o.id) && (o.id === 'robot' ? path.includes('robot') : !opts.withHandlers || path.some(x => HANDLER_IDS.has(x)))) continue;
      if (opts.skip?.(o.id, t)) continue;
      run([...path, o.id]);
    }
  };
  run([]);
  return paths;
}
