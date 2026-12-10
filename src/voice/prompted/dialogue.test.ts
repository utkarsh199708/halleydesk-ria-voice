import { describe, expect, it } from 'vitest';
import type { SpokenLine } from '../../core/kernel.js';
import { createPromptedDialogue, END_OUTCOME_CODES, NO_MODEL_REASON, PROMPTED_LINES, SupersededAnswer } from './dialogue.js';
import { FakeToolChat, FakeToolRunner, type FakeReply } from './fakes.js';
import { checkReply, checkSentence, PROMPT_GUARDRAIL_RULES, PROMPT_GUARDRAILS, promptGuardrailsView } from './guardrails.js';
import { preparePrompted, PromptedSetupError } from './prepare.js';
import { fillTemplate } from './template.js';
import { httpConnection, llmConnection, promptedAgent, promptedInput } from './testkit.js';
import type { ToolChatReply } from './contracts.js';

const said = (t: { say: SpokenLine[] }): string[] => t.say.map((l) => l.text);
const lookup = httpConnection('cn-1', 'Policy lookup (sample)');

function dialogue(replies: FakeReply[], o: { agent?: ReturnType<typeof promptedAgent>; runner?: FakeToolRunner } = {}) {
  const chat = new FakeToolChat(replies);
  const runner = o.runner ?? new FakeToolRunner({ 'cn-1': { ok: true, status: 200, ms: 40, data: { status: 'active', ends: '30 Nov 2026' } } });
  const agent = o.agent ?? promptedAgent({ tools: { connectionIds: ['cn-1'] } });
  const d = createPromptedDialogue(promptedInput(agent), { chat, tools: runner, connections: [lookup] });
  return { d, chat, runner };
}

describe('a prompted call', () => {
  it('opens with the agent\'s fixed line, filled in and with the AI disclosure, which cannot be interrupted', () => {
    const { d, chat } = dialogue([]);
    const t = d.start();
    expect(t.say).toHaveLength(1);
    expect(t.say[0]).toMatchObject({ key: 'open1', lang: 'en', personal: true });
    expect(t.say[0]!.text).toMatch(/^Hello \w+, I am Ria, an AI assistant from SSG Insurance Brokers\. This call may be recorded\.$/);
    expect(t.bargeIn).toBe(false);
    expect(t.expect.map((o) => o.id)).toEqual(['free']);
    // the agent's silence check at its default, the session's usual 5 s
    expect(t.listenMs).toBe(5000);
    expect(d.flags()).toMatchObject({ ai: true, rec: true, nopay: true, dnc: true, window: true, breaches: [] });
    expect(d.transcript()[0]).toMatchObject({ t: 'line', who: 'agent', key: 'open1' });
    // the model is not asked anything before the customer speaks
    expect(chat.requests).toHaveLength(0);
  });

  it('says the disclosure first when the opening line forgot it', () => {
    const agent = promptedAgent({ script: { opening: 'Hello {{customer_name}}, calling about your policy.' } as never });
    const d = createPromptedDialogue(promptedInput(agent), { chat: new FakeToolChat(), tools: new FakeToolRunner(), connections: [] });
    const t = d.start();
    expect(t.say[0]!.text).toMatch(/^Hello, I am Ria, an AI assistant calling from SSG Insurance Brokers\. This call may be recorded\. Hello .+, calling about your policy\.$/);
    expect(d.transcript().some((x) => x.t === 'note' && /disclosure/.test(x.text))).toBe(true);
  });

  it('answers with the model\'s words, short spoken sentences, and gives the model the prompt, the call details and the fixed rules', async () => {
    const { d, chat } = dialogue(['Sure, **I can help** with that. Your policy is with Insurer A.']);
    d.start();
    const t = await d.respond({ text: 'Which insurer is my policy with?', english: 'Which insurer is my policy with?' });
    expect(said(t)).toEqual(['Sure, I can help with that.', 'Your policy is with Insurer A.']);
    expect(t.say.every((l) => l.key === 'llm' && l.personal && l.speak === l.text)).toBe(true);
    expect(t.bargeIn).toBe(true);
    expect(t.end).toBeUndefined();
    const req = chat.requests[0]!;
    const system = req.messages[0]!;
    expect(system.role).toBe('system');
    const sys = (system as { content: string }).content;
    expect(sys).toContain('You help ');
    expect(sys).toContain('policy_no: ');
    expect(sys).toContain(PROMPT_GUARDRAILS);
    // the opening is in the history as Ria's first message, then the customer's words
    expect(req.messages.slice(1).map((m) => m.role)).toEqual(['assistant', 'user']);
    expect(req.tools.map((x) => x.name)).toEqual(['policy_lookup_sample', 'end_call', 'transfer_to_person']);
    expect(req.tools[0]!.parameters).toMatchObject({ properties: { policy_no: { type: 'string' } }, required: ['policy_no'] });
    expect(d.usage().llmCalls).toBe(1);
    expect(d.transcript().filter((x) => x.who === 'cust').map((x) => x.text)).toEqual(['Which insurer is my policy with?']);
  });

  it('runs a tool the model asks for, says the filler line meanwhile, and answers with what the tool returned', async () => {
    const { d, chat, runner } = dialogue([
      { calls: [{ name: 'policy_lookup_sample', args: { policy_no: 'HD-MOT-2026-00102', extra: 'dropped' } }] },
      'Your policy is active and ends on 30 November.',
    ]);
    const interim: SpokenLine[] = [];
    d.setInterim((l) => interim.push(l));
    d.start();
    const t = await d.respond({ text: 'Is my policy active?', english: 'Is my policy active?' });
    expect(runner.runs).toEqual([{ connectionId: 'cn-1', args: { policy_no: 'HD-MOT-2026-00102' }, callId: 'CALL-1' }]);
    expect(interim.map((l) => [l.key, l.text])).toEqual([['filler', 'One moment, let me check that.']]);
    expect(said(t)).toEqual(['Your policy is active and ends on 30 November.']);
    // the tool's answer went back to the model with the id of its call
    const second = chat.requests[1]!.messages;
    const toolMsg = second[second.length - 1]!;
    expect(toolMsg).toMatchObject({ role: 'tool', toolCallId: 'call_1' });
    expect(JSON.parse((toolMsg as { content: string }).content)).toEqual({ ok: true, data: { status: 'active', ends: '30 Nov 2026' } });
    expect(second[second.length - 2]).toMatchObject({ role: 'assistant', toolCalls: [{ name: 'policy_lookup_sample' }] });
    const tr = d.transcript();
    expect(tr.map((x) => x.key ?? x.t)).toEqual(['open1', 'line', 'filler', 'note', 'llm']);
    expect(tr.find((x) => x.t === 'note')!.text).toBe('Looked up with "Policy lookup (sample)"');
    expect(d.usage().llmCalls).toBe(2);
  });

  it('tells the model when a tool fails or its arguments are wrong, and stops after three tool rounds', async () => {
    const runner = new FakeToolRunner({ 'cn-1': { ok: false, status: 503, ms: 3000, error: 'no answer within 3 seconds' } });
    const call = { calls: [{ name: 'policy_lookup_sample', args: { policy_no: 'X' } }] };
    const { d, chat } = dialogue([{ calls: [{ name: 'policy_lookup_sample', args: '{not json' }] }, call, { calls: [{ name: 'nope' }] }, 'I could not check that just now.'], { runner });
    d.start();
    const t = await d.respond({ text: 'Is it active?', english: 'Is it active?' });
    expect(said(t)).toEqual(['I could not check that just now.']);
    expect(runner.runs).toHaveLength(1);
    expect(chat.requests).toHaveLength(4);
    // the fourth request offers no tools: the model must answer in words
    expect(chat.requests[3]!.tools).toEqual([]);
    const tools = chat.requests[3]!.messages.filter((m) => m.role === 'tool').map((m) => JSON.parse((m as { content: string }).content));
    expect(tools).toEqual([
      { ok: false, error: 'The arguments were not valid JSON.' },
      { ok: false, error: 'no answer within 3 seconds' },
      { ok: false, error: 'There is no tool named nope.' },
    ]);
    expect(d.transcript().some((x) => x.t === 'note' && x.kind === 'warn' && /did not answer \(no answer within 3 seconds\)/.test(x.text))).toBe(true);
  });

  it('drops a sentence that breaks a rule before it is said, and hands over when nothing is left', async () => {
    const { d } = dialogue([
      'I can do that. Please tell me the OTP you received. Thank you.',
      'You will get a 20% discount if you renew today. Call 98765 43210 for details.',
    ]);
    d.start();
    const t1 = await d.respond({ text: 'Can you renew now?', english: 'Can you renew now?' });
    expect(said(t1)).toEqual(['I can do that.', 'Thank you.']);
    expect(d.flags().breaches).toEqual(['A sentence from the language model was not said: it mentioned card details, an OTP, a PIN or a password']);
    const t2 = await d.respond({ text: 'Any offers?', english: 'Any offers?' });
    expect(said(t2)).toEqual([PROMPTED_LINES.safe]);
    expect(t2.end).toEqual({ outcome: 'transferred_to_human', hangup: 'transfer' });
    expect(d.flags().breaches).toHaveLength(3);
    expect(d.result()).toMatchObject({ outcome: 'transferred_to_human', stage: 'WANTS_HUMAN', handover: 'unclear' });
    // nothing that was dropped is in the transcript
    expect(JSON.stringify(d.transcript())).not.toMatch(/98765|discount if|OTP you/);
  });

  it('maps end_call to the closest call outcome, says the closing line and keeps the summary for the team', async () => {
    const agent = promptedAgent({ script: { closing: 'Thank you for calling {{company}}. Goodbye.' } as never });
    const d = createPromptedDialogue(promptedInput(agent), {
      chat: new FakeToolChat([{ text: 'Glad I could help.', calls: [{ name: 'end_call', args: { outcome: 'resolved', summary: 'Asked when the policy ends; told 30 Nov.' } }] }]),
      tools: new FakeToolRunner(), connections: [],
    });
    d.start();
    const t = await d.respond({ text: 'That is all, thanks.', english: 'That is all, thanks.' });
    expect(said(t)).toEqual(['Glad I could help.', 'Thank you for calling SSG Insurance Brokers. Goodbye.']);
    expect(t.end).toEqual({ outcome: END_OUTCOME_CODES.resolved, hangup: 'ria' });
    expect(t.bargeIn).toBe(false);
    const r = d.result();
    expect(r).toMatchObject({ outcome: 'support_resolved', stage: 'CALL_ENDED', lang: 'en', humanAsked: false, handover: null, hungUp: false, doNotCall: false });
    expect(d.transcript().some((x) => x.t === 'note' && x.text === 'Summary from Ria: Asked when the policy ends; told 30 Nov.')).toBe(true);
    expect(END_OUTCOME_CODES).toEqual({
      resolved: 'support_resolved', callback: 'human_followup_needed', not_interested: 'not_interested', do_not_call: 'do_not_call_requested', other: 'human_followup_needed',
    });
  });

  it('hands over to a person when the model asks, with a live transfer only when the agent allows it', async () => {
    const run = async (over: Parameters<typeof promptedAgent>[0]) => {
      const d = createPromptedDialogue(promptedInput(promptedAgent(over)), {
        chat: new FakeToolChat([{ calls: [{ name: 'transfer_to_person', args: { reason: 'asked for a person' } }] }]), tools: new FakeToolRunner(), connections: [],
      });
      d.start();
      return { t: await d.respond({ text: 'I want to talk to a person', english: 'I want to talk to a person' }), d };
    };
    const live = await run({});
    expect(said(live.t)).toEqual([PROMPTED_LINES.handover]);
    expect(live.t.end).toEqual({ outcome: 'transferred_to_human', hangup: 'transfer' });
    expect(live.d.result()).toMatchObject({ humanAsked: true, handover: 'asked', stage: 'WANTS_HUMAN' });
    expect(live.d.flags().humanAsked).toBe(true);
    const off = await run({ transfer: { enabled: false } as never });
    expect(off.t.end).toEqual({ outcome: 'transferred_to_human', hangup: 'ria' });
    expect(off.d.transcript().some((x) => x.t === 'note' && /Live transfer is off/.test(x.text))).toBe(true);
    const own = await run({ transfer: { beforeLine: 'Connecting you to {{company}} now.' } as never });
    expect(said(own.t)).toEqual(['Connecting you to SSG Insurance Brokers now.']);
  });

  it('asks again with a fixed line when nothing was understood, and hands over the third time', () => {
    const { d } = dialogue([]);
    d.start();
    expect(said(d.unclear())).toEqual([PROMPTED_LINES.unclear]);
    expect(said(d.unclear('mmm'))).toEqual([PROMPTED_LINES.unclear]);
    const t = d.unclear();
    expect(said(t)).toEqual([PROMPTED_LINES.safe]);
    expect(t.end?.outcome).toBe('transferred_to_human');
    expect(d.transcript().filter((x) => x.who === 'cust')).toEqual([{ t: 'line', who: 'cust', text: 'mmm', heard: 'Not understood', lang: 'en' }]);
  });

  it('checks the customer is there after a silence and ends after the agent\'s number of silences', () => {
    const { d } = dialogue([]);
    d.start();
    expect(said(d.silence())).toEqual([PROMPTED_LINES.silence]);
    const t = d.silence();
    expect(said(t)).toEqual([PROMPTED_LINES.silenceEnd]);
    expect(t.end).toEqual({ outcome: 'no_answer_voicemail', hangup: 'ria' });
  });

  it('drops a model answer that comes after the call moved on, and keeps the chat history valid', async () => {
    let release!: (r: ToolChatReply) => void;
    const chat = new FakeToolChat([() => new Promise<ToolChatReply>((r) => { release = r; }), 'Fine.']);
    const d = createPromptedDialogue(promptedInput(), { chat, tools: new FakeToolRunner(), connections: [] });
    d.start();
    const late = d.respond({ text: 'hello', english: 'hello' });
    // the session gave up waiting and said the fixed line
    expect(said(d.unclear())).toEqual([PROMPTED_LINES.unclear]);
    release({ text: 'Too late.', toolCalls: [], ms: 1 });
    await expect(late).rejects.toBeInstanceOf(SupersededAnswer);
    const t = await d.respond({ text: 'are you there', english: 'are you there' });
    expect(said(t)).toEqual(['Fine.']);
    expect(chat.requests[1]!.messages.slice(1).map((m) => m.role)).toEqual(['assistant', 'user', 'assistant', 'user']);
    expect(JSON.stringify(d.transcript())).not.toContain('Too late');
  });

  it('reports a hang-up and a voicemail as the script engine does', () => {
    const a = dialogue([]).d;
    a.start();
    a.hangup();
    expect(a.result()).toMatchObject({ outcome: 'call_failed', hungUp: true, stage: 'OPENING_IDENTITY' });
    const b = dialogue([]).d;
    const t = b.voicemail();
    expect(t.say[0]!.text).toMatch(/AI assistant/);
    expect(t.end?.outcome).toBe('no_answer_voicemail');
    expect(b.result()).toMatchObject({ voicemail: true, stage: 'VOICEMAIL' });
    expect(b.flags().voicemail).toBe(true);
  });

  it('speaks only the agent\'s languages, and uses a language pack\'s own fixed lines', () => {
    const agent = promptedAgent({ voice: { langs: ['en', 'ta'], defaultLang: 'en' } as never });
    const d = createPromptedDialogue(promptedInput(agent, 'ta'), { chat: new FakeToolChat(), tools: new FakeToolRunner(), connections: [] });
    expect(d.lang).toBe('ta');
    d.start();
    expect(d.setLang('hi')).toBe(false);
    const t = d.unclear();
    expect(t.say[0]!.lang).toBe('ta');
    expect(t.say[0]!.text).not.toBe(PROMPTED_LINES.unclear);
    expect(d.setLang('en')).toBe(true);
    expect(said(d.unclear())).toEqual([PROMPTED_LINES.unclear]);
    expect(d.result).toThrow();
  });

  it('ends with do_not_call: the call outcome is a do-not-call request and the result says so (no contact on any channel follows)', async () => {
    const d = createPromptedDialogue(promptedInput(promptedAgent()), {
      chat: new FakeToolChat([{ text: 'I will make a note of that. Goodbye.', calls: [{ name: 'end_call', args: { outcome: 'do_not_call', summary: 'Asked not to be called again.' } }] }]),
      tools: new FakeToolRunner(), connections: [],
    });
    d.start();
    const t = await d.respond({ text: 'Please do not call me again.', english: 'Please do not call me again.' });
    expect(t.end?.outcome).toBe('do_not_call_requested');
    expect(d.result()).toMatchObject({ outcome: 'do_not_call_requested', doNotCall: true });
  });

  it('maps not_interested by the agent\'s purpose: a support call is resolved, never a declined renewal', async () => {
    const end = async (purpose: 'support' | 'renewals') => {
      const d = createPromptedDialogue(promptedInput(promptedAgent({ overview: { purpose } })), {
        chat: new FakeToolChat([{ text: 'Okay, goodbye.', calls: [{ name: 'end_call', args: { outcome: 'not_interested', summary: '' } }] }]),
        tools: new FakeToolRunner(), connections: [],
      });
      d.start();
      return (await d.respond({ text: 'No thanks.', english: 'No thanks.' })).end?.outcome;
    };
    expect(await end('support')).toBe('support_resolved');
    expect(await end('renewals')).toBe('not_interested');
  });

  it('asks for the agent\'s after-call fields with end_call and keeps only values that fit them', async () => {
    const agent = promptedAgent({
      afterCall: {
        fields: [
          { key: 'reason', label: 'Why they called', type: 'choice', group: 'said', choices: ['Claim', 'Documents'], description: '' },
          { key: 'resolved', label: 'Answered', type: 'yesno', group: 'assessment', description: '' },
          { key: 'note', label: 'Note', type: 'text', group: 'said', description: '' },
          { key: 'when', label: 'When', type: 'date', group: 'said', description: '' },
        ],
      },
    });
    const chat = new FakeToolChat([{
      text: 'Goodbye.',
      calls: [{ name: 'end_call', args: { outcome: 'resolved', summary: 'ok', fields: { reason: 'Claim', resolved: 'yes', note: 'call me on 9876543210', when: 'tomorrow', extra: 'x' } } }],
    }]);
    const d = createPromptedDialogue(promptedInput(agent), { chat, tools: new FakeToolRunner(), connections: [] });
    d.start();
    await d.respond({ text: 'That is all.', english: 'That is all.' });
    const endCall = chat.requests[0]!.tools.find((x) => x.name === 'end_call')!;
    expect(Object.keys((endCall.parameters.properties.fields as { properties: object }).properties)).toEqual(['reason', 'resolved', 'note', 'when']);
    // a choice not on the list, a date that is not a date and keys the agent does not have are dropped; numbers are masked
    expect(d.result().fields).toEqual({ reason: 'Claim', resolved: true, note: 'call me on 98XXX XX210' });
  });

  it('never gives the model a full mobile number the customer read out', async () => {
    const { d, chat } = dialogue(['Thank you.']);
    d.start();
    await d.respond({ text: 'My other number is 98765 43210', english: 'My other number is 98765 43210' });
    const sent = JSON.stringify(chat.requests[0]!.messages);
    expect(sent).not.toMatch(/43210/);
    expect(sent).toMatch(/98XXX XX210/);
    expect(JSON.stringify(d.transcript())).not.toMatch(/43210/);
  });

  it('says the disclosure first even when the AI words come late in the opening, and in a call in another language', () => {
    const late = promptedAgent({ script: { opening: 'Good morning. I am Ria, an AI assistant. This call may be recorded.' } as never });
    const t = createPromptedDialogue(promptedInput(late), { chat: new FakeToolChat(), tools: new FakeToolRunner(), connections: [] }).start();
    expect(t.say[0]!.text).toMatch(/^Hello, I am Ria, an AI assistant calling from SSG Insurance Brokers\. Good morning\./);
    const ta = promptedAgent({ voice: { langs: ['ta'], defaultLang: 'ta' } as never, script: { opening: 'வணக்கம் {{first_name}}.' } as never });
    const d = createPromptedDialogue(promptedInput(ta, 'ta'), { chat: new FakeToolChat(), tools: new FakeToolRunner(), connections: [] });
    const first = d.start().say[0]!.text;
    expect(first).toMatch(/^Hello, I am Ria, an AI assistant/);
    // the recording notice in the call's language, from the Tamil pack, right after the disclosure
    expect(first).toMatch(/^Hello, I am Ria, an AI assistant calling from SSG Insurance Brokers\. இந்த அழைப்பு பதிவு செய்யப்படலாம்\. வணக்கம்/);
    expect(d.flags()).toMatchObject({ ai: true, rec: true });
  });
});

describe('getting ready for a prompted call', () => {
  const agent = promptedAgent({ tools: { connectionIds: ['cn-1', 'cn-9'] }, voice: { llm: { connectionId: 'cn-5', model: '' } } as never });

  it('loads the agent\'s connections and its language model connection', async () => {
    const asked: string[][] = [];
    const chat = new FakeToolChat();
    const got = await preparePrompted(agent, {
      loadConnections: async (ids) => { asked.push(ids); return [lookup, llmConnection('cn-5')]; },
      chatFor: (_a, llm) => (llm?.id === 'cn-5' ? chat : null),
    });
    expect(asked).toEqual([['cn-1', 'cn-9', 'cn-5']]);
    expect(got.chat).toBe(chat);
    expect(got.connections.map((c) => c.id)).toEqual(['cn-1']);
    expect(got.missing).toEqual(['cn-9']);
    // tools answer "not connected" until the server's runner is given
    expect(await got.tools.run('cn-1', {}, { callId: 'C' })).toMatchObject({ ok: false });
  });

  it('refuses plainly when no model is set up, or the model connection is gone or is not a model', async () => {
    const plain = promptedAgent();
    await expect(preparePrompted(plain, { chatFor: () => null })).rejects.toThrow(NO_MODEL_REASON);
    await expect(preparePrompted(plain, {})).rejects.toBeInstanceOf(PromptedSetupError);
    await expect(preparePrompted(agent, { loadConnections: async () => [lookup], chatFor: () => new FakeToolChat() })).rejects.toThrow(/no longer exists/);
    await expect(preparePrompted(agent, { loadConnections: async () => [{ ...lookup, id: 'cn-5' }], chatFor: () => new FakeToolChat() })).rejects.toThrow(/is not a language model/);
    expect(NO_MODEL_REASON).toBe('This agent talks with a language model and none is set up: add one under API connections (kind Language model) or set LLM_BASE_URL, LLM_API_KEY and LLM_MODEL on the server.');
  });
});

describe('the guardrails', () => {
  it('finds phone and card numbers, secrets, discounts and claim promises', () => {
    expect(checkSentence('Call me on 98765 43210.')).toBe('phone_number');
    expect(checkSentence('Your card 4111-1111-1111-1111 is noted.')).toBe('card_number');
    expect(checkSentence('Please share the OTP.')).toBe('secret_asked');
    expect(checkSentence('What is your password?')).toBe('secret_asked');
    expect(checkSentence('Tell me the CVV on the back.')).toBe('secret_asked');
    expect(checkSentence('I can give you a discount.')).toBe('discount');
    expect(checkSentence('Your claim will be approved tomorrow.')).toBe('claim_promise');
    // ordinary facts pass: amounts, dates, policy and vehicle numbers
    for (const ok of ['The premium is ₹16,600.', 'It ends on 30 Nov 2026.', 'Policy HD-MOT-2026-00102 is active.', 'Your car TN 09 AB 2291 is covered.']) expect(checkSentence(ok)).toBeNull();
  });

  it('turns model text into at most four plain sentences', () => {
    expect(checkReply('- One.\n- Two!\n# Three? Four. Five.').keep).toEqual(['One.', 'Two!', 'Three?', 'Four.']);
    expect(checkReply('   ').keep).toEqual([]);
  });

  it('is exported as text and as data for the screens', () => {
    const v = promptGuardrailsView();
    expect(JSON.parse(JSON.stringify(v))).toEqual(v);
    expect(v.rules).toEqual([...PROMPT_GUARDRAIL_RULES]);
    expect(v.text).toBe(PROMPT_GUARDRAILS);
    expect(PROMPT_GUARDRAILS).toMatch(/OTP/);
    expect(PROMPT_GUARDRAILS).toMatch(/discount/);
  });

  it('fills template variables, leaving unknown ones empty', () => {
    expect(fillTemplate('Hi {{ first_name }}, from {{company}}{{nope}}.', { first_name: 'Ravi', company: 'HD' })).toBe('Hi Ravi, from HD.');
  });
});
