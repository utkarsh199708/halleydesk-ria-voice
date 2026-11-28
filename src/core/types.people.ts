/* =====================================================================================
   Record shapes of the People area: the team, handovers, lead work (notes, owner,
   pause, lost), team tasks, customer replies, complaints and incidents, script
   approval, consent and the compliance status. Owned by the People owner.

   Fields this area adds to the shared records are declared here by declaration merging;
   new record kinds are added to DocKinds.
   ===================================================================================== */
import type { LangCode, Role, ActorKind } from './kernel.js';
import type { Channel, LeadTemp, OutcomeCode } from './types.js';

/** who did something and when (India time) */
export interface ByAt { by: string; at: string }

/* ---------- The team ---------- */
/** A person on the broker's team. The server keeps the account, password and sessions under
    the same id; the core never sees them. */
export interface StaffMember {
  id: string;
  /** unique on the team; policies and leads name their owner by it */
  name: string;
  role: Role;
  /** what the screens show under the name: 'SSG renewal desk', 'POSP, Tambaram' */
  title: string;
  away: boolean;
  /** false once removed; the record stays so the Activity log can still name the person */
  active: boolean;
  addedAt: string;
  removedAt?: string | null;
}

/* ---------- Handovers ---------- */
export type HandoverStatus = 'waiting' | 'accepted' | 'missed';
export interface Handover {
  id: string;
  leadId: string;
  policyNo: string;
  callId: string;
  /** the customer's name */
  name: string;
  /** who it was offered to */
  target: string;
  /** the customer's own advisor at the time */
  owner: string;
  /** who gets it as an urgent task if nobody accepts in time */
  backup: string;
  raisedAt: string;
  /** seconds it waits */
  wait: number;
  expiresAt: string;
  status: HandoverStatus;
  /** who accepted it */
  by: string | null;
  doneAt: string | null;
}

/* ---------- Lead work ---------- */
export interface LeadNote { by: string; at: string; text: string }
/** what a lead looked like before a later call or a person changed it */
export interface LeadSnapshot {
  outcome: OutcomeCode;
  temp?: LeadTemp;
  badge: string;
  summary: string;
  next?: string;
  agent: string;
  at?: string | null;
  by?: string;
}
export interface LeadLost {
  /** the reason as shown: 'Price too high: found it cheaper online' */
  reason: string;
  by: string;
  at: string;
  /** what the lead and its policy were before, so it can be reopened */
  was?: { temp: LeadTemp; badge: string; next: string; policyStatus?: string; policyClosed?: string | null };
}

/* ---------- Consent ---------- */
export type ConsentState = 'y' | 'n';
export interface ConsentEntry {
  state: ConsentState;
  /** where it came from, in words: 'Renewal list, consent_call column', 'Customer asked on a call' */
  source: string;
  /** India date or ISO time, when known */
  at?: string | null;
}
export type ConsentChannel = 'call' | Channel;
export type PolicyConsent = Partial<Record<ConsentChannel, ConsentEntry>> & {
  /** the call on which consent was withdrawn, if it was */
  callId?: string | null;
};
/** a change to a customer's consent, kept for the register and the customer record */
export interface ConsentChange {
  id: string;
  at: string;
  policyNo: string;
  name: string;
  text: string;
  source: string;
  callId: string | null;
}

/* ---------- Customer replies that reach the calling number ---------- */
export type InboundKind = 'whatsapp' | 'sms' | 'missed';
export interface InboundReply {
  id: string;
  kind: InboundKind;
  policyNo: string;
  name: string;
  at: string;
  /** what the customer wrote; for a missed call back, a plain sentence */
  text: string;
  /** a time of day the customer asked for, in minutes after midnight India time ('after 6 pm' = 1080) */
  wantMins: number | null;
  /** the reply asked us to stop: the customer is on the do-not-call list */
  stop: boolean;
  done: ByAt | null;
}

/* ---------- Team tasks ---------- */
/** whether a derived task was marked done; it applies only while the task comes from the same event (stamp) */
export interface TaskState { id: string; stamp: string; done: ByAt | null }

/* ---------- Complaints and incidents ---------- */
export type ComplaintKind = 'complaint' | 'wrong_figure' | 'wrong_person' | 'other';
export type ComplaintState = 'open' | 'in_progress' | 'resolved';
export interface ComplaintUpdate { at: string; by: string; state: ComplaintState; note: string }
export interface Complaint {
  id: string;
  kind: ComplaintKind;
  policyNo: string;
  leadId: string | null;
  name: string;
  reg: string;
  text: string;
  by: string;
  byRole: ActorKind;
  at: string;
  /** the administrator it went to */
  assignedTo: string;
  state: ComplaintState;
  updates: ComplaintUpdate[];
}

/* ---------- Script approval ---------- */
export interface ScriptNames { broker: string; agent: string; insurers: Record<string, string> }
export interface ScriptApprovalMark {
  version: string;
  by: string;
  role: ActorKind;
  at: string;
  /** the names the wording used when it was approved, to say why a later version differs */
  names?: ScriptNames;
  /** fingerprint of the quote descriptions in the list when it was approved */
  quoteWords?: string;
}
export interface ScriptApproval {
  /** the language code */
  id: LangCode;
  lang: LangCode;
  /** the version approved; it counts only while it is the current version */
  approved: ScriptApprovalMark | null;
  /** set when an approved version stopped matching the wording */
  draft: { at: string; was: string; now: string } | null;
  history: ScriptApprovalMark[];
}

/* ---------- What is connected ---------- */
export type ConnStatus = 'not_connected' | 'connected';
export interface ComplianceStatus {
  id: 'status';
  /** the national do-not-call registry check before dialling */
  dncRegistry: ConnStatus;
  /** call audio kept with the transcript */
  recordings: ConnStatus;
  /** consent given by WhatsApp reply */
  whatsappConsent: ConnStatus;
  /** complaints routed to the broker's grievance officer */
  grievanceRouting: ConnStatus;
}

declare module './kernel.js' {
  interface DocKinds {
    teamMember: StaffMember;
    handover: Handover;
    complaint: Complaint;
    scriptApproval: ScriptApproval;
    inboundReply: InboundReply;
    taskState: TaskState;
    consentChange: ConsentChange;
    complianceStatus: ComplianceStatus;
  }
}

declare module './types.js' {
  interface Policy {
    /** Ria makes no calls to this customer until resumed */
    paused?: ByAt | null;
    /** consent on file, per channel; a channel with no entry is "not supplied" */
    consent?: PolicyConsent | null;
    /** consent as it stood before a do-not-call request, put back if an administrator takes the customer off the list */
    consentBeforeDnc?: PolicyConsent | null;
    /** the national do-not-call registry result for this number, set by the server once the registry is connected */
    registryCheck?: { at: string; listed: boolean } | null;
    /** when the customer's personal details were erased at their request (records.erase); a later list does not bring them back */
    forgottenAt?: string | null;
  }
  interface Lead {
    /** who accepted the handover; the owner (agent) stays the owner */
    handler?: string | null;
    handledAt?: string | null;
    /** who a handover was offered to */
    handoverTo?: string | null;
    notes?: LeadNote[];
    lost?: LeadLost | null;
    history?: LeadSnapshot[];
  }
  interface CallRecord {
    handoverTo?: string | null;
    handler?: string | null;
  }
}
