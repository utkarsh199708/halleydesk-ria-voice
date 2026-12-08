/* One file per client: loading, checking and applying it. */
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { defaultRules } from '../../src/core/types.js';
import { applyRulesPatch } from '../../src/core/data/rules.js';
import { scoreInputs } from '../../src/core/scoring/engine.js';
import { SCORE_MODEL } from '../../src/core/scoring/model.js';
import {
  ClientFileError, clientFilePath, clientRulesPatch, clientScoreModel, loadClientFile, parseClientFile, withClientWeights,
} from '../../src/server/client-file.js';

const valid = {
  client: 'Acme Insurance Brokers',
  rules: { brokerName: 'Acme', maxAttempts: 3 },
  facts: { company: 'Acme, licence 123' },
  stages: [{ key: 'OPENING_IDENTITY', label: 'Opening', goal: 'Confirm the customer' }],
  leads: [{ name: 'Demo Customer', phone: '+911234567890' }],
  pronunciations: { Acme: 'ACK-me' },
  scoreWeights: { years_with_us: 2 },
  voice: { ttsSpeaker: 'ishita' },
};

describe('client file', () => {
  it('loads a valid file and applies its rules with the same checks as rules.update', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'hd-client-'));
    const path = join(dir, 'acme.json');
    await writeFile(path, JSON.stringify(valid), 'utf8');
    const file = await loadClientFile(path);
    expect(file.client).toBe('Acme Insurance Brokers');
    expect(clientRulesPatch(file)).toEqual({ brokerName: 'Acme', maxAttempts: 3 });
    const next = applyRulesPatch(defaultRules(), clientRulesPatch(file)!, { team: ['Asha'], hasPack: () => true });
    expect(next.brokerName).toBe('Acme');
    expect(next.maxAttempts).toBe(3);
  });

  it('scales the named scoring factor and refuses unknown factors', () => {
    const file = parseClientFile(JSON.stringify(valid));
    const base = scoreInputs({ years_with_us: 5 });
    const scaled = scoreInputs({ years_with_us: 5 }, clientScoreModel(file));
    expect(scaled.prob).not.toBe(base.prob);
    expect(scaled.parts.length).toBe(base.parts.length);
    expect(() => withClientWeights(clientScoreModel(parseClientFile(JSON.stringify({ client: 'x' }))), { no_such_factor: 2 } as never))
      .toThrow(/no scoring factor/);
    // no weights: the built-in model, unchanged
    expect(clientScoreModel(parseClientFile(JSON.stringify({ client: 'x' })))).toBe(SCORE_MODEL);
  });

  it('scales each effect, measured from its reference, by exactly the weight', () => {
    // one bins factor and one linear factor, both with a reference away from zero
    for (const [key, value] of [['link_status', 'opened'], ['call_answered', 1]] as const) {
      const i = SCORE_MODEL.factors.findIndex((f) => f.key === key);
      const scaled = withClientWeights(SCORE_MODEL, { [key]: 2 });
      const effect = (model: typeof SCORE_MODEL) => scoreInputs({ [key]: value }, model).parts[i] - model.factors[i].ref;
      expect(effect(scaled)).toBeCloseTo(2 * effect(SCORE_MODEL), 10);
    }
  });

  it('refuses a weight for a factor that does not exist when the file is read', () => {
    expect(() => parseClientFile(JSON.stringify({ client: 'x', scoreWeights: { no_such_factor: 2 } }))).toThrow(/no scoring factor: no_such_factor/);
  });

  it('refuses keys that name a secret, without repeating the value', () => {
    for (const extra of [{ facts: { sarvam_api_key: 'hush-value' } }, { leads: [{ name: 'A', phone: '1', authToken: 'hush-value' }] }, { password: 'hush-value' }]) {
      let message = '';
      try { parseClientFile(JSON.stringify({ client: 'x', ...extra })); } catch (e) { message = (e as Error).message; }
      expect(message).toMatch(/secrets do not belong in a client file/);
      expect(message).not.toContain('hush-value');
    }
  });

  it('accepts the example file, rules included', async () => {
    const file = await loadClientFile(fileURLToPath(new URL('../../docs/client-file.example.json', import.meta.url)));
    expect(() => applyRulesPatch(defaultRules(), clientRulesPatch(file)!, { team: [], hasPack: () => true })).not.toThrow();
  });

  it('lists every problem instead of failing on the first', () => {
    expect(() => parseClientFile('{no json')).toThrow(/not valid JSON/);
    let problems = '';
    try {
      parseClientFile(JSON.stringify({ rules: { maxAttempts: 'many' }, scoreWeights: { years_with_us: -1 }, stages: [{ key: 'x' }] }));
    } catch (e) {
      expect(e).toBeInstanceOf(ClientFileError);
      problems = (e as ClientFileError).problems.join('\n');
    }
    expect(problems).toContain('client');
    expect(problems).toContain('years_with_us');
  });

  it('refuses an unreadable file and reads the switch from the environment', async () => {
    await expect(loadClientFile(join(tmpdir(), 'hd-client-missing.json'))).rejects.toThrow(/cannot be read/);
    expect(clientFilePath({})).toBeUndefined();
    expect(clientFilePath({ CLIENT_FILE: '  ' })).toBeUndefined();
    expect(clientFilePath({ CLIENT_FILE: ' ./acme.json ' })).toBe('./acme.json');
  });
});
