/* sendBlock: the sender's question at the moment of sending, "may this message recorded earlier still go out?" */
import { describe, expect, it } from 'vitest';
import { MemoryStore } from '../testing/memory-store.js';
import { defaultRules, type Rules } from '../types.js';
import { comparisonPlace } from './holdout.js';
import { sendBlock } from './messages.js';
import { policy } from './testkit.js';

function rules(over: Partial<Rules> = {}): Rules { return { ...defaultRules(), ...over }; }
function ctxOf(r: Rules) { return { store: new MemoryStore({ rules: r }), rules: r }; }

describe('sendBlock', () => {
  it('lets a message go when nothing has changed', async () => {
    expect(await sendBlock(ctxOf(rules()), policy(), 'whatsapp', 'ta')).toBeNull();
    expect(await sendBlock(ctxOf(rules()), policy(), 'sms', 'en')).toBeNull();
  });

  it('stops every message while all calling is paused', async () => {
    expect(await sendBlock(ctxOf(rules({ callingPaused: true })), policy(), 'sms', 'en')).toMatchObject({ code: 'paused' });
  });

  it('stops a message to a customer on the do-not-call list, or whose call consent was withdrawn', async () => {
    expect(await sendBlock(ctxOf(rules()), policy({ dnc: true }), 'sms', 'en')).toMatchObject({ code: 'dnc', why: 'Priya Devi is on the do-not-call list' });
    const withdrawn = policy({ consent: { call: { state: 'n', source: 'Customer asked' } } });
    expect(await sendBlock(ctxOf(rules()), withdrawn, 'sms', 'en')).toMatchObject({ code: 'dnc' });
    expect(await sendBlock(ctxOf(rules()), undefined, 'sms', 'en')).toMatchObject({ code: 'dnc' });
  });

  it('stops a message on a channel the customer refused, without moving it to another channel', async () => {
    const noWa = policy({ wa: false, consent: { whatsapp: { state: 'n', source: 'list' } } });
    expect(await sendBlock(ctxOf(rules()), noWa, 'whatsapp', 'en')).toMatchObject({ code: 'channel', why: 'Priya Devi does not allow messages by WhatsApp' });
    expect(await sendBlock(ctxOf(rules()), noWa, 'sms', 'en')).toBeNull();
  });

  it('stops a message to a customer who is now in the comparison group', async () => {
    const p = policy();
    const pct = Math.floor(comparisonPlace(p.no) / 100) + 1;
    expect(await sendBlock(ctxOf(rules({ holdoutPct: pct })), p, 'sms', 'en')).toMatchObject({ code: 'comparison' });
  });

  it('stops a message in a language Ria may not use now: switched off, or its script not approved while approval is required', async () => {
    expect(await sendBlock(ctxOf(rules({ languages: { enabled: ['en'], default: 'en', requireApproval: false } })), policy(), 'sms', 'ta')).toMatchObject({ code: 'language' });
    const strict = rules({ languages: { enabled: ['en', 'ta'], default: 'en', requireApproval: true } });
    const b = await sendBlock(ctxOf(strict), policy(), 'sms', 'en');
    expect(b).toMatchObject({ code: 'language' });
    expect(b!.why).toMatch(/English script is not switched on or not approved/);
  });
});
