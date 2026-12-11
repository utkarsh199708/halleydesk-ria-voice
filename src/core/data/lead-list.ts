/* The lead list (RR-290, RR-292): each customer on the renewal list as one row with the fields the spec names,
   in this product's terms, and the order the list is worked in (highest lead score first).

     lead_id        policy number
     name           customer name
     business       what the lead is about: the insured vehicle (a renewal list has no business name)
     phone          masked only, '98XXX XX417'
     city           not on a renewal list: null, shown as unknown
     state          from the registration's state code (TN 09 ... is Tamil Nadu); null when not recognised
     category       vehicle type
     language_pref  preferred language
     source         'sample' (demo mode), 'your_list' (an imported list) or 'unknown'
     last_event     the latest call, message or payment, in words
     current_plan   insurer and renewal premium on offer
     score          the lead score (lead-score.ts)
     slots          the qualification slots of the latest call that changed the lead

   A stored policy that is missing a field the row needs is reported by its id and left out; the rest of the list
   still loads. */
import type { Lead, Policy, Rules } from '../types.js';
import { inr } from '../format.js';
import { insurerName } from '../langs/render.js';
import { OUTCOMES } from '../types.js';
import { byLeadScore, leadScore, leadScoreWeights, type LeadScore } from '../scoring/lead-score.js';
import { budgetThreshold, qualifyConfig, type SlotValue } from '../scoring/qualify.js';

export interface LeadRow {
  lead_id: string;
  name: string;
  business: string;
  phone: string;
  city: string | null;
  state: string | null;
  category: string;
  language_pref: string;
  source: 'sample' | 'your_list' | 'unknown';
  last_event: string | null;
  current_plan: string;
  score: LeadScore;
  slots: Record<string, SlotValue>;
}

const STATE_CODES: Readonly<Record<string, string>> = {
  AP: 'Andhra Pradesh', AR: 'Arunachal Pradesh', AS: 'Assam', BR: 'Bihar', CG: 'Chhattisgarh', CH: 'Chandigarh', DL: 'Delhi', GA: 'Goa',
  GJ: 'Gujarat', HP: 'Himachal Pradesh', HR: 'Haryana', JH: 'Jharkhand', JK: 'Jammu and Kashmir', KA: 'Karnataka', KL: 'Kerala',
  MH: 'Maharashtra', MP: 'Madhya Pradesh', OD: 'Odisha', OR: 'Odisha', PB: 'Punjab', PY: 'Puducherry', RJ: 'Rajasthan', TN: 'Tamil Nadu',
  TS: 'Telangana', TG: 'Telangana', UK: 'Uttarakhand', UP: 'Uttar Pradesh', WB: 'West Bengal',
};
export function stateOfReg(reg: string): string | null {
  const m = /^\s*([A-Z]{2})\b/i.exec(reg || '');
  return m ? STATE_CODES[m[1].toUpperCase()] ?? null : null;
}

/** the only phone forms a lead row may carry */
export const MASKED_PHONE = /^(?:[6-9]\dXXX XX\d{3}|No number|Number not valid)$/;

function lastEvent(p: Policy): string | null {
  const e = [...(p.events ?? [])].sort((a, b) => (a.at < b.at ? 1 : -1))[0];
  if (!e) return null;
  if (e.type === 'call') return 'Call: ' + (e.outcome ? OUTCOMES[e.outcome]?.label ?? e.outcome : 'made') + ', ' + e.at.slice(0, 10);
  if (e.type === 'msg') return 'Message' + (e.kind ? ' (' + e.kind + ')' : '') + ', ' + e.at.slice(0, 10);
  return 'Payment, ' + e.at.slice(0, 10);
}

export interface LeadListProblem { id: string; why: string }
export interface LeadListContext {
  rules: Rules;
  now: Date;
  leads?: readonly Lead[];
  /** demo mode loaded the sample list */
  demo?: boolean;
  /** the renewal estimate's probability per policy number, for profile fit */
  estimate?: (no: string) => number | null;
  /** read or replied to a message, or opened a link */
  opened?: (no: string) => boolean;
}

function problemOf(p: Partial<Policy>): string | null {
  if (!p || typeof p !== 'object') return 'not a record';
  const need: Array<[keyof Policy, string]> = [['name', 'name'], ['phone', 'phone'], ['lang', 'language'], ['vtype', 'vehicle type'], ['ins', 'insurer'], ['renewal', 'renewal premium']];
  const gone = need.filter(([k]) => p[k] === undefined || p[k] === null || p[k] === '').map(([, w]) => w);
  if (gone.length) return 'missing ' + gone.join(', ');
  if (!MASKED_PHONE.test(String(p.phone))) return 'phone number is not in the masked form';
  if (!(typeof p.renewal === 'number' && p.renewal > 0)) return 'renewal premium is not a positive number';
  return null;
}

export function leadRow(p: Policy, c: LeadListContext): LeadRow {
  const lead = (p.leadId ? c.leads?.find((l) => l.id === p.leadId) : undefined) ?? c.leads?.find((l) => l.policyNo === p.no);
  const q = lead?.qualification ?? null;
  const cfg = qualifyConfig(c.rules);
  const score = leadScore({
    policy: p, now: c.now, qual: q ? { campaign: q.campaign, slots: q.slots, asked: q.asked, reasked: q.reasked } : null,
    evaluation: { threshold: budgetThreshold(cfg, p) }, estimate: c.estimate?.(p.no) ?? null, opened: c.opened?.(p.no) ?? false,
    weights: leadScoreWeights(c.rules),
  });
  return {
    lead_id: p.no, name: p.name, business: p.vehicle, phone: p.phone, city: null, state: stateOfReg(p.reg),
    category: p.vtype, language_pref: p.lang,
    source: p.source === 'your_list' || p.importBatch ? 'your_list' : p.source === 'sample' || c.demo ? 'sample' : 'unknown',
    last_event: lastEvent(p), current_plan: insurerName(c.rules, p.ins) + ', ' + inr(p.renewal),
    score, slots: q?.slots ?? {},
  };
}

/** Every policy as a lead row, highest score first; equal scores keep the list's order. A record that cannot make a
    row is named in `problems` and the others still load. */
export function leadList(policies: readonly unknown[], c: LeadListContext): { rows: LeadRow[]; problems: LeadListProblem[] } {
  const rows: LeadRow[] = [], problems: LeadListProblem[] = [];
  for (const raw of policies) {
    const p = raw as Policy;
    const why = problemOf(p);
    if (why) { problems.push({ id: typeof p?.no === 'string' && p.no ? p.no : '(no id)', why }); continue; }
    try { rows.push(leadRow(p, c)); } catch (e) { problems.push({ id: p.no, why: 'could not be read: ' + (e instanceof Error ? e.message : 'unknown error') }); }
  }
  return { rows: byLeadScore(rows, (r) => r.score.score), problems };
}
