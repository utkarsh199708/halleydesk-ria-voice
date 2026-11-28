/* The Outcomes area: what happens around a call. Commands for the registry, and the functions the
   scheduler, the voice runtime and the screens use. */
import type { CommandDef } from '../kernel.js';
import { applyReportCommand } from './outcomes.js';
import { confirmPayment, recordPayment } from './payments.js';
import { runPlannedCommand, startCallCommand, stopCallCommand } from './start.js';
import { setComparisonGroup } from './holdout.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the registry holds commands of every argument type
export const commands: CommandDef<any, any>[] = [
  startCallCommand, stopCallCommand, runPlannedCommand, applyReportCommand, recordPayment, confirmPayment, setComparisonGroup,
];

export { noCallReason, callingWindowReason, canMessage, messageChannel, isDoNotCall, dialCount, statusWords } from './eligibility.js';
export type { NoCallReason, NoCallCode } from './eligibility.js';
export { timeline, planNext, milestones, milestoneAt, windowWords, daysList, STEP_STATE, CALLBACK_RETRY_MIN, PAYMENT_REMINDER_HOURS, HAND_TO_OWNER_DAYS } from './cadence.js';
export type { PlannedAction, TimelineItem, Milestone, StepKind, StepState } from './cadence.js';
export { openLink, withdrawLink, linkUrl, isOpen } from './links.js';
export { sendTemplate, sendBlock, messagesAfter, pickLang, channelWord } from './messages.js';
export type { SendBlock } from './messages.js';
export { applyReport, outcomeOf, summaryText, nextText, badgeText, CallReportSchema } from './outcomes.js';
export type { ApplyResult } from './outcomes.js';
export { payable, paymentState, validReference, PAYMENT_METHODS } from './payments.js';
export { moneyState, moneyBook } from './book.js';
export type { MoneyState, MoneyBook } from './book.js';
export { buildDialogueInput, startCall, runPlanned, callLangs } from './start.js';
export { inComparisonGroup, COMPARISON_CHOICES, hashNum } from './holdout.js';
