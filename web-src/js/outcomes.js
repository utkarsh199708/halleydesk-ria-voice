/* Messages and money helpers shared by the screens. The wording of every message comes from the server's language
   packs (live/state.js fills TEMPLATES); nothing here sends a message or decides a call's outcome. */
/* One payment link per policy. Until a payment provider is connected there is no link address to show. */
function linkUrl(id) { return CONFIG.paymentLinkBase ? CONFIG.paymentLinkBase + id : ''; }
function linkFor(p) { return p.link ? linkUrl(p.link.id) : ''; }
/* { kind: { name, <lang>: text } }, one entry per enabled language, from the server. */
let TEMPLATES = {};
function tplVars(p, extra) {
  const q = (extra && extra.quote) || null;
  const lang = (extra && extra.lang) || p.lang;
  return Object.assign({
    customer_name: (p.nameByLang && p.nameByLang[lang]) || (lang === 'ta' && p.nameTa) || p.name, broker_name: CONFIG.brokerName, vehicle: lang === 'ta' ? (VEH_TA[p.vtype] || p.vtype) : p.vtype, registration_last4: p.last4,
    insurer: CONFIG.insurers[q ? q.ins : p.ins], premium: grp(q ? q.premium : p.renewal), payment_link: (extra && extra.link) || linkFor(p) || 'payment link',
    expiry_date: spokenDate(p.expiry, lang === 'ta' ? 'ta' : 'en'),
    callback_time: extra && extra.slot ? (lang === 'ta' ? extra.slot.ta : extra.slot.en) : (lang === 'ta' ? 'நாளை காலை 11 மணிக்கு' : 'Tomorrow, 11:00 AM'),
    quote_1: p.quotes[0] ? CONFIG.insurers[p.quotes[0].ins] + ' ₹' + grp(p.quotes[0].premium) : 'not supplied', quote_2: p.quotes[1] ? CONFIG.insurers[p.quotes[1].ins] + ' ₹' + grp(p.quotes[1].premium) : 'not supplied'
  }, extra || {});
}
function fillTpl(t, vars) { return t.replace(/\{\{(\w+)\}\}/g, (m, k) => vars[k] != null ? String(vars[k]) : m); }
function mmss(s) { s = Number(s); if (s == null || !isFinite(s)) return ''; s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }

/* ===================== Money: one link per policy =====================
   A policy's money state is read from the policy itself, so every screen counts the same way as the server. */
function mnLinkOpen(p) { return !!(p && p.link && p.link.status === 'open'); }
function mnLinkPaid(p) { return !!(p && p.link && p.link.status === 'paid'); }
/* The premium to collect on a policy: the open (or paid) link's amount, else the chosen quote, else the renewal premium.
   shared.js holds a plain default of the same name and is loaded after this file, so this one is put in place by
   assignment (a declaration here would be overridden by the later one). */
function mnPayable(p) { return (mnLinkOpen(p) || mnLinkPaid(p)) ? p.link.amount : (p.agreed ? p.agreed.premium : p.renewal); }
/* the server works out the premium to collect (p.payable); this is the same rule for a record without it */
payable = function (p) { return p && p.payable != null ? p.payable : mnPayable(p); };
function mnState(p) {
  if (p.status === 'Renewed' || mnLinkPaid(p)) return 'paid';
  if (p.dnc || p.status === 'Do not call') return 'dnc';
  if (mnLinkOpen(p)) return 'awaiting';
  switch (p.status) {
    case 'Renewed elsewhere': case 'Vehicle sold': case 'Wrong number': return 'left';
    case 'Not interested': return 'declined';
    case 'Callback booked': case 'Callback requested': case 'With an advisor': return 'callback';
    case 'Transferred to a person': return 'team';
  }
  return 'open';
}
function mnLeadOf(p, X) { return (X || S).leads.find(l => l.policyNo === p.no) || null; }
