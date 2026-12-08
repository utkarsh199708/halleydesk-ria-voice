/* =====================================================================
   Live mode: the Rules screen. Every change is one rules.update command (or
   pilot.setComparisonGroup, rules.restoreDefaults); the screen re-draws from the
   rules the server then holds, so nothing is kept in this browser. The renewal
   list is loaded through POST /api/import; the files go out through
   /api/export/<name>. Only an administrator may change anything here; other
   roles see the rules read only.
   ===================================================================== */
const RU = { lastImport: null, importing: false };
const LANG_RULE_NOTE = 'A language Ria speaks needs a language pack. Translations other than English and Tamil are drafts until a native speaker and your compliance lead approve them on the Script and consent screen.';

function ruRow(title, help, control) { return '<div class="ru-row"><div class="ru-what"><h3>' + title + '</h3><p>' + help + '</p></div><div class="ru-ctl" data-errhost>' + control + '</div></div>'; }

/* ---------- the renewal list: load a file, and what happened to the last one ---------- */
function ruImportReport() {
  const r = RU.lastImport;
  const last = (S.imports || [])[0];
  if (r && r.refused) {
    return '<div class="ru-report ru-refused" id="ruReport" role="status"><div class="ru-rep-h"><span class="pill p-stop">Not loaded</span><b>' + esc(r.file) + '</b></div><p>' + esc(r.error) + '</p>' +
      (r.rejectsUrl ? '<div class="ru-rep-a" data-errhost><button type="button" class="btn btn-sm" id="ruRejects" data-url="' + esc(r.rejectsUrl) + '">Download rejected rows</button></div>' : '') +
      '<p class="sub2">The list loaded before is still in use.</p></div>';
  }
  if (r && r.summary) {
    const s = r.summary;
    const fig = (n, label, tone) => '<div class="ru-rf"><span class="fig">' + grp(n) + '</span><span class="ru-rf-k">' + (tone ? '<span class="pill ' + tone + '">' + label + '</span>' : label) + '</span></div>';
    return '<div class="ru-report" id="ruReport" role="status"><div class="ru-rep-h"><b>' + esc(s.file) + '</b><span class="sub2">Loaded ' + esc(r.at) + (r.inserted != null ? ', ' + grp(r.inserted) + ' new, ' + grp(r.updated || 0) + ' updated' : '') + '</span></div>' +
      '<div class="ru-rfigs">' + fig(s.loaded, 'Loaded') + fig(s.rejected, 'Rejected', s.rejected ? 'p-stop' : '') + fig(s.outside, 'Outside ' + s.windowDays + ' days') + fig(s.warnings, 'Loaded with a warning', s.warnings ? 'p-warm' : '') + fig(s.dnc, 'Do not call') + '</div>' +
      (s.notes && s.notes.length ? '<ul class="ru-rnotes">' + s.notes.map(n => '<li>' + esc(n) + '</li>').join('') + '</ul>' : '') +
      ((r.warnings || []).length ? reportTable([], r.warnings) : '') +
      '<div class="ru-rep-a" data-errhost>' + (r.rejectsUrl ? '<button type="button" class="btn btn-sm" id="ruRejects" data-url="' + esc(r.rejectsUrl) + '">Download rejected rows</button><span class="sub2">The rows not loaded, each with the reason.</span>' : '<span class="sub2">Every row in the file was loaded.</span>') + '</div></div>';
  }
  if (last) {
    return '<div class="ru-report" id="ruReport"><div class="ru-rep-h"><b>' + esc(last.file) + '</b><span class="sub2">Loaded ' + esc(istLong(last.at)) + ' by ' + esc(last.by) + '</span></div>' +
      '<p class="sub2">' + grp(last.loaded) + ' loaded (' + grp(last.inserted) + ' new, ' + grp(last.updated) + ' updated), ' + grp(last.rejected) + ' rejected, ' + grp(last.outside) + ' outside the window, ' + grp(last.dnc) + ' do not call.' + (last.hasRejects ? ' The rejected rows can be downloaded right after a load.' : '') + '</p></div>';
  }
  return '';
}
function ruSourceSection() {
  const ok = can('import');
  return '<section class="ru-sec" id="ruList"><h2>Renewal list</h2>' +
    '<div class="ru-row"><div class="ru-what"><h3>' + (S.policies.length ? grp(S.policies.length) + (S.policies.length === 1 ? ' policy' : ' policies') + ' on the list' : 'No policies yet') + '</h3><p>' +
      'Load a CSV file from your policy system. A policy already on the list is updated and keeps its calls and leads; a file never takes anyone off the do-not-call list. Files of up to 5 MB.' + (ok ? '' : ' Only an administrator can load a list.') + '</p></div>' +
    '<div class="ru-ctl" data-errhost><div class="ru-inline"><input type="file" id="ruFile" accept=".csv,text/csv,text/plain" hidden>' + (ok ? '<button type="button" class="btn btn-primary" id="ruImport"' + (RU.importing ? ' disabled' : '') + '>' + (RU.importing ? 'Loading…' : 'Load a CSV file') + '</button>' : '') + '<button type="button" class="btn" id="ruTemplate">Get the template</button></div></div></div>' +
    '<p class="ru-phone">Phone numbers show as 98XXX XX417 on every screen and in every file. The full number is kept encrypted on the server and is passed only to the dialler and the message sender.</p>' +
    ruImportReport() + '</section>';
}
/* the template's columns are the server's; the two example rows use made-up values */
function ruTemplateCsv() {
  const d1 = addDays(TODAY, 6), d2 = addDays(TODAY, 19), d0 = addDays(TODAY, -8);
  const ex = {
    no: ['EXAMPLE-0001', 'EXAMPLE-0002'], name: ['Example Customer One', 'Example Customer Two'], title: ['Ms', 'Mr'], phone: ['', ''], lang: ['Tamil', 'English'],
    vehicle: ['Hatchback 1.2L Petrol', 'Motorcycle 125cc'], reg: ['TN 00 XX 0001', 'TN 00 XX 0002'], insurer: ['Insurer A', 'Insurer B'], expiry: [localDateIso(d1), localDateIso(d2)],
    last: ['18500', '1500'], renewal: ['19200', '1650'], ncb: ['35', '20'], idv: ['420000', '58000'], agent: ['Example Agent', 'Example Agent'], dnc: ['N', 'N'],
    status: ['not contacted', 'reminder sent'], lastContact: ['', localDateIso(d0)], cCall: ['y', 'y'], wa: ['y', 'n'], cSms: ['y', 'y'],
    q1ins: ['Insurer B', ''], q1prem: ['18400', ''], q2ins: ['Insurer C', ''], q2prem: ['17900', '']
  };
  const cols = IMPORT_COLUMNS();
  const line = r => r.map(cpCsvCell).join(',');
  return '﻿' + [line(cols.map(c => c.head))].concat([0, 1].map(i => line(cols.map(c => (ex[c.k] || ['', ''])[i])))).join('\r\n');
}
function ruDataOut() {
  const ok = can('export');
  const item = (name, title, help, n) => '<div class="ru-out"><div><h3>' + title + '</h3><p>' + help + '</p></div><div data-errhost><button type="button" class="btn" data-export="' + name + '"' + (ok && n ? '' : ' disabled') + '>Download</button></div></div>';
  return '<section class="ru-sec" id="ruDataOut"><h2>Data out</h2><p class="ru-note">Files your policy system can read back: one row each, times in IST with the +05:30 offset, UTF-8, with spreadsheet formulas switched off. The server makes each file with what you may see, and records every download in the Activity log.' + (ok ? '' : ' Your role cannot download these files.') + '</p>' +
    '<div class="ru-outs">' +
      item('outcomes', 'Outcome file', grp(S.calls.length) + (S.calls.length === 1 ? ' call' : ' calls') + ': call ID, time, policy, outcome code, payment link and status, messages sent, the checks passed and the next action.', S.calls.length) +
      item('leads', 'Leads', grp(S.leads.length) + (S.leads.length === 1 ? ' lead' : ' leads') + ': state, owner, who is handling it, premium to collect, payment status and the next action.', S.leads.length) +
      item('renewals', 'Renewals', grp(S.policies.length) + (S.policies.length === 1 ? ' policy' : ' policies') + ': status, owner, premium to collect, days left, and why Ria is not calling where she is not.', S.policies.length) +
    '</div></section>';
}

/* ---------- languages ---------- */
function ruLanguages(admin) {
  const ls = S.langs || [], on = ls.filter(l => l.enabled), def = (CONFIG.languages || {}).default || 'en';
  const needOk = (CONFIG.languages || {}).requireApproval !== false;
  const approved = code => ((S.script && S.script.states) || []).some(x => x.lang === code && x.approved);
  const unapproved = on.filter(l => !approved(l.code));
  const dis = admin ? '' : ' disabled';
  return '<section class="ru-sec" id="ruLangs"><h2>Languages</h2><p class="ru-note">' + esc(LANG_RULE_NOTE) + ' Ria starts each call in the customer\'s preferred language when it is switched on here, otherwise in the first language below, and follows the customer if they switch.</p>' +
    '<div class="table-wrap ru-langs"><table><thead><tr><th>Language</th><th>Wording</th><th>Ria speaks it</th></tr></thead><tbody>' +
    ls.map(l => '<tr data-rulang="' + esc(l.code) + '"><td><span class="nm">' + esc(l.name) + '</span> <span class="sub2" lang="' + esc(l.code) + '">' + esc(l.nativeName) + '</span></td>' +
      '<td>' + (l.status === 'reviewed' ? '<span class="pill p-neutral">Reviewed</span>' : '<span class="pill p-warm">Draft translation</span>') + '</td>' +
      '<td data-errhost><label class="ru-check"><input type="checkbox" data-rulangon="' + esc(l.code) + '"' + (l.enabled ? ' checked' : '') + (admin && !(l.enabled && on.length === 1) ? '' : ' disabled') + '> ' + (l.enabled ? 'On' : 'Off') + (l.code === def ? '<span class="sub2"> First language</span>' : '') + '</label>' +
        (l.enabled ? '<div class="sub2">' + (approved(l.code) ? 'Script approved' : needOk ? 'Script not approved, so not used yet' : 'Script not approved') + '</div>' : '') + '</td></tr>').join('') +
    '</tbody></table></div>' +
    ruRow('Approved script only', 'With this on, ' + esc(CONFIG.agentVoiceName) + ' speaks a language on calls and in messages only while its script is approved at the current version on the Script and consent screen. A language that is switched on but not approved is not used.' +
        (needOk && unapproved.length ? ' Not approved now: ' + esc(unapproved.map(l => l.name).join(', ')) + '.' : ''),
      '<label class="ru-check"><input type="checkbox" id="ruLangApproval"' + (needOk ? ' checked' : '') + dis + '> ' + (needOk ? 'On' : 'Off') + '</label>') +
    ruRow('First language', 'Used when the customer\'s preferred language is not switched on.', '<label class="sr-only" for="ruLangDef">First language</label><select id="ruLangDef"' + dis + '>' + on.map(l => '<option value="' + esc(l.code) + '"' + (l.code === def ? ' selected' : '') + '>' + esc(l.name) + '</option>').join('') + '</select>') +
    '</section>';
}

/* ---------- the do-not-call list ---------- */
function ruDncSection() {
  const dnc = S.policies.filter(p => p.dnc);
  const may = can('undoDnc'), f = S.ui.ruForm;
  return '<section class="ru-sec" id="ruDnc"><h2>Do-not-call list</h2><p class="ru-note">' + (dnc.length ? dnc.length + (dnc.length === 1 ? ' customer is' : ' customers are') + ' on the list. Nobody contacts them: no calls or messages from Ria or the team, on any channel.' + (may ? ' Undo takes a customer off the list, for example when they ask to be called again; you give the reason and it is recorded in the Activity log.' : ' Only an administrator can take a customer off the list.') : 'No customers are on the list.') + '</p>' +
    (dnc.length ? '<div class="table-wrap ru-dnc"><table><thead><tr><th>Customer</th><th>Policy</th><th>Why</th><th>Owner</th>' + (may ? '<th><span class="sr-only">Actions</span></th>' : '') + '</tr></thead><tbody>' +
      dnc.slice(0, 50).map(p => '<tr data-rudnc="' + esc(p.no) + '"><td><span class="nm">' + esc(p.name) + '</span><div class="sub2">' + esc(p.phone) + '</div></td><td class="nw mono">' + esc(p.no) + '</td><td>' + esc(p.dncReason || 'Customer asked not to be contacted. ' + dncRule(p.agent)) + '</td><td class="nw">' + esc(p.agent) + '</td>' +
        (may ? '<td class="nw" data-errhost>' + (f && f.kind === 'undo' && f.no === p.no
          ? '<div class="lv-form"><label for="ruUndoWhy">Why</label><input id="ruUndoWhy" class="search" type="text" maxlength="300" placeholder="What the customer said, and when"><div class="lv-fa"><button type="button" class="btn btn-sm btn-primary" data-ruundosave="' + esc(p.no) + '">Take off the list</button><button type="button" class="ld-link" data-ruundocancel="1">Cancel</button></div></div>'
          : '<button type="button" class="btn btn-sm" data-ruundo="' + esc(p.no) + '" aria-label="' + esc('Take ' + p.name + ' off the do-not-call list') + '">Undo</button>') + '</td>' : '') + '</tr>').join('') +
      '</tbody></table></div>' + (dnc.length > 50 ? '<p class="ru-note">And ' + (dnc.length - 50) + ' more in the renewals file under Data out.</p>' : '') : '') +
    '</section>';
}

/* ---------- Stop all calling: one switch for the administrator, a bar on every screen while it is on ---------- */
function ruStopSection(admin) {
  const p = CONFIG.callingPaused || { on: false };
  const n = CONFIG.agentVoiceName;
  const state = p.on
    ? '<p class="ru-stop-st"><span class="pill p-warm">Calling is stopped</span>' + (p.by ? ' <span class="sub2">by ' + esc(p.by) + (p.at ? ', ' + esc(tmWhenLower(p.at)) : '') + '</span>' : '') + '</p>' + (p.reason ? '<p class="ru-stop-why">Reason: ' + esc(p.reason) + '</p>' : '')
    : '<p class="ru-stop-st"><span class="pill p-won">Calling runs</span> <span class="sub2">' + esc(n) + ' calls and sends messages as the rules below say.</span></p>';
  const ctl = !admin ? (p.on ? '<p class="sub2">Only an administrator can start calling again.</p>' : '')
    : p.on
      ? '<div class="ru-stop-f"><button type="button" class="btn btn-primary" id="ruResume">Start calling again</button></div>'
      : '<div class="ru-stop-f lv-form"><label for="ruStopWhy">Reason, shown to everyone</label><input id="ruStopWhy" class="search" type="text" maxlength="300" autocomplete="off" placeholder="For example: insurer prices changing today">' +
        '<div class="lv-fa"><button type="button" class="btn btn-danger" id="ruStopAll">Stop all calling</button></div></div>';
  return '<section class="ru-sec ru-stop" id="ruStop" tabindex="-1"><h2>Stop all calling</h2>' +
    ruRow('Calls and messages', 'Stops every call and message to customers at once, whatever else the rules say: nothing is dialled and nothing is sent until calling is started again. Calls already in progress finish. Your team can still work leads and tasks.', '<div class="ru-stop-c">' + state + ctl + '</div>') +
    '</section>';
}

/* ---------- the comparison group ---------- */
const HOLDOUT_CHOICES = [0, 10, 20, 30, 50];
function ruPilot(admin) {
  const v = Number(CONFIG.holdoutPct) || 0, n = S.policies.filter(p => p.holdout).length;
  /* With outcome events on, a policy's group is reported to the Halley Desk dashboard once, when it is final; these
     two are empty with outcome events off, and the screen is then as it always was. */
  const mine = p => p.assignment && p.assignment.endDate === p.expiry;
  const waiting = S.policies.filter(p => mine(p) && p.assignment.group === null).length;
  const reported = S.policies.some(p => mine(p) && p.assignment.group);
  return '<section class="ru-sec" id="ruPilot"><h2>Pilot measurement</h2>' + ruRow('Comparison group', 'A share of the list that Ria does not call, picked evenly by policy number, so a pilot can be judged against customers your desk handles as usual. Both groups are counted the same way on the dashboard: a renewal that is paid.' +
    (v || n ? ' Now ' + n + (n === 1 ? ' policy is' : ' policies are') + ' in the comparison group.' : '') +
    (reported ? ' A policy already counted on the Halley Desk dashboard keeps its group when the share changes; a new share applies to the policies not counted yet.' : '') +
    (waiting ? ' ' + waiting + (waiting === 1 ? ' policy waits' : ' policies wait') + ' to be counted on the Halley Desk dashboard until the share is confirmed, or until Ria first calls them. Confirm the share, even None, so that every policy on the list is counted.' : ''),
    '<label class="sr-only" for="ruHoldout">Comparison group share</label><select id="ruHoldout"' + (admin ? '' : ' disabled') + '>' + HOLDOUT_CHOICES.map(c => '<option value="' + c + '"' + (c === v ? ' selected' : '') + '>' + (c ? c + '% of the list' : 'None') + '</option>').join('') + '</select>' +
    (waiting && admin ? ' <button type="button" class="btn btn-sm" id="ruHoldoutConfirm">Confirm the share</button>' : '')) + '</section>';
}

function renderRules() {
  const v = $('#view-rules'); if (!v || !S) return;
  const admin = can('rules');
  const dis = admin ? '' : ' disabled';
  const me = currentUser();
  const days = CONFIG.cadenceDays.slice().sort((a, b) => b - a);
  const m = moneyRules();
  const facts = CONFIG.facts || { company: '', plans: '', offerTerms: '', neverPromise: '' };
  const most = CONFIG.cadenceDays.length * CONFIG.maxAttempts;
  const insKeys = Object.keys(CONFIG.insurers);
  const people = (S.team || []).filter(x => x.role !== 'admin').map(x => x.name);
  const opt = (sel, withNone) => (withNone ? '<option value=""' + (!sel ? ' selected' : '') + '>No backup</option>' : '') + people.map(n => '<option value="' + esc(n) + '"' + (n === sel ? ' selected' : '') + '>' + esc(n) + ', ' + esc((CONFIG.team[n] || {}).role || '') + '</option>').join('');
  const locked = [
    ['Says she is an AI assistant', 'In the first sentence of every call.'],
    ['Says the call may be recorded', 'Before any personal detail is spoken.'],
    ['Confirms who she is speaking to', 'No policy detail is shared until the customer confirms their name.'],
    ['Checks the do-not-call list', 'Before every dial. A customer who asks to stop is added during the call.'],
    ['Never takes card numbers, OTPs or passwords', 'Payment is only by a link sent to WhatsApp or SMS.'],
    ['Quotes only supplied figures', 'Premiums and alternative quotes come from the call data. She does not estimate or negotiate.'],
    ['Calls only inside calling hours', 'Never before 9 AM or after 9 PM India time, whatever the calling hours above say.']
  ];
  const moneyIn = (id, label, val, pre, suf) => '<label class="ru-fig" data-errhost><span class="ru-fig-k">' + label + '</span><span class="ru-fig-in">' + (pre ? '<span class="ru-affix">' + pre + '</span>' : '') +
    '<input class="search ru-text" id="' + id + '" type="text" inputmode="decimal" autocomplete="off" placeholder="Not set" value="' + (val == null ? '' : esc(String(val))) + '"' + dis + '>' + (suf ? '<span class="ru-affix">' + suf + '</span>' : '') + '</span></label>';
  v.innerHTML =
    '<div class="view-head"><div><h1>Rules</h1><div class="muted">How ' + esc(CONFIG.agentVoiceName) + ' works for ' + esc(CONFIG.brokerName) + '. Changes apply straight away to the schedule and to new calls, and each one is kept in the Activity log.</div></div></div>' +
    (admin ? '' : '<p class="ru-ro" id="ruReadOnly"><span class="ru-ro-k">Read only.</span> Only an administrator can change these rules. You are signed in as ' + esc(me.name) + ' (' + esc(ROLE_WORDS[me.role] || me.role) + ').</p>') +
    '<div class="ru-wrap' + (admin ? '' : ' ru-locked-view') + '">' + ruStopSection(admin) + ruSourceSection() + contractSection() + ruDataOut() +
    '<section class="ru-sec"><h2>Reminders</h2>' +
      ruRow('Reminder days', esc(CONFIG.agentVoiceName) + ' calls this many days before the policy expires. Each call is followed by a message. Now set to ' + esc(days.join(', ')) + ' days before expiry.',
        '<div class="ru-days" role="group" aria-label="Reminder days">' + CADENCE_CHOICES.map(d => '<button type="button" data-rule-day="' + d + '" aria-pressed="' + (days.indexOf(d) >= 0) + '"' + dis + '>' + d + '</button>').join('') + '</div>') +
    '</section>' +
    '<section class="ru-sec"><h2>Limits</h2>' +
      ruRow('Attempts per reminder', 'How many times ' + esc(CONFIG.agentVoiceName) + ' tries a customer who does not pick up, and how long she waits between tries.',
        '<div class="ru-inline"><div class="ru-step" role="group" aria-label="Attempts per reminder"><button type="button" data-rule-att="-1" aria-label="Fewer attempts"' + (CONFIG.maxAttempts <= 1 || !admin ? ' disabled' : '') + '>−</button><span class="fig" id="ruAtt">' + CONFIG.maxAttempts + '</span><button type="button" data-rule-att="1" aria-label="More attempts"' + (CONFIG.maxAttempts >= 5 || !admin ? ' disabled' : '') + '>+</button></div>' +
        '<label class="ru-lab" for="ruGap">hours apart</label><select id="ruGap"' + dis + '>' + GAP_CHOICES.map(g => '<option value="' + g + '"' + (g === CONFIG.retryGapHours ? ' selected' : '') + '>' + g + '</option>').join('') + '</select></div>') +
      ruRow('Most calls to one customer per cycle', 'Every attempt counts, answered or not. Once a customer reaches this number ' + esc(CONFIG.agentVoiceName) + ' stops calling them until the next renewal. Your reminder days and attempts allow up to ' + most + (most === 1 ? ' call' : ' calls') + '.',
        '<div class="ru-step" role="group" aria-label="Most calls to one customer per cycle"><button type="button" data-rule-cycle="-1" aria-label="Fewer calls"' + (CONFIG.maxCallsPerCycle <= 1 || !admin ? ' disabled' : '') + '>−</button><span class="fig" id="ruCycle">' + CONFIG.maxCallsPerCycle + '</span><button type="button" data-rule-cycle="1" aria-label="More calls"' + (CONFIG.maxCallsPerCycle >= 15 || !admin ? ' disabled' : '') + '>+</button></div>') +
    '</section>' +
    '<section class="ru-sec"><h2>Calling hours</h2>' +
      ruRow('Hours', esc(CONFIG.agentVoiceName) + ' only dials inside these hours (' + esc(CONFIG.callingWindow.tzLabel) + '). They can be set between 9 AM and 9 PM. Outside them nothing is dialled; a call waits for the next opening. Confirm the hours with your compliance lead.',
        '<div class="ru-inline"><label class="sr-only" for="ruStart">From</label><select id="ruStart"' + dis + '>' + timeChoices(CONFIG.callingWindow.start) + '</select><span class="ru-lab">to</span><label class="sr-only" for="ruEnd">To</label><select id="ruEnd"' + dis + '>' + timeChoices(CONFIG.callingWindow.end) + '</select></div>') +
    '</section>' +
    '<section class="ru-sec"><h2>Handover</h2>' +
      ruRow('Owner first', 'When a customer asks for a person, ' + esc(CONFIG.agentVoiceName) + ' offers the call to the customer\'s own owner first, with a summary of what was said. The owner is never changed by a handover.', '<span class="ru-val">Always on</span>') +
      ruRow('Backup', 'Takes the handover when the owner is marked away, and gets it as an urgent task when nobody accepts it in time. Now ' + esc(CONFIG.transferBackup || 'no backup, so the renewal desk') + '.',
        '<label class="sr-only" for="ruBackup">Backup</label><select id="ruBackup"' + dis + '>' + opt(CONFIG.transferBackup, true) + '</select>') +
      ruRow('Wait before it becomes a task', 'If nobody accepts the handover in this time, it becomes an urgent task for the backup and the owner stays the owner. Now ' + CONFIG.handoverWaitSecs + ' seconds.',
        '<div class="ru-inline"><label class="sr-only" for="ruWait">Seconds to wait</label><select id="ruWait"' + dis + '>' + WAIT_CHOICES.map(s2 => '<option value="' + s2 + '"' + (s2 === CONFIG.handoverWaitSecs ? ' selected' : '') + '>' + s2 + '</option>').join('') + '</select><span class="ru-lab">seconds</span></div>') +
      ruRow('Renewal desk', 'Takes the handover when the owner and the backup are both busy, and for customers whose owner is not on the team.',
        '<label class="sr-only" for="ruDesk">Renewal desk</label><select id="ruDesk"' + dis + '>' + opt(CONFIG.transferDesk, false) + '</select>') +
    '</section>' +
    '<section class="ru-sec" id="ruMoney"><h2>Your figures</h2><p class="ru-note">Your own figures. The dashboard uses them for brokerage and for calls that carry no measured usage; they are empty until you fill them in.</p>' +
      '<div class="ru-figs">' + moneyIn('ruMoneyBrok', 'Brokerage', m.brokeragePct, '', '% of premium') + moneyIn('ruMoneyMin', 'Cost per connected minute', m.costPerMinute, '₹', '') + moneyIn('ruMoneyFee', 'Fixed monthly or pilot fee', m.pilotFee, '₹', '') + '</div>' +
    '</section>' +
    '<section class="ru-sec"><h2>Names</h2>' +
      ruRow('Broker name', esc(CONFIG.agentVoiceName) + ' introduces herself as calling on behalf of this name, and messages are signed with it. A new name returns the approved scripts to draft.',
        '<label class="sr-only" for="ruBroker">Broker name</label><input class="search ru-text" id="ruBroker" type="text" maxlength="48" value="' + esc(CONFIG.brokerName) + '"' + dis + '>') +
      ruRow('Insurer names', 'The insurers your list names. Change a name here if the file uses a short code.',
        '<div class="ru-names">' + insKeys.map((k, i) => '<label class="sr-only" for="ruIns' + esc(k) + '">Insurer ' + (i + 1) + ' of ' + insKeys.length + '</label><input class="search ru-text" id="ruIns' + esc(k) + '" data-rule-ins="' + esc(k) + '" type="text" maxlength="48" value="' + esc(CONFIG.insurers[k]) + '"' + dis + '>').join('') + '</div>') +
    '</section>' +
    '<section class="ru-sec" id="ruFacts"><h2>Fact sheet</h2><p class="ru-note">What ' + esc(CONFIG.agentVoiceName) + ' may claim about the broker, kept here for your records. Calls do not read it yet: what she says still comes from the approved script and the call data.</p>' +
      ruRow('Company', 'The company as she names it, for example the licence and line of business.',
        '<label class="sr-only" for="ruFactCompany">Company</label><input class="search ru-text" id="ruFactCompany" data-rule-fact="company" type="text" maxlength="2000" value="' + esc(facts.company || '') + '"' + dis + '>') +
      ruRow('Plans', 'Which plans and insurers are offered.',
        '<label class="sr-only" for="ruFactPlans">Plans</label><input class="search ru-text" id="ruFactPlans" data-rule-fact="plans" type="text" maxlength="2000" value="' + esc(facts.plans || '') + '"' + dis + '>') +
      ruRow('Offer terms', 'Prices, discounts and payment: payment is by link only.',
        '<label class="sr-only" for="ruFactOffer">Offer terms</label><input class="search ru-text" id="ruFactOffer" data-rule-fact="offerTerms" type="text" maxlength="2000" value="' + esc(facts.offerTerms || '') + '"' + dis + '>') +
      ruRow('Never promise', 'What she must never promise, for example same-day policy issue.',
        '<label class="sr-only" for="ruFactNever">Never promise</label><input class="search ru-text" id="ruFactNever" data-rule-fact="neverPromise" type="text" maxlength="2000" value="' + esc(facts.neverPromise || '') + '"' + dis + '>') +
    '</section>' +
    ruLanguages(admin) + ruPilot(admin) + (can('team') ? ruTeamSection() : '') +
    '<section class="ru-sec"><h2>Always on</h2><p class="ru-note">These protect the customer and the broker. They cannot be switched off.</p>' +
      '<ul class="ru-locked">' + locked.map(l => '<li><span class="ru-tick" aria-hidden="true"></span><div><b>' + l[0] + '</b><span>' + l[1] + '</span></div></li>').join('') + '</ul>' +
    '</section>' + ruDncSection() +
    '<div class="ru-foot" data-errhost><p>' + esc((S.rulesInfo && S.rulesInfo.footnote) || '') + '</p>' +
      (admin ? '<button type="button" class="btn" id="ruReset"' + (S.rulesInfo && S.rulesInfo.changed ? '' : ' disabled') + '>Restore defaults</button>' : '') + '</div>' +
    '</div>';
  if (can('team') && !LIVE.users && !LIVE.usersLoading) ruLoadUsers();
}

/* ---------- changes: one patch each, sent to the server ---------- */
function ruPatch(patch, el, ok) { return cmd('rules.update', patch, { el, ok }); }
function ruMoneyPatch(id, value) {
  const keys = { ruMoneyBrok: 'brokeragePct', ruMoneyMin: 'costPerMinute', ruMoneyFee: 'pilotFee' };
  const m = moneyRules(); const out = { brokeragePct: m.brokeragePct, costPerMinute: m.costPerMinute, pilotFee: m.pilotFee };
  out[keys[id]] = String(value).trim() === '' ? null : String(value).trim();
  return { money: out };
}
async function ruImportFile(file, btn) {
  if (file.size > 5 * 1024 * 1024) { liveShowError(btn, 'That file is larger than 5 MB. Split it into smaller files and load them one after another.'); return; }
  const buf = await file.arrayBuffer();
  const b = new Uint8Array(buf);
  const has = (...sig) => sig.every((x, i) => b[i] === x);
  let error = '';
  if (!b.length) error = 'The file is empty.';
  else if (has(0x50, 0x4B, 0x03, 0x04)) error = 'This is an Excel workbook (.xlsx), not a CSV file. In Excel choose File, Save As, and pick "CSV UTF-8 (Comma delimited)", then load that file.';
  else if (has(0xD0, 0xCF, 0x11, 0xE0)) error = 'This is an older Excel workbook (.xls), not a CSV file. In Excel choose File, Save As, and pick "CSV UTF-8 (Comma delimited)", then load that file.';
  else if (has(0x25, 0x50, 0x44, 0x46)) error = 'This is a PDF, not a CSV file. Export the renewal list from your policy system as CSV.';
  let text = '';
  if (!error) {
    try { text = new TextDecoder(has(0xFF, 0xFE) ? 'utf-16le' : has(0xFE, 0xFF) ? 'utf-16be' : 'utf-8', { fatal: true }).decode(b); }
    catch (e) { error = 'The file is not saved as UTF-8 text, so names with accents or Tamil letters would come out wrong. In Excel choose Save As, "CSV UTF-8 (Comma delimited)", and load that file.'; }
  }
  if (error) { RU.lastImport = { refused: true, file: file.name, error }; renderRules(); return; }
  RU.importing = true; renderRules();
  try {
    const r = await api('POST', '/api/import', { csv: text.replace(/^﻿/, ''), fileName: file.name });
    const res = r.result || {};
    RU.lastImport = res.ok === false ? { refused: true, file: file.name, error: res.error, rejectsUrl: res.rejectsUrl } :
      { summary: res.summary, warnings: res.warnings, inserted: res.inserted, updated: res.updated, rejectsUrl: res.rejectsUrl, at: istLong(Date.now()) };
    RU.importing = false;
    await liveRefresh();
    if (res.ok !== false && res.summary) toast(grp(res.summary.loaded) + (res.summary.loaded === 1 ? ' policy' : ' policies') + ' loaded from ' + file.name + (res.summary.rejected ? ', ' + grp(res.summary.rejected) + ' rejected.' : '.'));
  } catch (e) {
    RU.importing = false; renderRules();
    liveShowError($('#ruImport'), e.message);
  }
}

document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('#view-rules button'); if (!t || t.disabled || !S) return;
  const d = t.dataset;
  if (d.ruleDay) {
    const n = Number(d.ruleDay), cur = CONFIG.cadenceDays.slice(), i = cur.indexOf(n);
    if (i >= 0) cur.splice(i, 1); else cur.push(n);
    ruPatch({ cadenceDays: cur }, t); return;
  }
  if (d.ruleAtt) { ruPatch({ maxAttempts: CONFIG.maxAttempts + Number(d.ruleAtt) }, t); return; }
  if (d.ruleCycle) { ruPatch({ maxCallsPerCycle: CONFIG.maxCallsPerCycle + Number(d.ruleCycle) }, t); return; }
  if (d.export) { liveDownload('/api/export/' + d.export, t); return; }
  if (d.ruundo) { S.ui.ruForm = { kind: 'undo', no: d.ruundo }; renderRules(); const w = $('#ruUndoWhy'); if (w) w.focus(); return; }
  if (d.ruundocancel) { S.ui.ruForm = null; renderRules(); return; }
  if (d.ruundosave) { const w = $('#ruUndoWhy'); cmd('dnc.undo', { policyNo: d.ruundosave, reason: w ? w.value : '' }, { el: t, keepTyped: 'ruUndoWhy', then: () => { S.ui.ruForm = null; } }); return; }
  switch (t.id) {
    case 'ruImport': { const f = $('#ruFile'); if (f) { f.value = ''; f.click(); } break; }
    case 'ruTemplate': liveSaveText(ruTemplateCsv(), 'renewal-list-template.csv'); break;
    case 'ruRejects': liveDownload(d.url, t, 'rejected-rows.csv'); break;
    case 'ruStopAll': { const w = $('#ruStopWhy'); const why = w ? w.value.trim() : '';
      if (!why) { liveShowError(t, 'Write the reason, so your team knows why calling stopped.'); if (w) w.focus(); break; }
      cmd('rules.update', { callingPaused: true, callingPausedReason: why }, { el: t, keepTyped: 'ruStopWhy', ok: 'All calling is stopped.' }); break; }
    case 'ruResume': cmd('rules.update', { callingPaused: false }, { el: t, ok: 'Calling has started again.' }); break;
    case 'ruReset': cmd('rules.restoreDefaults', {}, { el: t, ok: 'Rules restored to their defaults. Your figures are kept.' }); break;
    case 'ruHoldoutConfirm': cmd('pilot.setComparisonGroup', { pct: Number(CONFIG.holdoutPct) || 0 }, { el: t, ok: 'Share confirmed. Every policy on the list is now counted in its group.' }); break;
  }
});
document.addEventListener('change', e => {
  const t = e.target; if (!t || !S || !t.closest || !t.closest('#view-rules')) return;
  if (t.id === 'ruFile') { if (t.files && t.files[0]) ruImportFile(t.files[0], $('#ruImport')); return; }
  if (!can('rules') && !/^ruTeam|^ruAdd/.test(t.id || '') && !(t.dataset && t.dataset.teamrole)) return;
  if (t.id === 'ruStart' || t.id === 'ruEnd') { ruPatch({ callingWindow: { start: $('#ruStart').value, end: $('#ruEnd').value } }, t, 'Calling hours saved.'); return; }
  if (t.id === 'ruGap') { ruPatch({ retryGapHours: Number(t.value) }, t); return; }
  if (t.id === 'ruBackup') { ruPatch({ transferBackup: t.value }, t); return; }
  if (t.id === 'ruWait') { ruPatch({ handoverWaitSecs: Number(t.value) }, t); return; }
  if (t.id === 'ruDesk') { ruPatch({ transferDesk: t.value }, t); return; }
  if (t.id === 'ruBroker') { ruPatch({ brokerName: t.value }, t, 'Broker name saved.'); return; }
  if (/^ruMoney/.test(t.id)) { ruPatch(ruMoneyPatch(t.id, t.value), t, 'Saved. The dashboard uses your figure.'); return; }
  if (t.dataset && t.dataset.ruleIns) { const ins = {}; ins[t.dataset.ruleIns] = t.value; ruPatch({ insurers: ins }, t); return; }
  if (t.dataset && t.dataset.ruleFact) { const f = Object.assign({}, CONFIG.facts || {}); f[t.dataset.ruleFact] = t.value; ruPatch({ facts: f }, t, 'Fact saved.'); return; }
  if (t.dataset && t.dataset.rulangon) {
    const code = t.dataset.rulangon, cur = (CONFIG.languages.enabled || []).slice(), i = cur.indexOf(code);
    if (t.checked && i < 0) cur.push(code); if (!t.checked && i >= 0) cur.splice(i, 1);
    const def = cur.indexOf(CONFIG.languages.default) >= 0 ? CONFIG.languages.default : cur[0];
    ruPatch({ languages: { enabled: cur, default: def } }, t, langName(code) + (t.checked ? ' switched on.' : ' switched off.'));
    return;
  }
  if (t.id === 'ruLangApproval') { ruPatch({ languages: { requireApproval: t.checked } }, t, t.checked ? 'Only approved scripts are used now.' : 'Scripts are used without approval.'); return; }
  if (t.id === 'ruLangDef') { ruPatch({ languages: { enabled: (CONFIG.languages.enabled || []).slice(), default: t.value } }, t); return; }
  if (t.id === 'ruHoldout') { cmd('pilot.setComparisonGroup', { pct: Number(t.value) }, { el: t }); return; }
});
