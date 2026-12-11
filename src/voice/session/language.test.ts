/* Following the customer's language on a call: after one clear answer by default, after two or never as the agent
   says, only among the call's languages, with the reason given to the script engine, and Hinglish kept on short
   English replies. Loopback carrier, fake providers, virtual clock. */
import { describe, expect, it } from 'vitest';
import type { CallReport, LangCode } from '../../core/kernel.js';
import type { ResolvedAgent } from '../../core/agents/types.js';
import type { DialogueInput } from '../../core/types.js';
import { loopbackRig, sampleInput } from '../sim/harness.js';
import { FakeDialogue, type FakeDialogueOptions } from '../sim/fakes.js';
import { promptedConfig } from '../prompted/testkit.js';
import { agentSessionTuning } from '../runtime/native.js';

/** the fake script engine, also keeping the reason it was given for each switch */
class ReasonDialogue extends FakeDialogue {
  readonly reasons: string[] = [];
  constructor(o: FakeDialogueOptions) { super(o); }
  override setLang(lang: LangCode, why?: string): boolean {
    this.reasons.push(lang + ':' + (why ?? '-'));
    return super.setLang(lang);
  }
}

const steps = { steps: [{ say: 800 }, { say: 900 }, { say: 700 }, { say: 700 }] };

async function run(heard: Array<{ text: string; english?: string; lang?: string }>, o: { langs?: string[]; lang?: string; follow?: 'after1' | 'after2' | 'never' } = {}) {
  const dialogues: ReasonDialogue[] = [];
  const rig = loopbackRig({
    script: steps, heard,
    createDialogue: (input) => { const d = new ReasonDialogue({ lang: input.lang, langs: ['en', 'hi', 'hg', 'ta'] }); dialogues.push(d); return d; },
  });
  const base = sampleInput('HD-MOT-2026-00102', o.lang ?? 'en');
  const input: DialogueInput = { ...base, langs: o.langs ?? ['en', 'hi', 'hg', 'ta'] };
  if (o.follow) {
    const config = promptedConfig({ overview: { mode: 'scripted', name: 'Motor renewals', purpose: 'renewals' }, conversation: { followLanguage: o.follow } as never });
    input.agent = { id: 'ag-1', name: 'Motor renewals', version: 1, config, values: {} } as ResolvedAgent;
  }
  await rig.runtime.start({ callId: 'CALL-1', policyNo: input.policy.no, to: '+919876543210', input });
  await rig.clock.run(() => rig.reports.some((r) => r.callId === 'CALL-1'));
  const report = rig.reports.find((r) => r.callId === 'CALL-1') as CallReport;
  const d = dialogues[0];
  const switches = rig.events.filter((e) => e.type === 'state' && (e.data as { state: string }).state === 'language').map((e) => (e.data as { lang: string }).lang);
  return { rig, report, d, calls: d.calls, reasons: d.reasons, switches, hints: rig.stt.received.map((x) => x.langHint) };
}

describe('following the customer\'s language', () => {
  it('switches from English to Hinglish after one answer, before handling it, and says why', async () => {
    const r = await run([
      { text: 'haan main bol raha hoon', english: 'yes', lang: 'hg' },
      { text: 'renew kar do', english: 'renew', lang: 'hg' },
      { text: 'WhatsApp pe bhej do', english: 'whatsapp', lang: 'hg' },
    ]);
    expect(r.calls.indexOf('setLang:hg')).toBeLessThan(r.calls.indexOf('handle:me'));
    expect(r.reasons).toEqual(['hg:spoke']);
    expect(r.switches).toEqual(['hg']);
    expect(r.hints).toEqual(['en', 'hg', 'hg']);
    expect(r.report.langsUsed).toEqual(['en', 'hg']);
  });

  /* Changed deliberately (fix round): Hindi and Hinglish are one spoken language. The recogniser, not the customer,
     chooses Devanagari or Roman letters, so the words' script never moves a call between them; from English the
     call goes into Hinglish when it is enabled. */
  it('follows English -> Hindi family -> English; Devanagari and Roman Hindi keep the call in Hinglish', async () => {
    const r = await run([
      { text: 'हाँ जी', english: 'yes', lang: 'hi' },
      { text: 'renew kar do', english: 'renew', lang: 'hg' },
      { text: 'please send it on whatsapp', english: 'whatsapp', lang: 'en' },
    ]);
    expect(r.switches).toEqual(['hg', 'en']);
    expect(r.reasons).toEqual(['hg:spoke', 'en:spoke']);
  });

  it('never moves between Hindi and Hinglish on the script of the words, only when asked', async () => {
    const hg = await run([
      { text: 'हाँ जी बोलिए', english: 'yes', lang: 'hi' },
      { text: 'रिन्यू कर दो', english: 'renew', lang: 'hi' },
      { text: 'व्हाट्सएप पर भेज दो', english: 'whatsapp', lang: 'hi' },
    ], { lang: 'hg' });
    expect(hg.switches).toEqual([]);
    const hi = await run([
      { text: 'haan ji boliye', english: 'yes', lang: 'hg' },
      { text: 'renew kar do', english: 'renew', lang: 'hg' },
      { text: 'WhatsApp pe bhej do', english: 'whatsapp', lang: 'hg' },
    ], { lang: 'hi' });
    expect(hi.switches).toEqual([]);
    const asked = await run([{ text: 'Hinglish mein baat karo', english: 'switch to hg', lang: 'hi' }, { text: 'yes' }], { lang: 'hi' });
    expect(asked.reasons).toEqual(['hg:asked']);
  });

  it('a Hindi call that moved to English goes back to Hindi, not Hinglish', async () => {
    const r = await run([
      { text: 'yes I am speaking', english: 'yes', lang: 'en' },
      { text: 'हाँ बोलिए', english: 'yes', lang: 'hi' },
      { text: 'renew', english: 'renew', lang: 'en' },
    ], { lang: 'hi' });
    expect(r.switches).toEqual(['en', 'hi']);
  });

  it('keeps a Hinglish call on a short English reply', async () => {
    const r = await run([
      { text: 'yes correct', english: 'yes', lang: 'en' },
      { text: 'renew', english: 'renew', lang: 'en' },
      { text: 'whatsapp', english: 'whatsapp', lang: 'en' },
    ], { lang: 'hg' });
    expect(r.switches).toEqual([]);
    expect(r.calls.some((c) => c.startsWith('setLang'))).toBe(false);
  });

  it('switches only among the call\'s languages', async () => {
    const r = await run([
      { text: 'ஆமாம்', english: 'yes', lang: 'ta' },
      { text: 'புதுப்பிக்கவும்', english: 'renew', lang: 'ta' },
      { text: 'வாட்ஸ்அப்', english: 'whatsapp', lang: 'ta' },
    ], { langs: ['en', 'hi', 'hg'] });
    expect(r.switches).toEqual([]);
    expect(r.calls.some((c) => c.startsWith('setLang'))).toBe(false);
    // nor when the customer asks for it
    const asked = await run([{ text: 'switch to ta' }, { text: 'yes' }], { langs: ['en', 'hi'] });
    expect(asked.calls.some((c) => c.startsWith('setLang'))).toBe(false);
  });

  it('a request for a language wins over the language it was said in, and is given as asked', async () => {
    // "Hindi mein baat karo" is Hinglish words asking for Hindi
    const r = await run([{ text: 'Hindi mein baat karo', english: 'switch to hi', lang: 'hg' }, { text: 'yes' }]);
    expect(r.reasons).toEqual(['hi:asked']);
    expect(r.switches).toEqual(['hi']);
  });

  it('with the agent set to after two answers, waits for the second in a row', async () => {
    const r = await run([
      { text: 'haan main bol raha hoon', english: 'yes', lang: 'hg' },
      { text: 'renew kar do', english: 'renew', lang: 'hg' },
      { text: 'WhatsApp pe bhej do', english: 'whatsapp', lang: 'hg' },
    ], { follow: 'after2' });
    expect(r.calls.indexOf('setLang:hg')).toBeGreaterThan(r.calls.indexOf('handle:me'));
    expect(r.calls.indexOf('setLang:hg')).toBeLessThan(r.calls.indexOf('handle:renew'));
    expect(r.hints).toEqual(['en', 'en', 'hg']);
  });

  it('with the agent set to never, stays in its language unless the customer asks', async () => {
    const r = await run([
      { text: 'haan main bol raha hoon', english: 'yes', lang: 'hg' },
      { text: 'renew kar do', english: 'renew', lang: 'hg' },
      { text: 'WhatsApp pe bhej do', english: 'whatsapp', lang: 'hg' },
    ], { follow: 'never' });
    expect(r.switches).toEqual([]);
    const asked = await run([{ text: 'Hindi mein baat karo', english: 'switch to hi', lang: 'hg' }, { text: 'yes' }], { follow: 'never' });
    expect(asked.switches).toEqual(['hi']);
  });
});

describe('a language the customer asked for holds', () => {
  it('Hindi-family answers right after asking for English do not move the call; two clear ones in a row after that do', async () => {
    const r = await run([
      { text: 'English please', english: 'switch to en', lang: 'en' },
      { text: 'haan main bol raha hoon', english: 'yes', lang: 'hg' }, // 1st answer after the request: held
      { text: 'renew kar do', english: 'renew', lang: 'hg' }, // 2nd: held
      { text: 'WhatsApp pe bhej do', english: 'whatsapp', lang: 'hg' }, // 3rd, and still Hinglish: she follows
    ], { lang: 'hg' });
    expect(r.reasons).toEqual(['en:asked', 'hg:spoke']);
    expect(r.calls.indexOf('setLang:hg')).toBeGreaterThan(r.calls.indexOf('handle:renew'));
    expect(r.calls.indexOf('setLang:hg')).toBeLessThan(r.calls.indexOf('handle:wa'));
  });

  it('after the hold, one answer in another language is not enough: it takes two in a row', async () => {
    const r = await run([
      { text: 'English please', english: 'switch to en', lang: 'en' },
      { text: 'yes speaking', english: 'yes', lang: 'en' },
      { text: 'please renew it', english: 'renew', lang: 'en' },
      { text: 'WhatsApp pe bhej do', english: 'whatsapp', lang: 'hg' }, // one Hinglish answer: stays English
    ], { lang: 'hg' });
    expect(r.reasons).toEqual(['en:asked']);
    expect(r.report.langsUsed).toEqual(['hg', 'en']);
  });

  it('without a request the call follows at once, as the agent says', async () => {
    const r = await run([
      { text: 'yes I am speaking', english: 'yes', lang: 'en' },
      { text: 'haan renew kar do', english: 'renew', lang: 'hg' },
      { text: 'whatsapp', english: 'whatsapp', lang: 'en' },
    ], { lang: 'hg' });
    expect(r.reasons).toEqual(['en:spoke', 'hg:spoke']);
  });

  it('asking for the language the call is already in holds it too', async () => {
    const r = await run([
      { text: 'English please', english: 'switch to en', lang: 'en' },
      { text: 'haan main bol raha hoon', english: 'yes', lang: 'hg' },
      { text: 'renew', english: 'renew', lang: 'en' },
      { text: 'whatsapp', english: 'whatsapp', lang: 'en' },
    ]);
    expect(r.reasons).toEqual([]);
    expect(r.switches).toEqual([]);
  });

  it('English written in Devanagari (a recogniser still in hi-IN) is read as English after asking for English', async () => {
    const r = await run([
      { text: 'टॉक टू मी इन इंग्लिश', english: 'switch to en', lang: 'hi' },
      { text: 'सो टेल मी व्हाट इस थे मैटर', english: 'yes', lang: 'hi' },
      { text: 'यस प्लीज़ रिन्यू इट', english: 'renew', lang: 'en' },
      { text: 'व्हाय वेयर यू नॉट लिसनिंग टू में', english: 'whatsapp', lang: 'hi' },
    ], { lang: 'hg' });
    expect(r.reasons).toEqual(['en:asked']);
    // the words were understood in English, with their language corrected
    const heard = r.rig.events.filter((e) => e.type === 'heard').map((e) => (e.data as { lang: string }).lang);
    expect(heard).toEqual(['hi', 'en', 'en', 'en']);
  });
});

describe('the agent setting "Follow the customer\'s language"', () => {
  const agent = (follow?: string): ResolvedAgent => {
    const config = promptedConfig({ overview: { mode: 'scripted', name: 'Motor renewals', purpose: 'renewals' }, ...(follow ? { conversation: { followLanguage: follow } as never } : {}) });
    return { id: 'ag-1', name: 'Motor renewals', version: 1, config, values: {} };
  };
  it('maps onto how many answers the session waits for', () => {
    expect(agentSessionTuning(agent(), 600_000).langSwitchAfter).toBe(1);
    expect(agentSessionTuning(agent('after1'), 600_000).langSwitchAfter).toBe(1);
    expect(agentSessionTuning(agent('after2'), 600_000).langSwitchAfter).toBe(2);
    expect(agentSessionTuning(agent('never'), 600_000).langSwitchAfter).toBe(0);
  });
});
