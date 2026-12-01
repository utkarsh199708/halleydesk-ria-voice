import { describe, expect, it } from 'vitest';
import { agentIssues, hasAiDisclosure, type CheckContext } from './checks.js';
import { applyPatch, defaultAgentConfig } from './config.js';
import type { AgentConfig } from './types.js';

const CTX: CheckContext = {
  langs: [{ code: 'en', name: 'English', script: 'approved' }, { code: 'ta', name: 'Tamil', script: 'draft' }],
  connections: [{ id: 'cn-1', name: 'Policy lookup', kind: 'http' }, { id: 'cn-2', name: 'Sarvam model', kind: 'llm' }],
  serverLlm: true,
};

function support(over: (c: AgentConfig) => Partial<AgentConfig> = () => ({})): AgentConfig {
  const c = defaultAgentConfig('support', 'prompted', 'Support');
  const ok = applyPatch(c, { script: { ...c.script, prompt: 'Help {{customer_name}} with {{policy_no}}.' } });
  return applyPatch(ok, over(ok));
}
const fixes = (c: AgentConfig, ctx = CTX) => agentIssues(c, ctx).filter(i => i.level === 'fix');
const warns = (c: AgentConfig, ctx = CTX) => agentIssues(c, ctx).filter(i => i.level === 'warn');

describe('agent checks', () => {
  it('a complete prompted agent has nothing to fix', () => {
    expect(agentIssues(support(), CTX)).toEqual([]);
  });

  it('knows the AI disclosure in English words and in each pack\'s own words', () => {
    expect(hasAiDisclosure('This is Ria, an AI assistant.')).toBe(true);
    expect(hasAiDisclosure('I am an artificial intelligence.')).toBe(true);
    expect(hasAiDisclosure('Your Virtual Assistant here.')).toBe(true);
    expect(hasAiDisclosure('நான் ரியா, AI உதவியாளர்.')).toBe(true);
    expect(hasAiDisclosure('Hello, this is Ria from SSG.')).toBe(false);
    expect(hasAiDisclosure('Said with air and pain.')).toBe(false);
  });

  it('languages: none, and a default that is not one of them', () => {
    const c = support();
    const none = { ...c, voice: { ...c.voice, langs: [] } };
    expect(fixes(none).map(i => i.section)).toContain('voice');
    expect(fixes({ ...c, voice: { ...c.voice, langs: ['en'], defaultLang: 'ta' } })[0]).toMatchObject({ section: 'voice', text: expect.stringContaining('Tamil') });
  });

  it('prompted: empty prompt, empty opening, opening without the AI disclosure', () => {
    expect(fixes(support(c => ({ script: { ...c.script, prompt: ' ' } })))[0]).toMatchObject({ section: 'script', text: expect.stringMatching(/Write the prompt/) });
    expect(fixes(support(c => ({ script: { ...c.script, opening: '' } })))[0].text).toMatch(/Write the opening line/);
    expect(fixes(support(c => ({ script: { ...c.script, opening: 'Hello {{first_name}}, this is Ria from {{company}}.' } })))[0].text).toMatch(/must say that Ria is an AI assistant/);
  });

  it('unknown variables, in the section where they are used', () => {
    const f = fixes(support(c => ({ script: { ...c.script, prompt: 'Help {{customer_name}} with {{policy_number}}.' }, transfer: { ...c.transfer, beforeLine: 'One moment {{nickname}}.' } })));
    expect(f.map(i => i.section)).toEqual(['script', 'transfer']);
    expect(f[0].text).toMatch(/\{\{policy_number\}\}/);
    // an input of that name makes it known
    const withInput = support(c => ({
      script: { ...c.script, prompt: 'Help {{customer_name}} about {{claim_no}}.' },
      inputs: { ...c.inputs, fields: [{ key: 'claim_no', label: 'Claim number', type: 'text', required: false, source: 'api', spokenAs: 'digits' }] },
    }));
    expect(fixes(withInput)).toEqual([]);
  });

  it('connections that do not exist, and a language model connection that is not one', () => {
    const f = fixes(support(c => ({
      tools: { ...c.tools, connectionIds: ['cn-1', 'cn-9'] },
      inputs: { ...c.inputs, callStartApi: { ...c.inputs.callStartApi, connectionId: 'cn-8' } },
      afterCall: { ...c.afterCall, sendToConnectionId: 'cn-7' },
      voice: { ...c.voice, llm: { ...c.voice.llm, connectionId: 'cn-1' } },
    })));
    expect(f.map(i => i.section).sort()).toEqual(['afterCall', 'inputs', 'tools', 'voice']);
    expect(f.find(i => i.section === 'voice')!.text).toMatch(/Policy lookup is not a language model connection/);
    expect(fixes(support(c => ({ voice: { ...c.voice, llm: { ...c.voice.llm, connectionId: 'cn-2' } } })))).toEqual([]);
    expect(fixes(support(c => ({ voice: { ...c.voice, llm: { ...c.voice.llm, connectionId: 'cn-6' } } })))[0].section).toBe('voice');
  });

  it('transfer: a team number not in international form, a row without its column', () => {
    expect(fixes(support(c => ({ transfer: { ...c.transfer, number: '044 1234 5678' } })))[0]).toMatchObject({ section: 'transfer', text: expect.stringMatching(/international form/) });
    expect(fixes(support(c => ({ transfer: { ...c.transfer, number: '+914412345678' } })))).toEqual([]);
    expect(fixes(support(c => ({ transfer: { ...c.transfer, to: 'row', rowField: '' } })))[0].text).toMatch(/which column/);
    // a switched-off transfer is not checked
    expect(fixes(support(c => ({ transfer: { ...c.transfer, enabled: false, number: '12' } })))).toEqual([]);
  });

  it('inputs and after-call fields: duplicated keys, a choice without choices', () => {
    const f = fixes(support(c => ({
      inputs: { ...c.inputs, fields: [
        { key: 'x', label: 'X', type: 'text', required: false, source: 'list', spokenAs: 'as_is' },
        { key: 'x', label: 'X again', type: 'text', required: false, source: 'list', spokenAs: 'as_is' },
      ] },
      afterCall: { ...c.afterCall, fields: [
        { key: 'r', label: 'Reason', type: 'choice', group: 'said', choices: [], description: '' },
        { key: 'r', label: 'Reason again', type: 'text', group: 'said', description: '' },
      ] },
    })));
    expect(f.map(i => i.section)).toEqual(['inputs', 'afterCall', 'afterCall']);
    expect(f[2].text).toMatch(/"Reason" is a choice/);
  });

  it('warns only: no language model for a prompted agent, a scripted language whose script is not approved', () => {
    const noModel = { ...CTX, serverLlm: false };
    expect(fixes(support(), noModel)).toEqual([]);
    expect(warns(support(), noModel)[0]).toMatchObject({ section: 'voice', text: expect.stringMatching(/No language model/) });
    expect(warns(support(c => ({ voice: { ...c.voice, llm: { ...c.voice.llm, connectionId: 'cn-2' } } })), noModel)).toEqual([]);
    const scripted = defaultAgentConfig('renewals', 'scripted', 'Renewals', { langs: ['en', 'ta'] });
    expect(fixes(scripted)).toEqual([]);
    expect(warns(scripted)).toEqual([{ section: 'voice', level: 'warn', text: expect.stringMatching(/^The Tamil script is not approved on the Script screen\. Real calls/) }]);
    expect(warns({ ...scripted, voice: { ...scripted.voice, approvedOnly: false } })).toEqual([]);
  });
});
