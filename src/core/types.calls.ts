/* =====================================================================================
   Record shapes of the Outcomes area: what happens around a call (who may be called, the
   next contact, what a finished call changes, payment links and payments, the comparison
   group). Owned by the Outcomes owner.

   Fields this area adds to the shared records are declared here by declaration merging;
   new record kinds are added to DocKinds.
   ===================================================================================== */
import type { ActorKind, CallReport, LangCode } from './kernel.js';
import type { CallReason, Channel } from './types.js';

/** Why a call was dialled, as the scheduler and the Live call screen name it. */
export type StartReason = CallReason | 'manual';

/** A call that has been asked for and not yet reported back. Stored under the call id from the moment
    `calls.start` allocates it, so the report can say who started it and why. */
export interface CallStart {
  id: string;
  policyNo: string;
  /** when it was asked for */
  at: string;
  /** who asked: a person's name, or 'Automatic' for the scheduler */
  by: string;
  /** the account id of who asked (records made before it was kept have only the name) */
  byId?: string;
  byRole: ActorKind;
  reason: StartReason;
  /** language the call starts in */
  lang: LangCode;
  /** 1-based attempt at this reminder */
  attempt: number;
  state: 'dialling' | 'stopping' | 'finished';
  /** set when someone pressed stop */
  stoppedBy?: string | null;
  /** set when the call was cancelled while it waited to be dialled (do not call, paid, paused), with the reason */
  cancelled?: { at: string; by: string; reason: string } | null;
  /** the agent the call runs with (chosen, or the default renewals agent when the call started), and which of its
      versions: a published version number, or 'draft' for a test call from the builder. Absent: the built-in script. */
  agentId?: string;
  agentVersion?: number | 'draft';
}

/** A payment against a policy's payment link. Staff-recorded payments are "to be confirmed" until the
    gateway or the insurer's record confirms them. */
export interface LeadPayment {
  ref: string;
  method: string;
  /** who recorded it: a person, or 'Payment gateway' / 'Insurer record' */
  by: string;
  at: string;
  source: 'staff' | 'gateway' | 'insurer';
  amount: number;
  linkId: string | null;
  /** '21 Nov 2026, 4:05 PM IST' */
  time: string;
  /** set when the gateway or the insurer's record confirmed a staff-recorded payment */
  confirmedAt?: string | null;
  confirmedBy?: string | null;
}

declare module './kernel.js' {
  interface DocKinds { callStart: CallStart }
}

declare module './types.js' {
  interface CallRecord {
    /** the member of staff who stopped the call from the Live call screen (outcome stopped_by_team) */
    stoppedBy?: string;
  }
  interface Policy {
    /** when the policy first came onto the list (ISO time or India date); reminder milestones before that day
        are skipped. Absent means it was on the list from the start of the cycle. */
    addedAt?: string | null;
    /** when the customer asked not to be contacted, if they did it on a call */
    dncAt?: string | null;
    /** the call on which the do-not-call request was made */
    dncCallId?: string | null;
  }
  interface PaymentLink {
    policyNo?: string;
    /** when the one payment reminder message went out */
    reminderAt?: string | null;
    /** when the unpaid link was handed to the owner as a task */
    handedAt?: string | null;
    /** the call it was agreed on */
    callId?: string | null;
  }
  interface Lead {
    payment?: LeadPayment | null;
    /** when the lead was first made */
    created?: string;
  }
  interface CallRecord {
    /** why it was dialled */
    reason?: StartReason;
    /** who started it */
    startedBy?: string;
    /** how the line ended, as the carrier reported it */
    status?: CallReport['status'];
    /** why a call failed, with any number in it masked */
    failure?: string;
    /** what the payment status of the lead now is */
    paid?: boolean;
    /** the agent and version the call ran with (from its CallStart); absent for calls with the built-in script */
    agentId?: string;
    agentVersion?: number | 'draft';
  }
  interface MessageRecord {
    /** why it went out, in words */
    reason?: string;
    lang?: LangCode;
    /** the call it followed, if any */
    callId?: string | null;
    /** the payment link the message carries: the stored text shows "(secure payment link)" while the address comes
        from the payment provider, and the sender fills it in from this id */
    linkId?: string | null;
  }
}

export type { Channel };
