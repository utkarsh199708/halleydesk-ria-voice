/* The renewal estimate on raw inputs, computed exactly as tools/ml/train.py computes it:
   each factor falls in one band (or "not supplied"), each band has a weight, and the
   estimate is the logistic of the intercept plus the weights. */
import { SCORE_MODEL } from './model.js';
import type { Band, Factor, ScoreModel } from './model-types.js';

/** A factor's value: a number, a level word, or null for "not supplied". */
export type InputValue = number | string | null | undefined;
export type ScoreInputs = Record<string, InputValue>;

export function isEmpty(x: InputValue): boolean {
  return x === null || x === undefined || x === '' || (typeof x === 'number' && Number.isNaN(x));
}

/** Same as bin_index() in tools/ml/factors.py; labels.length means "not supplied". */
export function binIndex(f: Factor, x: InputValue): number {
  const nb = f.labels.length;
  if (isEmpty(x)) return nb;
  if (f.kind === 'bins') {
    const v = Number(x);
    if (!Number.isFinite(v)) return nb;
    let i = 0;
    for (const e of f.edges) if (v >= e) i++;
    return i;
  }
  for (let i = 0; i < f.levels.length; i++) {
    for (const val of f.levels[i]) {
      if (typeof val === 'number') { if (Number(x) === val) return i; } else if (String(x) === val) return i;
    }
  }
  return nb;
}

function clip(f: Factor, v: number): number {
  const c = f.kind === 'bins' ? f.clip : null;
  if (c) { if (v < c[0]) return c[0]; if (v > c[1]) return c[1]; }
  return v;
}

export function contribution(f: Factor, x: InputValue): number {
  const s = f.score;
  const b = binIndex(f, x);
  if (b === f.labels.length) return s.missing;
  if (s.type === 'linear') return s.coef * (clip(f, Number(x)) - s.center) + s.present;
  return s.weights[b];
}

export function sigmoid(z: number): number { return 1 / (1 + Math.exp(-z)); }

export interface RawScore { prob: number; logit: number; parts: number[] }

export function scoreInputs(inputs: ScoreInputs, model: ScoreModel = SCORE_MODEL): RawScore {
  const parts = model.factors.map((f) => contribution(f, inputs[f.key]));
  const logit = model.intercept + parts.reduce((a, b) => a + b, 0);
  return { prob: sigmoid(logit), logit, parts };
}

export function bandOf(prob: number, model: ScoreModel = SCORE_MODEL): Band {
  return model.bands.find((b) => prob >= b.min) ?? model.bands[model.bands.length - 1];
}

/** One sentence on what the estimate is based on, for every screen and file that shows it. */
export function basisWords(model: ScoreModel = SCORE_MODEL): string {
  return model.trainedOn === 'made_up_history'
    ? 'Estimate from a model trained on made-up history (sample history), made ' + model.trainedAt + '. Not tested on real customers.'
    : 'Estimate from a model trained on your own past renewals, made ' + model.trainedAt + '.';
}
