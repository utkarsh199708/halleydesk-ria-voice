/* Plain words for each input of the renewal estimate, as the demo shows them. */
import { inr, MONL } from '../format.js';


const NUM_WORDS = ['no', 'one', 'two', 'three', 'four', 'five'];

function pct(v: number): string { const a = Math.abs(v); return (a >= 1 ? Math.round(a) : Math.round(a * 10) / 10) + '%'; }
function plural(n: number, one: string, many: string): string { return n === 1 ? one : n + ' ' + many; }

type Say = (v: never) => string;
const WORDS: Record<string, Say> = {
  years_with_us: (v: number) => (v <= 1 ? 'First year with you' : 'With you for ' + v + ' years'),
  paid_days_before_expiry_last_year: (v: number) => (v < 0 ? 'Lapsed last year, renewed ' + plural(-v, 'one day', 'days') + ' after expiry'
    : v === 0 ? 'Paid on the expiry day last year' : 'Paid ' + plural(v, 'one day', 'days') + ' before expiry last year'),
  claim_last_year: (v: number) => (v ? 'Claim in the last policy year' : 'No claim in the last policy year'),
  ncb_percent: (v: number) => {
    const y = ({ 20: 1, 25: 2, 35: 3, 45: 4, 50: 5 } as Record<number, number>)[v];
    return y ? (y === 1 ? 'No claim last year' : 'No claim in ' + NUM_WORDS[y] + ' years') : 'No-claim bonus ' + v + '%';
  },
  other_policies: (v: number) => (v === 0 ? 'No other policies with you' : v === 1 ? 'One other policy with you' : v + ' other policies with you'),
  last_payment_route: (v: string) => (v === 'link' ? 'Paid by link last year' : 'Paid through the advisor last year'),
  premium_change_pct: (v: number) => (Math.abs(v) < 0.5 ? 'Premium about the same as last year' : 'Premium ' + (v > 0 ? 'up ' : 'down ') + pct(v)),
  premium_to_idv_pct: (v: number) => 'Premium is ' + Math.round(v * 10) / 10 + '% of insured value',
  best_quote_saving_pct: (v: number) => (v < 0.5 ? 'No cheaper quote found' : 'Best other quote ' + pct(v) + ' cheaper'),
  needs_insurer_change: (v: number) => (v ? 'Renewal needs a change of insurer' : 'Current insurer has offered renewal'),
  vehicle_class: (v: string) => ({ two_wheeler: 'Two-wheeler', car: 'Car', commercial: 'Commercial vehicle' } as Record<string, string>)[v] ?? v,
  vehicle_age: (v: number) => 'Vehicle ' + plural(v, 'one year', 'years') + ' old',
  idv: (v: number) => 'Insured value ' + inr(v),
  cover_type: (v: string) => (v === 'third_party' ? 'Third-party cover only' : 'Comprehensive cover'),
  on_loan: (v: number) => (v ? 'Vehicle on a loan' : 'No loan on the vehicle'),
  days_left: (v: number) => (v <= 0 ? 'Expires today' : v === 1 ? 'One day left' : v + ' days left'),
  calls_attempted: (v: number) => (v === 0 ? 'Not called yet this cycle' : v === 1 ? 'One call tried this cycle' : v + ' calls tried this cycle'),
  call_answered: (v: number) => (v ? 'Answered a call this cycle' : 'Has not answered a call'),
  declined_on_call: (v: number) => (v ? 'Said no on a call' : 'Has not said no on a call'),
  callback_booked: (v: number) => (v ? 'Callback booked' : 'No callback booked'),
  message_replied: (v: number) => (v ? 'Read or replied to a message' : 'No reply to messages'),
  link_status: (v: string) => ({ none: 'No payment link sent yet', sent: 'Payment link sent, not opened', opened: 'Payment link opened' } as Record<string, string>)[v] ?? v,
  whatsapp: (v: number) => (v ? 'Reachable on WhatsApp' : 'Not on WhatsApp'),
  phone_valid: (v: number) => (v ? 'Phone number works' : 'No working phone number'),
  advisor_renewal_rate: (v: number) => 'Advisor renews ' + Math.round(v) + '% of customers',
  complaint_last_year: (v: number) => (v ? 'Complaint in the last year' : 'No complaint in the last year'),
  claim_settled_last_year: (v: number) => (v ? 'Claim settled in the last year' : 'No claim settled in the last year'),
  expiry_month: (v: number) => 'Expires in ' + MONL[v - 1],
  expiry_month_part: (v: string) => ({ start: 'Expires early in the month', middle: 'Expires mid-month', end: 'Expires at the end of the month' } as Record<string, string>)[v] ?? v,
};

export function factorWords(key: string, v: number | string): string {
  const f = WORDS[key];
  try { return f ? f(v as never) : String(v); } catch { return String(v); }
}

export function directionWords(direction: 'up' | 'down' | 'none'): string {
  return direction === 'up' ? 'more likely' : direction === 'down' ? 'less likely' : 'little effect';
}

export function pointsWords(pp: number): string {
  const r = Math.round(Math.abs(pp));
  return (r < 1 ? 'under 1' : String(r)) + (r === 1 ? ' point' : ' points');
}
