/* Script, consent and compliance records.
   The screen a compliance lead reads: every line Ria can say in each language (the server's language packs, worded for
   one of the person's own customers), the approval state of each language, who agreed to be contacted and how, what was
   checked on every call, everything held about one customer, and complaints and incidents. Every figure and mark comes
   from the server; approving a script, logging a complaint and moving it on are commands. */

/* ---------- small helpers ---------- */
function cpIst(iso) {
  if (!iso) return '';
  const t = new Date(iso).getTime(); if (!isFinite(t)) return '';
  const d = new Date(t + CONFIG.callingWindow.utcOffsetMin * 60000);
  return d.getUTCDate() + ' ' + MON[d.getUTCMonth()] + ' ' + d.getUTCFullYear() + ', ' + fmtTime(d.getUTCHours(), d.getUTCMinutes()) + ' ' + CONFIG.callingWindow.tzLabel;
}
function cpUser() { return currentUser(); }
function cpRoleWord(r) { return { admin: 'administrator', desk: 'renewal desk', posp: 'POSP', ai: 'AI assistant', system: 'automatic' }[r] || r || ''; }
function cpPolicies() { return S.policies || []; }
function cpCalls() { return S.calls || []; }
function cpCsvCell(x) { x = String(x == null ? '' : x); if (/^[=+\-@\t\r|]/.test(x)) x = "'" + x; return '"' + x.replace(/"/g, '""') + '"'; }
function cpCsv(rows) { return '﻿' + rows.map(r => r.map(cpCsvCell).join(',')).join('\r\n'); }
function cpDay(d) { return d ? fmtDate(d) : ''; }
function cpStatus() { return (S.compliance && S.compliance.status) || {}; }
function cpConn(key) { return cpStatus()[key] === 'connected'; }

/* ---------- 1. The script ---------- */
function cpStates() { return (S.script && S.script.states) || []; }
function cpState(lang) { return cpStates().find(s => s.lang === lang) || null; }
function cpLines(lang) { const x = S.script && S.script.lines && S.script.lines[lang]; return x ? x.lines : []; }
/* the language shown beside English: the person's choice, else the first enabled language that is not English */
function cpOtherLang() {
  const langs = cpStates().map(s => s.lang).filter(l => l !== 'en');
  if (S.ui.cpLang && langs.indexOf(S.ui.cpLang) >= 0) return S.ui.cpLang;
  return langs[0] || null;
}
function cpLineText(l) { return l ? displayText(l.text) : ''; }
/* The fixed rules, each with the line that carries it, checked against the wording on screen (English). */
function cpRules() {
  const en = cpLines('en'); const t = k => cpLineText(en.find(l => l.key === k));
  const has = (k, re) => re.test(t(k));
  return [
    ['Says she is an AI in the first sentence', 'Greeting and AI disclosure, the first line of every call. The voicemail says it too.', has('open1', /\bAI\b/)],
    ['Says the call may be recorded', 'Recording notice and name check, the second line, before any policy detail.', has('open2', /recorded/i)],
    ['Confirms identity before policy details', 'Policy and premium lines come only after the customer confirms their name. If someone else answers, no detail is given.', !!t('offer1') && !!t('wrong1')],
    ['Never takes card details', 'Card safety and channel, and the line used if the customer offers a card number. Payment is by link only.', has('renew2', /card/i) && has('cardStop', /don't share/i)],
    ['Does not offer discounts', 'If asked for a discount she says she cannot offer one and offers an advisor call. Every figure she says is in the call data.', has('discount', /discount/i)],
    ['Hands over when asked', 'Transfer to a person, offered again if the customer asks whether she is a robot.', !!t('human1') && has('robot', /person/i)]
  ];
}
function cpApprovalBlock(st) {
  const may = can('approveScript');
  return '<div class="cp-appr" data-cplang="' + esc(st.lang) + '" data-errhost><div class="cp-appr-h"><h3>' + esc(st.name) + '</h3><span class="cp-ver">Version <span class="mono">' + esc(st.version) + '</span></span></div>' +
    (st.approved ? '<p><span class="pill p-won">Approved</span></p><p class="cp-appr-by">' + esc(st.words) + '</p>'
       : '<p><span class="pill p-warm">Draft, not yet approved by your compliance lead</span></p>' +
         (st.packStatus === 'draft' ? '<p class="cp-appr-by">This translation is a draft: a native speaker has not reviewed it yet.</p>' : '') +
         (st.returned ? '<p class="cp-appr-by">Version <span class="mono">' + esc(st.returned.was) + '</span> was approved, then returned to draft' + (st.returned.at ? ' on ' + esc(cpIst(st.returned.at)) : '') + ' because ' + esc(st.returned.why) + '.</p>' : '') +
         (((S.script && S.script.unlisted) || []).indexOf(st.lang) >= 0 ? '<p class="cp-appr-by">Its lines cannot be shown just now, so it cannot be approved.</p>' : may ? '<button type="button" class="btn btn-primary btn-sm" data-cpapprove="' + esc(st.lang) + '" data-cpversion="' + esc(st.version) + '">Approve this version</button>' : '<p class="cp-appr-by">Only an administrator can approve the script.</p>')) +
    '</div>';
}
function cpScriptCsv() {
  const other = cpOtherLang(), en = cpLines('en'), ot = other ? cpLines(other) : [];
  const out = [['Line', 'Line reference', 'English', other ? langName(other) : '', 'English version', other ? langName(other) + ' version' : '']];
  const ve = (cpState('en') || {}).version || '', vo = other ? (cpState(other) || {}).version || '' : '';
  en.forEach(l => { const o = ot.find(x => x.key === l.key); out.push([l.about, l.key, l.note || cpLineText(l), o ? (o.note || cpLineText(o)) : '', ve, vo]); });
  return cpCsv(out);
}
function cpPartScript() {
  const states = cpStates();
  const sample = S.script && S.script.sample ? getPolicy(S.script.sample) : null;
  if (!sample) return '<p class="empty-note"><b>No customers to show.</b> The script is worded for one of your customers, and none is on your list yet.</p>';
  const other = cpOtherLang();
  const en = cpLines('en'), ot = other ? cpLines(other) : [];
  const rules = cpRules();
  const cell = (l, lang) => !l ? '<td class="cp-say cp-miss" data-cplabel="' + esc(langName(lang)) + '">No wording in this language.</td>'
    : l.note ? '<td class="cp-say cp-miss" data-cplabel="' + esc(langName(lang)) + '">' + esc(l.note) + '</td>'
    : '<td class="cp-say" lang="' + esc(lang) + '" data-cpsay="' + esc(lang) + '" data-cplabel="' + esc(langName(lang)) + '">' + esc(cpLineText(l)) + (l.unreviewed ? '<span class="sub2">Not yet reviewed by a native speaker</span>' : '') + '</td>';
  const body = en.map(l => '<tr data-cpkey="' + esc(l.key) + '"><td class="cp-ln"><span class="cp-ln-t">' + esc(l.about) + '</span>' + (l.personal ? '<span class="sub2">Contains this customer\'s details</span>' : '') + '</td>' +
    cell(l, 'en') + (other ? cell(ot.find(x => x.key === l.key), other) : '') + '</tr>').join('');
  const langSel = states.filter(s => s.lang !== 'en');
  return '<section class="cp-sec" aria-labelledby="cpScriptH">' +
    '<div class="cp-sec-h"><div><h2 id="cpScriptH">The script</h2><p class="cp-lead">Every line ' + esc(CONFIG.agentVoiceName) + ' can say, worded for ' + esc(sample.name) + ', one of your customers. These are the lines the call uses, exactly as she says them. Each language has its own version, worked out from its wording, and starts as a draft until your compliance lead approves it.</p></div>' +
      '<div class="cp-tools">' + (langSel.length ? '<label for="cpLangSel">Beside English</label><select id="cpLangSel">' + langSel.map(s => '<option value="' + esc(s.lang) + '"' + (s.lang === other ? ' selected' : '') + '>' + esc(s.name) + '</option>').join('') + '</select>' : '') +
      '<button type="button" class="btn" id="cpScriptCsv">Download the script</button></div></div>' +
    (((S.script && S.script.unlisted) || []).length ? '<p class="banner warn" role="status">The lines in ' + esc(S.script.unlisted.map(langName).join(', ')) + ' could not be worded for this customer, so they are not shown. Do not approve that language until they show here; tell whoever looks after the server.</p>' : '') +
    '<div class="cp-appr-row">' + states.map(cpApprovalBlock).join('') +
      '<p class="cp-appr-note">The version number is worked out from the wording itself. Changing the broker or insurer names in Rules, or loading a list with different quote descriptions, gives a new version that starts as a draft.</p></div>' +
    '<div class="cp-rules"><h3>Fixed rules on every call</h3><ul>' + rules.map(r => '<li><b>' + esc(r[0]) + '</b><span>' + esc(r[1]) + '</span>' + (r[2] ? '' : '<span class="cp-bad">Not found in the wording below. Check the script.</span>') + '</li>').join('') + '</ul>' +
      '<p class="cp-fig">Every figure she says is a supplied figure: the renewal premium, NCB and quotes come from the renewal list and the supplied quotes, names from Rules. Days left are counted from the expiry date. No line works out a price.</p></div>' +
    '<div class="table-wrap"><table class="cp-script"><thead><tr><th scope="col">Line</th><th scope="col">English</th>' + (other ? '<th scope="col">' + esc(langName(other)) + '</th>' : '') + '</tr></thead><tbody>' + body + '</tbody></table></div>' +
  '</section>';
}

/* ---------- 2. Consent register ---------- */
const CP_CH = [['call', 'Calls'], ['whatsapp', 'WhatsApp'], ['sms', 'SMS']];
function cpConsent(p) {
  const r = p.consentRow || { channels: {}, dnc: { on: !!p.dnc, reason: '', date: '' } };
  const out = {};
  CP_CH.forEach(([ch]) => { out[ch] = r.channels[ch] || { state: '', source: '', date: '' }; });
  out.dnc = r.dnc; out.registry = r.registry || '';
  return out;
}
function cpHasGap(p) { const c = cpConsent(p); return !c.dnc.on && CP_CH.some(([ch]) => !c[ch].state); }
function cpStateMark(e) {
  if (e.state === 'y') return '<span class="pill p-neutral">Given</span>';
  if (e.state === 'n') return '<span class="pill p-stop">Not to be contacted</span>';
  return '<span class="pill p-warm">Not supplied</span>';
}
function cpConsentCell(e, label) {
  return '<td class="cp-cons" data-cplabel="' + esc(label) + '">' + cpStateMark(e) + (e.source ? '<span class="sub2">' + esc(e.source) + '</span>' : '') + '<span class="sub2">' + (e.date ? esc(e.date) : (e.state ? 'Date not supplied' : '')) + '</span></td>';
}
function cpConsentRows() {
  const f = S.ui.cpConsF || 'all';
  return cpPolicies().filter(p => f === 'dnc' ? !!p.dnc : f === 'gap' ? cpHasGap(p) : true);
}
function cpPartConsent() {
  const all = cpPolicies(), rows = cpConsentRows(), f = S.ui.cpConsF || 'all';
  const counts = (S.compliance && S.compliance.consent && S.compliance.consent.counts) || { all: all.length, dnc: 0, gap: 0 };
  const notes = (S.compliance && S.compliance.consent && S.compliance.consent.notes) || [];
  const filters = [['all', 'Everyone', counts.all], ['dnc', 'Do not call', counts.dnc], ['gap', 'Consent not supplied', counts.gap]];
  return '<section class="cp-sec" aria-labelledby="cpConsH">' +
    '<div class="cp-sec-h"><div><h2 id="cpConsH">Consent register</h2><p class="cp-lead">One row per customer: consent for calls, WhatsApp and SMS, each with where it came from and when, and the do-not-call status. A channel with no record shows as not supplied; nothing is assumed. A do-not-call request stops every channel, including calls by your team.</p></div>' +
      '<div class="cp-tools" data-errhost><div class="seg" role="group" aria-label="Show customers">' + filters.map(x => '<button type="button" data-cpconsf="' + x[0] + '" aria-pressed="' + (f === x[0]) + '">' + esc(x[1]) + ' <span class="num">' + x[2] + '</span></button>').join('') + '</div>' +
      '<button type="button" class="btn" id="cpConsCsv">Export the register</button></div></div>' +
    '<ul class="cp-live">' + notes.map(n => { const i = n.indexOf(':'); return '<li>' + (i > 0 ? '<b>' + esc(n.slice(0, i + 1)) + '</b>' + esc(n.slice(i + 1)) : esc(n)) + '</li>'; }).join('') + '</ul>' +
    (rows.length ? '<div class="table-wrap"><table class="cp-reg"><thead><tr><th scope="col">Customer</th>' + CP_CH.map(c => '<th scope="col">' + c[1] + '</th>').join('') + '<th scope="col">Do not call</th></tr></thead><tbody>' +
      rows.map(p => { const c = cpConsent(p); return '<tr data-cpcons="' + esc(p.no) + '"><td><span class="nm">' + esc(p.name) + '</span><span class="sub2 mono">' + esc(p.no) + '</span><span class="sub2 mono">' + esc(p.phone) + '</span></td>' +
        CP_CH.map(([ch, w]) => cpConsentCell(c[ch], w)).join('') +
        '<td class="cp-cons" data-cplabel="Do not call">' + (c.dnc.on ? '<span class="pill p-stop">On the list</span><span class="sub2">' + esc(c.dnc.reason) + '</span><span class="sub2">' + esc(c.dnc.date || 'Date not supplied') + '</span><span class="sub2">Stops calls, WhatsApp and SMS</span>'
          : '<span class="pill p-neutral">Not on your list</span>') + '</td></tr>'; }).join('') +
      '</tbody></table></div>' : '<p class="empty-note"><b>No customers match.</b> Choose Everyone to see the whole register.</p>') +
  '</section>';
}

/* ---------- 3. What was checked on every call ---------- */
const CP_CHECKS = [['dnc', 'Your do-not-call list'], ['hours', 'Calling hours'], ['ai', 'AI disclosure'], ['rec', 'Recording notice'], ['id', 'Identity before details'], ['card', 'No card details taken']];
/* each call's checks, as the server read them from the call's own record */
function cpChecks(c) { return c.checks || null; }
function cpCallWhen(c) { return cpIst(c.at) || c.time || ''; }
function cpAudioNote() {
  return cpConn('recordings') ? '<p class="cp-live1"><b>Call audio.</b> Kept with each call, beside its transcript.</p>'
    : '<p class="cp-live1"><b>Call audio.</b> Not connected. Calls are not recorded; each call keeps its transcript.</p>';
}
function cpPartChecks() {
  const calls = cpCalls();
  const rows = calls.map(c => ({ c, k: cpChecks(c) }));
  const exc = rows.filter(r => r.c.exception);
  const unchecked = rows.filter(r => !r.k).length;
  const mark = x => '<span class="cp-ck cp-ck-' + x.s + '"><span aria-hidden="true"></span>' + esc(x.w) + (x.s === 'bad' ? '<span class="sr-only"> (exception)</span>' : '') + '</span>';
  const byCheck = CP_CHECKS.map(([id, w]) => [w, exc.filter(r => r.k && r.k[id].s === 'bad').length]).filter(x => x[1]);
  return '<section class="cp-sec" aria-labelledby="cpChkH">' +
    '<div class="cp-sec-h"><div><h2 id="cpChkH">What was checked on every call</h2><p class="cp-lead">Each call’s checks are read from its own record: what the call noted before dialling and what ' + esc(CONFIG.agentVoiceName) + ' actually said in the transcript. A call made outside calling hours counts as an exception.</p></div></div>' +
    '<div class="cp-exc" id="cpExc"><p class="cp-exc-n"><span class="fig">' + exc.length + '</span><span>' + (exc.length === 1 ? 'call with an exception' : 'calls with an exception') + ' out of ' + calls.length + '</span></p>' +
      (byCheck.length ? '<p class="sub2">' + byCheck.map(x => esc(x[0]) + ': ' + x[1] + (x[1] === 1 ? ' call' : ' calls')).join('. ') + '.</p>' : '') +
      (exc.length ? '<ul class="cp-exc-l">' + exc.map(r => '<li><span class="cp-exc-w">' + esc(cpCallWhen(r.c)) + '</span><span class="nm">' + esc(r.c.name) + '</span><span class="cp-exc-what">' + (r.k ? CP_CHECKS.filter(([id]) => r.k[id].s === 'bad').map(([id, w]) => esc(w) + ': ' + esc(r.k[id].w.toLowerCase())).join('; ') : '') +
        ((r.c.flags && r.c.flags.breaches || []).length ? esc((r.k ? '; ' : '') + r.c.flags.breaches.join('; ')) : '') + '</span>' +
        '<button type="button" class="cp-link" data-logopen="' + esc(r.c.policyNo) + '" data-cpcall="' + esc(r.c.id) + '">Open in call log</button></li>').join('') + '</ul>' : '<p class="cp-none">No exceptions. Every check passed or was not needed on every call.</p>') +
      (unchecked ? '<p class="sub2">' + unchecked + (unchecked === 1 ? ' call has' : ' calls have') + ' only a summary, so ' + (unchecked === 1 ? 'it cannot' : 'they cannot') + ' be checked here.</p>' : '') +
    '</div>' + cpAudioNote() +
    (rows.length ? '<div class="table-wrap"><table class="cp-chk"><thead><tr><th scope="col">When</th><th scope="col">Customer</th>' + CP_CHECKS.map(x => '<th scope="col">' + esc(x[1]) + '</th>').join('') + '</tr></thead><tbody>' +
      rows.map(r => '<tr data-cpchk="' + esc(r.c.id) + '"' + (r.c.exception ? ' class="cp-has-exc"' : '') + '><td class="cp-when">' + esc(cpCallWhen(r.c)) + '</td><td><button type="button" class="cp-link cp-nm" data-logopen="' + esc(r.c.policyNo) + '" data-cpcall="' + esc(r.c.id) + '">' + esc(r.c.name) + '</button><span class="sub2">' + esc(OUTCOMES[r.c.outcome] ? OUTCOMES[r.c.outcome].label : '') + '</span></td>' +
        (r.k ? CP_CHECKS.map(([id, w]) => '<td data-cpcheck="' + id + '"><span class="cp-cl">' + esc(w) + '</span>' + mark(r.k[id]) + '</td>').join('') : '<td colspan="' + CP_CHECKS.length + '" class="sub2">Only the summary was kept for this call.</td>') + '</tr>').join('') +
      '</tbody></table></div>' : '<p class="empty-note"><b>No calls yet.</b> Each call Ria makes appears here with its checks.</p>') +
  '</section>';
}

/* ---------- 4. Records for one customer ---------- */
function cpRecord(p) {
  const calls = (S.calls || []).filter(c => c.policyNo === p.no).slice().reverse();
  const leads = (S.leads || []).filter(l => l.policyNo === p.no);
  const msgs = [];
  calls.forEach(c => (c.messages || []).forEach(m => msgs.push({ when: cpIst(m.at) || cpCallWhen(c), channel: m.channel, kind: m.kind, text: m.text })));
  const notes = [], pays = [], hist = [];
  leads.forEach(l => {
    (l.notes || []).forEach(n => notes.push({ by: n.by, at: n.at, text: n.text }));
    if (l.payment) pays.push(Object.assign({ premium: l.premium }, l.payment));
    (l.history || []).forEach(h => hist.push(h));
  });
  const acts = (S.audit || []).filter(a => a.policyNo === p.no);
  const cons = cpConsent(p), consLog = (S.consentLog || []).filter(x => x.policyNo === p.no);
  return { calls, leads, msgs, notes, pays, hist, acts, cons, consLog };
}
function cpPolicyFacts(p) {
  const q = p.quotes || [];
  return [
    ['Policy', p.no], ['Customer', p.name], ['Name in Tamil', p.nameTa && p.nameTa !== p.name ? p.nameTa : ''], ['Phone', p.phone + ' (number hidden)'],
    ['Vehicle', p.vehicle], ['Registration', p.reg], ['Insurer', CONFIG.insurers[p.ins] || p.ins || ''], ['Expiry', cpDay(p.expiry)],
    ['Last-year premium', p.last ? inr(p.last) : 'Not supplied'], ['Renewal premium', inr(p.renewal)], ['No-claim bonus', p.ncb ? p.ncb + '%' : 'None'], ['Insured value', p.idv ? inr(p.idv) : 'Not supplied'],
    ['Other quotes', q.length ? q.map(x => (CONFIG.insurers[x.ins] || x.ins || '') + ' ' + inr(x.premium) + (x.hl ? ' (' + x.hl + ')' : '')).join('; ') : 'None supplied'],
    ['Preferred language', langName(p.lang)], ['Owner', p.agent], ['Status', statusWords(p.status)]
  ].filter(x => x[1] !== '' && x[1] != null);
}
function cpPartRecord() {
  const list = cpPolicies().slice().sort((a, b) => a.name.localeCompare(b.name));
  if (!list.length) return '<p class="empty-note"><b>No customers to show.</b></p>';
  const p = list.find(x => x.no === S.ui.cpRec) || list[0];
  const r = cpRecord(p);
  const sec = (title, n, body) => '<section class="cp-rsec"><h3>' + esc(title) + (n != null ? ' <span class="cp-n">' + n + '</span>' : '') + '</h3>' + body + '</section>';
  const none = t => '<p class="sub2">' + esc(t) + '</p>';
  const consHtml = '<dl class="cp-kv">' + CP_CH.map(([ch, w]) => '<dt>' + w + '</dt><dd>' + cpStateMark(r.cons[ch]) + '<span class="sub2">' + esc(r.cons[ch].source) + (r.cons[ch].date ? ', ' + esc(r.cons[ch].date) : '') + '</span></dd>').join('') +
    '<dt>Do not call</dt><dd>' + (r.cons.dnc.on ? '<span class="pill p-stop">On the list</span><span class="sub2">' + esc(r.cons.dnc.reason) + (r.cons.dnc.date ? ', ' + esc(r.cons.dnc.date) : '') + '</span>' : '<span class="pill p-neutral">Not on your list</span>') + '</dd>' +
    '<dt>National registry</dt><dd><span class="sub2">' + esc(r.cons.registry || 'Not connected') + '</span></dd></dl>' +
    (r.consLog.length ? '<ul class="cp-acts">' + r.consLog.map(x => '<li><span class="cp-when">' + esc(cpIst(x.at)) + '</span><span>' + esc(x.text) + '</span></li>').join('') + '</ul>' : '');
  const callsHtml = r.calls.length ? r.calls.map(c => {
    const k = cpChecks(c);
    return '<article class="cp-call"><div class="cp-call-h"><b>' + esc(cpCallWhen(c)) + '</b><span>' + outcomeMark(c.outcome) + '</span><span class="sub2">' + esc(langName(c.lang)) + (c.dur ? ', ' + esc(c.dur) : '') + '</span></div>' +
      (c.summary ? '<p>' + esc(c.summary) + '</p>' : '') +
      (k ? '<p class="sub2">' + CP_CHECKS.map(([id, w]) => esc(w) + ': ' + (k[id].s === 'bad' ? '<span class="cp-bad">' + esc(k[id].w.toLowerCase()) + '</span>' : esc(k[id].w.toLowerCase()))).join('. ') + '.</p>' : '') +
      (c.log ? '<ol class="cp-tr">' + c.log.map(e => e.t === 'note' ? '<li class="cp-tr-n"><span class="mono">' + mmss(Math.round(e.at || 0)) + '</span><span>' + esc(e.text) + '</span></li>'
        : '<li class="cp-tr-' + e.who + '"><span class="mono">' + mmss(Math.round(e.at || 0)) + '</span><span><b>' + esc(e.who === 'agent' ? CONFIG.agentVoiceName : c.name.split(' ')[0]) + '</b> <span lang="' + esc(e.lang || c.lang || 'en') + '">' + esc(e.text) + '</span></span></li>').join('') + '</ol>' : none('Only the summary was kept for this call.')) +
      '</article>';
  }).join('') + cpAudioNote() : none('No calls with this customer.');
  const msgsHtml = r.msgs.length ? '<ul class="cp-msgs">' + r.msgs.map(m => '<li><span class="cp-when">' + esc(m.when) + '</span><span><b>' + (m.channel === 'sms' ? 'SMS' : 'WhatsApp') + ', ' + esc((TEMPLATES[m.kind] || {}).name || m.kind) + '</b>' + (m.text ? '<span class="cp-msg-t">' + msgHtml(m.text) + '</span>' : '') + '</span></li>').join('') + '</ul>' : none('No messages sent.');
  const notesHtml = r.notes.length ? '<ul class="cp-acts">' + r.notes.map(n => '<li><span class="cp-when">' + esc(cpIst(n.at) || n.at || '') + '</span><span><b>' + esc(n.by || '') + '</b> ' + esc(n.text) + '</span></li>').join('') + '</ul>' : none('No notes.');
  const payHtml = r.pays.length ? '<ul class="cp-acts">' + r.pays.map(x => '<li><span class="cp-when">' + esc(cpIst(x.at) || x.at || '') + '</span><span>' + esc([x.ref ? 'Reference ' + x.ref : '', x.method, x.amount ? inr(x.amount) : x.premium ? inr(x.premium) : '', x.by ? 'recorded by ' + x.by : ''].filter(Boolean).join(', ')) + '</span></li>').join('') + '</ul>' : none('No payment recorded.');
  const actHtml = r.acts.length ? '<ul class="cp-acts">' + r.acts.map(a => '<li><span class="cp-when">' + esc(cpIst(a.at)) + '</span><span><b>' + esc(a.user) + '</b>' + (a.role ? ' <span class="sub2">' + esc(cpRoleWord(a.role)) + '</span>' : '') + ' ' + esc(a.text) + '</span></li>').join('') + '</ul>' : none('Nothing recorded for this customer yet.');
  return '<section class="cp-sec" aria-labelledby="cpRecH">' +
    '<div class="cp-sec-h"><div><h2 id="cpRecH">Records for one customer</h2><p class="cp-lead">Everything held about one customer in one place, ready for a customer’s request for their data or a dispute: the data ' + esc(CONFIG.agentVoiceName) + ' was given, every call with its transcript, messages, consent, notes, payments and your team’s activity. The export is made by the server and recorded in the Activity log.</p></div>' +
      '<div class="cp-tools" data-errhost><label for="cpRecPick">Customer</label><select id="cpRecPick">' + list.map(x => '<option value="' + esc(x.no) + '"' + (x.no === p.no ? ' selected' : '') + '>' + esc(x.name) + ', ' + esc(x.no) + '</option>').join('') + '</select>' +
      '<button type="button" class="btn" id="cpRecCsv" data-cprec="' + esc(p.no) + '">Export this record</button></div></div>' +
    '<div class="cp-rec">' +
      '<div class="cp-rec-a">' + sec('Policy data shown to ' + CONFIG.agentVoiceName, null, '<dl class="cp-kv">' + cpPolicyFacts(p).map(f => '<dt>' + esc(f[0]) + '</dt><dd>' + esc(f[1]) + '</dd>').join('') + '</dl>') +
        sec('Consent', null, consHtml) + sec('Notes', r.notes.length, notesHtml) + sec('Payments', r.pays.length, payHtml) + '</div>' +
      '<div class="cp-rec-b">' + sec('Calls', r.calls.length, callsHtml) + sec('Messages', r.msgs.length, msgsHtml) + sec('Activity', r.acts.length, actHtml) + '</div>' +
    '</div></section>';
}

/* ---------- 5. Complaints and incidents ---------- */
const CP_KINDS = [['complaint', 'Complaint'], ['wrong_figure', 'Wrong figure spoken'], ['wrong_person', 'Wrong person reached'], ['other', 'Other']];
function cpIncidents() { return (S.compliance && S.compliance.incidents) || { rows: [], counts: { all: 0 }, routing: '' }; }
function cpPartIncidents() {
  const inc = cpIncidents(), list = inc.rows, pols = cpPolicies().slice().sort((a, b) => a.name.localeCompare(b.name));
  const f = S.ui.cpForm || {};
  const mayMove = can('complaintUpdate');
  const STATE_TONE = { open: 'p-warm', in_progress: 'p-neutral', resolved: 'p-won' };
  return '<section class="cp-sec" aria-labelledby="cpIncH">' +
    '<div class="cp-sec-h"><div><h2 id="cpIncH">Complaints and incidents</h2><p class="cp-lead">Complaints from customers, and anything that went wrong on a call, such as a wrong figure spoken or the wrong person reached. Each entry is kept against the customer, goes to your administrator as a task and is in the Activity log.</p></div></div>' +
    '<div class="cp-inc">' +
      '<div class="cp-inc-l"><h3 id="cpIncListH">Logged so far <span class="cp-n">' + list.length + '</span></h3>' +
        (list.length ? '<ul class="cp-incs" id="cpIncList" aria-labelledby="cpIncListH">' + list.map(x => '<li data-cpinc="' + esc(x.id) + '" data-errhost><div class="cp-inc-h"><span class="pill ' + (STATE_TONE[x.state] || 'p-warm') + '">' + esc(x.kind) + ', ' + esc(x.stateWord) + '</span><span class="nm">' + esc(x.name) + '</span><span class="cp-when">' + esc(x.when) + '</span></div><p>' + esc(x.what) + '</p>' +
          '<p class="sub2">Logged by ' + esc(x.by) + '. With ' + esc(x.assignedTo) + '.' + (x.lastNote ? ' Latest note: ' + esc(x.lastNote) : '') + '</p>' +
          (mayMove && x.state !== 'resolved' ? '<div class="cp-inc-a">' + (x.state === 'open' ? '<button type="button" class="cp-link" data-cpmove="' + esc(x.id) + '" data-cpto="in_progress">Mark in progress</button>' : '') + '<button type="button" class="cp-link" data-cpmove="' + esc(x.id) + '" data-cpto="resolved">Mark resolved</button></div>' : '') +
          ((S.calls || []).some(c => c.policyNo && c.policyNo === x.policyNo) ? '<button type="button" class="cp-link" data-logopen="' + esc(x.policyNo) + '">See the call</button>' : '') + '</li>').join('') + '</ul>'
          : '<p class="empty-note" id="cpIncList"><b>Nothing logged yet.</b> Use the form to record a complaint or an incident against a customer.</p>') +
        '<p class="cp-live1">' + esc(inc.routing) + '</p>' +
      '</div>' +
      '<form class="cp-form" id="cpIncForm" novalidate data-errhost><h3>Log a complaint or incident</h3>' +
        '<div class="cp-f"><label for="cpIncCust">Customer</label><select id="cpIncCust"><option value="">Choose a customer</option>' + pols.map(x => '<option value="' + esc(x.no) + '"' + (x.no === f.cust ? ' selected' : '') + '>' + esc(x.name) + ', ' + esc(x.no) + '</option>').join('') + '</select></div>' +
        '<div class="cp-f"><label for="cpIncKind">Kind</label><select id="cpIncKind">' + CP_KINDS.map(k => '<option value="' + k[0] + '"' + (k[0] === (f.kind || 'complaint') ? ' selected' : '') + '>' + esc(k[1]) + '</option>').join('') + '</select></div>' +
        '<div class="cp-f"><label for="cpIncWhat">What happened</label><textarea id="cpIncWhat" rows="4" maxlength="1000">' + esc(f.what || '') + '</textarea></div>' +
        '<p class="sub2">Logged as ' + esc(currentUser().name) + '.</p>' +
        '<div class="cp-f-a"><button type="submit" class="btn btn-primary" id="cpIncSubmit">Log it</button></div>' +
      '</form>' +
    '</div>' +
  '</section>';
}

/* ---------- The view ---------- */
const CP_PARTS = [['script', 'The script'], ['consent', 'Consent register'], ['checks', 'Checks on calls'], ['record', 'Customer record'], ['incidents', 'Complaints and incidents']];
function cpSummary() {
  const states = cpStates(), nApproved = states.filter(s => s.approved).length;
  const calls = cpCalls(), exc = calls.filter(c => c.exception).length;
  const counts = (S.compliance && S.compliance.consent && S.compliance.consent.counts) || { dnc: 0, gap: 0 };
  const inc = cpIncidents().counts || { all: 0 };
  const item = (part, fig, label, sub) => '<li><button type="button" class="cp-sum-b" data-cppart="' + part + '"><span class="fig">' + fig + '</span><span class="cp-sum-l">' + esc(label) + '</span>' + (sub ? '<span class="sub2">' + esc(sub) + '</span>' : '') + '</button></li>';
  return '<ul class="cp-sum" aria-label="Summary">' +
    item('script', nApproved + ' of ' + states.length, 'Script languages approved', nApproved === states.length && states.length ? states.map(s => s.name).join(', ') : 'Draft until your compliance lead approves') +
    item('checks', exc, exc === 1 ? 'Call with an exception' : 'Calls with an exception', calls.length + (calls.length === 1 ? ' call checked' : ' calls checked')) +
    item('consent', counts.dnc, 'On the do-not-call list', counts.gap + ' with consent not supplied') +
    item('incidents', inc.all, inc.all === 1 ? 'Complaint or incident' : 'Complaints and incidents', (inc.open || 0) + (inc.in_progress || 0) ? ((inc.open || 0) + (inc.in_progress || 0)) + ' not yet resolved' : '') +
  '</ul>';
}
function renderCompliance() {
  const v = $('#view-compliance'); if (!v || !S) return;
  const part = CP_PARTS.some(x => x[0] === S.ui.cpPart) ? S.ui.cpPart : 'script';
  const u = cpUser();
  const body = part === 'consent' ? cpPartConsent() : part === 'checks' ? cpPartChecks() : part === 'record' ? cpPartRecord() : part === 'incidents' ? cpPartIncidents() : cpPartScript();
  v.innerHTML =
    '<div class="view-head"><div><h1>Script and consent</h1><div class="muted">For your compliance lead: what ' + esc(CONFIG.agentVoiceName) + ' may say, who agreed to be contacted and how, and what was checked on every call.' +
      (u.role === 'posp' ? ' You see your own customers only.' : '') + ' Times are ' + esc(CONFIG.callingWindow.tzLabel) + '.</div></div></div>' +
    cpSummary() +
    '<nav class="cp-nav" aria-label="Script and consent sections">' + CP_PARTS.map(x => '<button type="button" data-cppart="' + x[0] + '" aria-pressed="' + (x[0] === part) + '">' + esc(x[1]) + '</button>').join('') + '</nav>' +
    '<div class="cp-body" id="cpBody">' + body + '</div>';
}

/* ---------- events ---------- */
document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('button'); if (!t || t.disabled || !S) return;
  if (t.dataset.cppart) { S.ui.cpPart = t.dataset.cppart; renderCompliance(); const b = $('.cp-nav [data-cppart="' + t.dataset.cppart + '"]'); if (b) b.focus({ preventScroll: true }); return; }
  if (t.dataset.cpapprove) { cmd('script.approve', { lang: t.dataset.cpapprove, version: t.dataset.cpversion }, { el: t, ok: langName(t.dataset.cpapprove) + ' script version ' + t.dataset.cpversion + ' approved.' }); return; }
  if (t.dataset.cpconsf) { S.ui.cpConsF = t.dataset.cpconsf; renderCompliance(); const b = $('[data-cpconsf="' + t.dataset.cpconsf + '"]'); if (b) b.focus(); return; }
  if (t.dataset.cpmove) { cmd('complaints.update', { id: t.dataset.cpmove, state: t.dataset.cpto }, { el: t }); return; }
  switch (t.id) {
    case 'cpScriptCsv': liveSaveText(cpScriptCsv(), 'ria-script.csv'); break;
    case 'cpConsCsv': liveDownload('/api/export/consent', t, 'consent-register.csv'); break;
    case 'cpRecCsv': {
      const no = t.dataset.cprec;
      cmd('records.export', { policyNo: no }, { el: t, then: r => { if (r && r.csv) liveSaveText(r.csv, 'customer-record-' + no + '.csv'); } });
      break;
    }
  }
});
document.addEventListener('submit', e => {
  if (!e.target || e.target.id !== 'cpIncForm') return;
  e.preventDefault();
  const kind = $('#cpIncKind').value, cust = $('#cpIncCust').value, what = $('#cpIncWhat').value;
  S.ui.cpForm = { cust, kind, what };
  const p = getPolicy(cust);
  if (!p) { liveShowError($('#cpIncSubmit'), 'Choose the customer this is about.'); return; }
  cmd('complaints.raise', { policyNo: cust, kind, text: what }, { el: $('#cpIncSubmit'), keepTyped: 'cpIncWhat', then: () => { S.ui.cpForm = { cust: '', kind, what: '' }; }, ok: 'Logged against ' + p.name + '.' });
});
document.addEventListener('change', e => {
  const t = e.target; if (!t || !S) return;
  if (t.id === 'cpLangSel') { S.ui.cpLang = t.value; renderCompliance(); const s = $('#cpLangSel'); if (s) s.focus(); }
  else if (t.id === 'cpRecPick') { S.ui.cpRec = t.value; renderCompliance(); const s = $('#cpRecPick'); if (s) s.focus(); }
});
