/* Parity with the demo: every line the demo can speak (tools/voice/.work/lines_<lang>.json, made by walking every
   branch of the demo for every sample policy) must come out of this engine with the same wording.
   Lines that do not depend on the clock must match exactly. Lines that name a callback time or use the
   greeting of the hour are compared with those parts replaced by a marker. The demo file also lists lines that
   voice.js checks for but no call path reaches (a script line combined with every slot); those are matched by
   pattern too. */
import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Turn } from '../kernel.js';
import { defaultRules, type DialogueInput } from '../types.js';
import { buildSlots, istMoment } from '../time.js';
import { samplePolicies } from '../sample/index.js';
import { createDialogue } from './index.js';
import { isSideIntent } from './intents.js';
import { HUMAN_LINE_KEYS } from '../langs/en.js';
import { getPack } from '../langs/index.js';

/* Lines new in the product on the demo's own paths (the check before closing as not interested, the closings that
   say the next step) are not demo lines; the demo lines they replace on those paths are listed here. */
const NEW_KEYS: ReadonlySet<string> = new Set(HUMAN_LINE_KEYS);
const REPLACED = (lang: string): Set<string> => new Set([getPack(lang).lines.notInt, getPack(lang).lines.laterClose]);

const WORK = '/home/claude/ssg/premium/tools/voice/.work';
const DAY = '2026-11-22';
const rules = defaultRules();

interface DemoLine { text: string; from: string }
function demoLines(lang: string): DemoLine[] {
  return (JSON.parse(readFileSync(WORK + '/lines_' + lang + '.json', 'utf8')) as { lines: DemoLine[] }).lines;
}

/** the parts that depend on the clock, replaced by markers */
function pattern(lang: string, s: string): string {
  if (lang === 'en') {
    return s.replace(/^Good (morning|afternoon|evening)/, '<GREETING>')
      .replace(/(today|tomorrow|the day after tomorrow|on \d{1,2} [A-Z][a-z]+) at \d{1,2}:\d{2} (AM|PM)/g, '<SLOT>');
  }
  return s.replace(/(இன்று|நாளை மறுநாள்|நாளை|\d{1,2} \S+) (காலை|மதியம்|மாலை|இரவு) \d{1,2}(:\d{2})? மணிக்கு/g, '<SLOT>');
}

function input(no: string, lang: string, now: Date, reason: DialogueInput['reason']): DialogueInput {
  const policy = samplePolicies(now).find(p => p.no === no)!;
  return { policy, rules, lang, now, attempt: 1, reason, slots: buildSlots(now, rules), handoverTo: rules.transferDesk, langs: [lang], checks: { dnc: true, window: true } };
}

/** every line of every branch, answering with each option on offer (other times, language changes and the
    "no, another time" loop are left out: the demo has none of them) */
function walk(inp: DialogueInput, out: Set<string>): number {
  let calls = 0;
  const run = (path: string[]): void => {
    const d = createDialogue(inp); calls++;
    const keep = (t: Turn): void => t.say.forEach(l => { if (!NEW_KEYS.has(l.key)) out.add(l.speak); });
    let t: Turn = d.start();
    keep(t);
    for (const id of path) { t = d.handle(id); keep(t); }
    if (t.end || path.length >= 12) return;
    for (const o of t.expect) {
      if (o.id === 'time' || o.id.startsWith('lang:')) continue;
      // the any-time handlers are new in the product; the demo has none of them
      if (['priceq', 'hold', 'angry', 'offtopic', 'question', 'trust', 'unsure'].includes(o.id) || (o.id === 'robot' && path.length > 0)) continue;
      if (o.id === 'no' && t.expect.some(x => x.id === 'right')) continue;
      // FAQ and soft objections are new in the product (the demo has none) and come back to the same question
      if (isSideIntent(o.id)) continue;
      run([...path, o.id]);
    }
  };
  run([]);
  const v = createDialogue(inp); v.voicemail().say.forEach(l => out.add(l.speak)); calls++;
  return calls;
}

const haveFiles = existsSync(WORK + '/lines_en.json') && existsSync(WORK + '/lines_ta.json');

describe.runIf(haveFiles)('parity with the demo', () => {
  for (const lang of ['en', 'ta']) {
    it('says every demo line in ' + lang, () => {
      const mine = new Set<string>();
      const nos = samplePolicies(istMoment(DAY, 600)).map(p => p.no);
      // every branch for every policy, at a morning, afternoon and evening clock, first call and promised callback
      for (const mins of [9 * 60, 14 * 60, 19 * 60]) {
        const now = istMoment(DAY, mins);
        for (const no of nos) for (const reason of ['first', 'callback'] as const) walk(input(no, lang, now, reason), mine);
      }
      // callback times at every half hour of the day (they do not name the customer)
      for (let mins = 0; mins < 24 * 60; mins += 30) walk(input(nos[0], lang, istMoment(DAY, mins), 'first'), mine);

      const demo = demoLines(lang);
      const minePat = new Set([...mine].map(s => pattern(lang, s)));
      const exactMissing: string[] = [], patternMissing: string[] = [];
      const replaced = REPLACED(lang);
      let exact = 0, byPattern = 0;
      const reachedNotExact: string[] = [];
      for (const l of demo) {
        const clock = pattern(lang, l.text) !== l.text;
        if (mine.has(l.text) || replaced.has(l.text)) { exact++; continue; }
        if (clock && minePat.has(pattern(lang, l.text))) {
          byPattern++;
          if (!l.from.startsWith('expected')) reachedNotExact.push(l.from + ' | ' + l.text);
          continue;
        }
        (clock ? patternMissing : exactMissing).push(l.from + ' | ' + l.text);
      }
      const demoPat = new Set(demo.map(l => pattern(lang, l.text)));
      const extra = [...minePat].filter(s => !demoPat.has(s));

      expect(exactMissing).toEqual([]);
      expect(patternMissing).toEqual([]);
      expect(extra).toEqual([]);
      expect(exact + byPattern).toBe(demo.length);
      // a line the demo says on a call path comes out exactly at the same clock; only the slot combinations
      // voice.js lists without a path ('expected ...') are matched by pattern alone
      expect(reachedNotExact).toEqual([]);
      console.log(`parity ${lang}: ${demo.length} demo lines, ${exact} exact, ${byPattern} by pattern (lines no call path reaches), ${mine.size} distinct lines produced`);
    });
  }
});
