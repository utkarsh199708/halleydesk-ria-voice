/* =====================================================================
   Live mode: signing in, choosing a new password when the server asks for one,
   and signing out. Each person has their own account; the role on it decides
   what the screens offer and what the server allows.
   ===================================================================== */
function siShow(html) {
  const app = $('#app'), si = $('#signin');
  if (app) app.hidden = true;
  if (si) si.hidden = false;
  $('#siBody').innerHTML = html;
  const b = $('#siBroker'); if (b) b.textContent = CONFIG.brokerName || '';
  const first = $('#siBody input'); if (first) { try { first.focus(); } catch (e) { /* not focusable */ } }
}
function siHide() { const si = $('#signin'); if (si) si.hidden = true; const app = $('#app'); if (app) app.hidden = false; }
/* "Sign in with Halley Desk" is offered only when the server has said the shared sign-in is on (LIVE.sso, set in
   api()). It is a plain link: the server sends the browser to Halley Desk and back. */
const SI_HD = '<a class="btn btn-primary si-go" id="siHd" href="/auth/hd/login">Sign in with Halley Desk</a>';
function siSignInForm(note) {
  if (LIVE.sso === 'only') {
    siShow('<div class="si-form"><h1 class="si-h">Sign in</h1>' +
      (note ? '<p class="si-note" role="status">' + esc(note) + '</p>' : '') + SI_HD +
      '<p class="sub2 si-help">This product uses your Halley Desk account. Your administrator gives you access there.</p></div>');
    return;
  }
  siShow('<form class="si-form" id="siForm" novalidate data-errhost><h1 class="si-h">Sign in</h1>' +
    (note ? '<p class="si-note" role="status">' + esc(note) + '</p>' : '') +
    (LIVE.sso ? SI_HD + '<p class="si-note si-or">Or with the email and password of your account here:</p>' : '') +
    '<label class="si-l" for="siEmail">Email</label><input class="search si-in" id="siEmail" type="email" autocomplete="username" maxlength="254" required>' +
    '<label class="si-l" for="siPass">Password</label><input class="search si-in" id="siPass" type="password" autocomplete="current-password" maxlength="1024" required>' +
    '<button type="submit" class="btn btn-primary si-go" id="siGo">Sign in</button>' +
    '<p class="sub2 si-help">Your administrator gives you your account. After five wrong passwords in a row the account waits a minute before you can try again.</p></form>');
}
function siPasswordForm(user) {
  siShow('<form class="si-form" id="siPwForm" novalidate data-errhost><h1 class="si-h">Choose your own password</h1>' +
    '<p class="si-note">' + esc((user && user.name ? user.name + ', your' : 'Your') + ' password was set by someone else. Choose a new one before you continue: at least 10 characters, not your email address.') + '</p>' +
    '<label class="si-l" for="siCur">Password you were given</label><input class="search si-in" id="siCur" type="password" autocomplete="current-password" maxlength="1024">' +
    '<label class="si-l" for="siNew">New password</label><input class="search si-in" id="siNew" type="password" autocomplete="new-password" maxlength="1024">' +
    '<label class="si-l" for="siNew2">New password again</label><input class="search si-in" id="siNew2" type="password" autocomplete="new-password" maxlength="1024">' +
    '<button type="submit" class="btn btn-primary si-go" id="siPwGo">Save and continue</button>' +
    '<button type="button" class="ld-link si-out" id="siOut">Sign out</button></form>');
}
/* the server says the session has ended: back to the sign-in screen, whatever was on screen */
function liveSignedOut() {
  liveDisconnect();
  /* what the person was typing (a note, a reason) and the form it was in are kept in this page's memory only, and
     put back when the same person signs in again; nothing is written to the browser's storage */
  if (LIVE.booted && S && LIVE.user) {
    const snap = liveSnapshot();
    if (snap && Object.keys(snap.values).length) LIVE.kept = { who: LIVE.user.id, ui: S.ui, snap };
  }
  LIVE.user = null; LIVE.booted = false; LIVE.users = null; LIVE.shownPassword = null;
  S = null;
  hdBarRemove();
  siSignInForm('You are signed out. Sign in again to continue.');
}
function livePasswordNeeded() { liveDisconnect(); LIVE.booted = false; siPasswordForm(LIVE.user); }
async function liveSignOut(btn) {
  if (btn) btn.disabled = true;
  /* signed in with Halley Desk: the server ends this session and sends the browser to Halley Desk to sign out there */
  if (LIVE.user && LIVE.user.sso) { liveDisconnect(); LIVE.kept = null; location.assign('/auth/hd/logout'); return; }
  try { await api('POST', '/api/logout', {}); } catch (e) { /* signed out anyway */ }
  liveDisconnect(); LIVE.lastEventId = ''; LIVE.user = null; LIVE.booted = false; LIVE.users = null; LIVE.kept = null; S = null;
  siSignInForm('You are signed out.');
}
document.addEventListener('submit', async e => {
  const f = e.target; if (!f || (f.id !== 'siForm' && f.id !== 'siPwForm')) return;
  e.preventDefault();
  if (f.id === 'siForm') {
    const btn = $('#siGo'); btn.disabled = true; liveClearError(btn);
    try {
      const r = await api('POST', '/api/login', { email: $('#siEmail').value.trim(), password: $('#siPass').value });
      LIVE.user = r.user;
      if (r.user.mustChangePassword) { siPasswordForm(r.user); return; }
      await liveStart();
    } catch (err) { liveShowError(btn, err.message); const p = $('#siPass'); if (p) { p.value = ''; p.focus(); } }
    finally { if (btn.isConnected) btn.disabled = false; }
    return;
  }
  const btn = $('#siPwGo'); liveClearError(btn);
  const next = $('#siNew').value, again = $('#siNew2').value;
  if (next !== again) { liveShowError(btn, 'The two new passwords are not the same. Type the new password twice.'); return; }
  btn.disabled = true;
  try {
    const r = await api('POST', '/api/password', { current: $('#siCur').value, next });
    LIVE.user = r.user || LIVE.user;
    await liveStart();
  } catch (err) { liveShowError(btn, err.message); }
  finally { if (btn.isConnected) btn.disabled = false; }
});
document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('button'); if (!t || t.disabled) return;
  if (t.id === 'siOut' || t.id === 'btnSignOut') liveSignOut(t);
});
