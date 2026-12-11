import { describe, expect, it } from 'vitest';
import { applyPatch, defaultAgentConfig, diffSections, fillTemplate, stableJson, templateVars } from './config.js';
import { agentCatalog } from './catalog.js';
import { agentConfigSchema } from './types.js';

describe('agent configuration', () => {
  it('a new agent starts valid, with the AI disclosure in a prompted opening', () => {
    const s = defaultAgentConfig('renewals', 'scripted', 'Renewals', { langs: ['en', 'ta'], defaultLang: 'ta' });
    expect(agentConfigSchema.parse(s)).toEqual(s);
    expect(s.voice).toMatchObject({ langs: ['en', 'ta'], defaultLang: 'ta', stt: { provider: 'sarvam', model: 'saaras:v3' }, tts: { model: 'bulbul:v3', speaker: 'ishita', pace: 1 } });
    expect(s.script.opening).toBe('');
    const p = defaultAgentConfig('support', 'prompted', 'Support');
    expect(p.voice.langs).toEqual(['en']);
    expect(p.script.opening).toMatch(/an AI assistant/);
    // a default language that is not one of the languages falls back to the first
    expect(defaultAgentConfig('other', 'scripted', 'X', { langs: ['ta'], defaultLang: 'hi' }).voice.defaultLang).toBe('ta');
  });

  it('a draft update replaces whole sections and is checked against the schema', () => {
    const a = defaultAgentConfig('support', 'prompted', 'Support');
    const b = applyPatch(a, { transfer: { ...a.transfer, number: '+914412345678' } });
    expect(b.transfer.number).toBe('+914412345678');
    expect(b.voice).toEqual(a.voice);
    expect(diffSections(a, b)).toEqual(['transfer']);
    expect(() => applyPatch(a, { voice: { ...a.voice, langs: [] } })).toThrow();
  });

  it('compares sections whatever the order of their keys', () => {
    const a = defaultAgentConfig('support', 'prompted', 'Support');
    const reordered = JSON.parse(JSON.stringify({ afterCall: a.afterCall, transfer: a.transfer, tools: a.tools, conversation: a.conversation, script: a.script, inputs: a.inputs, voice: Object.fromEntries(Object.entries(a.voice).reverse()), overview: a.overview }));
    expect(diffSections(a, reordered)).toEqual([]);
    expect(stableJson({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}');
  });

  it('lists the variables of a line and fills them', () => {
    expect(templateVars('Hi {{first_name}}, {{ policy_no }} and {{first_name}} {{bad name}}')).toEqual(['first_name', 'policy_no', 'bad name']);
    expect(fillTemplate('Hello {{first_name}} from {{company}}{{missing}}.', { first_name: 'Priya', company: 'SSG' })).toBe('Hello Priya from SSG.');
  });
});

describe('agent catalog', () => {
  const base = {
    langs: [{ code: 'en', name: 'English', script: 'approved' as const }, { code: 'ta', name: 'Tamil', script: 'draft' as const }, { code: 'as', name: 'Assamese', script: 'draft' as const }],
    voiceLangs: { sarvam: ['en', 'ta'], recorded: ['en'] },
  };

  it('prices only what the price table has, and says which languages the voice speaks', () => {
    const c = agentCatalog({ ...base, serverLlm: false, speech: 'sarvam', prices: { sttPerMinute: { 'saaras:v3': 0.49 }, ttsPer1000Chars: { 'bulbul:v3': 3 } } });
    const sarvamStt = c.stt.find(p => p.provider === 'sarvam')!.models;
    expect(sarvamStt.find(m => m.id === 'saaras:v3')).toMatchObject({ costPerMin: 0.49, modes: ['transcribe', 'translate', 'codemix'] });
    expect(sarvamStt.find(m => m.id === 'saarika:v2.5')).toMatchObject({ costPerMin: 0, modes: ['transcribe'] });
    const bulbul = c.tts.find(p => p.provider === 'sarvam')!.models;
    expect(bulbul.find(m => m.id === 'bulbul:v3')!.costPer1kChars).toBe(3);
    expect(bulbul.find(m => m.id === 'bulbul:v2')!.costPer1kChars).toBe(0);
    expect(bulbul.find(m => m.id === 'bulbul:v3')!.speakers.map(s => s.id)).toContain('ishita');
    expect(c.tts.find(p => p.provider === 'recorded')!.models[0]).toMatchObject({ id: 'pack', speakers: [{ id: 'ria', langs: ['en'] }] });
    expect(c.stt.find(p => p.provider === 'browser')!.models[0].id).toBe('chrome');
    expect(c.langs.map(l => [l.code, l.voice])).toEqual([['en', true], ['ta', true], ['as', false]]);
    const offline = agentCatalog({ ...base, serverLlm: false, speech: 'offline' });
    expect(offline.langs.map(l => l.voice)).toEqual([true, false, false]);
  });

  it('names the variables a prompt may use, with the broker\'s own names as samples', () => {
    const c = agentCatalog({ ...base, serverLlm: true, serverLlmModel: 'my-model', speech: 'none', names: { agent: 'Ria', company: 'SSG Insurance Brokers' } });
    expect(c.builtinVars.map(v => v.key)).toEqual(['customer_name', 'first_name', 'policy_no', 'vehicle_no', 'insurer', 'premium', 'expiry_date', 'agent_name', 'company']);
    expect(c.builtinVars.find(v => v.key === 'company')!.sample).toBe('SSG Insurance Brokers');
    expect(c.llm[0].id).toBe('my-model');
    expect(c.llm.map(m => m.id)).toContain('sarvam-105b-conversations');
    expect(c.serverLlm).toBe(true);
    expect(c.inputTypes).toContain('phone');
  });
});
