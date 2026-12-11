/* Mirroring the caller's language and register (RR-260). Following the caller into another language is
   the call session's job (call-session.ts followLanguage, tested in call-session.test.ts); this checks what
   the script says once it has. */
import { describe, expect, it } from 'vitest';
import { defaultRules } from '../../core/types.js';
import { buildSlots, istMoment } from '../../core/time.js';
import { samplePolicies } from '../../core/sample/index.js';
import { createDialogue, type ScriptDialogue } from '../../core/script/index.js';
import { createNlu } from './index.js';

const now = istMoment('2026-11-22', 10 * 60 + 30);
const rules = { ...defaultRules(), languages: { enabled: ['en', 'hi', 'ta'], default: 'en', requireApproval: false } };
const policy = samplePolicies(now).find(p => p.no === 'HD-MOT-2026-00101')!;
const dlg = (lang: string): ScriptDialogue => createDialogue({ policy, rules, lang, now, attempt: 1, reason: 'first', slots: buildSlots(now, rules), handoverTo: 'Kowsalya Ravi', langs: ['en', 'hi'], checks: { dnc: true, window: true } }) as ScriptDialogue;

describe('mirrors the caller (RR-260)', () => {
  it('answers a Hindi or Hinglish caller in Hindi, with "ji"', async () => {
    const d = dlg('en');
    const t = d.start();
    const nlu = createNlu({ clock: () => now });
    const r = await nlu.classify({ heard: { text: 'Hindi mein baat kijiye', english: 'Please speak in Hindi', lang: 'hi', audioSec: 1, ms: 1 }, options: t.expect, lang: 'en', lastLineEnglish: '' });
    expect(r.intent).toBe('lang:hi');
    const next = d.handle(r.intent!, r.data);
    expect(d.lang).toBe('hi');
    expect(next.say.every(l => l.lang === 'hi')).toBe(true);
    expect(next.say.map(l => l.text).join(' ')).toContain('जी');
  });

  it('answers an English caller in English', () => {
    const d = dlg('en');
    d.start();
    const t = d.handle('me');
    expect(t.say.every(l => l.lang === 'en')).toBe(true);
  });

  it('stays warm and respectful with a curt caller: the same approved lines', () => {
    const curt = dlg('en'), polite = dlg('en');
    curt.start(); polite.start();
    const a = curt.handle('me', { text: 'Yes. What.' });
    const b = polite.handle('me', { text: 'Yes, this is he, thank you for calling.' });
    expect(a.say.map(l => l.text)).toEqual(b.say.map(l => l.text));
    expect(a.say[0].text).toMatch(/^Thank you\./);
  });
});
