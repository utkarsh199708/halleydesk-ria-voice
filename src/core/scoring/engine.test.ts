import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { bandOf, scoreInputs, type ScoreInputs } from './engine.js';
import { SCORE_MODEL } from './model.js';

const vectors = JSON.parse(readFileSync(new URL('../../../tools/ml/test_vectors.json', import.meta.url), 'utf8')) as {
  model: string; n: number; vectors: { inputs: ScoreInputs; prob: number }[];
};

describe('renewal estimate on raw inputs', () => {
  it('matches every test vector from train.py to 1e-6', () => {
    expect(vectors.vectors.length).toBe(vectors.n);
    expect(vectors.model).toBe(SCORE_MODEL.model);
    for (const v of vectors.vectors) expect(Math.abs(scoreInputs(v.inputs).prob - v.prob)).toBeLessThan(1e-6);
  });
  it('bands at the fixed edges', () => {
    expect(bandOf(0.8).key).toBe('very');
    expect(bandOf(0.7999).key).toBe('likely');
    expect(bandOf(0.6).key).toBe('likely');
    expect(bandOf(0.4).key).toBe('uncertain');
    expect(bandOf(0.39).key).toBe('unlikely');
  });
  it('keeps the excluded attributes out of the model', () => {
    const keys = SCORE_MODEL.factors.map((f) => f.key).join(' ');
    for (const w of ['gender', 'name', 'religion', 'caste', 'lang', 'age_of', 'customer_age', 'address']) expect(keys).not.toContain(w);
    expect(SCORE_MODEL.trainedOn).toBe('made_up_history');
  });
});
