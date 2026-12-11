import { describe, expect, it } from 'vitest';
import type { Turn } from '../kernel.js';
import { defaultRules, type DialogueInput, type Policy } from '../types.js';
import { buildSlots, istMoment } from '../time.js';
import { samplePolicies } from '../sample/index.js';
import { walkDialogue } from '../testing/walk.js';
import { createDialogue, type ScriptDialogue } from './index.js';
import { checkTool, knownPoints, STAGES, stageOfPoint, type ConversationStage } from './stages.js';

const now = istMoment('2026-11-22', 10 * 60 + 30);
const rules = defaultRules();
const P = (no: string): Policy => samplePolicies(now).find(p => p.no === no)!;
const inp = (over: Partial<DialogueInput> = {}): DialogueInput => ({
  policy: P('HD-MOT-2026-00101'), rules, lang: 'en', now, attempt: 1, reason: 'first', slots: buildSlots(now, rules),
  handoverTo: 'Kowsalya Ravi', langs: ['en', 'ta'], checks: { dnc: true, window: true }, ...over,
});
const dlg = (over: Partial<DialogueInput> = {}): ScriptDialogue => createDialogue(inp(over)) as ScriptDialogue;
const ids = (t: Turn): string[] => t.expect.map(o => o.id);
const keys = (t: Turn): string[] => t.say.map(l => l.key);

/** plays the answers and returns the stage after each turn */
function stages(d: ScriptDialogue, path: string[]): ConversationStage[] {
  d.start();
  const out: ConversationStage[] = [d.conversationStage];
  for (const id of path) { d.handle(id); out.push(d.conversationStage); }
  return out;
}

const SIDE = ['robot', 'priceq', 'hold', 'angry', 'offtopic', 'question', 'trust', 'unsure'];

describe('conversation stages (RR-254)', () => {
  it('maps every point of the script to a stage', () => {
    for (const p of knownPoints()) expect(STAGES[stageOfPoint(p)]).toBeDefined();
    expect(() => stageOfPoint('nowhere')).toThrow();
  });

  it('ends each of the three branches in the right state', () => {
    const q = dlg();
    expect(stages(q, ['me', 'go', 'renew', 'wa'])).toEqual(['GREETING', 'PURPOSE', 'QUALIFY', 'QUALIFIED', 'CLOSE']);
    expect(q.result().outcome).toBe('renewal_agreed');
    const a = dlg();
    expect(stages(a, ['me', 'go', 'price', 'discount', 'yes', 'slot0'])).toEqual(['GREETING', 'PURPOSE', 'QUALIFY', 'QUALIFY', 'QUALIFY', 'QUALIFIED', 'CLOSE']);
    expect(a.result().outcome).toBe('human_followup_needed');
    const n = dlg();
    expect(stages(n, ['me', 'busy', 'slot1', 'right'])).toEqual(['GREETING', 'PURPOSE', 'NOT_NOW', 'NOT_NOW', 'CLOSE']);
    expect(n.result().outcome).toBe('callback_requested');
    const x = dlg();
    // "not interested" is checked once before the call closes (confirmNotInt is still QUALIFY)
    expect(stages(x, ['me', 'go', 'notint', 'right'])).toEqual(['GREETING', 'PURPOSE', 'QUALIFY', 'QUALIFY', 'CLOSE']);
    expect(x.result().outcome).toBe('not_interested');
    const e = dlg();
    expect(stages(e, ['me', 'go', 'elsewhere', 'skip', 'expskip'])).toEqual(['GREETING', 'PURPOSE', 'QUALIFY', 'NOT_INTERESTED', 'NOT_INTERESTED', 'CLOSE']);
    expect(e.result().outcome).toBe('already_renewed_elsewhere');
  });

  it('never takes more turns in a stage than its limit, on any branch', () => {
    walkDialogue(inp(), (_t, d, path) => {
      const seq = stages(dlg(), path);
      let run = 1;
      for (let i = 1; i < seq.length; i++) {
        run = seq[i] === seq[i - 1] ? run + 1 : 1;
        if (seq[i] !== 'CLOSE') expect(run).toBeLessThanOrEqual(STAGES[seq[i]].maxTurns);
      }
      void d;
    }, { withHandlers: true, maxDepth: 7 });
  });

  it('hands over to a person instead of going past the limit', () => {
    const d = dlg();
    d.start(); d.handle('me');
    const turns: Turn[] = [];
    for (let i = 0; i < 10; i++) {
      const t = d.handle('offtopic');
      turns.push(t);
      if (t.end) break;
    }
    const last = turns.at(-1)!;
    expect(last.end).toEqual({ outcome: 'transferred_to_human', hangup: 'transfer' });
    // goAhead was the first PURPOSE turn; three handler turns fit, the fourth goes to a person
    expect(turns.length).toBe(STAGES.PURPOSE.maxTurns);
    expect(d.transcript().some(x => x.t === 'note' && /Turn limit of the PURPOSE stage/.test(x.text))).toBe(true);

    // the callback read-back loop ("no, another time") used to have no end
    const c = dlg();
    c.start(); c.handle('me'); c.handle('busy');
    let t = c.handle('slot0');
    for (let i = 0; i < 6 && !t.end; i++) t = c.handle(i % 2 === 0 ? 'no' : 'slot1');
    expect(t.end?.outcome).toBe('transferred_to_human');

    // a silent caller is not handed to a person: the call ends
    const s = dlg();
    s.start(); s.handle('me'); s.handle('hold');
    s.silence(); s.silence();
    const end = s.silence();
    expect(end.end).toBeDefined();
    expect(keys(end)).toEqual(['silenceEnd']);
  });

  it('fires every handler mid-stage and comes back to the same point', () => {
    for (const path of [['me'], ['me', 'go'], ['me', 'go', 'price'], ['me', 'go', 'renew'], ['me', 'busy'], ['me', 'go', 'elsewhere'], ['me', 'go', 'sold']]) {
      const base = dlg();
      let t0 = base.start();
      for (const id of path) t0 = base.handle(id);
      const stage = base.conversationStage;
      const question = t0.say.at(-1)!.key;
      for (const h of SIDE.filter(x => ids(t0).includes(x))) {
        const d = dlg();
        d.start(); for (const id of path) d.handle(id);
        const t = d.handle(h);
        expect(t.end, h + ' after ' + path.join(',')).toBeUndefined();
        expect(d.conversationStage).toBe(stage);
        expect(ids(t)).toEqual(ids(t0));
        if (h !== 'hold' && h !== 'unsure' && h !== 'priceq') {
          // the question of the point is said again (the offer asks only "Would you like to renew?")
          expect(keys(t).at(-1)).toBe(question === 'offer2' ? 'offer2Ask' : question === 'later1' ? 'askTime' : question);
        }
        // and the point still takes its own answers
        const next = d.handle(ids(t0)[0]);
        const ref = dlg(); ref.start(); for (const id of path) ref.handle(id);
        expect(keys(next)).toEqual(keys(ref.handle(ids(t0)[0])));
      }
    }
  });

  it('says what each handler is for', () => {
    const at = (): ScriptDialogue => { const d = dlg(); d.start(); d.handle('me'); return d; };
    expect(keys(at().handle('robot'))).toEqual(['aiAgain', 'confirmed']);
    expect(keys(at().handle('hold'))).toEqual(['holdOn']);
    expect(at().handle('question').say[0].text).toBe('I\'ll have our advisor confirm the exact answer to that.');
    const price = at().handle('priceq');
    expect(keys(price)).toEqual(['offer2Premium', 'confirmed']);
    expect(price.say[0].text).toBe('The renewal premium is ₹' + P('HD-MOT-2026-00101').renewal.toLocaleString('en-IN') + '.');
    const h = dlg(); h.start(); h.handle('me');
    expect(h.handle('hold').listenMs).toBeGreaterThanOrEqual(20000);
    const l = dlg(); l.start(); l.handle('me'); l.handle('go'); l.handle('renew');
    expect(keys(l.handle('later'))).toEqual(['later1']);
    expect(l.conversationStage).toBe('NOT_NOW');
  });

  it('apologises to an angry caller and offers a person', () => {
    const d = dlg();
    d.start(); d.handle('me'); d.handle('go');
    const t = d.handle('angry');
    expect(keys(t)).toEqual(['sorry', 'offer2Ask']);
    expect(t.say[0].text).toBe('I\'m sorry about that. If you prefer, I can connect you to a person right away.');
    expect(ids(t)).toContain('human');
    expect(d.handle('human').end?.hangup).toBe('transfer');
  });

  it('does not tell the price before the identity check', () => {
    const t = dlg().start();
    expect(ids(t)).not.toContain('priceq');
    expect(ids(t)).not.toContain('later');
  });

  it('refuses a tool the stage does not allow', () => {
    expect(checkTool('QUALIFY', 'lookup_facts')).toEqual({ ok: true });
    expect(checkTool('GREETING', 'show_card')).toMatchObject({ ok: false, reason: expect.stringMatching(/not allowed in the GREETING stage/) });
    expect(checkTool('CLOSE', 'book_callback').ok).toBe(false);
    expect(checkTool('QUALIFY', 'transfer_money').ok).toBe(false);
    for (const s of Object.values(STAGES)) expect(s.tools).toContain('end_call');
  });
});
