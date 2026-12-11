/* The People area: roles and what each may do, the team, handovers, lead actions, team tasks
   and customer replies. */
import type { CommandDef } from '../kernel.js';
import { handoverCommands } from './handover.js';
import { leadCommands } from './leads.js';
import { taskCommands } from './tasks.js';
import { teamCommands } from './team.js';
import { qualifyCommands } from './qualify-commands.js';

export const commands: CommandDef[] = [...teamCommands, ...handoverCommands, ...leadCommands, ...taskCommands, ...qualifyCommands];

export { can, seesPolicy, seesLead, seesCall, isStaffRole, ROLE_WORD } from './permissions.js';
export type { Action, Owned } from './permissions.js';
export { transferTarget, pickTarget, backupFor } from './routing.js';
export { raiseHandover, dueHandovers } from './handover.js';
export type { RaisedHandover } from './handover.js';
export { loadTeam, adminFor } from './roster.js';
export { buildTasks, taskView, seesTask, loadTaskInput, taskDueWords, whenLower, handoverRuleText, callbackSlotFor, wantedTime } from './tasks.js';
export type { Task, TaskInput, TaskView, TaskGroup, TaskKind } from './tasks.js';
export { LOST_REASONS, COMPLAINT_KINDS, COMPLAINT_STATE_WORD, complaintKindWord } from './leads.js';
export { putOnDnc, takeOffDnc } from './dnc.js';
export { isStopReply } from './stop-words.js';
export { dncRule } from './common.js';
export { advisorOffer, offerAnswer, freeAdvisor, advisorBrief, callbackFromWords, callbackWithinTwoHours } from './advisor.js';
export type { AdvisorOffer, AdvisorBrief, CallbackAsk } from './advisor.js';
export { qualifyInputs } from './qualify-commands.js';
