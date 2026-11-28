/* =====================================================================
   Features: the Call log, the file columns of the renewal list, and helpers
   the Rules screen shares (live/rules.js draws Rules). Times are India time.
   ===================================================================== */

/* ---------- India time: every time this file writes is IST, whatever the computer's clock says ---------- */
function istOffsetMin() { return (CONFIG.callingWindow && CONFIG.callingWindow.utcOffsetMin) || 330; }
function ftPad(n) { return String(n).padStart(2, '0'); }
/* A moment as milliseconds: records keep an ISO time with the +05:30 offset; older ones may hold a number. */
function ftMs(at) { return at == null ? Date.now() : typeof at === 'number' ? at : Date.parse(at); }
function istParts(ms) { const d = new Date(ftMs(ms) + istOffsetMin() * 60000); return { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds() }; }
function istZone() { const o = istOffsetMin(); return (o < 0 ? '-' : '+') + ftPad(Math.floor(Math.abs(o) / 60)) + ':' + ftPad(Math.abs(o) % 60); }
function istIso(ms) { const p = istParts(ms); return p.y + '-' + ftPad(p.mo + 1) + '-' + ftPad(p.d) + 'T' + ftPad(p.h) + ':' + ftPad(p.mi) + ':' + ftPad(p.s) + istZone(); }
function istDateIso(ms) { const p = istParts(ms); return p.y + '-' + ftPad(p.mo + 1) + '-' + ftPad(p.d); }
function istClockNow() { const n = istNow(); return fmtTime(n.h, n.m); } // the same IST helper the calling-hours chip uses
/* Sample history is dated on the sample's own calendar (TODAY), with the clock read as India time. */
function istLong(ms) { const p = istParts(ms); return p.d + ' ' + MON[p.mo] + ' ' + p.y + ', ' + fmtTime(p.h, p.mi) + ' IST'; }
function localDateIso(d) { return d ? d.getFullYear() + '-' + ftPad(d.getMonth() + 1) + '-' + ftPad(d.getDate()) : ''; }

/* ---------- Copying text ---------- */
function copyText(text, okMsg) {
  const fail = () => toast('Copying is blocked in this window. Select the text and copy it instead.');
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).then(() => toast(okMsg), fail); return; }
  } catch (e) { /* fall through */ }
  try {
    const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); ok ? toast(okMsg) : fail();
  } catch (e) { fail(); }
}
const ROLE_WORDS = { admin: 'administrator', desk: 'renewal desk', posp: 'POSP agent' };

/* ---------- Rules: the choices the screen offers (the server checks every value again) ---------- */
const CADENCE_CHOICES = [45, 30, 21, 15, 10, 7, 3, 1];
const GAP_CHOICES = [2, 3, 4, 6];
const WAIT_CHOICES = [20, 30, 45, 60, 90, 120, 180];
const HOURS_FROM = 9 * 60, HOURS_TO = 21 * 60; // calling hours can only be set inside 9 AM to 9 PM
CONFIG.maxAttempts = 3;
CONFIG.retryGapHours = 3;
CONFIG.money = { brokeragePct: null, costPerMinute: null, pilotFee: null };
/* The broker's own figures, as the server sent them. Empty until someone types them in Rules. */
function moneyRules() { const m = CONFIG.money || {}; return { brokeragePct: m.brokeragePct == null ? null : m.brokeragePct, costPerMinute: m.costPerMinute == null ? null : m.costPerMinute, pilotFee: m.pilotFee == null ? null : m.pilotFee }; }
function figWords(v, kind) { return v == null ? 'not set' : kind === 'pct' ? v + '%' : '₹' + grp(Math.floor(v)) + (Math.round(v * 100) % 100 ? '.' + ftPad(Math.round(v * 100) % 100) : ''); }
function renderBrand() {
  const b = $('#brandSub'); if (b) b.textContent = CONFIG.brokerName;
  try { document.title = 'Halley Desk Renewal Voice' + (CONFIG.brokerName ? ': ' + CONFIG.brokerName : ''); } catch (e) {}
}
function timeChoices(sel) {
  let h = '';
  for (let m = HOURS_FROM; m <= HOURS_TO; m += 30) {
    const v = ftPad(Math.floor(m / 60)) + ':' + ftPad(m % 60);
    h += '<option value="' + v + '"' + (v === sel ? ' selected' : '') + '>' + esc(fmtTime(Math.floor(m / 60), m % 60)) + '</option>';
  }
  return h;
}
function teamOptions(sel, withNone) {
  return (withNone ? '<option value=""' + (!sel ? ' selected' : '') + '>No backup</option>' : '') +
    Object.keys(CONFIG.team).map(n => '<option value="' + esc(n) + '"' + (n === sel ? ' selected' : '') + '>' + esc(n) + ', ' + esc(String(CONFIG.team[n].role || '').replace(/\s*·\s*/g, ', ')) + '</option>').join('');
}
/* ---------- Call log: every call kept with transcript, outcome and checks ---------- */
const TEMP_WORD = { hot: 'Hot', warm: 'Warm', cold: 'Cold', closed: 'Closed' };
function logRows() { const f = S.ui.logFilter || 'all'; return S.calls.filter(c => f === 'all' || c.temp === f); }
function logChecks(c) {
  const f = c.flags;
  const item = (state, text) => '<li class="lg-ck ' + state + '"><span aria-hidden="true"></span>' + text + '</li>';
  const reached = c.connected;
  return '<ul class="lg-checks">' +
    item(f.dnc ? 'ok' : 'no', 'Do-not-call list checked before dialling') +
    item(f.window ? 'ok' : 'warn', f.window ? 'Dialled inside calling hours' : 'Dialled outside calling hours') +
    item(f.ai ? 'ok' : (reached ? 'no' : (c.outcome === 'no_answer_voicemail' ? 'ok' : 'na')), f.ai ? 'Said she is an AI assistant' : (reached ? 'AI disclosure not reached' : (c.outcome === 'no_answer_voicemail' ? 'Voicemail message says she is an AI assistant and gives no policy detail' : 'Not answered, so nothing was said'))) +
    (reached || f.rec ? item(f.rec ? 'ok' : 'na', f.rec ? 'Said the call may be recorded' : 'Recording notice not reached') : '') +
    (reached || f.id ? item(f.id ? 'ok' : 'na', f.id ? 'Confirmed identity before policy details' : 'Identity not confirmed, so no policy detail was shared') : '') +
    item('ok', 'No card number, OTP or password taken') +
    '</ul>';
}
function logEmptyText() {
  const f = S.ui.logFilter;
  if (!S.calls.length) return '<b>No calls yet.</b> Start a call from Renewals due. Each call is kept here with what was said, how it ended and the checks Ria ran.';
  if (f === 'all') return '<b>No calls yet.</b> Calls to the customers you look after appear here.';
  return '<b>No ' + TEMP_WORD[f].toLowerCase() + ' calls yet.</b> ' + ({ hot: 'A call that ends with a renewal agreed appears here.', warm: 'Callbacks, missed calls and handovers to an advisor appear here.', cold: 'A call where the customer declines to renew appears here.', closed: 'Calls that close the lead appear here: renewed elsewhere, vehicle sold or a wrong number.' }[f] || '');
}
function renderLog() {
  const v = $('#view-log'); if (!v) return;
  const rows = logRows();
  let sel = S.calls.find(c => c.id === S.ui.logSel);
  if (!sel || rows.indexOf(sel) < 0) sel = rows[0] || null;
  const made = S.calls.filter(c => c.today).length;
  const filters = [['all', 'All'], ['hot', 'Hot'], ['warm', 'Warm'], ['cold', 'Cold'], ['closed', 'Closed']];
  const canOut = !!can('export');
  let detail = '';
  if (sel) {
    const leadWord = sel.paid ? 'Paid, lead closed' : TEMP_WORD[sel.temp] + ' lead';
    detail =
      '<div class="lg-dhead"><h2>' + esc(sel.name) + '</h2>' +
        '<dl class="lg-meta"><div><dt>When</dt><dd>' + esc(istLong(sel.at)) + '</dd></div><div><dt>Length</dt><dd class="mono">' + esc(sel.dur) + '</dd></div><div><dt>Language</dt><dd>' + esc(langName(sel.lang)) + '</dd></div>' +
        (sel.policyNo ? '<div><dt>Policy</dt><dd class="mono">' + esc(sel.policyNo) + '</dd></div>' : '') + (sel.reg ? '<div><dt>Vehicle</dt><dd>' + esc(sel.vehicle) + ', ' + esc(sel.reg) + '</dd></div>' : '') +
        '<div><dt>Call ID</dt><dd class="mono">' + esc(sel.id) + '</dd></div></dl></div>' +
      '<section class="lg-sec"><h3>Outcome</h3><div class="lg-out">' + outcomeMark(sel.outcome) + '<span class="sub2">' + leadWord + '</span></div>' +
        (sel.summary ? '<p>' + esc(sel.summary) + '</p>' : '') +
        (sel.next ? '<dl class="kv lg-kv"><dt>Next action</dt><dd>' + esc(sel.next) + '</dd>' + (sel.agent ? '<dt>Owner</dt><dd>' + esc(sel.agent) + '</dd>' : '') +
          (sel.handoverTo ? '<dt>Handover</dt><dd>' + esc(handoverWords(sel)) + '</dd>' : '') +
          (sel.pay ? '<dt>Payment link</dt><dd><span class="mono">' + esc(sel.pay.id) + '</span>, ' + esc(inr(sel.pay.amount)) + ', ' + esc(PAY_WORD[payStatusNow(sel)] || payStatusNow(sel)) + '</dd>' : '') + '</dl>' : '') + '</section>' +
      (sel.flags ? '<section class="lg-sec"><h3>Checks on this call</h3>' + logChecks(sel) + '</section>' : '') +
      (sel.log
        ? '<section class="lg-sec"><div class="lg-th"><h3>Transcript</h3><button type="button" class="btn btn-sm" id="lgCopy">Copy transcript</button></div><ol class="lg-tr">' +
            sel.log.map(e => e.t === 'note'
              ? '<li class="note"><span class="at mono">' + mmss(e.at) + '</span><span class="tx">' + esc(e.text) + '</span></li>'
              : '<li class="' + e.who + '"><span class="at mono">' + mmss(e.at) + '</span><span class="sp">' + (e.who === 'agent' ? esc(CONFIG.agentVoiceName) : esc(sel.name.split(' ')[0])) + '</span><span class="tx" lang="' + (e.lang === 'ta' ? 'ta' : 'en') + '">' + esc(e.text) + '</span></li>').join('') +
          '</ol></section>'
        : '<section class="lg-sec"><p class="lg-seed">Only the summary was kept for this call.</p></section>') +
      (sel.messages.length ? '<section class="lg-sec"><h3>Messages sent</h3><div class="msgphone">' + sel.messages.map(x => '<div class="bubble" lang="' + sel.lang + '"><span class="chan' + (x.channel === 'sms' ? ' sms' : '') + '">' + (x.channel === 'sms' ? 'SMS' : 'WhatsApp') + '</span><br>' + msgHtml(x.text) + '<span class="meta">' + esc((x.time || (x.at ? fmtTime(istParts(x.at).h, istParts(x.at).mi) : '')) + ' IST') + '</span></div>').join('') + '</div></section>' : '');
  }
  const nExp = rows.length;
  v.innerHTML =
    '<div class="view-head"><div><h1>Call log</h1><div class="muted">Every call Ria makes is kept with what was said, how it ended and the checks she ran. Times are India time (IST).' + (made ? ' <span class="lg-key"><span class="lg-new" aria-hidden="true"></span>' + made + (made === 1 ? ' call' : ' calls') + ' today</span>' : '') + '</div></div>' +
    '<div class="row lg-tools"><div class="seg" role="group" aria-label="Filter by lead temperature">' + filters.map(f => '<button type="button" data-logf="' + f[0] + '" aria-pressed="' + (S.ui.logFilter === f[0]) + '">' + f[1] + '</button>').join('') + '</div>' +
    '<div class="lg-outs" data-errhost><button type="button" class="btn" id="lgExport"' + (nExp && canOut ? '' : ' disabled') + '>' + 'Export CSV' + '</button>' +
    '<button type="button" class="btn" id="lgOutcomes"' + (S.calls.length && canOut ? '' : ' disabled') + ' title="One row per call, for your policy system">Download outcome file</button></div></div></div>' +
    (rows.length
      ? '<div class="lg-grid"><div class="lg-list"><div class="table-wrap"><table><thead><tr><th>When</th><th>Customer</th><th class="num">Length</th><th>Outcome</th></tr></thead><tbody>' +
          rows.map(c => '<tr data-logrow="' + esc(c.id) + '" class="' + (sel && c.id === sel.id ? 'sel' : '') + '"><td class="nw lg-when">' + esc(c.day || c.time) + (c.clock ? '<div class="sub2">' + esc(c.clock) + ' IST</div>' : '') + '</td><td><button type="button" class="lg-pick" data-logsel="' + esc(c.id) + '" aria-current="' + (sel && c.id === sel.id) + '">' + (c.today ? '<span class="lg-new" aria-hidden="true"></span><span class="sr-only">Today: </span>' : '') + esc(c.name) + '</button><div class="sub2">' + esc(langName(c.lang)) + '</div></td><td class="num">' + esc(c.dur) + '</td><td>' + outcomeMark(c.outcome) + '</td></tr>').join('') +
        '</tbody></table></div></div><div class="lg-detail" id="lgDetail">' + detail + '</div></div>'
      : '<p class="empty-note">' + logEmptyText() + '</p>');
}
function transcriptText(c) {
  const head = c.name + ', ' + istLong(c.at) + ', ' + c.dur + ', ' + langName(c.lang) + ', outcome: ' + OUTCOMES[c.outcome].label + ', call ID ' + c.id;
  return head + '\n' + c.log.map(e => mmss(e.at) + '  ' + (e.t === 'note' ? '[' + e.text + ']' : (e.who === 'agent' ? CONFIG.agentVoiceName : c.name.split(' ')[0]) + ': ' + e.text)).join('\n');
}
function leadForPolicy(no) { return (S.leads || []).find(l => (l.policyNo || l.no) === no) || null; }
function durSecs(c) { if (c.secs != null) return Math.round(c.secs); const b = String(c.dur || '0:00').split(':').map(Number); return (b[0] || 0) * 60 + (b[1] || 0); }
const PAY_WORD = { open: 'open, not paid yet', paid: 'paid', replaced: 'replaced by a later link', expired: 'withdrawn' };
function handoverWords(c) {
  const h = (S.handovers || []).find(x => x.policyNo === c.policyNo && x.target === c.handoverTo && Math.abs(Date.parse(x.raisedAt || x.at) - ftMs(c.at)) < 600000);
  if (c.handler) return 'Offered to ' + c.handoverTo + ', taken by ' + c.handler + '.';
  if (h && h.status === 'missed') return 'Offered to ' + c.handoverTo + '. Nobody accepted it in time, so it went to ' + h.backup + ' as an urgent task.';
  if (h && h.status === 'waiting') return 'Offered to ' + c.handoverTo + ', waiting to be accepted.';
  return 'Offered to ' + c.handoverTo + '.';
}
function payStatusNow(c) {
  if (!c.pay) return '';
  const p = c.policyNo ? getPolicy(c.policyNo) : null; const l = c.policyNo ? leadForPolicy(c.policyNo) : null;
  if (p && p.link && typeof p.link === 'object' && p.link.id) return p.link.id === c.pay.id ? (p.link.status || 'open') : 'replaced';
  if (l && l.paid) return 'paid';
  if (p && p.status === 'Renewed') return 'paid';
  return c.pay.status || 'open';
}
/* ---------- Renewal list: the fixed column contract, as the server reads it ---------- */
function IMPORT_COLUMNS() { return (S && S.importContract && S.importContract.columns) || []; }
const NEED_WORDS = { req: 'Required', call: 'Needed for calling', opt: 'Optional' };
function contractSection() {
  const names = need => IMPORT_COLUMNS().filter(c => c.need === need).map(c => '<span class="mono">' + esc(c.head) + '</span>').join(', ');
  return '<section class="ru-sec" id="ruContract"><h2>File columns</h2><p class="ru-note">The renewal list is read against a fixed list of columns, in any order. Required: ' + names('req') + '. Needed before Ria calls anyone: ' + names('call') + '. Rows that break a rule are rejected with a reason you can download.</p>' +
    '<details class="ru-cdet"' + (S.ui.contractOpen ? ' open' : '') + '><summary>Every column and what is accepted</summary>' +
    '<div class="table-wrap ru-cwrap"><table class="ru-ctab"><thead><tr><th>Column</th><th>Needed</th><th>What is accepted</th></tr></thead><tbody>' +
    IMPORT_COLUMNS().filter(c => c.accepts).map(c => '<tr><td class="mono ru-colname">' + esc(c.head) + (c.k === 'q1ins' ? '<div class="sub2 mono">alt_quote_2_insurer</div>' : c.k === 'q1prem' ? '<div class="sub2 mono">alt_quote_2_premium</div>' : c.k === 'cCallSrc' ? '<div class="sub2 mono">consent_whatsapp_source</div><div class="sub2 mono">consent_sms_source</div>' : c.k === 'cCallDate' ? '<div class="sub2 mono">consent_whatsapp_date</div><div class="sub2 mono">consent_sms_date</div>' : '') + '</td><td class="nw">' + NEED_WORDS[c.need] + '</td><td>' + esc(c.accepts) + '</td></tr>').join('') +
    '</tbody></table></div></details></section>';
}
document.addEventListener('toggle', e => { if (e.target && e.target.classList && e.target.classList.contains('ru-cdet')) S.ui.contractOpen = e.target.open; }, true);
function reportTable(rej, warns) {
  const all = rej.map(x => ({ line: x.line, no: x.no, kind: 'rej', why: x.why })).concat(warns.map(x => ({ line: x.line, no: x.no, kind: 'warn', why: x.why }))).sort((a, b) => a.line - b.line);
  if (!all.length) return '';
  const show = all.slice(0, 10);
  return '<div class="table-wrap ru-rtab"><table><thead><tr><th class="num">Row</th><th>Policy</th><th>Result</th><th>Reason</th></tr></thead><tbody>' +
    show.map(x => '<tr data-import-row="' + x.line + '"><td class="num">' + x.line + '</td><td class="mono nw">' + esc(x.no || 'none') + '</td><td class="nw">' + (x.kind === 'rej' ? '<span class="pill p-stop">Rejected</span>' : '<span class="pill p-warm">Loaded, check</span>') + '</td><td>' + esc(x.why.charAt(0).toUpperCase() + x.why.slice(1)) + '</td></tr>').join('') +
    '</tbody></table></div>' + (all.length > show.length ? '<p class="sub2">And ' + (all.length - show.length) + ' more. Rejected rows are all in the download.</p>' : '');
}

/* ---------- Events for the call log ---------- */
document.addEventListener('click', e => {
  if (!S) return;
  const row = e.target.closest && e.target.closest('tr[data-logrow]');
  if (row && !e.target.closest('button, a')) { const b = row.querySelector('[data-logsel]'); if (b) b.click(); return; }
  const t = e.target.closest('button'); if (!t || t.disabled) return;
  if (t.dataset.logf) { S.ui.logFilter = t.dataset.logf; renderLog(); const b = $('[data-logf="' + t.dataset.logf + '"]'); if (b) b.focus(); return; }
  if (t.dataset.logopen) { const c = (t.dataset.cpcall && S.calls.find(x => x.id === t.dataset.cpcall)) || S.calls.find(x => x.policyNo === t.dataset.logopen); if (c) { S.ui.logFilter = 'all'; S.ui.logSel = c.id; showTab('log'); } return; }
  if (t.dataset.logsel) {
    S.ui.logSel = t.dataset.logsel; renderLog();
    const b = $('[data-logsel="' + t.dataset.logsel + '"]'); if (b) b.focus({ preventScroll: true });
    const d = $('#lgDetail'); if (d) { const r = d.getBoundingClientRect(); if (r.top < 0 || r.top > window.innerHeight * 0.6) { try { d.scrollIntoView({ block: 'start', behavior: 'auto' }); } catch (e) {} } }
    return;
  }
  if (t.id === 'lgExport') { liveDownload('/api/export/calls', t); return; }
  if (t.id === 'lgOutcomes') { liveDownload('/api/export/outcomes', t); return; }
  if (t.id === 'lgCopy') { const c = S.calls.find(x => x.id === S.ui.logSel) || logRows()[0]; if (c && c.log) copyText(transcriptText(c), 'Transcript copied.'); }
});
