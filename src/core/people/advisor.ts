/* The advisor after a qualified call (RR-301, RR-302, RR-303): whether Ria offers an advisor or a callback, the
   "Connecting" card the screens show (simulated: nobody's phone rings), the short brief the advisor reads, and the
   callback time a customer asks for in words.

   Ria says only approved lines: the advisor offer uses the script's existing transfer line (human1, "I'll connect
   you to the ... team now"); this module decides and describes, the script speaks. */
import type { CallbackSlot, Lead, Policy, Rules } from '../types.js';
import type { StaffMember } from '../types.people.js';
import { buildSlots, slotAt, istMins, parseHM } from '../time.js';
import { inr } from '../format.js';
import { insurerName } from '../langs/render.js';
import { pickTarget } from './routing.js';
import { qualifyConfig, words, type Evaluation } from '../scoring/qualify.js';
import type { LeadQualification } from '../scoring/lead-qual.js';
import { wantedTime } from './tasks.js';

/* ---------- the offer ---------- */
export type AdvisorOffer =
  | { action: 'offer_advisor'; advisor: string; line: 'human1' }
  | { action: 'offer_callback'; slot: CallbackSlot; why: string }
  | { action: 'none'; why: string };

/** Who is free to take the customer now: the owner if in, else the backup or desk; null when nobody on the team is in. */
export function freeAdvisor(team: readonly StaffMember[], rules: Rules, owner: string): string | null {
  const inNow = team.filter((m) => m.active !== false && !m.away);
  if (!inNow.length) return null;
  const t = pickTarget(team, rules, owner);
  return inNow.some((m) => m.name === t) ? t : null;
}

/** The first callback time within two hours, inside calling hours; else the first slot Ria offers. */
export function callbackWithinTwoHours(now: Date, rules: Pick<Rules, 'callingWindow'>): CallbackSlot {
  const n = istMins(now), w0 = parseHM(rules.callingWindow.start), w1 = parseHM(rules.callingWindow.end);
  const t = Math.ceil((n + 30) / 30) * 30;
  if (t >= w0 && t <= w1 - 30 && t - n <= 120) return slotAt(now, 0, t);
  return buildSlots(now, rules)[0];
}

/** What follows a decision: only a qualified customer is offered an advisor without asking. */
export function advisorOffer(ev: Pick<Evaluation, 'state'>, o: { rules: Rules; now: Date; advisor: string | null }): AdvisorOffer {
  const cfg = qualifyConfig(o.rules);
  if (ev.state !== 'qualified') return { action: 'none', why: ev.state === 'pending' ? 'Not qualified yet' : 'Not qualified' };
  if (cfg.on_qualified === 'offer_advisor' && o.advisor) return { action: 'offer_advisor', advisor: o.advisor, line: 'human1' };
  if (cfg.on_qualified === 'none') return { action: 'none', why: 'The campaign makes no offer' };
  if (cfg.on_qualified_no_advisor === 'none' && cfg.on_qualified === 'offer_advisor') return { action: 'none', why: 'Nobody on the team is free' };
  return { action: 'offer_callback', slot: callbackWithinTwoHours(o.now, o.rules), why: o.advisor ? 'The campaign offers a callback' : 'Nobody on the team is free now' };
}

/** The answer to the offer: yes shows the Connecting card (the score gains the advisor points from the slot);
    no turns to a callback. */
export function offerAnswer(accepted: boolean, offer: AdvisorOffer, o: { rules: Rules; now: Date; customer: string }):
  { card: { kind: 'connecting'; title: string; text: string } | null; next: AdvisorOffer; slot: { key: 'advisor_agreed'; value: boolean } } {
  if (accepted && offer.action === 'offer_advisor') {
    return {
      card: { kind: 'connecting', title: 'Connecting…', text: 'Connecting ' + o.customer + ' to ' + offer.advisor + '. Simulated: no phone is dialled.' },
      next: offer, slot: { key: 'advisor_agreed', value: true },
    };
  }
  if (!accepted && offer.action === 'offer_advisor') {
    return { card: null, next: { action: 'offer_callback', slot: callbackWithinTwoHours(o.now, o.rules), why: 'Declined the advisor' }, slot: { key: 'advisor_agreed', value: false } };
  }
  return { card: null, next: offer, slot: { key: 'advisor_agreed', value: accepted } };
}

/* ---------- the brief (RR-302) ---------- */
export interface AdvisorBrief {
  title: string;
  /** three or four short lines */
  lines: string[];
  slots: Array<{ key: string; label: string; value: string; known: boolean; lowConfidence: boolean }>;
  score: number | null;
  scoreLabel: string | null;
  /** from the fact sheet; says so when the fact sheet has no plans */
  plan: string;
  /** what the call itself agreed, from the call data */
  onCall: string;
}

export function advisorBrief(p: Policy, lead: Pick<Lead, 'summary' | 'qualification'> | null, rules: Rules): AdvisorBrief {
  const q: LeadQualification | null | undefined = lead?.qualification;
  const cfg = qualifyConfig(rules);
  const slots = cfg.slots.map((s) => {
    const v = q?.slots[s.key];
    const value = !v ? 'Unknown' : s.kind === 'rupees' && typeof v.value === 'number' ? inr(v.value) : words(v.value).replace(/^./, (c) => c.toUpperCase());
    return { key: s.key, label: s.label, value, known: !!v, lowConfidence: !!v?.low };
  });
  const plans = (rules.facts?.plans ?? '').trim();
  const plan = plans ? plans.split(/\n+/)[0].slice(0, 160) : 'No plan on the fact sheet yet. An administrator adds plans on the Rules screen.';
  const amount = p.agreed ? p.agreed.premium : p.link && (p.link.status === 'open' || p.link.status === 'paid') ? p.link.amount : p.renewal;
  const ins = insurerName(rules, p.agreed?.ins ?? p.link?.ins ?? p.ins);
  const onCall = ins + ', ' + inr(amount) + (p.agreed ? ' (chose another quote)' : '');
  const lines = [
    p.name + ', ' + p.vehicle + ' (' + p.reg + '), expires ' + p.expiry + '.',
    lead?.summary ? lead.summary : 'No call yet.',
    q ? q.outcome.label + (q.outcome.reasonLabel ? ': ' + q.outcome.reasonLabel : '') + '. Lead score ' + q.score.score + ' (' + q.score.label + ').' : 'Not qualified on a call yet.',
  ];
  if (q?.evaluation.missing.length) lines.push('Still to ask: ' + q.evaluation.missing.map((k) => cfg.slots.find((s) => s.key === k)?.label ?? k).join(', ') + '.');
  return {
    title: 'Brief for the advisor: ' + p.name, lines: lines.slice(0, 4), slots,
    score: q ? q.score.score : null, scoreLabel: q ? q.score.label : null, plan, onCall,
  };
}

/* ---------- a callback time in words (RR-303) ---------- */
export type CallbackAsk =
  | { kind: 'booked'; slot: CallbackSlot }
  | { kind: 'confirm_day'; slot: CallbackSlot; question: string }
  | { kind: 'clarify'; question: string };

/** "Busy, call me at 6" books 6 PM; a time already gone today is offered for tomorrow and the day is confirmed;
    words with no time, or a time outside calling hours, get a question instead of a guess. */
export function callbackFromWords(text: string, now: Date, rules: Pick<Rules, 'callingWindow'>): CallbackAsk {
  const mins = wantedTime(text);
  const w0 = parseHM(rules.callingWindow.start), w1 = parseHM(rules.callingWindow.end);
  if (mins == null) return { kind: 'clarify', question: 'What time suits you? I can call between ' + rules.callingWindow.start + ' and ' + rules.callingWindow.end + '.' };
  if (mins < w0 || mins > w1 - 30) return { kind: 'clarify', question: 'I can call only between ' + rules.callingWindow.start + ' and ' + rules.callingWindow.end + '. Which time in that window suits you?' };
  if (mins <= istMins(now)) {
    const slot = slotAt(now, 1, mins);
    return { kind: 'confirm_day', slot, question: 'That time has passed today. Shall I call ' + slot.en.replace(/^Tomorrow/, 'tomorrow') + '?' };
  }
  return { kind: 'booked', slot: slotAt(now, 0, mins) };
}
