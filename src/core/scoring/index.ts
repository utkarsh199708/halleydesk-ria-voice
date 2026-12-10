/* The renewal estimate. The model was trained on made-up history (SCORE_MODEL.trainedOn); every place that
   shows the estimate says so until a model trained on the broker's own renewals replaces it. */
export { SCORE_MODEL } from './model.js';
export type { ScoreModel, Factor, Band, FactorGroup } from './model-types.js';
export { scoreInputs, bandOf, basisWords, binIndex, contribution, sigmoid, type ScoreInputs, type InputValue, type RawScore } from './engine.js';
export {
  renewalScore, scoreOrder, scoreSummary, suggestedHandling, callHelp, policyInputs, payable, tallyCalls, vehicleClass, parseListValue,
  speedToLeadBonus, leadAgeMinutes, SPEED_TO_LEAD_WINDOW_MINUTES, SPEED_TO_LEAD_BONUS_PP,
  type RenewalScore, type EstimateContext, type BatchContext, type Handling, type CallHelp, type ScoreSummary, type SuppliedFactor, type MissingFactor,
} from './estimate.js';
export { factorWords, directionWords, pointsWords } from './words.js';
export { estimatesCsv } from './export.js';
export * from './qualify.js';
export * from './extract.js';
export * from './lead-score.js';
export * from './outcome.js';
export * from './reextract.js';
export * from './lead-qual.js';
