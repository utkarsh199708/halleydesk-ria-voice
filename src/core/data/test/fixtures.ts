/* Records for the Data area's tests. */
import type { CallRecord, Lead, PaymentLink, Policy } from '../../types.js';

export const NOW = new Date('2026-11-21T11:00:00+05:30');

export function policy(no: string, over: Partial<Policy> = {}): Policy {
  return {
    no, name: 'Customer ' + no, first: 'Customer', g: '', lang: 'en', vehicle: 'Sedan 1.5L Diesel', vtype: 'Sedan', reg: 'TN 10 AH ' + no.slice(-4),
    last4: no.slice(-4), ins: 'A', expiry: '2026-12-01', last: 15000, renewal: 16000, ncb: 20, agent: 'Vasanth Raj', idv: null,
    dnc: false, dncReason: '', status: 'Not contacted', wa: true, phone: '98XXX XX417', phoneIssue: '', quotes: [], agreed: null, events: [],
    closed: null, leadId: null, callbackAt: null, urgent: false, link: null, links: [], holdout: false,
    counted: { reached: false, positive: false, link: false }, ...over,
  };
}

export function link(id: string, amount: number, status: PaymentLink['status']): PaymentLink {
  return { id, amount, ins: 'A', sentAt: '2026-11-20T10:00:00+05:30', status, channel: 'whatsapp', by: 'Ria' };
}

export function lead(policyNo: string, over: Partial<Lead> = {}): Lead {
  return {
    id: 'L-' + policyNo, policyNo, name: 'Customer ' + policyNo, vehicle: 'Sedan', reg: 'TN 10', agent: 'Vasanth Raj', lang: 'en',
    outcome: 'renewal_agreed', temp: 'hot', premium: 16000, ins: 'A', paid: false, at: '2026-11-20T10:00:00+05:30', badge: '', summary: '', next: '', link: null, ...over,
  };
}

export function call(id: string, policyNo: string, over: Partial<CallRecord> = {}): CallRecord {
  return {
    id, callId: id, at: '2026-11-21T10:30:00+05:30', clock: '10:30 AM', name: 'Customer ' + policyNo, lang: 'en', dur: '2:00', secs: 120,
    outcome: 'renewal_agreed', temp: 'hot', policyNo, vehicle: 'Sedan', reg: 'TN 10', summary: 'Agreed', next: 'Payment link sent', agent: 'Vasanth Raj',
    attempts: 1, pay: null, linkId: null, payStatus: '', connected: true,
    flags: { dnc: true, window: true, ai: true, rec: true, id: true, nopay: true }, messages: [], log: [], ...over,
  };
}
