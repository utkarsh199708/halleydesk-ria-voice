/* Dashboard: one basis for every figure. The server counts the cycle by policy (src/core/dashboard), with calls shown
   separately as activity, so agreed = paid + awaiting payment in policies and rupees, and every figure matches the
   files that go out. Cost comes from each call's measured usage, priced at the providers' list prices, and from the
   broker's own figures in Rules; nothing is assumed. The calls chart is drawn at the real pixel width of its box. */
let dbResize = null;
const dbSeen = {}; // the headline values the viewer last saw, so a changed figure can flash once
function dbPl(n, one, many) { return grp(n) + ' ' + (n === 1 ? one : many); }
function dbRow(label, cells, cls, key) {
  return '<tr' + (cls ? ' class="' + cls + '"' : '') + (key ? ' data-row="' + key + '"' : '') + '><th scope="row">' + label + '</th>' + cells.map(c => '<td class="num">' + c + '</td>').join('') + '</tr>';
}
function dbTable(cls, caption, head, rows) {
  return '<table class="db-tbl ' + cls + '" aria-label="' + esc(caption) + '"><thead><tr>' + head.map((h, i) => '<th scope="col"' + (i ? ' class="num"' : '') + '>' + h + '</th>').join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table>';
}
function dbSec(id, title, note, body, cls) {
  return '<section class="db-sec' + (cls ? ' ' + cls : '') + '" aria-labelledby="db-h-' + id + '"><div class="db-head"><h2 id="db-h-' + id + '">' + title + '</h2>' + (note ? '<span class="db-note">' + note + '</span>' : '') + '</div>' + body + '</section>';
}
function renderDashboard() {
  const v = $('#view-dashboard'); if (!v || !S || !S.dashboard) return;
  const b = S.dashboard, C = b.calls;
  const days = C.days.map(d => ({ date: liveDay(d.date), calls: d.calls, connected: d.connected }));
  const seen = S.ui.tab === 'dashboard';
  const kpi = (k, val, d) => { const ch = dbSeen[k] !== undefined && dbSeen[k] !== val; if (seen) dbSeen[k] = val; return '<div class="kpi db-fig' + (ch ? ' bump' : '') + '"><div class="v fig">' + val + '</div><div class="k">' + k + '</div><div class="d">' + d + '</div></div>'; };
  const sub = b.mine ? 'Your customers only: ' + dbPl(b.due, 'policy', 'policies') + ' owned by ' + currentUser().name + ', with their calls this cycle. Every figure counts policies, except calls.'
    : 'This renewal cycle: ' + dbPl(b.due, 'policy', 'policies') + ' on the list. Every figure counts policies, except calls, and matches the files on the Rules screen.';
  let body = '<div class="view-head"><div><h1>Dashboard</h1><div class="muted db-lede">' + esc(sub) + '</div></div></div>' +
    '<div class="db-figs" role="group" aria-label="Headline figures">' +
      kpi('Renewals agreed', grp(b.agreed.n), grp(b.paid.n) + ' paid, ' + grp(b.awaiting.n) + ' awaiting payment') +
      kpi('Premium paid', inr(b.paid.prem), b.staff.n ? grp(b.confirmed.n) + ' confirmed, ' + grp(b.staff.n) + ' to be confirmed' : b.paid.n ? 'Confirmed by the gateway or insurer' : 'Nothing paid yet') +
      kpi('Awaiting payment', inr(b.awaiting.prem), b.awaiting.n ? 'On ' + dbPl(b.awaiting.n, 'open payment link', 'open payment links') : 'No payment link open') +
      kpi('Callbacks booked', grp(b.callback), 'Interested, not yet agreed') +
      kpi('Policies reached', grp(b.reached), 'Of ' + grp(b.due) + ' due this cycle') +
      kpi('Calls made', grp(C.made), grp(C.connected) + ' connected (' + C.rate + '%), not counted as policies') +
    '</div>';
  if (!C.made && !b.agreed.n) {
    v.innerHTML = body + '<p class="empty-note">' + (b.mine ? 'No calls to your customers yet. They appear here as ' + esc(CONFIG.agentVoiceName) + ' calls them.' : 'No calls yet. Start a call from Renewals due, and the figures build up here.') + '</p>';
    return;
  }
  /* 1. Agreed = paid (confirmed, or recorded by staff) + awaiting payment */
  const recon = dbTable('db-recon', 'How renewals agreed split into paid and awaiting payment', ['Renewals agreed', 'Policies', 'Premium'], [
    dbRow('Paid, confirmed by the payment gateway or insurer', [grp(b.confirmed.n), inr(b.confirmed.prem)], '', 'confirmed'),
    dbRow('Paid, recorded by your staff, to be confirmed', [grp(b.staff.n), inr(b.staff.prem)], b.staff.n ? 'db-flag' : '', 'staff'),
    dbRow('Awaiting payment', [grp(b.awaiting.n), inr(b.awaiting.prem)], '', 'awaiting'),
    dbRow('Agreed', [grp(b.agreed.n), inr(b.agreed.prem)], 'db-total', 'agreed')]);
  const gone = b.replaced + b.withdrawn;
  const pay = S.connections && S.connections.payments;
  const fine = [
    'Counted by policy: a policy that agreed twice counts once.' + (gone ? ' ' + (b.replaced ? dbPl(b.replaced, 'earlier link was', 'earlier links were') + ' replaced' : '') + (b.replaced && b.withdrawn ? ' and ' : '') + (b.withdrawn ? dbPl(b.withdrawn, 'link was', 'links were') + ' withdrawn' : '') + '; they cannot be paid and are not counted.' : ''),
    'A payment counts as confirmed only when the payment gateway or the insurer’s record shows it. A payment recorded by your staff waits below until it is matched.' + (pay && !pay.real && !S.demo ? ' Payment links: ' + lowerFirst(pay.detail) : '')
  ];
  const staff = b.staffRows.length ? '<h3 class="db-h3">Recorded by your staff, to be confirmed</h3>' + dbTable('db-staff', 'Payments recorded by staff', ['Customer', 'Premium', 'Reference', 'Recorded'],
    b.staffRows.map(x => '<tr><th scope="row">' + esc(x.name) + '</th><td class="num">' + inr(x.amount) + '</td><td class="num' + (x.ref ? '' : ' db-miss-t') + '">' + (x.ref ? esc(x.ref) : 'No reference') + '</td><td class="num">' + (x.by ? esc(x.by) + '<span>' + esc(x.time || '') + '</span>' : '') + '</td></tr>')) : '';
  const secRecon = dbSec('rec', 'Agreed, paid and awaiting payment', 'Every agreed renewal is either paid or waiting for payment', recon + '<div class="db-fine">' + fine.map(t => '<p>' + esc(t) + '</p>').join('') + '</div>' + staff, 'db-reconsec');
  /* 2. What it is worth: the broker's own brokerage rate, and cost from measured usage and the broker's own figures */
  const M = b.money, cost = M.cost;
  let worth;
  if (M.brokeragePct == null && cost.amount == null) {
    const mayEnter = can('rules');
    worth = '<p class="db-quiet">Brokerage earned, cost so far and cost per paid renewal show here, worked out on your own brokerage rate and on what each call actually used. ' + esc(cost.words) + ' Nothing is assumed until ' + (mayEnter ? 'you enter your figures' : 'your administrator enters them in Rules') + '.</p>' +
      (mayEnter ? '<p class="db-enter"><button type="button" class="btn" data-dbfigs="1">Enter your figures</button></p>' : '');
  } else {
    const ask = 'Enter in Rules';
    const pctTxt = M.brokeragePct == null ? '' : String(Math.round(M.brokeragePct * 100) / 100) + '%';
    const rows = [
      dbRow('Brokerage on paid premium' + (M.brokeragePct != null ? '<span>' + pctTxt + ' of ' + inr(b.paid.prem) + '</span>' : ''), [M.brokerageOnPaid == null ? '<i>' + ask + '</i>' : inr(M.brokerageOnPaid)], '', 'brk-paid'),
      dbRow('Brokerage on premium awaiting payment' + (M.brokeragePct != null ? '<span>' + pctTxt + ' of ' + inr(b.awaiting.prem) + '</span>' : ''), [M.brokerageOnAwaiting == null ? '<i>' + ask + '</i>' : inr(M.brokerageOnAwaiting)], '', 'brk-wait'),
      dbRow('Cost so far<span>' + grp(C.connectedMinutes) + ' connected minutes</span>', [cost.amount == null ? '<i>' + ask + '</i>' : inr(cost.amount)], '', 'cost'),
      dbRow('Cost per paid renewal<span>' + dbPl(b.paid.n, 'renewal', 'renewals') + ' paid</span>', [cost.amount == null ? '<i>' + ask + '</i>' : M.costPerPaid != null ? inr(M.costPerPaid) : 'None paid yet'], 'db-total', 'per-paid')
    ];
    worth = dbTable('db-worth', 'Brokerage and cost', ['On measured usage and your figures', 'Amount'], rows) +
      '<div class="db-fine"><p>' + esc(cost.words) + '</p><p>Brokerage is worked out on the premium as shown, at your own rate from Rules.</p></div>';
  }
  const secWorth = dbSec('worth', 'What it is worth', '', worth, 'db-worthsec');
  /* 3. Where every policy stands, and the funnel, both by policy */
  const stand = [['paid', 'Paid', b.paid.n], ['awaiting', 'Awaiting payment', b.awaiting.n], ['callback', 'Callback or advisor call booked', b.callback], ['team', 'With your team after a handover', b.team],
    ['open', esc(CONFIG.agentVoiceName) + ' calls again<span>Not reached yet, or the next call is due</span>', b.open]].concat(b.held ? [['held', 'In the comparison group<span>' + esc(CONFIG.agentVoiceName) + ' does not call them</span>', b.held]] : []).concat([['declined', 'Declined this cycle', b.declined],
    ['left', 'Left the list<span>Renewed elsewhere, vehicle sold or wrong number</span>', b.left], ['dnc', 'Do not call', b.dnc]]);
  const standT = dbTable('db-stand', 'Where every policy due this cycle stands', ['Where it stands now', 'Policies'],
    stand.map(x => dbRow(x[1], [grp(x[2])], '', 'st-' + x[0])).concat([dbRow('Due this cycle', [grp(b.due)], 'db-total', 'st-due')]));
  const secStand = dbSec('stand', 'Where every policy stands', 'Each policy once, as it stands now', standT);
  const secFun = dbSec('fun', 'Renewal funnel', 'Policies this cycle. The figure on the right is how many fell away at that step', funnelBars(b) +
    '<div class="db-fine"><p>Interested means agreed, or a callback or advisor call booked: ' + grp(b.agreed.n) + ' agreed and ' + grp(b.callback) + ' booked.</p></div>');
  /* 4. The list, tied to Renewals due and Leads */
  const L = b.list;
  const tie = dbTable('db-tie', 'How the policies tie to Renewals due and Leads', ['On Renewals due', 'Policies', 'Premium'], [
    dbRow('Awaiting payment<span>Payment links open</span>', [grp(L.awaiting.n), inr(L.awaiting.prem)], '', 'tie-wait'),
    dbRow('Not yet agreed<span>Callback, with your team, or ' + esc(CONFIG.agentVoiceName) + ' calls again</span>', [grp(L.notAgreed.n), inr(L.notAgreed.prem)], '', 'tie-not'),
    dbRow('Still to collect', [grp(L.collect.n), inr(L.collect.prem)], 'db-total', 'tie-collect'),
    dbRow('On hot and warm leads', [grp(L.onLeads.n), inr(L.onLeads.prem)], 'db-split', 'tie-leads'),
    dbRow('Not called yet, so no lead', [grp(L.noLead.n), inr(L.noLead.prem)], '', 'tie-nolead')]);
  const secTie = dbSec('tie', 'Renewals due and Leads', '', tie +
    '<div class="db-fine"><p>Still to collect leaves out paid, declined, lost and do-not-call policies. On Leads, the same amount is the hot and warm lanes plus the customers not called yet.</p></div>');
  /* 5. A fair pilot measure: Ria's group against a comparison group, same outcome (paid) */
  let cmp;
  if (!b.comparison) cmp = '<p class="db-quiet">No comparison group is set. In Rules, a share of the list can be held back from ' + esc(CONFIG.agentVoiceName) + ', so that paid renewals can be compared with the desk working alone, on the same definition.</p>';
  else {
    const c = b.comparison;
    cmp = dbTable('db-cmp', 'Paid renewals in Ria’s group and the comparison group', ['Group', 'Policies', 'Paid', 'Share paid'], [
      dbRow(esc(CONFIG.agentVoiceName) + '’s group<span>' + esc(CONFIG.agentVoiceName) + ' calls these policies</span>', [grp(c.ria.n), grp(c.ria.paid), c.ria.share], '', 'cmp-ria'),
      dbRow('Comparison group<span>Held back; your desk works them as usual</span>', [grp(c.held.n), grp(c.held.paid), c.held.share], '', 'cmp-hold')]) +
      '<div class="db-fine"><p>' + esc(c.note) + '</p></div>';
  }
  const secCmp = dbSec('cmp', esc(CONFIG.agentVoiceName) + '’s group and the comparison group', '', cmp);
  /* 6. Calls: activity, counted separately from policies */
  const connTotal = BREAKDOWN.reduce((s2, x) => s2 + (C.outcomes[x[0]] || 0), 0);
  const recent = '<table class="db-recent"><thead><tr><th>Time</th><th>Customer</th><th class="num">Length</th><th>Outcome</th></tr></thead><tbody>' +
    C.recent.map(x => '<tr><td class="db-time">' + esc(liveDayWord(x.at) + ', ' + (x.clock || liveClock(x.at))) + '</td><td class="db-cust"><span class="nm">' + esc(x.name) + '</span><span class="db-lang">' + esc(langName(x.lang)) + '</span></td><td class="num db-dur">' + esc(x.dur) + '</td><td class="db-out">' + dbOutcome(x.outcome) + '</td></tr>').join('') + '</tbody></table>';
  body += '<div class="db-pair db-pair-top">' + secRecon + secWorth + '</div>' +
    '<div class="db-pair">' + secStand + secFun + '</div>' +
    '<div class="db-pair">' + secTie + secCmp + '</div>' +
    '<div class="db-band"><h2 class="db-bandh">Calls this cycle</h2><p class="db-note">Calls are activity, not policies: one policy can have several. ' + esc(dbPl(C.made, 'call', 'calls') + ' made, ' + grp(C.connected) + ' connected, ' + grp(C.connectedMinutes) + ' connected minutes.') + '</p></div>' +
    dbSec('calls', 'Calls per day', 'The last 7 days. Connected and not connected, with each day’s connect rate', '<div class="db-chart" id="dbCalls">' + callsChart(days) + '</div>', 'db-activity') +
    '<div class="db-pair">' +
      dbSec('out', 'Outcomes of connected calls', grp(connTotal) + ' connected calls this cycle', outcomeBars(C.outcomes, C.agreements, b)) +
      dbSec('recent', 'Recent calls', '', recent) +
    '</div>';
  v.innerHTML = body;
  dbWatchChart(days);
}
// Outcome of a call as a status mark (dot plus words), coloured by the shared outcome mapping.
function dbOutcome(o) {
  return OUTCOMES[o] ? outcomeMark(o) : '<span class="pill p-neutral">' + esc(o) + '</span>';
}
// Redraw the calls chart at its real width whenever its box changes size.
function dbWatchChart(days) {
  const box = $('#dbCalls'); if (!box) return;
  const draw = () => { const w = Math.round(box.clientWidth); if (w > 0 && w !== box._w) { box._w = w; box.innerHTML = callsChart(days, w); } };
  draw();
  if (dbResize) dbResize.disconnect();
  if (typeof ResizeObserver === 'function') { dbResize = new ResizeObserver(draw); dbResize.observe(box); }
}
function callsChart(days, width) {
  const W = Math.max(280, width || 720), H = 276;
  const wide = W >= 620;
  const pl = 30, pr = wide ? 118 : 4, pt = wide ? 26 : 44, pb = 46;
  const max = Math.max(10, ...days.map(d => d.calls)); const top = Math.ceil(max / 10) * 10;
  const iw = W - pl - pr, ih = H - pt - pb; const col = iw / days.length;
  const bw = Math.max(14, Math.min(34, col * 0.42));
  const y = v => pt + ih - v / top * ih;
  const ax = 'class="db-ax"';
  let g = '';
  for (let i = 0; i <= 4; i++) {
    const val = top / 4 * i; const yy = Math.round(y(val)) + 0.5;
    if (i > 0) g += '<line x1="' + pl + '" x2="' + (pl + iw) + '" y1="' + yy + '" y2="' + yy + '" class="db-grid"/>';
    g += '<text x="' + (pl - 8) + '" y="' + (yy + 4) + '" ' + ax + ' text-anchor="end">' + val + '</text>';
  }
  days.forEach((d, i) => {
    const today = i === days.length - 1;
    const cx = pl + col * (i + 0.5); const x = Math.round(cx - bw / 2);
    const yc = y(d.connected), yt = y(d.calls); const base = pt + ih;
    const hn = Math.max(0, yc - yt - 2);
    const pct = d.calls ? Math.round(d.connected / d.calls * 100) : 0;
    const tip = esc(fmtShort(d.date)) + ': ' + d.calls + ' calls, ' + d.connected + ' connected (' + pct + '%)';
    g += '<g data-tip="' + tip + '" class="db-day' + (today ? ' is-today' : '') + '"><rect x="' + (cx - col / 2) + '" y="' + pt + '" width="' + col + '" height="' + ih + '" fill="transparent"/>' +
      '<rect x="' + x + '" y="' + yc + '" width="' + bw + '" height="' + (base - yc) + '" class="db-conn"/>' +
      (hn > 0 ? '<rect x="' + x + '" y="' + yt + '" width="' + bw + '" height="' + hn + '" class="db-miss"/>' : '') +
      '<text x="' + cx + '" y="' + (yt - 7) + '" class="db-val" text-anchor="middle">' + d.calls + '</text>' +
      '<text x="' + cx + '" y="' + (H - 25) + '" class="db-ax' + (today ? ' db-today' : '') + '" text-anchor="middle">' + (today ? 'Today' : DOW[d.date.getDay()]) + '</text>' +
      '<text x="' + cx + '" y="' + (H - 6) + '" class="db-rate" text-anchor="middle">' + pct + '%</text></g>';
    if (today && wide) { // label the two series directly, beside the last bar
      const lx = x + bw + 10;
      const ym = hn > 0 ? yt + hn / 2 : yt; const yk = yc + (base - yc) / 2;
      const ly1 = Math.min(ym, yk - 18), ly2 = Math.max(yk, ly1 + 18);
      g += '<text x="' + lx + '" y="' + (ly1 + 4) + '" class="db-key">Not connected</text>' +
        '<text x="' + lx + '" y="' + (ly2 + 4) + '" class="db-key db-key-c">Connected</text>' +
        '<text x="' + lx + '" y="' + (H - 6) + '" class="db-key">connect rate</text>';
    }
  });
  if (!wide) {
    g += '<rect x="' + pl + '" y="8" width="10" height="10" class="db-conn"/><text x="' + (pl + 16) + '" y="17" class="db-key db-key-c">Connected</text>' +
      '<rect x="' + (pl + 100) + '" y="8" width="10" height="10" class="db-miss"/><text x="' + (pl + 116) + '" y="17" class="db-key">Not connected</text>';
  }
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="Calls per day for the last 7 days, connected and not connected">' + g +
    '<line x1="' + pl + '" x2="' + (pl + iw) + '" y1="' + (pt + ih + 0.5) + '" y2="' + (pt + ih + 0.5) + '" class="db-base"/></svg>';
}
// Whole-number percentages that always add up to 100 (largest remainder).
function dbPercents(counts) {
  const tot = counts.reduce((a, b) => a + b, 0); if (!tot) return counts.map(() => 0);
  const raw = counts.map(n => n / tot * 100), fl = raw.map(Math.floor); let left = 100 - fl.reduce((a, b) => a + b, 0);
  raw.map((r, i) => [r - fl[i], i]).sort((a, b) => b[0] - a[0]).slice(0, left).forEach(x => fl[x[1]]++);
  return fl;
}
function outcomeBars(o, agreeCalls, b) {
  const rows = BREAKDOWN.map(([k, lab], i) => ({ k, lab: k === 'other' ? 'Other' : lab, tip: k === 'other' ? 'Other: do not call, wrong number, dropped' : lab, n: o[k] || 0, i }));
  const agreedKey = { renewal_agreed: 1, alternative_quote_chosen: 1 };
  rows.forEach(r => { if (r.k === 'renewal_agreed') r.lab = 'Agreed at the renewal premium'; if (r.k === 'alternative_quote_chosen') r.lab = 'Agreed on another quote'; });
  rows.sort((a, c) => (agreedKey[c.k] || 0) - (agreedKey[a.k] || 0) || (a.k === 'other') - (c.k === 'other') || c.n - a.n || a.i - c.i);
  const pc = dbPercents(rows.map(r => r.n)); const total = rows.reduce((s, r) => s + r.n, 0); const max = Math.max(...rows.map(r => r.n), 1);
  /* agreements on calls against policies agreed: the difference is the links replaced or withdrawn since */
  const kept = 0, diff = b ? agreeCalls - b.agreed.n : 0;
  const why = !b || !diff ? '' : '<div class="db-sub db-sub2"><span>' + esc(grp(b.agreed.n) + ' policies agreed now: ' + [b.replaced ? dbPl(b.replaced, 'link', 'links') + ' replaced by a later agreement' : '', b.withdrawn ? dbPl(b.withdrawn, 'link', 'links') + ' withdrawn' : '', kept ? dbPl(kept, 'agreement', 'agreements') + ' on a policy already paid' : ''].filter(Boolean).join(', ')) + '</span></div>';
  return '<div class="db-bars">' + rows.map((r, i) => '<div class="hbar db-bar" data-tip="' + esc(r.tip) + ': ' + r.n + ' of ' + total + ' connected calls"><span class="db-lab">' + esc(r.lab) + '</span><span class="track"><span class="fill" style="width:' + (r.n / max * 100).toFixed(1) + '%"></span></span><span class="val"><b>' + r.n + '</b><span>' + pc[i] + '%</span></span></div>' +
    (i === 1 && agreedKey[r.k] ? '<div class="db-sub' + (why ? ' db-sub1' : '') + '"><span>Agreements on these calls</span><b>' + agreeCalls + '</b></div>' + why : '')).join('') + '</div>';
}
// The funnel, by policy, as the server counted it: each stage drawn against the first, with the drop from the stage above.
function funnelBars(b) {
  const due = b.due || 0, pc = n => due ? n / due * 100 : 0;
  return '<div class="db-funnel">' + (b.funnel || []).map(f => '<div class="hbar db-stage" data-tip="' + esc(f.label) + ': ' + f.n + ' (' + Math.round(pc(f.n)) + '% of due)"><span class="db-lab">' + esc(f.label) + '</span><span class="track"><span class="fill" style="width:' + pc(f.n).toFixed(1) + '%"></span></span><span class="val"><b>' + grp(f.n) + '</b><span class="db-dropv">' + (f.drop > 0 ? '−' + grp(f.drop) : '') + '</span></span></div>').join('') + '</div>';
}

/* The empty "What it is worth" panel leads straight to the three figures on the Rules screen. */
document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('[data-dbfigs]'); if (!t || !S) return;
  showTab('rules');
  const sec = document.getElementById('ruMoney'), first = document.getElementById('ruMoneyBrok');
  if (sec) sec.scrollIntoView({ block: 'start' });
  if (first) first.focus({ preventScroll: true });
});
