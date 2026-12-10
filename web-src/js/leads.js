const LD_LANES = [
  ['hot', 'Hot', 'Agreed to renew on the call. Payment link sent.', 'Leads land here when a customer agrees to renew on a call. Start one from Renewals due.'],
  ['warm', 'Warm', 'Callback, retry or an advisor to follow up.', 'No callbacks or follow-ups are waiting. Customers who ask for a callback, or miss a call, appear here.'],
  ['cold', 'Cold', 'Declined to renew this cycle.', 'Nobody has declined this cycle. Customers who say no appear here.'],
  ['closed', 'Closed', 'Renewed, lost or asked us to stop.', 'Nothing is closed yet. Paid, lost and do-not-call leads collect here.']
];
const LD_LOST_REASONS = ['Renewed with another broker or insurer', 'Price too high', 'Vehicle sold', 'Could not reach the customer', 'Customer declined', 'Other'];
const LD_PAY_METHODS = ['Payment link', 'UPI', 'Net banking', 'Card at the branch', 'Cheque', 'Cash at the branch'];
function ldVisible() {
  const who = can('seeAll') ? (S.ui.ldOwner || 'all') : 'all';
  return S.leads.filter(l => who === 'all' || l.agent === who);
}
function renderLeads() {
  const v = $('#view-leads');
  const laneTone = { hot: 'hot', warm: 'warm', cold: 'cold', closed: 'none' };
  const flash = S.ui.flashLead; S.ui.flashLead = null;
  const leads = ldVisible();
  /* On the phone one lane shows at a time: open on the lane of a lead that was just added or changed. */
  const fl = flash && leads.find(l => l.id === flash);
  if (fl && LD_LANES.some(x => x[0] === fl.temp)) S.ui.lane = fl.temp;
  if (!S.ui.lane) { const first = LD_LANES.find(x => leads.some(l => l.temp === x[0])); S.ui.lane = first ? first[0] : 'hot'; }
  const lane = S.ui.lane;
  const total = leads.length;
  const inPlay = leads.filter(l => l.temp === 'hot' || l.temp === 'warm').reduce((s, l) => s + (l.premium || 0), 0);
  const data = LD_LANES.map(([k, name, desc, none]) => {
    const ls = ldByScore(leads.filter(l => l.temp === k));
    return { k, name, desc, none, ls, sum: ls.reduce((s, l) => s + (l.premium || 0), 0) };
  });
  const who = S.ui.ldOwner || 'all';
  const ownerSel = can('seeAll')
    ? '<div class="ld-tools"><label class="ld-tool-k" for="ldOwner">Owner</label><select id="ldOwner"><option value="all"' + (who === 'all' ? ' selected' : '') + '>Everyone</option>' +
      Object.keys(CONFIG.team).map(n => '<option value="' + esc(n) + '"' + (who === n ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select></div>'
    : '';
  const mine = !can('seeAll');
  const focusId = document.activeElement && document.activeElement.id;
  v.innerHTML = '<div class="view-head"><div><h1>Leads</h1><div class="muted">' + (mine ? 'Your customers: ' : '') + total + (total === 1 ? ' lead' : ' leads') + ' this cycle, ' + inr(inPlay) + ' in play. Every call ends here with its outcome, the next step and who owns it. ' + (can('reassign') ? 'Open a card to add a note, change the owner or record a payment.' : 'Open a card to add a note, pause ' + esc(CONFIG.agentVoiceName) + ' or record a complaint.') + '</div>' + ldReviewLine(leads) + '</div>' + ownerSel + '</div>' +
    '<div class="ld-seg" role="group" aria-label="Choose a lane">' + data.map(d =>
      '<button type="button" class="ld-segb ' + toneClass(laneTone[d.k]) + '" data-lane="' + d.k + '" aria-pressed="' + (d.k === lane) + '" aria-controls="ld-lane-' + d.k + '">' +
      '<span class="ld-segn"><span class="ld-dot" aria-hidden="true"></span>' + d.name + '</span><span class="ld-segc">' + d.ls.length + ', ' + inr(d.sum) + '</span></button>').join('') + '</div>' +
    '<div class="ld-board" data-lane-on="' + lane + '">' + data.map(d =>
      '<section class="col ld-lane ' + toneClass(laneTone[d.k]) + '" id="ld-lane-' + d.k + '" data-lane-key="' + d.k + '" aria-label="' + d.name + ' leads">' +
        '<header class="ld-lh"><div class="ld-lh1"><h2 class="ld-lname"><span class="ld-dot" aria-hidden="true"></span>' + d.name + '</h2><span class="fig ld-sum">' + inr(d.sum) + '</span></div>' +
        '<p class="ld-desc"><span class="ld-count">' + d.ls.length + (d.ls.length === 1 ? ' lead' : ' leads') + '.</span> ' + d.desc + '</p></header>' +
        (d.ls.length ? d.ls.map(l => leadCard(l, l.id === flash)).join('') : '<div class="empty-note"><b>Nothing here yet.</b> ' + (who !== 'all' ? 'No lead owned by ' + esc(who) + ' is in this lane.' : d.none) + '</div>') +
      '</section>').join('') + '</div>';
  if (focusId === 'ldOwner') { const s = $('#ldOwner'); if (s) s.focus(); }
}
/* ---------- Qualification (RR-294 to RR-305): score, outcome, slots with evidence, review, brief, offer, follow-up ---------- */
function ldScoreOf(l) { const q = l.qualification; return q && q.score ? q.score.score : -1; }
/* highest lead score first; equal scores keep the newest-first order */
function ldByScore(ls) { return ls.map((l, i) => ({ l, i })).sort((a, b) => (ldScoreOf(b.l) - ldScoreOf(a.l)) || (a.i - b.i)).map(x => x.l); }
const LD_SCORE_TONE = { Hot: 'hot', Warm: 'warm', Cold: 'cold' };
const LD_QOUT_TONE = { QUALIFIED_ADVISOR: 'hot', QUALIFIED_CALLBACK: 'hot', QUALIFIED_LINK_SENT: 'hot', CALLBACK_REQUESTED: 'warm', NOT_QUALIFIED: 'cold', NOT_INTERESTED: 'lost' };
function ldQualChips(l) {
  const q = l.qualification; if (!q || !q.score) return '';
  const o = q.outcome || {};
  return '<p class="ld-qchips"><span class="pill ld-score ' + toneClass(LD_SCORE_TONE[q.score.label] || 'none') + '" title="Lead score out of 100">Score ' + q.score.score + ', ' + esc(q.score.label) + '</span>' +
    (o.label ? '<span class="pill ' + toneClass(LD_QOUT_TONE[o.code] || 'none') + '">' + esc(o.label) + '</span>' : '') +
    (o.reasonLabel ? '<span class="pill p-neutral ld-reason">' + esc(o.reasonLabel) + '</span>' : '') +
    (l.review && l.review.waiting ? '<span class="pill p-warm">To review</span>' : '') + '</p>';
}
function ldPct(c) { return Math.round((Number(c) || 0) * 100) + '%'; }
function ldSlotValue(v) { return v === true ? 'Yes' : v === false ? 'No' : typeof v === 'number' ? inr(v) : String(v); }
function ldQualSection(l) {
  const q = l.qualification; if (!q) return '';
  const id = esc(l.id);
  const slots = (l.brief && l.brief.slots) || [];
  const rows = slots.map(s => {
    const v = q.slots[s.key];
    const ev = v && v.evidence && v.evidence.quote ? '<span class="ld-ev">“' + esc(v.evidence.quote) + '”' + (v.evidence.turn ? ' <span class="mono">' + esc(v.evidence.turn) + '</span>' : '') + '</span>' : '';
    return '<tr><th scope="row">' + esc(s.label) + '</th><td>' + (v ? esc(ldSlotValue(v.value)) : '<span class="ld-unknown">Unknown</span>') + '</td>' +
      '<td class="fig">' + (v ? ldPct(v.confidence) + (v.low ? ' <span class="pill p-warm">Low</span>' : '') : '') + '</td><td>' + ev + '</td></tr>';
  }).join('');
  const reasons = (q.score.reasons || []).map(r => '<li><span class="fig">+' + r.points + '</span> ' + esc(r.text) + '</li>').join('') +
    (q.score.notInterested ? '<li>Said no to the renewal: held at ' + q.score.score + '</li>' : '') + (q.score.capped ? '<li>Capped at 100</li>' : '');
  const dis = (q.disagreements || []).map(d => '<li>' + esc(d.key.replace(/_/g, ' ')) + ': call ' + esc(ldSlotValue(d.live)) + ', post-call check ' + esc(ldSlotValue(d.post)) + ' (kept ' + (d.taken === 'post' ? 'the check' : 'the call') + ')</li>').join('');
  const parts = [];
  parts.push('<h3 class="ld-h">Qualification</h3>' +
    '<p class="sub2">' + esc((q.evaluation.reasons || []).join(' ')) + (q.timeToQualifySec != null ? ' Qualified ' + q.timeToQualifySec + ' s into the call.' : '') + '</p>' +
    '<table class="ld-slots"><thead><tr><th scope="col">Answer</th><th scope="col">Value</th><th scope="col">Sure</th><th scope="col">Said</th></tr></thead><tbody>' + rows + '</tbody></table>' +
    (reasons ? '<ul class="ld-reasons" aria-label="Why the score">' + reasons + '</ul>' : ''));
  if (q.reextract) parts.push('<p class="sub2">Post-call check: ' + esc(q.reextract.note) + '</p>');
  if (dis) parts.push('<ul class="ld-dis" aria-label="Disagreements">' + dis + '</ul>');
  if (q.review) parts.push('<p class="ld-reviewed">Reviewed by ' + esc(q.review.by) + ' ' + esc(tmWhenLower(q.review.at)) + ': ' + (q.review.decision === 'qualified' ? 'qualified' : 'not qualified') + (q.review.note ? '. ' + esc(q.review.note) : '') + '</p>');
  else if (l.review && l.review.waiting) parts.push('<div class="ld-review" data-errhost><p class="sub2">' + esc(l.review.why.join('. ')) + '.</p>' +
    (can('reassign') ? '<button type="button" class="btn btn-sm" data-ldreview="' + id + '" data-decision="qualified">Qualified</button><button type="button" class="btn btn-sm" data-ldreview="' + id + '" data-decision="not_qualified">Not qualified</button>' : '<p class="sub2 ld-quiet">The renewal desk reviews it.</p>') + '</div>');
  const o = l.offer;
  if (o && o.action === 'offer_advisor') parts.push('<div class="ld-offer" data-errhost><p class="sub2">Offer ' + esc(o.advisor) + ' as the advisor. Simulated: no phone is dialled.</p>' +
    '<button type="button" class="btn btn-sm" data-ldoffer="' + id + '" data-accept="1">Customer said yes</button><button type="button" class="btn btn-sm" data-ldoffer="' + id + '" data-accept="0">Customer said no</button></div>');
  else if (o && o.action === 'offer_callback') parts.push('<p class="sub2">Offer a callback ' + esc(String(o.slot.en).replace(/^T/, 't')) + ': ' + esc(o.why) + '.</p>');
  const card = S.ui.ldCard && S.ui.ldCard.id === l.id ? S.ui.ldCard.card : null;
  if (card) parts.push('<div class="ld-connecting" role="status"><b>' + esc(card.title) + '</b> ' + esc(card.text) + '</div>');
  const b = l.brief;
  if (b) parts.push('<details class="ld-brief"><summary>Brief for the advisor</summary><div class="ld-brief-b">' + b.lines.map(x => '<p>' + esc(x) + '</p>').join('') +
    '<p><b>Plan:</b> ' + esc(b.plan) + '</p><p><b>On the call:</b> ' + esc(b.onCall) + '</p></div></details>');
  const f = l.followUp;
  if (f) parts.push('<details class="ld-follow"><summary>Follow-up message (preview, not sent)</summary>' +
    (f.kind ? '<p class="sub2">' + esc(f.channelWord) + ' message:</p><p class="ld-msg">' + esc(f.text) + '</p>' + (f.check && !f.check.ok ? '<p class="ld-err">Not sendable: ' + esc(f.check.problems.join(', ')) + '.</p>' : '') : '<p class="sub2">' + esc(f.why) + '</p>') + '</details>');
  return '<section class="ld-sec ld-qual" aria-label="Qualification">' + parts.join('') + '</section>';
}
function ldReviewLine(leads) {
  const n = leads.filter(l => l.review && l.review.waiting).length;
  return n ? '<p class="ld-reviewline pill p-warm">' + n + (n === 1 ? ' qualification waits' : ' qualifications wait') + ' for a person to review</p>' : '';
}
/* Owner line: name, then the role; POSP is explained on hover. */
function ldRole(agent) {
  const role = ((CONFIG.team[agent] || {}).role || '').replace(/\s*·\s*/g, ', ');
  return esc(role).replace(/\bPOSP\b/, '<abbr title="Point of sales person">POSP</abbr>');
}
function ldTone(l) { return l.lost ? 'lost' : leadTone(l); }
/* A payment can be recorded only against an open payment link (one per policy, see outcomes.js). */
function ldLinkOf(l) { const p = l.policyNo ? getPolicy(l.policyNo) : null; return (p && p.link) || l.link || null; }
function ldPayable(l) { if (l.paid || l.lost) return false; const p = l.policyNo ? getPolicy(l.policyNo) : null; return p ? mnLinkOpen(p) : !!(l.link && l.link.status === 'open'); }
const LD_LINK_WORD = { open: 'open, not paid yet', paid: 'paid', replaced: 'replaced by a later link', expired: 'withdrawn' };
function ldLinkLine(l) {
  const k = ldLinkOf(l); if (!k || !k.id) return '';
  return '<p class="ld-linkline">Payment link <span class="mono">' + esc(k.id) + '</span>, ' + inr(k.amount) + ', ' + esc(LD_LINK_WORD[k.status] || k.status) + '</p>';
}
/* One line under the status for what a person must know first: a handover, a reply, a pause, who took it. */
function ldFlag(l, p) {
  const h = (S.handovers || []).find(x => x.leadId === l.id);
  if (h && h.status === 'waiting') return '<p class="ld-flag pill p-warm">Handover waiting for ' + esc(h.target) + '</p>';
  if (h && h.status === 'missed' && !l.handler) return '<p class="ld-flag pill p-warm">Handover not accepted, now with ' + esc(h.backup) + '</p>';
  const inb = (S.inbound || []).find(m => m.policyNo === l.policyNo && !m.done);
  if (inb) return '<p class="ld-flag pill p-warm">' + (inb.kind === 'whatsapp' || inb.kind === 'sms' ? 'Replied on ' + (inb.kind === 'sms' ? 'SMS' : 'WhatsApp') + ': “' + esc(inb.text) + '”' : 'Called back ' + esc(tmWhenLower(inb.at)) + ', not answered') + '</p>';
  if (p && p.paused) return '<p class="ld-flag pill p-neutral">' + esc(CONFIG.agentVoiceName) + ' paused by ' + esc(p.paused.by) + '</p>';
  if (l.handler && l.handler !== l.agent) return '<p class="ld-flag pill p-neutral">Taken by ' + esc(l.handler) + ', ' + esc(tmClock(l.handledAt || l.at || Date.now())) + '</p>';
  return '';
}
function leadCard(l, isNew) {
  const meta = OUTCOMES[l.outcome] || { label: l.outcome };
  const when = (l.badge ? String(l.badge) : meta.label).replace(/\s*·\s*/g, ', ').replace(/ (AM|PM)\b/g, ' $1');
  const tone = toneClass(ldTone(l));
  const p = l.policyNo ? getPolicy(l.policyNo) : null;
  const canPay = ldPayable(l) && can('pay');
  const open = !!(S.ui.ldOpen && S.ui.ldOpen[l.id]);
  const id = String(l.id).replace(/[^\w-]/g, '');
  const acts = (canPay ? '<button type="button" class="ld-link ld-paylink" data-ldpay="' + esc(l.id) + '">Record payment</button>' : '') +
    (l.policyNo ? '<button type="button" class="ld-link" data-sched="' + esc(l.policyNo) + '"><span class="ld-wide">Open schedule</span><span class="ld-narrow">Schedule</span></button>' : '') +
    ((S.calls || []).some(c => c.policyNo && c.policyNo === (l.policyNo || l.no)) ? '<button type="button" class="ld-link" data-logopen="' + esc(l.policyNo || l.no) + '">See the call</button>' : '');
  return '<article class="lead' + (isNew ? ' new' : '') + (open ? ' ld-open' : '') + '" aria-label="' + esc(l.name) + '" data-lead="' + esc(l.id) + '">' +
    '<div class="ld-who"><div class="ld-name">' + esc(l.name) + '</div>' +
    '<div class="ld-veh" title="' + esc(l.vehicle + ', ' + l.reg) + '"><span class="ld-reg mono">' + esc(l.reg) + '</span><span class="ld-vname">' + esc(l.vehicle) + '</span></div></div>' +
    '<div class="pill badge ' + tone + ' ld-when"><span>' + esc(when) + '</span></div>' + ldFlag(l, p) + ldQualChips(l) +
    '<div class="ld-body" id="ld-body-' + id + '"><p class="ld-sum-t">' + esc(l.summary) + '</p>' +
    '<p class="ld-next"><span class="ld-next-k">Next</span> <span class="ld-next-t">' + esc(l.next) + '</span>' +
    '<button type="button" class="ld-more" data-ldmore="' + esc(l.id) + '" aria-expanded="' + open + '" aria-controls="ld-body-' + id + '">' + (open ? 'Less' : 'More') + '</button></p>' +
    ldLinkLine(l) +
    '<p class="ld-ownline">Owner: ' + esc(l.agent) + ', ' + ldRole(l.agent) + (l.handler ? '. Handover taken by ' + esc(l.handler === l.agent ? 'the owner' : l.handler) + ' ' + esc(tmWhenLower(l.handledAt || l.at || Date.now())) : l.handoverTo && l.outcome === 'transferred_to_human' ? '. Handover offered to ' + esc(l.handoverTo === l.agent ? 'the owner' : l.handoverTo) : '') + '</p>' +
    ldWork(l, p) + '</div>' +
    (acts ? '<div class="ld-acts">' + acts + '</div>' : '<div class="ld-acts"></div>') +
    '<footer class="ld-foot"><span class="ini ld-ini" aria-hidden="true">' + esc(initials(l.agent)) + '</span>' +
    '<span class="ld-own" title="' + esc(l.agent + ', ' + ((CONFIG.team[l.agent] || {}).role || '').replace(/\bPOSP\b/, 'point of sales person')) + '"><span class="ld-own-f">' + esc(String(l.agent).split(' ')[0]) + '</span><span class="ld-own-l">' + esc(String(l.agent).split(' ').slice(1).join(' ').replace(/^/, ' ')) + '</span></span>' +
    '<span class="ld-prem fig">' + inr(l.premium) + '</span></footer>' +
    '</article>';
}
/* The expanded part of a card: notes, owner, follow-up actions and one inline form at a time. */
function ldWork(l, p) {
  const id = esc(l.id), key = String(l.id).replace(/[^\w-]/g, '');
  const form = S.ui.ldForm && S.ui.ldForm.id === l.id ? S.ui.ldForm : null;
  const notes = (l.notes || []).slice().reverse();
  const inb = (S.inbound || []).filter(m => m.policyNo && m.policyNo === l.policyNo);
  const hist = (l.history || []).filter(x => x && x.outcome && OUTCOMES[x.outcome]);
  const parts = [];
  const qs = ldQualSection(l);
  if (qs) parts.push(qs);
  parts.push('<section class="ld-sec" aria-label="Notes"><h3 class="ld-h">Notes' + (notes.length ? '<span class="ld-hn">' + notes.length + '</span>' : '') + '</h3>' +
    (notes.length || inb.length ? '<ol class="ld-notes">' +
      notes.map(n => '<li><span class="ld-nby">' + esc(n.by) + ', ' + esc(tmWhenLower(n.at)) + '</span><span class="ld-ntx">' + esc(n.text) + '</span></li>').join('') +
      inb.map(m => '<li class="ld-nin"><span class="ld-nby">' + esc(m.name) + ', ' + (m.kind === 'whatsapp' ? 'WhatsApp reply' : m.kind === 'sms' ? 'SMS reply' : 'call to the calling number') + ', ' + esc(tmWhenLower(m.at)) + '</span><span class="ld-ntx">' + (m.kind !== 'missed' ? '“' + esc(m.text) + '”' : esc(m.text)) + '</span></li>').join('') +
      '</ol>' : '') +
    '<div class="ld-noteform" data-errhost><label class="sr-only" for="ldNote-' + key + '">Add a note for ' + esc(l.name) + '</label><textarea id="ldNote-' + key + '" class="ld-ta" rows="2" maxlength="500" placeholder="What was said or agreed"></textarea>' +
    '<button type="button" class="btn btn-sm" data-ldnote="' + id + '">Add note</button></div></section>');
  if (hist.length) parts.push('<section class="ld-sec" aria-label="Earlier on this policy"><h3 class="ld-h">Earlier this cycle</h3><ul class="ld-hist">' +
    hist.slice().reverse().map(x => '<li><span class="pill ' + toneClass(outcomeTone(x.outcome)) + '">' + esc(OUTCOMES[x.outcome].label) + '</span>' + (x.badge ? '<span class="sub2">' + esc(x.badge) + '</span>' : '') + '</li>').join('') + '</ul></section>');
  /* owner */
  parts.push('<section class="ld-sec ld-ownsec" aria-label="Owner">' + (can('reassign')
    ? '<label class="ld-h" for="ldOwn-' + key + '">Owner</label><div class="ld-inline" data-errhost><select id="ldOwn-' + key + '" data-ldownsel="' + id + '">' + Object.keys(CONFIG.team).map(n => '<option value="' + esc(n) + '"' + (n === l.agent ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select>' +
      '<button type="button" class="btn btn-sm" data-ldreassign="' + id + '">Reassign</button></div>'
    : '<p class="ld-h">Owner</p><p class="sub2 ld-quiet">' + esc(l.agent) + '. The renewal desk can change the owner.</p>') + '</section>');
  /* follow-up actions */
  const btn = (attr, label, extra) => '<button type="button" class="btn btn-sm' + (extra || '') + '" ' + attr + '="' + id + '">' + label + '</button>';
  const b = [];
  if (p && !p.dnc && p.status !== 'Renewed' && !l.lost) b.push(p.paused ? btn('data-ldresume', 'Resume ' + esc(CONFIG.agentVoiceName)) : btn('data-ldpause', 'Pause ' + esc(CONFIG.agentVoiceName)));
  if (!l.paid && !l.lost && l.temp !== 'closed') b.push(btn('data-ldlost', 'Mark lost'));
  if (l.lost) b.push(btn('data-ldreopen', 'Reopen'));
  b.push(btn('data-ldcomplaint', 'Complaint'));
  if (p && !p.dnc) b.push(btn('data-lddncadd', 'Do not call'));
  if (p && p.dnc && can('undoDnc')) b.push(btn('data-lddnc', 'Undo do-not-call'));
  let quiet = '';
  if (ldPayable(l) && !can('pay')) quiet += '<p class="sub2 ld-quiet">Payments are recorded by the renewal desk.</p>';
  if (p && p.dnc && !can('undoDnc')) quiet += '<p class="sub2 ld-quiet">Only an administrator can take a customer off the do-not-call list.</p>';
  if (p && p.paused) quiet += '<p class="sub2 ld-quiet">' + esc(CONFIG.agentVoiceName) + ' makes no calls to ' + esc(l.name.split(' ')[0]) + ' until resumed. Paused by ' + esc(p.paused.by) + ' ' + esc(tmWhenLower(p.paused.at)) + '.</p>';
  if (l.lost) quiet += '<p class="sub2 ld-quiet">Marked lost by ' + esc(l.lost.by) + ' ' + esc(tmWhenLower(l.lost.at)) + ': ' + esc(l.lost.reason) + '.</p>';
  if (l.payment) quiet += '<p class="sub2 ld-quiet">Payment recorded by ' + esc(l.payment.by) + ' ' + esc(tmWhenLower(l.payment.at)) + ': ' + esc(l.payment.method) + ', reference <span class="mono">' + esc(l.payment.ref) + '</span>.</p>';
  parts.push('<section class="ld-sec" aria-label="Follow-up"><div class="ld-btns" data-errhost>' + b.join('') + '</div>' + quiet + (form ? ldForm(l, form) : '') + '</section>');
  return '<div class="ld-work">' + parts.join('') + '</div>';
}
function ldForm(l, f) {
  const id = esc(l.id), key = String(l.id).replace(/[^\w-]/g, '');
  const err = f.err ? '<p class="ld-err" role="alert">' + esc(f.err) + '</p>' : '';
  if (f.kind === 'pay') return '<div class="ld-form ld-payform" aria-label="Record payment" data-errhost><p class="ld-fh">Record payment of ' + inr((ldLinkOf(l) || {}).amount || l.premium) + ((ldLinkOf(l) || {}).id ? ' on link <span class="mono">' + esc(ldLinkOf(l).id) + '</span>' : '') + '</p>' +
    '<label for="ldRef-' + key + '">Payment reference</label><input id="ldRef-' + key + '" class="search ld-in" name="ref" data-payref="' + id + '" type="text" maxlength="40" autocomplete="off" placeholder="UTR or receipt no." value="' + esc(f.ref || '') + '">' +
    '<label for="ldMeth-' + key + '">Paid by</label><select id="ldMeth-' + key + '" name="method">' + LD_PAY_METHODS.map(m => '<option' + (m === (f.method || LD_PAY_METHODS[0]) ? ' selected' : '') + '>' + esc(m) + '</option>').join('') + '</select>' + err +
    '<div class="ld-fa"><button type="button" class="btn btn-sm btn-primary" data-paid="' + id + '">Save payment</button><button type="button" class="ld-link" data-ldcancel="' + id + '">Cancel</button></div></div>';
  if (f.kind === 'lost') return '<div class="ld-form" aria-label="Mark lost" data-errhost><p class="ld-fh">Mark ' + esc(l.name.split(' ')[0]) + ' as lost</p>' +
    '<label for="ldWhy-' + key + '">Reason</label><select id="ldWhy-' + key + '" name="reason">' + LD_LOST_REASONS.map(r => '<option' + (r === f.reason ? ' selected' : '') + '>' + esc(r) + '</option>').join('') + '</select>' +
    '<label for="ldWhyT-' + key + '">Details</label><input id="ldWhyT-' + key + '" class="search ld-in" name="detail" type="text" maxlength="160" placeholder="Optional" value="' + esc(f.detail || '') + '">' + err +
    '<div class="ld-fa"><button type="button" class="btn btn-sm btn-primary" data-ldlostsave="' + id + '">Mark lost</button><button type="button" class="ld-link" data-ldcancel="' + id + '">Cancel</button></div></div>';
  if (f.kind === 'dncadd') return '<div class="ld-form" aria-label="Do not call" data-errhost><p class="ld-fh">Record that ' + esc(l.name.split(' ')[0]) + ' asked not to be contacted</p>' +
    '<p class="sub2">' + esc(dncRule(l.agent)) + '</p>' +
    '<label for="ldDncN-' + key + '">What the customer said</label><input id="ldDncN-' + key + '" class="search ld-in" name="note" type="text" maxlength="300" placeholder="Optional" value="' + esc(f.note || '') + '">' + err +
    '<div class="ld-fa"><button type="button" class="btn btn-sm btn-danger" data-lddncsave="' + id + '">Record do not call</button><button type="button" class="ld-link" data-ldcancel="' + id + '">Cancel</button></div></div>';
  if (f.kind === 'dncundo') return '<div class="ld-form" aria-label="Undo do-not-call" data-errhost><p class="ld-fh">Take ' + esc(l.name.split(' ')[0]) + ' off the do-not-call list</p>' +
    '<label for="ldDncR-' + key + '">Why</label><input id="ldDncR-' + key + '" class="search ld-in" name="reason" type="text" maxlength="300" placeholder="For example: the customer asked to be called again" value="' + esc(f.reason || '') + '">' + err +
    '<div class="ld-fa"><button type="button" class="btn btn-sm btn-primary" data-lddncundo="' + id + '">Take off the list</button><button type="button" class="ld-link" data-ldcancel="' + id + '">Cancel</button></div></div>';
  if (f.kind === 'complaint') return '<div class="ld-form" aria-label="Complaint" data-errhost><p class="ld-fh">Record a complaint from ' + esc(l.name.split(' ')[0]) + '</p>' +
    '<label for="ldCmp-' + key + '">What the customer said</label><textarea id="ldCmp-' + key + '" class="ld-ta" name="text" rows="2" maxlength="400">' + esc(f.text || '') + '</textarea>' + err +
    '<p class="sub2">This goes to ' + esc(tmAdminName()) + ', the administrator, as a task for today.</p>' +
    '<div class="ld-fa"><button type="button" class="btn btn-sm btn-primary" data-ldcmpsave="' + id + '">Send to the administrator</button><button type="button" class="ld-link" data-ldcancel="' + id + '">Cancel</button></div></div>';
  return '';
}

/* ---------- Follow-up actions: each one is a command; the card re-draws from what the server then holds ---------- */
function ldLead(id) { return S.leads.find(x => x.id === id); }
function ldKey(id) { return String(id).replace(/[^\w-]/g, ''); }
function ldRerender(id, sel) {
  S.ui.ldOpen = S.ui.ldOpen || {}; S.ui.ldOpen[id] = true;
  renderLeads(); renderTaskCount(); renderCounts();
  const card = $('#view-leads [data-lead="' + id + '"]');
  const el = card && sel ? card.querySelector(sel) : null;
  if (el) { try { el.focus({ preventScroll: false }); } catch (e) { el.focus(); } }
  else if (card) { const m = card.querySelector('[data-ldmore]'); if (m) m.focus(); }
}
function ldKeepOpen(id) { S.ui.ldOpen = S.ui.ldOpen || {}; S.ui.ldOpen[id] = true; }
function ldFormDone(id) { return () => { S.ui.ldForm = null; ldKeepOpen(id); }; }
function ldNote(id, btn) {
  const l = ldLead(id); if (!l) return;
  const taId = 'ldNote-' + ldKey(id), ta = document.getElementById(taId);
  cmd('leads.addNote', { leadId: id, text: ta ? ta.value : '' }, { el: btn, keepTyped: taId, then: () => ldKeepOpen(id), ok: 'Note saved on ' + l.name + '.' });
}
function ldReassign(id, btn) {
  const l = ldLead(id); if (!l) return;
  const sel = document.getElementById('ldOwn-' + ldKey(id));
  cmd('leads.reassign', { leadId: id, to: sel ? sel.value : '' }, { el: btn, then: () => ldKeepOpen(id) });
}
function ldPause(id, on, btn) { cmd(on ? 'leads.pause' : 'leads.resume', { leadId: id }, { el: btn, then: () => ldKeepOpen(id) }); }
function ldVal(id, name) { const card = $('#view-leads [data-lead="' + id + '"]'); const el = card && card.querySelector('[name="' + name + '"]'); return el ? el.value : ''; }
function ldSubmitLost(id, btn) { cmd('leads.markLost', { leadId: id, reason: ldVal(id, 'reason'), detail: ldVal(id, 'detail').trim() || undefined }, { el: btn, then: () => { ldFormDone(id)(); S.ui.lane = 'closed'; } }); }
function ldSubmitComplaint(id, btn) {
  const l = ldLead(id); if (!l) return;
  cmd('complaints.raise', { policyNo: l.policyNo, leadId: id, kind: 'complaint', text: ldVal(id, 'text') }, { el: btn, then: ldFormDone(id), ok: 'Complaint sent to ' + tmAdminName() + ' as a task for today.' });
}
function ldSubmitPay(id, btn) {
  const l = ldLead(id); if (!l) return;
  cmd('payments.record', { leadId: id, ref: ldVal(id, 'ref'), method: ldVal(id, 'method') }, { el: btn, then: () => { S.ui.ldForm = null; S.ui.ldOpen[id] = false; } });
}
function ldDncAdd(id, btn) { const l = ldLead(id); if (!l) return; cmd('dnc.add', { policyNo: l.policyNo, note: ldVal(id, 'note').trim() || undefined }, { el: btn, then: ldFormDone(id) }); }
function ldDncUndo(id, btn) { const l = ldLead(id); if (!l) return; cmd('dnc.undo', { policyNo: l.policyNo, reason: ldVal(id, 'reason') }, { el: btn, then: ldFormDone(id) }); }
/* Lane switch (phone), More/Less on a card and the follow-up actions. */
document.addEventListener('click', e => {
  const t = e.target.closest ? e.target.closest('#view-leads button') : null; if (!t || t.disabled || !S) return;
  const d = t.dataset;
  if (d.lane) {
    S.ui.lane = d.lane;
    const b = $('#view-leads .ld-board'); if (b) b.setAttribute('data-lane-on', S.ui.lane);
    $$('#view-leads [data-lane]').forEach(x => x.setAttribute('aria-pressed', x === t));
    return;
  }
  if (d.ldmore) {
    const card = t.closest('.lead'); const open = !card.classList.contains('ld-open');
    card.classList.toggle('ld-open', open); t.setAttribute('aria-expanded', open); t.textContent = open ? 'Less' : 'More';
    S.ui.ldOpen = S.ui.ldOpen || {}; S.ui.ldOpen[d.ldmore] = open;
    return;
  }
  if (d.ldpay) { S.ui.ldForm = { id: d.ldpay, kind: 'pay' }; ldRerender(d.ldpay, '[name="ref"]'); return; }
  if (d.ldlost) { S.ui.ldForm = { id: d.ldlost, kind: 'lost' }; ldRerender(d.ldlost, '[name="reason"]'); return; }
  if (d.ldcomplaint) { S.ui.ldForm = { id: d.ldcomplaint, kind: 'complaint' }; ldRerender(d.ldcomplaint, '[name="text"]'); return; }
  if (d.lddncadd) { S.ui.ldForm = { id: d.lddncadd, kind: 'dncadd' }; ldRerender(d.lddncadd, '[name="note"]'); return; }
  if (d.lddnc) { S.ui.ldForm = { id: d.lddnc, kind: 'dncundo' }; ldRerender(d.lddnc, '[name="reason"]'); return; }
  if (d.ldcancel) { S.ui.ldForm = null; ldRerender(d.ldcancel, '[data-ldmore]'); return; }
  if (d.ldreview) { cmd('leads.review', { leadId: d.ldreview, decision: d.decision }, { el: t, then: () => ldKeepOpen(d.ldreview), ok: 'Review saved.' }); return; }
  if (d.ldoffer) {
    const lid = d.ldoffer;
    cmd('leads.advisorAnswer', { leadId: lid, accepted: d.accept === '1' }, { el: t, then: r => { S.ui.ldCard = r && r.card ? { id: lid, card: r.card } : null; ldKeepOpen(lid); } });
    return;
  }
  if (d.ldnote) { ldNote(d.ldnote, t); return; }
  if (d.ldreassign) { ldReassign(d.ldreassign, t); return; }
  if (d.ldpause) { ldPause(d.ldpause, true, t); return; }
  if (d.ldresume) { ldPause(d.ldresume, false, t); return; }
  if (d.ldreopen) { cmd('leads.reopen', { leadId: d.ldreopen }, { el: t, then: () => ldKeepOpen(d.ldreopen) }); return; }
  if (d.ldlostsave) { ldSubmitLost(d.ldlostsave, t); return; }
  if (d.ldcmpsave) { ldSubmitComplaint(d.ldcmpsave, t); return; }
  if (d.lddncsave) { ldDncAdd(d.lddncsave, t); return; }
  if (d.lddncundo) { ldDncUndo(d.lddncundo, t); return; }
  if (d.paid && t.closest('.ld-payform')) { ldSubmitPay(d.paid, t); return; }
});
document.addEventListener('change', e => { if (e.target && e.target.id === 'ldOwner') { S.ui.ldOwner = e.target.value; renderLeads(); } });
document.addEventListener('keydown', e => {
  const t = e.target; if (!t || e.key !== 'Enter' || !t.closest) return;
  if (t.matches('#view-leads .ld-payform input')) { e.preventDefault(); const b = t.closest('.ld-payform').querySelector('[data-paid]'); if (b) b.click(); }
  else if (t.matches('#view-leads .ld-form input')) { e.preventDefault(); const b = t.closest('.ld-form').querySelector('.btn-primary'); if (b) b.click(); }
});
