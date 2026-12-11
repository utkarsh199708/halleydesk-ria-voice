/* Pre-rendered fixed lines (RR-283): the greeting, the AI disclosure, the closings and every other
   line that holds nothing about the customer are synthesized before any call, through the same
   path a live line takes (same voice, same speech text, same level normalisation), and stored in
   the shared audio cache.

   A clip is stored under a key that is a hash of the voice, the language, the format and the
   exact text the voice receives. Change the voice, its pace, a pronunciation entry or the wording
   in the pack and the key changes: the old clip is simply never asked for again, so a stale clip
   cannot play, and the new one is made the next time this runs. A line whose clip is missing is
   made by the voice at call time like any other line (the fallback), so the call never waits
   for this to have run.

   Not stored: the greeting's time-of-day word is one of three, so all three are rendered. Lines
   with the customer's details are made one step ahead during the call, as before (RR-223). */
import type { LangCode, SpokenLine } from '../../core/kernel.js';
import { LINES, fill, placeholders, type LangPack, type LineKey } from '../../core/langs/pack.js';
import type { Rules } from '../../core/types.js';
import { agentName } from '../../core/langs/render.js';
import type { VoiceFacade } from '../voice.js';

const ALLOWED = new Set(['greeting', 'agent', 'broker']);

/** every fixed line of a pack, rendered for each time-of-day greeting it uses */
export function fixedLines(pack: LangPack, rules: Pick<Rules, 'brokerName' | 'agentName' | 'agentNameByLang'>): SpokenLine[] {
  const out: SpokenLine[] = [];
  const greetings = [pack.words.greeting.morning, pack.words.greeting.afternoon, pack.words.greeting.evening];
  const lang: LangCode = pack.meta.code;
  for (const key of Object.keys(LINES) as LineKey[]) {
    if (LINES[key].personal) continue;
    const template = pack.lines[key];
    const vars = placeholders(template);
    if (!vars.every(v => ALLOWED.has(v))) continue;
    const variants = vars.includes('greeting') ? greetings : [''];
    const seen = new Set<string>();
    for (const g of variants) {
      const r = fill(template, { greeting: g, agent: agentName(rules as Rules, lang), broker: rules.brokerName });
      if (seen.has(r.speak)) continue;
      seen.add(r.speak);
      out.push({ key, lang, text: r.text, speak: r.speak, personal: false });
    }
  }
  return out;
}

export interface PrerenderReport {
  lines: number;
  /** synthesized now */
  rendered: number;
  /** already in the cache for the current voice and text */
  alreadyCached: number;
  failed: Array<{ key: string; lang: string; error: string }>;
}

/** render the fixed lines that are not yet cached; one failed line does not stop the rest */
export async function prerenderFixedLines(voice: VoiceFacade, lines: readonly SpokenLine[]): Promise<PrerenderReport> {
  const report: PrerenderReport = { lines: lines.length, rendered: 0, alreadyCached: 0, failed: [] };
  for (const line of lines) {
    if (!voice.supports(line.lang)) { report.failed.push({ key: line.key, lang: line.lang, error: 'the voice does not speak this language' }); continue; }
    try {
      const la = await voice.lineAudio(line, 'shared');
      if (la.cached) report.alreadyCached++; else report.rendered++;
    } catch (e) {
      report.failed.push({ key: line.key, lang: line.lang, error: (e as Error).message });
    }
  }
  return report;
}
