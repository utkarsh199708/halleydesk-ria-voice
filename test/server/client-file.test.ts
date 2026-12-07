/* One file per client: loading, checking and applying it. */
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultRules } from '../../src/core/types.js';
import { applyRulesPatch } from '../../src/core/data/rules.js';
import { scoreInputs } from '../../src/core/scoring/engine.js';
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
    expect(clientScoreModel(parseClientFile(JSON.stringify({ client: 'x' })))).toBeDefined();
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
