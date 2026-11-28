/* Renewals due: the first screen. A figures band, one control row, and the
   renewal list. Local helpers carry the rn- prefix. Status colour and words
   come from shared.js (statusPill / statusTone); red is only do-not-call. */
const RN_PAGE = 100;
/* the language a call to this customer starts in: their own when Ria speaks it, else the first language */
function rnCallLang(p) { const on = liveLangs().map(l => l.code); return on.indexOf(p.lang) >= 0 ? p.lang : (CONFIG.languages && CONFIG.languages.default) || on[0] || 'en'; }
function rnMoney(n) { return '<span class="rn-cur">₹</span>' + grp(n); }
function rnDaysText(n) { return n <= 0 ? 'Today' : n === 1 ? '1 day' : n + ' days'; }
// A policy still to be collected: not paid, not stopped, not lost or declined. A payment link out still counts.
function rnOpen(p) { const t = statusTone(p.status); return !p.dnc && t !== 'won' && t !== 'lost' && t !== 'stop' && t !== 'cold'; }
// Days left as a runway: a 30-day track from 30 days before expiry (left) to expiry (the end cap, right).
// The marker is today; the solid part after it is the time left. Ochre at 7 days or fewer, neutral otherwise.
function rnRunway(n) {
  const left = Math.max(0, Math.min(30, n));
  const pos = Math.round((30 - left) / 30 * 1000) / 10;
  return '<div class="rn-runway' + (n <= 7 ? ' rn-soon' : '') + '">' +
    '<span class="rn-track" aria-hidden="true"><i class="rn-left" style="left:' + pos + '%"></i><i class="rn-cap"></i><i class="rn-mark" style="left:' + pos + '%"></i></span>' +
    '<span class="pill rn-days">' + rnDaysText(n) + '</span></div>';
}
// One plain line for the do-not-call row: since when. The owner column says who handles it.
function rnDncNote(p) {
  const r = p.dncReason || '';
  const m = /\(logged ([^)]+)\)/.exec(r) || /on (\d{1,2} [A-Z][a-z]{2})/.exec(r);
  return 'No contact' + (m ? ' since ' + m[1] : '');
}
// The customer's own advisor, with the role; POSP is explained on hover.
function rnOwner(p) {
  const r = tmRoleOf(p.agent); const role = ((CONFIG.team[p.agent] || {}).role || tmRoleWord(r)).replace(/\s*·\s*/g, ', ');
  return '<span class="rn-lbl">Owner </span><span class="rn-own-n" title="' + esc(p.agent + ', ' + role.replace(/\bPOSP\b/, 'point of sales person')) + '">' + esc(p.agent) + '</span>' +
    '<span class="rn-sub rn-own-r">' + (r === 'posp' ? '<abbr title="Point of sales person">POSP</abbr>' : esc(tmRoleWord(r))) + '</span>';
}
// The one secondary line under the status, in a fixed place: the do-not-call note, the booked callback, or the urgent flag.
function rnStatusNote(p) {
  if (p.dnc) return '<div class="rn-sub rn-note dnc-note" id="dnc-' + p.idx + '" title="' + esc(p.dncReason) + '">' + esc(rnDncNote(p)) + '</div>';
  if (p.phoneIssue) return '<div class="rn-sub rn-note" title="' + esc(p.phoneIssue + '. ' + CONFIG.agentVoiceName + ' cannot call until the number is corrected in your list.') + '">' + esc(/no number|missing/i.test(p.phoneIssue + ' ' + p.phone) ? 'No phone number' : 'Phone number not valid') + '</div>';
  if (p.paused) return '<div class="rn-sub rn-note" title="' + esc('Paused by ' + p.paused.by + ' ' + tmWhenLower(p.paused.at)) + '">' + esc(CONFIG.agentVoiceName) + ' paused by ' + esc(p.paused.by.split(' ')[0]) + '</div>';
  if (p.callbackAt && p.callbackAt.en) return '<div class="rn-sub rn-note" title="Callback booked">' + esc(p.callbackAt.en) + '</div>';
  if (p.urgent && rnOpen(p) && !p.closed) return '<div class="rn-sub rn-note rn-urgent" title="' + esc('Under 7 days and not yet reached: one AI call, then ' + p.agent + ' follows up.') + '">Flagged urgent</div>';
  return '';
}
/* The renewal estimate (score.js) as a quiet line: percent and band in words. Nothing when the policy is not scored. */
function rnEstimate(p) {
  if (typeof renewalScore !== 'function') return '';
  const sc = renewalScore(p); if (!sc || !sc.scored || !sc.band) return '';
  const pct = Math.round(sc.prob * 100);
  return '<div class="rn-sub rn-est" title="' + esc('Renewal estimate: ' + pct + '%, ' + sc.band.label.toLowerCase() + '. An illustration from sample history; see Renewal likelihood.') + '">Estimate ' + pct + '%, ' + esc(sc.band.label.toLowerCase()) + '</div>';
}
function rnFigure(value, label, note) {
  return '<div class="rn-fig"><div class="fig rn-fig-v">' + value + '</div>' +
    '<div class="rn-fig-k">' + label + '</div><div class="rn-fig-d">' + (note || '') + '</div></div>';
}

function renderRenewals() {
  const v = $('#view-renewals');
  const b = S.ui.bucket, q = S.ui.search.trim().toLowerCase();
  // Keep keyboard focus on the day filter across the re-render.
  const ae = document.activeElement;
  const keepFilter = !!(ae && ae.dataset && ae.dataset.bucket && v.contains(ae));
  const seeAll = can('seeAll'); const own = seeAll ? (S.ui.rnOwner || 'all') : 'all';
  const all = S.policies.filter(p => seesPolicy(p) && (own === 'all' || p.agent === own)).sort((a, b2) => daysLeft(a) - daysLeft(b2));
  const match = p => !q || (p.name + ' ' + p.reg + ' ' + p.vehicle + ' ' + p.no).toLowerCase().indexOf(q) >= 0;
  const rows = all.filter(p => daysLeft(p) <= b && match(p));
  const cnt = d => all.filter(p => daysLeft(p) <= d).length;
  const open = rows.filter(rnOpen);
  const toCollect = open.reduce((s, p) => s + payable(p), 0);
  const soon = rows.filter(p => daysLeft(p) <= 7);
  const soonOpen = soon.filter(p => rnOpen(p) && !(typeof mnLinkOpen === 'function' ? mnLinkOpen(p) : /^Link sent/.test(p.status))).length;
  const cbs = rows.filter(p => p.callbackAt && !p.dnc).length;
  const links = rows.filter(p => typeof mnLinkOpen === 'function' ? mnLinkOpen(p) : /^Link sent/.test(p.status)); // one open link per policy (outcomes.js)
  const COLS = 10;
  /* a long list draws in pages, so the screen stays quick at 2,000 policies; the figures above count every row */
  const shown = Math.max(RN_PAGE, S.ui.rnShow || RN_PAGE);
  const page = rows.slice(0, shown);
  const block = liveCallBlock();
  const langs = liveLangWords();
  const lede = 'Ria phones each customer before the motor policy expires, in ' + langs + ', sends the payment link and hands your team the leads. ' +
    (seeAll ? all.length + (all.length === 1 ? ' policy is' : ' policies are') + ' on the list, counted from ' + fmtDate(TODAY) + '.' + (own !== 'all' ? ' Showing the customers owned by ' + own + '.' : '')
      : 'You see your own customers: ' + all.length + (all.length === 1 ? ' policy' : ' policies') + ' owned by ' + currentUser().name + ', counted from ' + fmtDate(TODAY) + '.');
  const head =
    '<div class="view-head rn-head"><div><h1>Renewals due</h1>' +
    '<p class="rn-lede">' + esc(lede.replace(/^Ria/, CONFIG.agentVoiceName)) + '</p></div></div>';

  const figs =
    '<section class="rn-figs" aria-label="Summary of the policies listed">' +
      rnFigure(String(rows.length), q ? 'Match your search' : 'Due within ' + b + ' days',
        q ? 'Of ' + cnt(b) + ' due within ' + b + ' days' : (cbs ? cbs + (cbs === 1 ? ' callback' : ' callbacks') + ' booked' : 'No callbacks booked')) +
      rnFigure(rnMoney(toCollect), 'Still to collect',
        open.length ? 'Renewal premium across ' + open.length + ' open ' + (open.length === 1 ? 'policy' : 'policies') : 'No open policy listed') +
      rnFigure(String(soon.length), 'Expire within 7 days',
        soon.length ? (soonOpen ? soonOpen + ' not yet agreed' : 'All agreed or closed') : 'None listed') +
      rnFigure(String(links.length), 'Payment links open',
        links.length ? 'Agreed on the call, not yet paid' : 'None listed') +
    '</section>';

  const tools =
    '<div class="rn-tools">' +
      '<input class="search rn-search" id="rSearch" type="search" placeholder="Search name, registration or policy" aria-label="Search renewals" autocomplete="off" value="' + esc(S.ui.search) + '">' +
      '<div class="rn-filter"><span class="rn-filter-k" id="rn-bucket-k">Expiring within</span>' +
        '<div class="seg rn-seg" role="group" aria-labelledby="rn-bucket-k">' + [30, 15, 7].map(d =>
          '<button type="button" data-bucket="' + d + '" aria-pressed="' + (b === d) + '">' + d + ' days<span class="rn-n" aria-label="(' + cnt(d) + ' policies)">' + cnt(d) + '</span></button>').join('') +
        '</div></div>' +
      (seeAll ? '<div class="rn-filter rn-ownf"><label class="rn-filter-k" for="rnOwner">Owner</label><select id="rnOwner" class="rn-ownsel"><option value="all"' + (own === 'all' ? ' selected' : '') + '>Everyone</option>' +
        Object.keys(CONFIG.team).map(n => '<option value="' + esc(n) + '"' + (own === n ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select></div>' : '') +
    '</div>';

  const thead = '<thead role="rowgroup"><tr role="row">' +
    '<th role="columnheader" class="rn-c-cust">Customer</th><th role="columnheader" class="rn-c-lang">Language</th><th role="columnheader" class="rn-c-veh">Vehicle and insurer</th><th role="columnheader" class="rn-c-ins">Insurer</th>' +
    '<th role="columnheader" class="rn-c-stat">Status</th><th role="columnheader" class="rn-c-run"><span class="rn-h-wide">Days left</span><span class="rn-h-mid">Days left and status</span></th><th role="columnheader" class="num rn-c-ncb"><abbr title="No-claim bonus">NCB</abbr></th><th role="columnheader" class="num rn-c-prem">Renewal premium</th><th role="columnheader" class="rn-c-own">Owner</th>' +
    '<th role="columnheader" class="rn-c-act"><span class="sr-only">Actions</span></th></tr></thead>';

  const body = rows.length ? page.map(p => {
    const dl = daysLeft(p); const delta = p.last ? p.renewal - p.last : 0; const lang = langName(p.lang);
    const onCall = liveCallOn(p.no);
    const act = p.dnc
      ? '<button type="button" class="rn-nocall" disabled aria-describedby="dnc-' + p.idx + '">Not called</button>'
      : (noCallWord(p)
          ? '<span class="rn-nocall' + (p.status === 'Renewed' ? ' rn-done' : '') + '">' + noCallWord(p) + '</span>'
          : '<span data-errhost class="rn-callw"><button type="button" class="btn rn-call" data-call="' + esc(p.no) + '"' + (onCall || block || !liveLangApproved(rnCallLang(p)) ? ' disabled' : '') + (block && !onCall ? ' aria-describedby="rnBlock"' : '') + '>' + (onCall ? 'On call…' : 'Start AI call') + '</button></span>') +
        '<button type="button" class="rn-link" data-sched="' + esc(p.no) + '">Schedule</button>';
    return '<tr data-row="' + esc(p.no) + '" title="' + esc(p.no) + '" role="row" class="rn-row' + (p.dnc ? ' rn-dnc' : '') + (onCall ? ' rn-live' : '') + '">' +
      '<td role="cell" class="rn-c-cust"><div class="nm">' + esc(p.name) + '</div><div class="rn-sub rn-cust2"><span class="mono">' + esc(p.phone) + '</span><span class="rn-in-lang" title="Language for the call">' + lang + '</span></div></td>' +
      '<td role="cell" class="rn-c-lang">' + lang + '</td>' +
      '<td role="cell" class="rn-c-veh"><div>' + esc(p.vehicle) + '</div><div class="rn-sub rn-reg">' + esc(p.reg) + '</div><div class="rn-sub rn-vins">' + esc(CONFIG.insurers[p.ins] || p.ins) + ', expires ' + esc(fmtShort(p.expiry)) + '</div></td>' +
      '<td role="cell" class="rn-c-ins"><div class="rn-ins-n">' + esc(CONFIG.insurers[p.ins] || p.ins) + '</div><div class="rn-sub">Expires ' + esc(fmtShort(p.expiry)) + '</div></td>' +
      '<td role="cell" class="rn-c-stat">' + statusPill(p.status) + rnStatusNote(p) + rnEstimate(p) + '</td>' +
      '<td role="cell" class="rn-c-run">' + rnRunway(dl) + '</td>' +
      '<td role="cell" class="num rn-c-ncb"><span class="rn-lbl"><abbr title="No-claim bonus">NCB</abbr> </span>' + (p.ncb || 0) + '%</td>' +
      '<td role="cell" class="num rn-c-prem"><div class="rn-prem">' +
        '<b>' + inr(payable(p)) + '</b></div>' +
        (p.agreed
          ? '<div class="rn-sub rn-agreed">' + esc(CONFIG.insurers[p.agreed.ins] || p.agreed.ins) + ' quote chosen</div><div class="rn-sub rn-agreed">Renewal was ' + inr(p.renewal) + '</div>'
          : (p.last ? '<div class="rn-sub">Last year ' + inr(p.last) + (delta ? ', ' + (delta > 0 ? '+' : '−') + inr(Math.abs(delta)) : '') + '</div>' : '<div class="rn-sub">Last year not supplied</div>')) + '</td>' +
      '<td role="cell" class="rn-c-own">' + rnOwner(p) + '</td>' +
      '<td role="cell" class="rn-c-act"><div class="rn-acts">' + act + '</div></td></tr>';
  }).join('') : (() => {
    const wider = b < 30 ? all.filter(match).length : 0;
    const said = q ? 'No policy ' + (b < 30 ? 'expiring within ' + b + ' days ' : '') + 'matches “' + esc(S.ui.search.trim()) + '”.' : 'No policy expires within ' + b + ' days.';
    const next = wider ? ' ' + wider + (wider === 1 ? ' policy matches' : ' policies match') + ' within 30 days.'
      : q ? ' Try a customer name, a registration such as TN 10, or a policy number.' : '';
    return '<tr class="rn-empty-row" role="row"><td role="cell" colspan="' + COLS + '"><div class="empty-note rn-empty"><p>' + said + next + '</p>' +
      '<div class="rn-empty-a">' + (wider ? '<button type="button" class="btn" data-bucket="30">Show all 30 days</button>' : '') +
        (q ? '<button type="button" class="rn-link" id="rnClear">Clear search</button>' : '') + '</div>' +
      '</div></td></tr>';
  })();

  const more = rows.length > page.length
    ? '<div class="rn-more" data-errhost><p class="sub2">Showing ' + grp(page.length) + ' of ' + grp(rows.length) + ', soonest expiry first. Search to find one customer.</p>' +
      '<button type="button" class="btn btn-sm" id="rnMore">Show ' + grp(Math.min(RN_PAGE, rows.length - page.length)) + ' more</button>' +
      (rows.length - page.length > RN_PAGE ? '<button type="button" class="rn-link" id="rnAll">Show all ' + grp(rows.length) + '</button>' : '') + '</div>'
    : '';
  v.innerHTML = head + figs +
    '<div class="card rn-list">' + tools + (block ? liveCallBlockNote().replace('<p class="lv-block"', '<p class="lv-block" id="rnBlock"') : liveUnapprovedNote()) +
    '<div class="table-wrap rn-wrap"><table class="rn-table' + (rows.length ? '' : ' rn-none') + '" role="table"><caption class="sr-only">Motor policies due for renewal, soonest first</caption>' + thead + '<tbody role="rowgroup">' + body + '</tbody></table></div>' + more + '</div>';

  if (document.activeElement === document.body && ae && ae.id === 'rnOwner') { const s = $('#rnOwner'); if (s) s.focus(); }
  if (keepFilter) { const f = v.querySelector('.rn-seg [data-bucket="' + b + '"]'); if (f) f.focus(); }
  const mo = $('#rnMore'); if (mo) mo.addEventListener('click', () => { S.ui.rnShow = shown + RN_PAGE; renderRenewals(); const r = $$('#view-renewals tbody tr')[shown]; const b = r && r.querySelector('button'); if (b) b.focus(); });
  const al = $('#rnAll'); if (al) al.addEventListener('click', () => { S.ui.rnShow = rows.length; renderRenewals(); });
  const clr = $('#rnClear');
  if (clr) clr.addEventListener('click', () => { S.ui.search = ''; renderRenewals(); const s = $('#rSearch'); if (s) s.focus(); });
}

document.addEventListener('change', e => { if (e.target && e.target.id === 'rnOwner') { S.ui.rnOwner = e.target.value; renderRenewals(); const s = $('#rnOwner'); if (s) s.focus(); } });
