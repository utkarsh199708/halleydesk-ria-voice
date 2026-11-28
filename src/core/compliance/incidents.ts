/* Complaints from customers, and anything that went wrong on a call (a wrong figure spoken,
   the wrong person reached), with their states: open, in progress, resolved. Each one is kept
   against the customer, goes to the administrator as a task, and is in the Activity log. They
   are recorded and moved on with the complaints.raise and complaints.update commands. */
import type { Actor } from '../kernel.js';
import { istLong } from '../format.js';
import type { Policy } from '../types.js';
import type { Complaint, ComplaintState, ComplianceStatus } from '../types.people.js';
import { COMPLAINT_STATE_WORD, complaintKindWord } from '../people/leads.js';
import { seesPolicy } from '../people/permissions.js';

export interface IncidentRow {
  id: string;
  kind: string;
  isComplaint: boolean;
  policyNo: string;
  name: string;
  what: string;
  by: string;
  when: string;
  assignedTo: string;
  state: ComplaintState;
  stateWord: string;
  /** the latest note, when someone moved it on */
  lastNote: string;
}
export interface IncidentsView {
  rows: IncidentRow[];
  counts: Record<ComplaintState, number> & { all: number };
  /** the plain line about routing to the broker's grievance officer */
  routing: string;
}

/** Complaints and incidents this person can see, open ones first, newest first within a state. */
export function incidentsView(complaints: readonly Complaint[], policies: readonly Policy[], actor: Actor, status: Pick<ComplianceStatus, 'grievanceRouting'>): IncidentsView {
  const pol = new Map(policies.map(p => [p.no, p]));
  const order: Record<ComplaintState, number> = { open: 0, in_progress: 1, resolved: 2 };
  const rows = complaints
    .filter(k => seesPolicy(actor, pol.get(k.policyNo) ?? { agent: k.by }))
    .slice()
    .sort((a, b) => order[a.state] - order[b.state] || b.at.localeCompare(a.at))
    .map((k): IncidentRow => ({
      id: k.id, kind: complaintKindWord(k.kind), isComplaint: k.kind === 'complaint', policyNo: k.policyNo, name: k.name, what: k.text,
      by: k.by, when: istLong(k.at), assignedTo: k.assignedTo, state: k.state, stateWord: COMPLAINT_STATE_WORD[k.state],
      lastNote: k.updates.filter(u => u.note).slice(-1)[0]?.note ?? '',
    }));
  const n = (s: ComplaintState): number => rows.filter(r => r.state === s).length;
  return {
    rows,
    counts: { all: rows.length, open: n('open'), in_progress: n('in_progress'), resolved: n('resolved') },
    routing: status.grievanceRouting === 'connected'
      ? 'Each entry also goes to your grievance officer.'
      : 'Routing to your grievance officer: not connected. Each entry goes to your administrator as a task.',
  };
}
