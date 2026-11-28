/* ===================== Shared helpers (design lead) ===================== */
/* One colour language for the whole product:
   hot  = plum   (closest to money: renewal agreed, payment link out)
   warm = ochre  (needs another touch: callback, retry, advisor)
   cold = slate  (declined this cycle)
   won  = green  (renewed and paid)
   lost = grey   (left the list: renewed elsewhere, sold, wrong number)
   stop = red    (do not call; red is used for nothing else) */
const TONE_CLS = { hot: 'p-hot', warm: 'p-warm', cold: 'p-cold', won: 'p-won', lost: 'p-lost', stop: 'p-stop', none: 'p-neutral' };
const TONE_WORD = { hot: 'Hot', warm: 'Warm', cold: 'Cold', won: 'Renewed', lost: 'Closed', stop: 'Do not call', none: '' };
function toneClass(tone) { return TONE_CLS[tone] || 'p-neutral'; }
function outcomeTone(o) {
  if (o === 'paid') return 'won';
  if (o === 'do_not_call_requested') return 'stop';
  if (o === 'already_renewed_elsewhere' || o === 'vehicle_sold' || o === 'wrong_person') return 'lost';
  const t = (OUTCOMES[o] || {}).temp;
  return t === 'hot' ? 'hot' : t === 'warm' ? 'warm' : t === 'cold' ? 'cold' : 'lost';
}
function leadTone(l) { return l.temp === 'closed' ? outcomeTone(l.outcome) : l.temp; }
function outcomeMark(o) { return '<span class="pill ' + toneClass(outcomeTone(o)) + '">' + esc(OUTCOMES[o].label) + '</span>'; }
const STATUS_TONE = {
  'Link sent': 'hot', 'Link sent (alt quote)': 'hot', 'Renewed': 'won', 'Callback booked': 'warm', 'Callback requested': 'warm', 'Retry scheduled': 'warm',
  'With an advisor': 'warm', 'Transferred to a person': 'warm', 'Reminder sent': 'none', 'No answer': 'none', 'Call dropped': 'warm', 'Call stopped': 'warm', 'Not contacted': 'none',
  'Do not call': 'stop', 'Not interested': 'cold', 'Renewed elsewhere': 'lost', 'Vehicle sold': 'lost', 'Wrong number': 'lost'
};
function statusTone(s) { return STATUS_TONE[s] || 'none'; }
const STATUS_WORDS = { 'Link sent': 'Payment link sent', 'Link sent (alt quote)': 'Payment link sent (other insurer)', 'Callback requested': 'Callback booked', 'Reminder sent': 'No answer, reminder sent', 'No answer': 'No answer, reminder sent' };
/* why Ria is not calling this customer now, in the server's words ('' when she may); the server decides it (src/core/calls) */
function noCallWord(p) { return p && p.noCall ? p.noCall.word : ''; }

/* ---- Shared contracts. Plain defaults live here; team.js, features.js and outcomes.js replace them with the real thing
   (a later function declaration of the same name wins). Every module may call these. ---- */
function currentUser() { return { name: CONFIG.transferDesk, role: 'admin' }; }       // who is working: { name, role: 'admin' | 'desk' | 'posp' }
function can(action) { return true; }                                                   // may the current user do this? ('rules', 'import', 'export', 'pay', 'reassign', 'undoDnc', 'seeAll')
function audit(action, text, policyNo) { if (!S) return; (S.audit = S.audit || []).unshift({ at: istStamp().at, user: currentUser().name, role: currentUser().role, action: action, text: text, policyNo: policyNo || '' }); }
function seesPolicy(p) { return true; }                                                 // per-owner visibility: a POSP sees only their own customers
function transferTarget(p) { return CONFIG.transferDesk; }                              // who takes a live handover for this policy
function payable(p) { return p.agreed ? p.agreed.premium : p.renewal; }                 // the premium to collect on a policy
function moneyRules() { return CONFIG.money || { brokeragePct: null, costPerMinute: null, pilotFee: null }; } // the broker's own figures, entered in Rules
function statusWords(s) { return STATUS_WORDS[s] || s; }
function statusPill(s) { return '<span class="pill ' + toneClass(statusTone(s)) + '">' + esc(statusWords(s)) + '</span>'; }
function daysPill(n) {
  return '<span class="pill ' + (n <= 7 ? 'p-warm' : 'p-neutral') + '">' + (n <= 0 ? 'Today' : n === 1 ? '1 day' : n + ' days') + '</span>';
}
/* Plain words for the variables in message templates. */
const VAR_WORDS = { customer_name: 'customer name', broker_name: 'broker name', vehicle: 'vehicle', registration_last4: 'last 4 of registration', insurer: 'insurer',
  premium: 'premium', payment_link: 'payment link', callback_time: 'callback time', expiry_date: 'expiry date', quote_1: 'first quote', quote_2: 'second quote', agent_name: 'advisor name' };
function varWords(name) { return VAR_WORDS[name] || String(name).replace(/_/g, ' '); }
/* A message as sent. A value the server fills in only when the message goes out (the payment link's address comes
   from the payment provider) is shown as plain words with a plum underline, never as {{payment_link}}. */
function msgHtml(text) {
  return String(text == null ? '' : text).split(/(\{\{\w+\}\})/).map(part => {
    const m = /^\{\{(\w+)\}\}$/.exec(part);
    return m ? '<span class="var">' + esc(varWords(m[1])) + '</span>' : linkify(part);
  }).join('');
}
function linkify(text) { return esc(text).replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, '<span class="lnk">$1</span>'); }
