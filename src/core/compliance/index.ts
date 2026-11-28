/* The Compliance area: script approval, consent register, call checks, customer records,
   complaints and incidents. */
import type { CommandDef } from '../kernel.js';
import { exportConsent } from './consent.js';
import { eraseRecord, exportRecord, forgetRecord } from './record.js';
import { scriptCommands } from './script.js';
import { setComplianceStatus } from './status.js';

export const commands: CommandDef[] = [...scriptCommands, exportConsent, exportRecord, forgetRecord, eraseRecord, setComplianceStatus];

export { scriptVersion, scriptState, scriptStates, scriptFor, scriptSource, driftWhy, fingerprint } from './script.js';
export type { ScriptLangState } from './script.js';
export { consentOf, consentRegister, consentCsv, consentDate, hasGap, CHANNELS } from './consent.js';
export type { ConsentRow, ConsentShown, ConsentRegister, ConsentFilter } from './consent.js';
export { callChecks, checksView, checksLine, hasException, CHECKS } from './checks.js';
export type { CallChecks, CheckMark, CheckId, CheckRow, ChecksView } from './checks.js';
export { customerRecord, customerRecordCsv, forgetCustomer, eraseCustomer, FORGOTTEN_NAME, ACTIVITY_WORDS } from './record.js';
export type { CustomerRecord, ForgetPlan, ForgetItem } from './record.js';
export { incidentsView } from './incidents.js';
export type { IncidentRow, IncidentsView } from './incidents.js';
export { complianceStatus, defaultStatus, connWord, STATUS_WORDS } from './status.js';
export { complianceSummary } from './summary.js';
export type { ComplianceSummary } from './summary.js';
