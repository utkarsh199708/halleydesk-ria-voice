/* Shape of the renewal estimate's model data (src/core/scoring/model.ts). */

export type FactorGroup = 'history' | 'price' | 'vehicle' | 'contact' | 'relationship' | 'timing';

export interface LinearScore { type: 'linear'; coef: number; center: number; present: number; missing: number }
export interface BinsScore { type: 'bins'; weights: number[]; missing: number }

interface FactorBase {
  key: string;
  group: FactorGroup;
  label: string;
  /** where the value comes from in a broker's records */
  source: string;
  labels: string[];
  score: LinearScore | BinsScore;
  /** the weight effects are measured from: the training average, or "not contacted yet" for contact this cycle */
  ref: number;
  refFrom: string;
  suppliedShare: number;
}
export interface BinsFactor extends FactorBase { kind: 'bins'; edges: number[]; clip: [number, number] | null }
export interface LevelsFactor extends FactorBase { kind: 'levels'; levels: (string | number)[][] }
export type Factor = BinsFactor | LevelsFactor;

export interface Band { key: 'very' | 'likely' | 'uncertain' | 'unlikely'; label: string; min: number }

export interface ModelComparison {
  key: string; label: string; longLabel: string; explainable: boolean;
  rocAuc: number; prAuc: number; brier: number; logLoss: number; calGap: number; ece: number;
  liftTop5: number; lapseBottom5: number; cvAuc: number; cvAucSd: number;
}

export interface ScoreModel {
  /** what the model learned from. 'made_up_history' until a model trained on the broker's own renewals replaces it */
  trainedOn: 'made_up_history' | 'your_history';
  synthetic: boolean;
  trainedAt: string;
  rows: number;
  trainRows: number;
  testRows: number;
  folds: number;
  seed: number;
  renewRate: number;
  model: string;
  modelLabel: string;
  intercept: number;
  /** the logit of a typical customer in the training history before any contact this cycle */
  base: number;
  groups: { key: FactorGroup; label: string }[];
  factors: Factor[];
  notUsed: string[];
  bands: Band[];
  comparison: ModelComparison[];
  choice: { rule: string; why: string; gap: unknown; chosenTenths?: { n: number; est: number; actual: number }[] };
  ceilingAuc: number;
  historySeed: number;
  source: string;
}
