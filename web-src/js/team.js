/* =====================================================================
   People, roles, ownership, the handover bar and the Activity screen.
   - Who is working: the signed-in person (S.user, from the server).
   - Handover bar: a slim bar above every screen with Accept; the server turns an
     unaccepted handover into an urgent task when its time runs out.
   - Activity: every action a person takes and every call Ria makes, as the server
     recorded it, shown in #view-activity.
   Local helpers carry the tm- prefix. Times are shown in India time and labelled IST.
   ===================================================================== */
const TM = { lastHoHtml: '' };
const TM_ROLE_WORD = { admin: 'Administrator', desk: 'Renewal desk', posp: 'POSP', ai: 'AI assistant', system: 'Automatic', customer: 'Customer' };

/* ---------- Time in India, whatever the computer's zone ---------- */
function tmOff() { return (CONFIG.callingWindow && CONFIG.callingWindow.utcOffsetMin != null) ? CONFIG.callingWindow.utcOffsetMin : 330; }
function tmParts(ms) { const d = new Date(ms + tmOff() * 60000); return { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds() }; }
function tmMs(at) { return typeof at === 'number' ? at : Date.parse(at); }
function tmPad(n) { return String(n).padStart(2, '0'); }
function tmClock(at) { const t = tmParts(tmMs(at)); return fmtTime(t.h, t.mi) + ' IST'; }
function tmDayWord(at) {
  const t = tmParts(tmMs(at)), n = tmParts(Date.now());
  const k = Math.round((Date.UTC(n.y, n.mo, n.d) - Date.UTC(t.y, t.mo, t.d)) / 86400000);
  return k === 0 ? 'Today' : k === 1 ? 'Yesterday' : t.d + ' ' + MON[t.mo];
}
function tmWhen(at) { return tmDayWord(at) + ', ' + tmClock(at); }
function tmWhenLower(at) { const w = tmDayWord(at); return (/^(Today|Yesterday)$/.test(w) ? w.toLowerCase() : 'on ' + w) + ' at ' + tmClock(at); }

/* ---------- Who is working ---------- */
function tmMember(name) { return ((S && S.team) || []).find(m => m.name === name) || null; }
function tmAdminName() { return (CONFIG.admin && CONFIG.admin.name) || 'the administrator'; }
function tmRoleOf(name) {
  const m = tmMember(name); if (m) return m.role;
  const r = (CONFIG.team[name] || {}).role || '';
  return /\bPOSP\b/i.test(r) ? 'posp' : 'desk';
}
function tmRoleWord(role) { return TM_ROLE_WORD[role] || role || ''; }
function tmPeople() { return ((S && S.team) || []).map(m => m.name); }
function currentUser() { const u = S && S.user; return u ? { name: u.name, role: u.role } : { name: '', role: '' }; }
/* What the person's role allows, as the server told it. The server checks every action again. */
function can(action) { const c = S && S.user && S.user.can; return !!(c && c[action]); }
/* The server sends only what the person may see, so everything on screen is theirs to see. */
function seesPolicy(p) { return !!p; }
function tmSeesLead(l) { return !!l; }
function tmSeesNo() { return true; }
/* Nothing is recorded in the browser: the server writes every Activity entry. */
function audit() { return null; }
function tmAway(name) { const m = tmMember(name); return !!(m && m.away); }
function tmBackupFor(owner) {
  const ok = n => n && n !== owner && tmMember(n) && !tmAway(n);
  if (ok(CONFIG.transferBackup)) return CONFIG.transferBackup;
  if (ok(CONFIG.transferDesk)) return CONFIG.transferDesk;
  const alt = tmPeople().find(n => ok(n) && tmRoleOf(n) === 'desk');
  return alt || CONFIG.transferBackup || CONFIG.transferDesk || owner;
}
function transferTarget(p) { const o = p && p.agent; return !o || !tmMember(o) || tmAway(o) ? tmBackupFor(o) : o; }
function tmWaitSecs() { const n = Number(CONFIG.handoverWaitSecs); return n > 0 ? n : 60; }
function tmWaitWords(s) { s = s == null ? tmWaitSecs() : s; return s < 120 ? s + ' seconds' : Math.round(s / 60) + ' minutes'; }

/* ---------- Activity kinds ---------- */
function tmCustomerName(no) {
  if (!no || !S) return '';
  const p = getPolicy(no); if (p) return p.name;
  const l = (S.leads || []).find(x => x.policyNo === no); return l ? l.name : '';
}
const TM_KIND = [
  ['call', 'Calls by Ria', /^call$/], ['handover', 'Handovers', /handover/], ['inbound', 'Customer replies', /inbound|reply/],
  ['note', 'Notes', /note/], ['owner', 'Owner changes', /reassign|owner/], ['lost', 'Marked lost', /lost|reopen/],
  ['pause', 'Ria paused or resumed', /pause|resume/], ['payment', 'Payments', /pay/], ['task', 'Tasks', /task|callback/],
  ['complaint', 'Complaints', /complaint|incident/], ['dnc', 'Do-not-call', /dnc|do.not.call|consent/], ['rule', 'Rules', /rule|script/],
  ['list', 'Lists loaded', /import|list/], ['export', 'Exports', /export/], ['message', 'Messages', /message/], ['away', 'Who is in', /away/],
  ['team', 'Team and accounts', /team|user|account|password/], ['sign', 'Sign-ins', /sign|login|logout|session/]
];
function tmKind(action) { const k = TM_KIND.find(x => x[2].test(action)); return k ? k[0] : 'other'; }
function tmKindWord(k) { const x = TM_KIND.find(y => y[0] === k); return x ? x[1] : 'Other'; }

/* ---------- Handover bar: a slim bar above every screen ---------- */
function tmHoBar() {
  let bar = $('#hoBar');
  if (!bar) {
    const stage = $('.stage'), main = $('#main'); if (!stage || !main) return null;
    bar = document.createElement('div'); bar.id = 'hoBar'; bar.className = 'ho-bar'; bar.hidden = true;
    bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', 'Handovers waiting');
    stage.insertBefore(bar, main);
    const live = document.createElement('div'); live.id = 'hoLive'; live.className = 'sr-only'; live.setAttribute('aria-live', 'polite'); stage.insertBefore(live, main);
  }
  return bar;
}
function tmHoLeft(h) { return Math.max(0, Math.ceil((Date.parse(h.expiresAt) - Date.now()) / 1000)); }
function tmHoLeftWords(h) { const s = tmHoLeft(h); return s > 0 ? 'Goes to ' + h.backup + ' as an urgent task in ' + mmss(s) : 'Going to ' + h.backup + ' as an urgent task'; }
function renderHandovers() {
  const bar = tmHoBar(); if (!bar || !S) return;
  const list = (S.handovers || []).filter(h => h.status === 'waiting');
  if (!list.length) { bar.hidden = true; bar.innerHTML = ''; TM.lastHoHtml = ''; return; }
  const me = currentUser().name;
  const row = h => {
    const p = getPolicy(h.policyNo); const d = p ? daysLeft(p) : null; const r = tmRoleOf(h.target);
    return '<div class="ho-item" data-ho="' + esc(h.id) + '" data-errhost>' +
      '<span class="pill p-warm ho-st">' + (h.target === me ? 'Handover for you' : 'Handover waiting') + '</span>' +
      '<span class="ho-cust"><b>' + esc(h.name) + '</b> asked for a person</span>' +
      '<span class="ho-for">For ' + esc(h.target) + ', ' + (r === 'posp' ? '<abbr title="Point of sales person">POSP</abbr>' : esc(tmRoleWord(r).toLowerCase())) + '</span>' +
      (d != null ? '<span class="ho-days' + (d <= 7 ? ' ho-soon' : '') + '">' + (d <= 0 ? 'Expires today' : d === 1 ? '1 day left' : d + ' days left') + '</span>' : '') +
      '<span class="ho-left" data-holeft="' + esc(h.id) + '">' + esc(tmHoLeftWords(h)) + '</span>' +
      (can('accept') ? '<button type="button" class="btn btn-sm btn-primary ho-accept" data-hoaccept="' + esc(h.id) + '">Accept</button>' : '') + '</div>';
  };
  const shown = list.slice(0, 3);
  const html = shown.map(row).join('') + (list.length > 3 ? '<p class="ho-more">' + (list.length - 3) + ' more waiting. Each one becomes an urgent task if nobody accepts it.</p>' : '');
  const key = html.replace(/<span class="ho-left"[^>]*>[^<]*<\/span>/g, '');
  if (key !== TM.lastHoHtml) { bar.innerHTML = html; TM.lastHoHtml = key; const live = $('#hoLive'); if (live) live.textContent = 'Handover waiting: ' + shown.map(h => h.name).join(', ') + '.'; }
  bar.hidden = false;
}
setInterval(() => { if (!S) return; $$('[data-holeft]').forEach(el => { const h = (S.handovers || []).find(x => x.id === el.dataset.holeft); if (h) el.textContent = tmHoLeftWords(h); }); }, 1000);

/* ---------- Activity screen ---------- */
function tmActivityRows() {
  const per = S.ui.acPerson || 'all', kind = S.ui.acKind || 'all';
  return (S.audit || []).filter(e => (per === 'all' || e.user === per) && (kind === 'all' || tmKind(e.action) === kind));
}
function tmRenderActivityCount() {
  const c = $('#cnt-activity'); if (!c || !S) return;
  const n = (S.audit || []).length; c.textContent = n || '';
}
function renderActivity() {
  const v = $('#view-activity'); if (!v || !S) return;
  const all = S.audit || [];
  const rows = tmActivityRows();
  const people = []; all.forEach(e => { if (people.indexOf(e.user) < 0) people.push(e.user); });
  const kinds = []; all.forEach(e => { const k = tmKind(e.action); if (kinds.indexOf(k) < 0) kinds.push(k); });
  kinds.sort((a, b) => TM_KIND.findIndex(x => x[0] === a) - TM_KIND.findIndex(x => x[0] === b));
  const per = S.ui.acPerson || 'all', kind = S.ui.acKind || 'all';
  /* the role under the name, unless it only repeats the name (Automatic, Ria) */
  const who = e => { const r = e.role === 'posp' ? '<abbr title="Point of sales person">POSP</abbr>' : esc(tmRoleWord(e.role)); return '<div class="nm ac-who">' + esc(e.user) + '</div>' + (r && tmRoleWord(e.role) !== e.user ? '<div class="sub2">' + r + '</div>' : ''); };
  const shown = rows.slice(0, S.ui.acMore ? rows.length : 300);
  const row = e => '<tr data-audit="' + esc(e.id) + '"><td class="nw ac-when"><div>' + esc(tmDayWord(e.at)) + '</div><div class="sub2 mono">' + esc(tmClock(e.at)) + '</div></td>' +
    '<td class="ac-c-who">' + who(e) + '</td>' +
    '<td><div class="ac-kind">' + esc(tmKindWord(tmKind(e.action))) + '</div><div class="ac-text">' + esc(e.text) + '</div></td>' +
    '<td class="ac-c-cust">' + (e.policy ? '<div>' + esc(e.name || tmCustomerName(e.policy)) + '</div><div class="sub2 mono">' + esc(e.policy) + '</div>' : '<span class="sr-only">Not about one customer</span>') + '</td></tr>';
  const focusId = document.activeElement && document.activeElement.id;
  v.innerHTML =
    '<div class="view-head ac-head"><div><h1>Activity</h1>' +
      '<p class="muted ac-lede">Everything people do here and every call ' + esc(CONFIG.agentVoiceName) + ' makes, newest first, with who did it and when (India time). Each person signs in with their own account.' + (can('seeAll') ? '' : ' You see what you did and what happened on your own customers.') + '</p></div>' +
    '<div class="row ac-tools">' +
      '<label class="sr-only" for="acPerson">Show activity by</label><select id="acPerson"><option value="all">Everyone</option>' + people.map(n => '<option value="' + esc(n) + '"' + (per === n ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select>' +
      '<label class="sr-only" for="acKind">Show kind of activity</label><select id="acKind"><option value="all">All activity</option>' + kinds.map(k => '<option value="' + k + '"' + (kind === k ? ' selected' : '') + '>' + esc(tmKindWord(k)) + '</option>').join('') + '</select>' +
      (can('export') ? '<span data-errhost><button type="button" class="btn" id="acExport"' + (all.length ? '' : ' disabled') + '>Export CSV</button></span>' : '') +
    '</div></div>' +
    (rows.length
      ? '<div class="table-wrap"><table class="ac-table"><caption class="sr-only">Activity, newest first</caption><thead><tr><th>When</th><th>Who</th><th>What</th><th>Customer</th></tr></thead><tbody>' + shown.map(row).join('') + '</tbody></table></div>' +
        (shown.length < rows.length ? '<p class="ac-foot"><button type="button" class="btn" id="acMore">Show all ' + grp(rows.length) + ' entries</button></p>' : '')
      : '<p class="empty-note"><b>Nothing to show' + (per !== 'all' || kind !== 'all' ? ' for this choice' : ' yet') + '.</b> Notes, owner changes, payments, handovers, rule changes and every call appear here as they happen.</p>') +
    (can('export') ? '' : '<p class="sub2 ac-foot">Exports are made by the renewal desk or the administrator.</p>');
  if (focusId && /^ac/.test(focusId)) { const el = document.getElementById(focusId); if (el) el.focus(); }
}

/* ---------- Events ---------- */
document.addEventListener('change', e => {
  const t = e.target; if (!t || !t.id || !S) return;
  if (t.id === 'acPerson') { S.ui.acPerson = t.value; renderActivity(); }
  else if (t.id === 'acKind') { S.ui.acKind = t.value; renderActivity(); }
});
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('button'); if (!b || b.disabled || !S) return;
  if (b.dataset.hoaccept) { cmd('handover.accept', { id: b.dataset.hoaccept }, { el: b, ok: 'You have the customer. Add what was agreed as a note on the lead.' }); return; }
  if (b.id === 'acMore') { S.ui.acMore = true; renderActivity(); }
  if (b.id === 'acExport') liveDownload('/api/export/activity', b);
});
