'use strict';
/* =====================================================================
   CONFIG: change broker, agent, insurers, cadence and calling window here.
   All names, numbers and insurers in this file are fictional sample data.
   ===================================================================== */
/* =====================================================================
   CONFIG: the broker's rules as the screens read them. In live mode every value
   comes from the server (GET /api/state, live/state.js); nothing here is a default
   the product acts on.
   ===================================================================== */
const CONFIG = {
  brokerName: '',
  agentVoiceName: 'Ria',
  agentVoiceNameTa: 'ரியா',
  insurers: {},
  cadenceDays: [30, 15, 7],
  callingWindow: { start: '10:00', end: '19:00', tzLabel: 'IST', utcOffsetMin: 330 },
  paymentLinkBase: '',
  transferDesk: '',
  team: {}
};

/* ===================== Utilities ===================== */
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function grp(n) { // Indian digit grouping
  n = Math.round(Number(n) || 0);
  const neg = n < 0; const s = String(Math.abs(n));
  let last3 = s.slice(-3); let rest = s.slice(0, -3);
  if (rest) { last3 = ',' + last3; rest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ','); }
  return (neg ? '-' : '') + rest + last3;
}
function inr(n) { return '₹' + grp(n); }
function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function diffDays(a, b) { return Math.round((startOfDay(b) - startOfDay(a)) / 86400000); }
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const TA_MON = ['ஜனவரி', 'பிப்ரவரி', 'மார்ச்', 'ஏப்ரல்', 'மே', 'ஜூன்', 'ஜூலை', 'ஆகஸ்ட்', 'செப்டம்பர்', 'அக்டோபர்', 'நவம்பர்', 'டிசம்பர்'];
function fmtDate(d) { return d.getDate() + ' ' + MON[d.getMonth()] + ' ' + d.getFullYear(); }
function fmtShort(d) { return d.getDate() + ' ' + MON[d.getMonth()]; }
function spokenDate(d, lang) { return lang === 'ta' ? d.getDate() + ' ' + TA_MON[d.getMonth()] : d.getDate() + ' ' + MONL[d.getMonth()]; }
function fmtTime(h, m) { const ap = h >= 12 ? 'PM' : 'AM'; const hh = ((h + 11) % 12) + 1; return hh + ':' + String(m).padStart(2, '0') + ' ' + ap; }
function nowTime() { const n = istNow(); return fmtTime(n.h, n.m); } // India time, like every time on screen
function parseHM(s) { const [h, m] = s.split(':').map(Number); return h * 60 + m; }
function initials(name) { return name.split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase(); }
function istNow() { // wall clock in the calling-window time zone, independent of the laptop's zone
  const d = new Date(Date.now() + CONFIG.callingWindow.utcOffsetMin * 60000);
  return { h: d.getUTCHours(), m: d.getUTCMinutes(), mins: d.getUTCHours() * 60 + d.getUTCMinutes() };
}
function inCallingWindow() { const n = istNow().mins; return n >= parseHM(CONFIG.callingWindow.start) && n < parseHM(CONFIG.callingWindow.end); }
function windowLabel() { const s = parseHM(CONFIG.callingWindow.start), e = parseHM(CONFIG.callingWindow.end); const f = x => fmtTime(Math.floor(x / 60), x % 60).replace(':00', ''); return f(s) + ' to ' + f(e) + ' ' + CONFIG.callingWindow.tzLabel; }
class Abort extends Error { constructor() { super('aborted'); this.name = 'Abort'; } }
function ignoreAbort(e) { if (!(e instanceof Abort)) { console.error(e); } }

/* The calendar day is the day in India (the calling window's zone), whatever the computer's zone, so "today"
   on every screen is the same day as the India times beside it. Live mode sets it from the server's clock. */
let TODAY = (() => { const z = new Date(Date.now() + CONFIG.callingWindow.utcOffsetMin * 60000); return new Date(z.getUTCFullYear(), z.getUTCMonth(), z.getUTCDate()); })();
const VEH_TA = { 'Sedan': 'செடான்', 'Hatchback': 'ஹேட்ச்பேக்', 'MPV': 'MPV', 'Motorcycle': 'மோட்டார் சைக்கிள்', 'Scooter': 'ஸ்கூட்டர்', 'Compact SUV': 'காம்பாக்ட் SUV' };
function hashNum(str) { let h = 7; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0; return h; }
function daysLeft(p) { return diffDays(TODAY, p.expiry); }
/* What do not call means, said the same way on every screen: no contact on any channel, by Ria or by the team. */
function dncRule(agent) { return 'No calls or messages from Ria or the team, on any channel; ' + (agent || 'the owner') + ' renews only if the customer gets in touch.'; }
function clockMins(t) { const m = /^(\d+):(\d+)\s*(AM|PM)$/i.exec(t || ''); return m ? ((Number(m[1]) % 12) + (/pm/i.test(m[3]) ? 12 : 0)) * 60 + Number(m[2]) : 0; }
function agoWords(n) { return n <= 0 ? 'today' : n === 1 ? 'yesterday' : 'on ' + fmtShort(addDays(TODAY, -n)); }
function lowerFirst(t) { t = String(t || ''); return t.charAt(0).toLowerCase() + t.slice(1); }
/* A slot inside a sentence: 'today, 6:30 PM', 'tomorrow, 11:00 AM', 'on Mon 23 Nov, 10:30 AM'. */
function slotWords(sl) { return !sl ? '' : sl.day <= 1 ? lowerFirst(sl.en) : 'on ' + sl.en; }
/* ===================== Time stamps (India time) ===================== */
function tzOffsetText() { const o = CONFIG.callingWindow.utcOffsetMin, a = Math.abs(o); return (o < 0 ? '-' : '+') + String(Math.floor(a / 60)).padStart(2, '0') + ':' + String(a % 60).padStart(2, '0'); }
function isoDay(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
/* Now, in India time: { at: ISO, time: '4:05 PM', when: 'today, 4:05 PM', label: 'Today, 4:05 PM', text: '21 Nov 2026, 4:05 PM IST' }. */
function istStamp() {
  const n = istNow(), z = new Date(Date.now() + CONFIG.callingWindow.utcOffsetMin * 60000);
  const day = new Date(z.getUTCFullYear(), z.getUTCMonth(), z.getUTCDate());
  const time = fmtTime(n.h, n.m), ahead = diffDays(TODAY, day);
  return {
    at: isoDay(day) + 'T' + String(n.h).padStart(2, '0') + ':' + String(n.m).padStart(2, '0') + ':' + String(z.getUTCSeconds()).padStart(2, '0') + tzOffsetText(),
    time, day, when: (ahead === 0 ? 'today' : fmtShort(day)) + ', ' + time, label: (ahead === 0 ? 'Today' : fmtShort(day)) + ', ' + time, text: fmtDate(day) + ', ' + time + ' ' + CONFIG.callingWindow.tzLabel
  };
}

/* Outcome enum follows the build spec (section 7). */
const OUTCOMES = {
  renewal_agreed:            { label: 'Renewal agreed',        temp: 'hot',    status: 'Link sent',            next: 'send_payment_link', connected: true },
  alternative_quote_chosen:  { label: 'Chose another quote',   temp: 'hot',    status: 'Link sent (alt quote)', next: 'send_payment_link', connected: true },
  callback_requested:        { label: 'Callback requested',    temp: 'warm',   status: 'Callback booked',      next: 'schedule_callback', connected: true },
  human_followup_needed:     { label: 'Advisor to follow up',  temp: 'warm',   status: 'With an advisor',      next: 'human_callback', connected: true },
  transferred_to_human:      { label: 'Transferred to a person', temp: 'warm',   status: 'Transferred to a person', next: 'none', connected: true },
  person_unavailable:        { label: 'Person unavailable',    temp: 'warm',   status: 'Retry scheduled',      next: 'schedule_callback', connected: true },
  already_renewed_elsewhere: { label: 'Renewed elsewhere',     temp: 'closed', status: 'Renewed elsewhere',    next: 'close_lead', connected: true },
  vehicle_sold:              { label: 'Vehicle sold',          temp: 'closed', status: 'Vehicle sold',         next: 'close_lead', connected: true },
  not_interested:            { label: 'Not interested',        temp: 'cold',   status: 'Not interested',       next: 'stop_this_milestone', connected: true },
  wrong_person:              { label: 'Wrong number',          temp: 'closed', status: 'Wrong number',         next: 'flag_bad_number', connected: true },
  do_not_call_requested:     { label: 'Do-not-call requested', temp: 'closed', status: 'Do not call',          next: 'stop_calling', connected: true },
  no_answer_voicemail:       { label: 'No answer',             temp: 'warm',   status: 'No answer',            next: 'retry_per_cadence', connected: false },
  call_failed:               { label: 'Call dropped',          temp: 'warm',   status: 'Call dropped',         next: 'retry_per_cadence', connected: true },
  stopped_by_team:           { label: 'Stopped by your team',  temp: 'warm',   status: 'Call stopped',         next: 'retry_per_cadence', connected: true },
  support_resolved:          { label: 'Resolved',              temp: 'warm',   status: null,                   next: 'none', connected: true },
  paid:                      { label: 'Renewed (paid)',        temp: 'closed', status: 'Renewed',              next: 'none', connected: true }
};
const BREAKDOWN = [ // dashboard groups for connected calls
  ['renewal_agreed', 'Renewal agreed'], ['alternative_quote_chosen', 'Chose another quote'], ['callback_requested', 'Callback requested'],
  ['human_followup_needed', 'Advisor to follow up'], ['transferred_to_human', 'Transferred to a person'], ['person_unavailable', 'Person unavailable'],
  ['already_renewed_elsewhere', 'Renewed elsewhere'], ['vehicle_sold', 'Vehicle sold'], ['not_interested', 'Not interested'], ['stopped_by_team', 'Stopped by your team'], ['support_resolved', 'Resolved (support calls)'], ['other', 'Other: do not call, wrong number, dropped']
];

/* ===================== State =====================
   S holds what the server sent for the signed-in person (live/state.js), plus S.ui: what the person is doing on screen. */
let S = null;
function getPolicy(no) { return S.policies.find(p => p.no === no); }

/* Display text of a spoken line: digits read one by one are marked [[d:2291]] for the voice. */
function displayText(text) { return String(text).replace(/\[\[d:([^\]]+)\]\]/g, '$1'); }
