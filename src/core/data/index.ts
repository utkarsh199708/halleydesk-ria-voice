/* The Data area: getting renewal lists in, files out, the Rules screen, phone numbers and the call queue order. */
import type { CommandDef } from '../kernel.js';
import { importLoad } from './import-load.js';
import { exportDownload } from './exports.js';
import { rulesRestoreDefaults, rulesUpdate } from './rules.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the registry holds commands of every argument type
export const commands: CommandDef<any, any>[] = [importLoad, rulesUpdate, rulesRestoreDefaults, exportDownload];

export { readPhone, maskPhone, isValidMobile, maskNumbersIn, maskTextFields, PHONE_ISSUE, type PhoneReading } from './phone.js';
export { csvCell, csvFile, parseCsv, BOM } from './csv.js';
export { parseRupees, type RupeeReading } from './money.js';
export { contractColumns, NEED_WORDS, REQUIRED_WORDS, type Column } from './contract.js';
export {
  parseRenewalList, templateCsv, decodeImport, importNotes, rejectsCsvOf, parseImportDate, windowDaysOf, DEFAULT_MAX_ROWS,
  type ImportOptions, type ImportResult, type ImportRefusal, type ImportSummary, type RejectedRow, type RowWarning, type PhoneSecret,
} from './import.js';
export { importLoad, mergePolicy, MAX_IMPORT_CHARS, type LoadResult } from './import-load.js';
export {
  outcomeCsv, leadsCsv, renewalsCsv, callLogCsv, activityCsv, exportFileName, payStatusNow, exportDownload,
  OUTCOME_HEAD, LEADS_HEAD, RENEWALS_HEAD, CALL_LOG_HEAD, ACTIVITY_HEAD, type ExportData, type ExportKind,
} from './exports.js';
export {
  rulesUpdate, rulesRestoreDefaults, applyRulesPatch, ruleDiff, ruleChangeSummary, restoredRules, rulesChanged, rulesFootnote, readFigure,
  rulesPatchSchema, CADENCE_CHOICES, GAP_CHOICES, WAIT_CHOICES, type RulesPatch,
} from './rules.js';
export { planQueue, queueSkip, queueSkipText, queueStartedText, SKIP_WORDS, type QueuePlan, type QueueContext, type SkipReason } from './queue.js';
export { readLanguage, languageName, languageCodeOf } from './languages.js';
