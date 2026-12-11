/* Approved answers for the top ten objections (RR-261). */
import { describe, expect, it } from 'vitest';
import type { Turn } from '../../core/kernel.js';
import { defaultRules } from '../../core/types.js';
import { buildSlots, istMoment } from '../../core/time.js';
import { samplePolicies } from '../../core/sample/index.js';
import { createDialogue, type ScriptDialogue } from '../../core/script/index.js';
import { OBJECTIONS } from '../../core/script/objections.js';
import { allowedClaims, checkClaims } from '../reply/claims.js';
import { createNlu } from './index.js';

const now = istMoment('2026-11-22', 10 * 60 + 30);
const rules = defaultRules();
const policy = samplePolicies(now).find(p => p.no === 'HD-MOT-2026-00101')!;
const nlu = createNlu({ clock: () => now });
/** where each objection is heard */
const WHERE: Record<string, string[]> = {
  price: ['me', 'go'], discount: ['me', 'go', 'price'], already_renewed: ['me', 'go'], busy: ['me'], call_later: ['me', 'go'],
  think_it_over: ['me', 'go', 'price'], not_interested: ['me', 'go'], sold: ['me', 'go'], fraud: ['me', 'go'], annoyed: ['me', 'go'],
};
/** said another way than the examples */
const PARAPHRASE: Record<string, [string, string | null]> = {
  price: ['The premium is a lot this year', 'is saal premium bahut zyada hai'],
  discount: ['Any chance of a lower price?', 'thoda kam kar do'],
  already_renewed: ['Already renewed through someone else', 'pehle hi kisi aur se renew kar liya'],
  busy: ['I cannot talk right now, I am in a meeting', null],
  call_later: ['Phone me back tomorrow', 'kal phone karna'],
  think_it_over: ['Just send the details on WhatsApp', 'details bhej do'],
  not_interested: ['No, I do not want it', 'nahi chahiye'],
  sold: ['The car is sold', 'gaadi bech di'],
  fraud: ['How can I trust you, is this a scam?', null],
  annoyed: ['You guys keep calling me, it is irritating', null],
};

function at(path: string[]): { d: ScriptDialogue; t: Turn } {
  const d = createDialogue({ policy, rules, lang: 'en', now, attempt: 1, reason: 'first', slots: buildSlots(now, rules), handoverTo: 'Kowsalya Ravi', langs: ['en'], checks: { dnc: true, window: true } }) as ScriptDialogue;
  let t = d.start();
  for (const id of path) t = d.handle(id);
  return { d, t };
}

describe('top ten objections (RR-261)', () => {
  it('lists ten', () => expect(OBJECTIONS).toHaveLength(10));

  for (const o of OBJECTIONS) {
    it(`${o.id}: gets its approved answer, also when said another way`, async () => {
      const { d } = at(WHERE[o.id]);
      const t = d.handle(o.intent);
      const said = t.say.map(l => l.key);
      for (const k of o.lines) expect(said).toContain(k);
      for (const [english, native] of [[o.examples[0], null] as const, PARAPHRASE[o.id]]) {
        const s = at(WHERE[o.id]);
        const r = await nlu.classify({ heard: { text: native ?? english, english, lang: 'en', audioSec: 1, ms: 1 }, options: s.t.expect, lang: 'en', lastLineEnglish: s.t.say.map(l => l.text).join(' ') });
        expect(r.intent, english).toBe(o.intent);
      }
      // answers carry only numbers and names from the call data
      const allowed = allowedClaims({ facts: rules.facts, rules, policy });
      for (const l of t.say) expect(checkClaims(l.text, allowed), l.text).toEqual({ ok: true, problems: [] });
    });
  }

  it('closes politely after a second refusal, without pressing', () => {
    const a = at(['me', 'go', 'price', 'discount']);
    // first no is confirmed; agreeing to the check closes
    expect(a.d.handle('no').end).toBeUndefined();
    const end = a.d.handle('right');
    expect(end.end?.outcome).toBe('not_interested');
    expect(end.say.map(l => l.key)).toEqual(['notIntClose']);
    const b = at(['me', 'go']);
    expect(b.d.handle('notint').end).toBeUndefined();
    expect(b.d.handle('right').end?.outcome).toBe('not_interested');
  });
});
