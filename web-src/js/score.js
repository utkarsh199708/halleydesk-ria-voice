/* =====================================================================
   Renewal likelihood. Local helpers carry the sc- prefix. The estimate of every
   customer is worked out by the server (src/core/scoring) and arrives with the
   policy (p.score); this file only draws it. SCORE_MODEL (score-model.js) holds
   the labels, groups and bands of the same model for the descriptions.
   Until a model trained on the broker's own renewals is installed (tools/ml,
   docs/MODEL.md), the starter model learned from made-up history, and the
   screen says so in one plain sentence.
   ===================================================================== */
/* true once the installed model was trained on the broker's own renewals (tools/ml/install_model.py) */
function scOwnModel() { return !!(SCORE_MODEL && SCORE_MODEL.synthetic === false); }
/* RR-221: the new-lead bonus is a rule added after the model, so the model does not name it */
const SC_NEW_LEAD = { key: 'speed_to_lead', label: 'New lead, rung within minutes', group: 'timing' };
function scFactor(key) { return SCORE_MODEL.factors.find(f => f.key === key) || (key === SC_NEW_LEAD.key ? SC_NEW_LEAD : { key, label: key, group: '' }); }
function scSigmoid(z) { return 1 / (1 + Math.exp(-z)); }
const SC_SAMPLE_NOTE = 'Sample value';
function scImported() { return true; }

/* ---------- the score for one policy, as the server worked it out ---------- */
function renewalScore(p) {
  const s = p && p.score;
  if (!s) return { prob: null, band: null, factors: [], missing: [], scored: false, reason: 'Not scored' };
  if (!s.scored) return { prob: null, band: null, factors: [], missing: [], scored: false, reason: s.reason, handling: s.handling };
  const f = s.factors.map(x => { const m = scFactor(x[0]); return { key: x[0], label: m.label, group: m.group, value: x[1], pp: x[2], direction: x[3], source: x[4] }; });
  const ms = s.missing.map(x => { const m = scFactor(x[0]); return { key: x[0], label: m.label, group: m.group, why: x[1], pp: x[2], direction: x[3] }; });
  return { prob: s.prob, band: s.band, factors: f, missing: ms, scored: true, handling: s.handling, callHelp: s.callHelp, calls: s.calls };
}
/* The two or three supplied factors that move this customer's estimate most. */
function scTop(sc, n) { return sc.factors.filter(f => f.direction !== 'none').sort((a, b) => Math.abs(b.pp) - Math.abs(a.pp)).slice(0, n || 3); }
function scCallHelp(p, sc) { sc = sc || renewalScore(p); return sc.scored ? sc.callHelp || null : null; }
/* The call-queue order the server uses: where an answered call helps most first. */
function scoreOrder(policies) { const order = (S.score && S.score.order) || []; const at = no => { const i = order.indexOf(no); return i < 0 ? 1e9 : i; }; return (policies || []).slice().sort((a, b) => at(a.no) - at(b.no)); }
function scoreSummary(policies) {
  const out = { scored: 0, notScored: 0, expected: 0, premium: 0, expectedPremium: 0, bands: {} };
  SCORE_MODEL.bands.forEach(b => { out.bands[b.key] = { label: b.label, n: 0, premium: 0, expectedPremium: 0 }; });
  (policies || []).forEach(p => {
    const sc = renewalScore(p); if (!sc.scored) { out.notScored++; return; }
    const prem = payable(p), b = out.bands[sc.band.key];
    out.scored++; out.expected += sc.prob; out.premium += prem; out.expectedPremium += sc.prob * prem;
    if (b) { b.n++; b.premium += prem; b.expectedPremium += sc.prob * prem; }
  });
  return out;
}
/* ---------- suggested handling: one fixed rule, applied by the server ---------- */
function scHandling(p, sc) { sc = sc || renewalScore(p); return sc.handling || { key: 'none', text: sc.reason || '', sub: '' }; }

/* ---------- plain words for each input ---------- */
/* ---------- the screen ---------- */
const SC_TONE = { very: 'p-hot', likely: 'p-hot sc-open-dot', uncertain: 'p-warm', unlikely: 'p-cold' };
function scBandMark(b) { return '<span class="pill sc-band ' + (SC_TONE[b.key] || 'p-neutral') + '">' + esc(b.label) + '</span>'; }
function scPctFig(prob, cls) { return '<span class="fig ' + (cls || 'sc-pct') + '">' + Math.round(prob * 100) + '<span class="sc-pc">%</span></span>'; }
function scDirWords(f) { return f.direction === 'up' ? 'more likely' : f.direction === 'down' ? 'less likely' : 'little effect'; }
function scPts(pp) { const r = Math.round(Math.abs(pp)); return (r < 1 ? 'under 1' : r) + (r === 1 ? ' point' : ' points'); }
function scMoney(n) { return '<span class="sc-cur">₹</span>' + grp(n); }
function scRows() {
  const list = (S.policies || []).filter(p => seesPolicy(p));
  const rows = list.map(p => { const sc = renewalScore(p); return { p, sc, help: scCallHelp(p, sc), h: scHandling(p, sc) }; });
  const by = S.ui.scSort || 'estimate';
  const scored = rows.filter(r => r.sc.scored), closed = rows.filter(r => !r.sc.scored);
  if (by === 'days') scored.sort((a, b) => (daysLeft(a.p) - daysLeft(b.p)) || (b.sc.prob - a.sc.prob));
  else if (by === 'help') scored.sort((a, b) => ((b.help ? b.help.premium : -1) - (a.help ? a.help.premium : -1)) || (daysLeft(a.p) - daysLeft(b.p)));
  else scored.sort((a, b) => (b.sc.prob - a.sc.prob) || (daysLeft(a.p) - daysLeft(b.p)));
  return scored.concat(closed);
}
function scFigure(value, label, note, cls) {
  return '<div class="sc-fig' + (cls ? ' ' + cls : '') + '"><div class="fig sc-fig-v">' + value + '</div><div class="sc-fig-k">' + label + '</div><div class="sc-fig-d">' + (note || '') + '</div></div>';
}
function scSourceTag(s) { return s === 'sample' ? '<span class="sc-tag" title="' + esc(SC_SAMPLE_NOTE) + '">Sample value</span>' : s === 'list' ? '<span class="sc-tag sc-tag-list">From your list</span>' : ''; }
function scDetail(r) {
  const { p, sc, help } = r;
  const typical = scSigmoid(SCORE_MODEL.base);
  const lines = SCORE_MODEL.groups.map(g => {
    const fs = sc.factors.filter(f => f.group === g.key), ms = sc.missing.filter(f => f.group === g.key);
    if (!fs.length && !ms.length) return '';
    const fl = fs.map(f => '<li><span class="sc-dl">' + esc(f.label) + '</span><span class="sc-dv">' + esc(f.value) + scSourceTag(f.source) + '</span>' +
      '<span class="sc-de sc-' + f.direction + '">' + (f.direction === 'none' ? 'Little effect' : esc(scDirWords(f).replace(/^./, c => c.toUpperCase())) + ', ' + scPts(f.pp)) + '</span></li>').join('');
    const ml = ms.map(f => '<li class="sc-miss"><span class="sc-dl">' + esc(f.label) + '</span><span class="sc-dv"><b>Not supplied</b><span class="sc-why">' + esc(f.why) + '</span></span>' +
      '<span class="sc-de sc-' + f.direction + '">' + (f.direction === 'none' ? 'Little effect' : 'Not supplied: ' + scDirWords(f) + ', ' + scPts(f.pp)) + '</span></li>').join('');
    return '<section class="sc-grp"><h4>' + esc(g.label) + '</h4><ul>' + fl + ml + '</ul></section>';
  }).join('');
  const nSample = sc.factors.filter(f => f.source === 'sample').length;
  const what = help && !help.reached && help.pp >= 0.5
    ? 'If Ria reaches ' + esc(p.first || p.name) + ', the estimate for customers like this is about ' + Math.round(help.prob * 100) + '%, up ' + scPts(help.pp) + '.'
    : help && help.reached ? esc(p.first || p.name) + ' has already answered a call this cycle.' : '';
  return '<div class="sc-break" id="sc-break-' + esc(p.idx) + '">' +
    '<div class="sc-bhead"><p>Estimate ' + Math.round(sc.prob * 100) + '%, ' + esc(sc.band.label.toLowerCase()) + '. A typical customer in the sample history, before any contact this cycle, scores ' + Math.round(typical * 100) + '%. Each input below moves ' + esc(p.first || 'this customer') + ' up or down from there.' +
      (what ? ' ' + what : '') + '</p>' +
      '<p class="sc-bnote">' + sc.factors.filter(f => f.key !== SC_NEW_LEAD.key).length + ' of ' + SCORE_MODEL.factors.length + ' inputs supplied' + (nSample ? ', ' + nSample + ' of them sample values' : '') + '. ' +
      (sc.missing.length > SCORE_MODEL.factors.length / 3 ? 'With this many inputs missing, treat the estimate as rough.' : 'An input that is not supplied is scored as not supplied, never guessed.') + '</p></div>' +
    '<div class="sc-grps">' + lines + '</div></div>';
}
function renderScore() {
  const v = $('#view-score'); if (!v || !S) return;
  if (typeof SCORE_MODEL === 'undefined' || !SCORE_MODEL) { v.innerHTML = '<div class="view-head"><div><h1>Renewal likelihood</h1></div></div><p class="empty-note"><b>The model is not loaded.</b> Run tools/ml/train.py and build again.</p>'; return; }
  const M = SCORE_MODEL;
  const rows = scRows(); const scoredRows = rows.filter(r => r.sc.scored);
  const sum = scoreSummary(rows.map(r => r.p));
  const by = S.ui.scSort || 'estimate'; const open = S.ui.scOpen || null;
  const imp = scImported();
  const ae = document.activeElement; const keepSort = !!(ae && ae.dataset && ae.dataset.scsort && v.contains(ae));
  const keepOpen = !!(ae && ae.dataset && ae.dataset.scopen && v.contains(ae)) ? ae.dataset.scopen : null;
  const head = '<div class="view-head sc-head"><div><h1>Renewal likelihood</h1>' +
    '<p class="sc-lede">How likely each customer is to renew with you this cycle, so your team knows whom to reach first, what moves each customer, and how to handle them. ' +
    (scOwnModel()
      ? 'The estimate is trained on your own past renewals (' + grp(M.rows) + ' of them) and tested against what happened.'
      : 'It starts from a starter model; trained on your own past renewals, your history replaces it and the estimate becomes yours. ' +
        '<span class="sc-honest">The starter model learned from ' + grp(M.rows) + ' made-up renewals, not from your customers, so its percentages are not forecasts yet.</span>') +
    (can('seeAll') ? '' : ' You see your own customers only.') + '</p></div></div>';
  const bandFig = b => { const x = sum.bands[b.key]; return scFigure(String(x.n), scBandMark(b), x.n ? scMoney(Math.round(x.premium)) + ' to collect' : 'None', 'sc-fig-band'); };
  const figs = '<section class="sc-figs" aria-label="Estimates for the customers listed">' +
    scFigure(scMoney(Math.round(sum.expectedPremium)), 'Expected premium, an estimate',
      sum.scored ? 'About ' + (Math.round(sum.expected * 10) / 10) + ' of ' + sum.scored + ' customers renewing, out of ' + inr(Math.round(sum.premium)) + ' to collect' : 'No customer to estimate', 'sc-fig-main') +
    M.bands.map(bandFig).join('') + '</section>';
  const tools = '<div class="sc-tools"><div class="sc-sort"><span class="sc-sort-k" id="sc-sort-k">Sort by</span><div class="seg" role="group" aria-labelledby="sc-sort-k">' +
    [['estimate', 'Estimate'], ['days', 'Days left'], ['help', 'Where a call helps most']].map(s => '<button type="button" data-scsort="' + s[0] + '" aria-pressed="' + (by === s[0]) + '">' + s[1] + '</button>').join('') + '</div></div>' +
    '<button type="button" class="btn" id="scExport"' + (rows.length && can('export') ? '' : ' disabled') + (can('export') ? '' : ' title="Your role cannot export"') + '>Export as CSV</button></div>';
  const rule = '<dl class="sc-rule" aria-label="How the handling is suggested">' +
    '<div><dt>' + scBandMark(M.bands[0]) + '<span class="sc-rule-n">' + Math.round(M.bands[0].min * 100) + '% or more</span></dt><dd>Payment link and one reminder. A call adds little.</dd></div>' +
    '<div><dt>' + scBandMark(M.bands[1]) + scBandMark(M.bands[2]) + '<span class="sc-rule-n">' + Math.round(M.bands[2].min * 100) + ' to ' + (Math.round(M.bands[0].min * 100) - 1) + '%</span></dt><dd>Ria calls first. A call changes the outcome most here.</dd></div>' +
    '<div><dt>' + scBandMark(M.bands[3]) + '<span class="sc-rule-n">Under ' + Math.round(M.bands[2].min * 100) + '%</span></dt><dd>The owning advisor calls personally.</dd></div>' +
    '<div><dt class="sc-rule-stop">Never a call</dt><dd>When Ria may not call: do not call, a payment link already out, with your team, or paused.</dd></div></dl>';
  /* a long list draws in pages; the figures above count every customer */
  const shownN = Math.max(100, S.ui.scShow || 100), pageRows = rows.slice(0, shownN);
  const body = rows.length ? pageRows.map((r, i) => {
    const { p, sc, help, h } = r; const L = daysLeft(p); const isOpen = open === p.no;
    const top = sc.scored ? scTop(sc, 3) : [];
    const helpLine = h.key === 'ria' && help && !help.reached && help.pp >= 0.5 ? 'A call could add about ' + scPts(help.pp) + (help.premium >= 1 ? ', ' + inr(Math.round(help.premium / 10) * 10) : '') : h.sub;
    return '<tr class="sc-row' + (isOpen ? ' sc-on' : '') + (sc.scored ? '' : ' sc-closed') + '" data-scrow="' + esc(p.no) + '">' +
      '<td class="sc-c-rank num">' + (sc.scored ? (i + 1) : '') + '</td>' +
      '<td class="sc-c-cust"><button type="button" class="sc-name" data-scopen="' + esc(p.no) + '" aria-expanded="' + isOpen + '" aria-controls="sc-break-' + esc(p.idx) + '">' + esc(p.name) + '</button>' +
        '<div class="sc-sub">' + esc(p.agent) + '</div></td>' +
      '<td class="sc-c-days num"><span class="sc-lbl">Days left </span><span class="' + (L <= 7 ? 'sc-soon' : '') + '">' + (L <= 0 ? 'Today' : L) + '</span></td>' +
      '<td class="sc-c-prem num"><span class="sc-lbl">To collect </span>' + inr(payable(p)) + '</td>' +
      '<td class="sc-c-est">' + (sc.scored ? '<div class="sc-est">' + scPctFig(sc.prob) + scBandMark(sc.band) + '</div>' : '<span class="sc-ns">Not scored</span>') + '</td>' +
      '<td class="sc-c-why">' + (sc.scored ? '<ul class="sc-top">' + top.map(f => '<li class="sc-' + f.direction + '">' + esc(f.value) + ': <b>' + scDirWords(f) + '</b></li>').join('') + '</ul>' : '<span class="sc-sub">' + esc(sc.reason) + '</span>') + '</td>' +
      '<td class="sc-c-act"><div class="sc-act sc-act-' + h.key + '">' + esc(h.text) + '</div>' + (helpLine ? '<div class="sc-sub">' + esc(helpLine) + '</div>' : '') + '</td></tr>' +
      (isOpen && sc.scored ? '<tr class="sc-detail"><td colspan="7">' + scDetail(r) + '</td></tr>' : '');
  }).join('') : '<tr><td colspan="7"><p class="empty-note"><b>No customers to show.</b> ' + (S.policies.length ? 'None of the customers on the list are yours to see.' : 'Load a renewal list in Rules.') + '</p></td></tr>';
  const table = '<div class="table-wrap sc-wrap"><table class="sc-table"><caption class="sr-only">Customers ranked by the renewal estimate. Select a name to see every input.</caption>' +
    '<thead><tr><th class="sc-c-rank num"><span class="sr-only">Rank</span></th><th class="sc-c-cust">Customer and owner</th><th class="sc-c-days num">Days left</th><th class="sc-c-prem num">Premium to collect</th><th class="sc-c-est">Estimate</th><th class="sc-c-why">What moves it most</th><th class="sc-c-act">Suggested handling</th></tr></thead>' +
    '<tbody>' + body + '</tbody></table></div>' +
    (rows.length > pageRows.length ? '<div class="rn-more"><p class="sub2">Showing ' + grp(pageRows.length) + ' of ' + grp(rows.length) + ' customers, in this order.</p><button type="button" class="btn btn-sm" data-scmore="' + (shownN + 100) + '">Show ' + grp(Math.min(100, rows.length - pageRows.length)) + ' more</button>' +
      (rows.length - pageRows.length > 100 ? '<button type="button" class="ld-link" data-scmore="' + rows.length + '">Show all ' + grp(rows.length) + '</button>' : '') + '</div>' : '');
  v.innerHTML = head + figs + tools + rule + table + scHowSection(imp);
  if (keepSort) { const b = v.querySelector('[data-scsort="' + by + '"]'); if (b) b.focus(); }
  if (keepOpen) { const b = v.querySelector('[data-scopen="' + keepOpen + '"]'); if (b) b.focus({ preventScroll: true }); }
}
function scHowSection(imp) {
  const M = SCORE_MODEL; const ch = M.comparison.find(c => c.key === M.model) || {};
  const made = (() => { const d = new Date(M.trainedAt + 'T00:00:00'); return isNaN(d) ? M.trainedAt : fmtDate(d); })();
  const groups = M.groups.map(g => '<section class="sc-hg"><h3>' + esc(g.label) + '</h3><ul>' +
    M.factors.filter(f => f.group === g.key).map(f => '<li><span>' + esc(f.label) + '</span><span class="sc-src">' + esc(f.source) + '</span></li>').join('') + '</ul></section>').join('');
  const cmp = M.comparison.slice().sort((a, b) => b.rocAuc - a.rocAuc);
  const gap = M.choice.gap;
  const fx = (x, d) => x.toFixed(d);
  return '<section class="sc-how" aria-labelledby="sc-how-h"><h2 id="sc-how-h">How the estimate is made</h2>' +
    '<div class="sc-how-top"><div class="sc-how-txt">' +
      '<p>For each customer the model takes up to ' + M.factors.length + ' inputs from six groups, gives each a weight learned from past renewals, and adds them up into an estimate between 0 and 100%. ' +
      'Because it is a sum, every estimate can be taken apart input by input: select a customer\'s name above.</p>' +
      '<p>An input that is not supplied is scored as "not supplied", with its own weight learned from past renewals where that detail was missing. It is never guessed. ' +
      (imp ? 'Your list carries some of the inputs; the rest show as not supplied. A list can add columns with the names in the factor list of the training guide.' : 'For the sample list, history the page does not hold (years with you, last year\'s payment, claims, loan, advisor\'s renewal rate) is made up from the policy number and marked "Sample value".') + '</p>' +
      (scOwnModel()
        ? '<p class="sc-made">Model made on ' + esc(made) + ' from ' + grp(M.rows) + ' of your past renewals.</p></div>'
        : '<p class="sc-live"><b>Replacing the starter model with your history.</b> Give your technical team a file of your past renewals: one row each, with what was known in the month before expiry and whether it renewed with you; a year of a mid-sized book (2,000 renewals or more) is enough. ' +
          'The same algorithms are compared on it and chosen by the same rule, and the result replaces the starter model. Check it on the next month\'s renewals before anyone relies on it.</p>' +
          '<p class="sc-made">Starter model made on ' + esc(made) + ' from ' + grp(M.rows) + ' made-up renewals.</p></div>') +
      '<div class="sc-not"><h3>Not used</h3><p>' + esc(M.notUsed.map((x, i) => i ? x.toLowerCase().replace(/^age of the customer$/, 'the customer\'s age') : x).join(', ').replace(/, ([^,]*)$/, ' and $1')) + ' are not inputs. They are not in the data the model learns from.</p>' +
        '<p class="sc-sub">Other inputs can still stand in for them, so in live use the estimates are checked by language and area before anyone relies on them.</p></div></div>' +
    '<div class="sc-hgs">' + groups + '</div>' +
    '<h3 class="sc-cmp-h">Algorithms compared</h3>' +
    '<p class="sc-cmp-n">Measured on ' + (scOwnModel() ? 'your history' : 'the made-up history') + ': ' + grp(M.testRows) + ' past renewals held out from training, plus ' + M.folds + '-fold cross-validation on the other ' + grp(M.trainRows) + '.</p>' +
    '<div class="table-wrap"><table class="sc-cmp"><thead><tr><th>Algorithm</th><th class="num">Ranking<span class="sc-th2">ROC AUC</span></th><th class="num">Ranking, cross-validated</th><th class="num">Error of the percentage<span class="sc-th2">Brier, lower is better</span></th><th class="num">Worst tenth off by</th><th>Explains each customer</th></tr></thead><tbody>' +
      cmp.map(c => '<tr class="' + (c.key === M.model ? 'sc-used' : '') + '"><td>' + esc(c.label) + (c.key === M.model ? '<span class="sc-usedw">Used</span>' : '') + '</td><td class="num">' + fx(c.rocAuc, 3) + '</td><td class="num">' + fx(c.cvAuc, 3) + '</td><td class="num">' + fx(c.brier, 3) + '</td><td class="num">' + Math.round(c.calGap * 1000) / 10 + ' points</td><td>' + (c.explainable ? 'Yes' : 'No') + '</td></tr>').join('') +
    '</tbody></table></div>' +
    '<div class="sc-why2"><p><b>Why ' + esc(ch.label ? ch.label.toLowerCase() : M.model) + '.</b> The rule was set before training: use the model that explains each customer\'s estimate input by input and runs in this page, and among those the one whose percentages are closest to what happened (lowest Brier score), as long as no tenth of customers is off by more than 5 points. ' +
      'Among those models, ' + esc(ch.label ? ch.label.toLowerCase() : M.model) + ' has the lowest Brier score: ' + fx(ch.brier, 3) + ', with no tenth off by more than ' + (Math.round(ch.calGap * 1000) / 10) + ' points.</p>' +
      (gap ? '<p>' + (gap.clear ? 'A model that cannot explain its estimates ranks customers better by a clear margin: ' : 'The best ranking overall is ') + esc(gap.label.toLowerCase()) + ', ahead by ' + fx(gap.aucTest, 3) + ' on the test set and ' + fx(gap.aucCv, 3) + ' cross-validated' + (gap.clear ? '. The explainable model is still used, so every estimate can be checked.' : ', under the 0.01 margin set in advance.') + '</p>'
        : '<p>No algorithm that cannot explain its estimates ranks customers better than the one used.</p>') +
      '<p class="sc-sub">Ranking is the chance that a customer who renewed got a higher estimate than one who did not: 0.5 is a coin toss, 1.0 is perfect. Suggested handling uses fixed bands: very likely 80% or more, likely 60 to 79%, uncertain 40 to 59%, unlikely under 40%. "Where a call helps most" compares the estimate with and without an answered call, times the premium; it is a guide from ' + (scOwnModel() ? 'your history' : 'the made-up history') + ', not a measured effect of calling.</p></div>' +
    '</section>';
}

/* ---------- export: the server makes the file, for the customers this person may see ---------- */
function exportScore(btn) { if (!can('export')) return; liveDownload('/api/export/estimates', btn, 'renewal-likelihood.csv'); }

/* ---------- events ---------- */
document.addEventListener('click', e => {
  const m = e.target.closest && e.target.closest('#view-score [data-scmore]');
  if (m && S) { const from = Math.max(100, S.ui.scShow || 100); S.ui.scShow = Number(m.dataset.scmore); renderScore(); const r = $$('#view-score tr.sc-row')[from]; const b = r && r.querySelector('button'); if (b) b.focus(); return; }
  const row = e.target.closest && e.target.closest('tr[data-scrow]');
  if (row && !e.target.closest('button, a')) { const b = row.querySelector('[data-scopen]'); if (b) b.click(); return; }
  const t = e.target.closest && e.target.closest('button'); if (!t || t.disabled) return;
  if (t.dataset.scsort) { S.ui.scSort = t.dataset.scsort; renderScore(); return; }
  if (t.dataset.scopen) { S.ui.scOpen = S.ui.scOpen === t.dataset.scopen ? null : t.dataset.scopen; renderScore(); const b = $('#view-score [data-scopen="' + t.dataset.scopen + '"]'); if (b) b.focus({ preventScroll: true }); return; }
  if (t.id === 'scExport') exportScore(t);
});
