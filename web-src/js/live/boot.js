/* =====================================================================
   Live mode: start-up. Who is signed in (GET /api/me), then the state, then the
   live updates. Without a session the sign-in screen shows instead.
   ===================================================================== */
async function liveStart() {
  LIVE.booted = false;
  await liveRefresh();
  siHide();
  hdBarLoad(); // the Halley Desk top bar: only for a person signed in through the shared sign-in
  LIVE.booted = true;
  /* signed out by the server while typing: the same person gets their open form and their words back */
  const kept = LIVE.kept; LIVE.kept = null;
  const back = kept && LIVE.user && kept.who === LIVE.user.id;
  if (back) Object.assign(S.ui, kept.ui);
  showTab(back ? kept.ui.tab : shellTabFromHash() || S.ui.tab || 'renewals');
  liveRenderAll();
  if (back) { liveRestore(kept.snap); toast('Signed in again. What you were typing is back; it is not saved yet.'); }
  liveConnect();
  if (S.live && S.live.simulator) RV.load(); // the recorded voice pack, when this server has one
}
async function liveBoot() {
  try {
    const me = await api('GET', '/api/me');
    LIVE.user = me.user;
    if (me.user && me.user.mustChangePassword) { siPasswordForm(me.user); return; }
    await liveStart();
  } catch (e) {
    if (e.code === 'signed_out') siSignInForm('');
    else if (e.code === 'password_change_required') siPasswordForm(LIVE.user);
    else siSignInForm(e.message);
  }
}
liveBoot();
