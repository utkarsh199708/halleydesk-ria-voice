/* =====================================================================
   Live mode: small pieces every screen shares. The signed-in person in the rail
   with Sign out; one plain line on what is not connected; the languages Ria may
   speak, in words.
   ===================================================================== */
/* 'English and Tamil', 'English, Tamil and Hindi' */
function liveLangWords() {
  const a = liveLangs().map(l => l.name);
  if (!a.length) return 'English';
  return a.length < 2 ? a[0] : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
}
function liveLangDraft(code) { const l = (S.langs || []).find(x => x.code === code); return !!(l && l.status === 'draft'); }
/* Where messages go: said once, plainly, beside the message templates. */
function liveMsgNote() {
  if (S.demo) return ''; // demo mode says once, in the rail, that nothing is dialled or sent
  const c = S.connections || {}, wa = c.whatsapp, sms = c.sms;
  const off = [];
  if (wa && !wa.real) off.push('WhatsApp: ' + lowerFirst(wa.detail).replace(/\.$/, ''));
  if (sms && !sms.real && !(wa && !wa.real && wa.detail === sms.detail)) off.push('SMS: ' + lowerFirst(sms.detail).replace(/\.$/, ''));
  return off.length ? '<p class="sub2 sc-note lv-conn">' + esc(off.join('. ') + '.') + '</p>' : '';
}
/* The signed-in person, in the rail, in place of the demo's "Working as" control. */
function renderUserBox() {
  const box = $('#userBox'); if (!box || !S) return;
  const u = S.user;
  const html = '<div class="lv-who"><span class="lv-who-n">' + esc(u.name) + '</span><span class="tm-sees">' + esc(tmRoleWord(u.role)) + '. ' + (u.can.seeAll ? 'Sees every customer.' : 'Sees own customers only.') + '</span></div>' +
    '<button type="button" class="btn btn-sm lv-out" id="btnSignOut">Sign out</button>';
  if (box.innerHTML !== html) box.innerHTML = html;
}
/* One chip under the calling hours: how calls are made. */
function renderConnChip() {
  const c = $('#connChip'); if (!c || !S) return;
  const calls = (S.connections || {}).calls || { ok: false, detail: 'not connected' };
  const sim = S.live && S.live.simulator;
  const txt = S.demo ? 'Demo mode: calls are simulated and no message is sent' : sim ? 'Calls are simulated: nobody is dialled' : calls.ok ? 'Calls connected' : 'Calls not connected';
  c.title = calls.detail || '';
  c.innerHTML = '<span class="dot ' + (calls.ok && !sim ? 'ok' : 'warn') + '" aria-hidden="true"></span><span>' + esc(txt) + '</span>';
}

/* Why nobody can start a call just now, in words ('' when a call may start): all calling stopped by the
   administrator, or outside the calling hours. The server checks again on every call. */
function liveCallBlock() {
  if (CONFIG.callingPaused && CONFIG.callingPaused.on) return 'All calling is stopped';
  /* demo calls taken in this browser dial nobody: the calling hours do not stop them (the call record says so) */
  if (!inCallingWindow() && !(typeof lkBrowser === 'function' && lkBrowser() && S.demo)) return 'Outside calling hours';
  return '';
}
/* While Rules ask for approved scripts, Ria calls only in a language whose script is approved at its current version. */
function liveLangApproved(code) {
  if (!CONFIG.languages || CONFIG.languages.requireApproval === false) return true;
  return ((S.script && S.script.states) || []).some(x => x.lang === code && x.approved);
}
function liveUnapprovedNote() {
  const off = liveLangs().filter(l => !liveLangApproved(l.code));
  if (!off.length) return '';
  return '<p class="lv-block" role="status">' + esc(CONFIG.agentVoiceName) + ' calls only in a language whose script is approved. Not approved yet: ' + esc(off.map(l => l.name).join(', ')) + '. ' +
    (can('approveScript') ? 'Approve it on Script and consent.' : 'Your administrator approves it on Script and consent.') + '</p>';
}
function liveCallBlockNote() {
  const b = liveCallBlock(); if (!b) return '';
  const words = b === 'Outside calling hours'
    ? 'Outside calling hours (' + windowLabel() + '). Start AI call comes back when they open; nothing is dialled until then.'
    : 'All calling is stopped' + (CONFIG.callingPaused.reason ? ': ' + CONFIG.callingPaused.reason : '') + '. Start AI call comes back when an administrator starts calling again.';
  return '<p class="lv-block" role="status">' + esc(words) + '</p>';
}

/* Escape closes the small inline form the person is in (Cancel), and puts them back where they were. */
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !S || !e.target || !e.target.closest) return;
  const f = e.target.closest('.ld-form, .lv-form'); if (!f) return;
  const c = f.querySelector('[data-ldcancel], [data-scdnccancel], [data-ruundocancel], [data-givecancel]');
  if (c) { e.preventDefault(); c.click(); }
});
