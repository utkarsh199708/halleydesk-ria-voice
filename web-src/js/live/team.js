/* =====================================================================
   Live mode: team and accounts, on the Rules screen, for the administrator.
   A person is an account (email, password, role: /api/users) and a team member
   under the same id (team.add, team.update, team.setAway), so their name can own
   customers. A first password and a reset password are shown once, here, and
   must be changed at the next sign-in.
   ===================================================================== */
const ROLE_CHOICES = [['admin', 'Administrator'], ['desk', 'Renewal desk'], ['posp', 'POSP']];
async function ruLoadUsers() {
  LIVE.usersLoading = true;
  try { const r = await api('GET', '/api/users'); LIVE.users = r.users || []; }
  catch (e) { LIVE.users = null; LIVE.usersError = e.message; }
  finally { LIVE.usersLoading = false; }
  if (S && S.ui.tab === 'rules') { const snap = liveSnapshot(); renderRules(); liveRestore(snap); }
}
function ruUserWords(u) {
  if (!u) return 'No account yet';
  if (u.disabled) return 'Account switched off';
  if (u.lockedUntil && Date.parse(u.lockedUntil) > Date.now()) return 'Locked after wrong passwords';
  if (u.mustChangePassword) return 'Must choose a new password at the next sign-in';
  return u.lastLoginAt ? 'Last signed in ' + tmWhenLower(u.lastLoginAt) : 'Not signed in yet';
}
function ruTeamSection() {
  const users = LIVE.users || [];
  const byId = {}; users.forEach(u => { byId[u.id] = u; });
  const members = (S.team || []).slice();
  /* an account that is not yet a team member (an administrator made with tools/admin.ts, say) */
  users.forEach(u => { if (!members.some(m => m.id === u.id) && !u.disabled) members.push({ id: u.id, name: u.name, role: u.role, title: '', away: false, noMember: true }); });
  const shown = LIVE.shownPassword;
  const row = m => {
    const u = byId[m.id];
    return '<tr data-ruteam="' + esc(m.id) + '"><td><span class="nm">' + esc(m.name) + '</span><div class="sub2">' + esc(m.title || tmRoleWord(m.role)) + '</div></td>' +
      '<td>' + (u ? '<span class="mono">' + esc(u.email) + '</span>' : '') + '<div class="sub2">' + esc(ruUserWords(u)) + '</div>' +
        (shown && shown.id === m.id ? '<div class="lv-pass" role="status">' + esc(shown.words) + ' <span class="mono">' + esc(shown.password) + '</span></div>' : '') + '</td>' +
      '<td data-errhost><label class="sr-only" for="ruTeamRole-' + esc(m.id) + '">Role of ' + esc(m.name) + '</label><select id="ruTeamRole-' + esc(m.id) + '" data-teamrole="' + esc(m.id) + '" data-keep="1">' +
        ROLE_CHOICES.map(r => '<option value="' + r[0] + '"' + (r[0] === m.role ? ' selected' : '') + '>' + r[1] + '</option>').join('') + '</select></td>' +
      '<td class="nw" data-errhost>' + (m.noMember ? '' : '<span class="pill ' + (m.away ? 'p-neutral' : 'p-won') + '">' + (m.away ? 'Away' : 'In') + '</span> <button type="button" class="btn btn-sm btn-ghost" data-away="' + esc(m.id) + '" data-awayto="' + (m.away ? '0' : '1') + '">' + (m.away ? 'Mark in' : 'Mark away') + '</button>') + '</td>' +
      '<td class="nw" data-errhost>' + (u ? '<button type="button" class="btn btn-sm" data-resetpw="' + esc(m.id) + '">Reset password</button>'
        : !m.noMember ? (S.ui.ruGive === m.id
          ? '<div class="lv-form ru-give"><label for="ruGiveEmail">Email for ' + esc(m.name) + '</label><input id="ruGiveEmail" class="search" type="email" maxlength="254" autocomplete="off">' +
            '<div class="lv-fa"><button type="button" class="btn btn-sm btn-primary" data-givesave="' + esc(m.id) + '">Make the account</button><button type="button" class="ld-link" data-givecancel="1">Cancel</button></div></div>'
          : '<button type="button" class="btn btn-sm" data-give="' + esc(m.id) + '" aria-label="' + esc('Give ' + m.name + ' an account') + '">Give an account</button>') : '') + '</td></tr>';
  };
  const f = S.ui.ruAdd || {};
  return '<section class="ru-sec" id="ruTeam"><h2>Team and accounts</h2><p class="ru-note">Each person signs in with their own account. Their name owns customers and leads; their role decides what they may do. A POSP sees only their own customers.</p>' +
    (LIVE.users == null ? '<p class="sub2">' + esc(LIVE.usersError || 'Loading the accounts…') + '</p>' : '') +
    '<div class="table-wrap ru-team"><table><thead><tr><th>Person</th><th>Account</th><th>Role</th><th>Today</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>' + members.map(row).join('') + '</tbody></table></div>' +
    '<form class="lv-form ru-add" id="ruAddForm" novalidate data-errhost><h3>Add a person</h3>' +
      '<div class="ru-add-g"><label for="ruAddName">Name<input id="ruAddName" class="search" type="text" maxlength="80" autocomplete="off" value="' + esc(f.name || '') + '"></label>' +
      '<label for="ruAddEmail">Email<input id="ruAddEmail" class="search" type="email" maxlength="254" autocomplete="off" value="' + esc(f.email || '') + '"></label>' +
      '<label for="ruAddRole">Role<select id="ruAddRole">' + ROLE_CHOICES.map(r => '<option value="' + r[0] + '"' + (r[0] === (f.role || 'desk') ? ' selected' : '') + '>' + r[1] + '</option>').join('') + '</select></label>' +
      '<label for="ruAddTitle">Shown under the name<input id="ruAddTitle" class="search" type="text" maxlength="80" placeholder="For example POSP, Tambaram" value="' + esc(f.title || '') + '"></label></div>' +
      '<p class="sub2">A first password is made for the person and shown here once. They choose their own at the first sign-in.</p>' +
      '<div class="lv-fa"><button type="submit" class="btn btn-primary" id="ruAddSave">Add the person</button></div>' +
    '</form></section>';
}
const ruSame = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
function ruHasAccount(id) { return (LIVE.users || []).some(u => u.id === id); }
async function ruAddPerson(btn) {
  const name = $('#ruAddName').value.trim(), email = $('#ruAddEmail').value.trim(), role = $('#ruAddRole').value, title = $('#ruAddTitle').value.trim();
  S.ui.ruAdd = { name, email, role, title };
  liveClearError(btn);
  if (!name) { liveShowError(btn, 'Write the person\'s name.'); $('#ruAddName').focus(); return; }
  if (!email) { liveShowError(btn, 'Write the email address they sign in with.'); $('#ruAddEmail').focus(); return; }
  /* the same name already on the team: names own customers, so it must not be made twice. A renewal owner first
     named in a list (no account yet) gets this account instead; anyone else needs a name that tells them apart. */
  const same = (S.team || []).find(m => ruSame(m.name, name));
  if (same && ruHasAccount(same.id)) { liveShowError(btn, 'There is already a ' + same.name + ' on the team with an account. Use a name that tells them apart, for example with an initial.'); return; }
  if (same) { await ruGiveAccount(same, email, role, title, btn); return; }
  btn.disabled = true;
  let made = null;
  try {
    made = await api('POST', '/api/users', { email, name, role });
    const res = await cmd('team.add', { id: made.user.id, name: made.user.name, role, title: title || undefined }, { at: btn });
    if (!res.ok) { ruAccountMadeAnyway(made, res.error); return; }
    ruShowFirstPassword(made);
    S.ui.ruAdd = null; liveForget(['ruAddName', 'ruAddEmail', 'ruAddTitle']);
    await ruLoadUsers();
    toast(made.user.name + ' can now sign in.');
  } catch (e) { liveShowError(btn, e.message); }
  finally { if (btn.isConnected) btn.disabled = false; }
}
function ruShowFirstPassword(made) {
  LIVE.shownPassword = made && made.password ? { id: made.user.id, password: made.password, words: 'First password, shown only now:' } : null;
}
/* the account exists even though the team step did not finish: its first password must not be lost */
async function ruAccountMadeAnyway(made, err) {
  ruShowFirstPassword(made);
  if (LIVE.shownPassword) LIVE.shownPassword.words = 'The account was made, but ' + lowerFirst((err && err.message) || 'it could not be added to the team.').replace(/\.$/, '') + '. First password, shown only now:';
  await ruLoadUsers();
}
/* A renewal owner named in a list gets an account: one request (POST /api/users/link) makes the account under the
   same name and moves the team entry to it, with one Activity entry; the customers stay with them. */
async function ruGiveAccount(m, email, role, title, btn) {
  btn.disabled = true; liveClearError(btn);
  try {
    const made = await api('POST', '/api/users/link', Object.assign({ memberId: m.id, email, role }, title ? { title } : {}));
    ruShowFirstPassword(made);
    S.ui.ruAdd = null; S.ui.ruGive = null; liveForget(['ruAddName', 'ruAddEmail', 'ruAddTitle', 'ruGiveEmail']);
    await liveRefresh();
    await ruLoadUsers();
    toast(m.name + ' can now sign in, and keeps their customers.');
  } catch (e) { liveShowError(btn, e.message); }
  finally { if (btn.isConnected) btn.disabled = false; }
}
async function ruChangeRole(sel) {
  const id = sel.dataset.teamrole, role = sel.value;
  const hasUser = (LIVE.users || []).some(u => u.id === id), member = (S.team || []).some(m => m.id === id);
  sel.disabled = true; liveClearError(sel);
  try {
    if (hasUser) await api('POST', '/api/users/' + encodeURIComponent(id), { role });
    if (member) { const res = await cmd('team.update', { id, role }, { at: sel }); if (!res.ok) return; }
    else await liveRefresh();
    await ruLoadUsers();
    toast('Role saved.');
  } catch (e) { liveShowError(sel, e.message); }
  finally { if (sel.isConnected) sel.disabled = false; }
}
async function ruResetPassword(btn) {
  const id = btn.dataset.resetpw;
  btn.disabled = true; liveClearError(btn);
  try {
    const r = await api('POST', '/api/users/' + encodeURIComponent(id) + '/password', {});
    LIVE.shownPassword = r.password ? { id, password: r.password, words: 'New password, shown only now:' } : null;
    await ruLoadUsers();
  } catch (e) { liveShowError(btn, e.message); }
  finally { if (btn.isConnected) btn.disabled = false; }
}
document.addEventListener('submit', e => { if (e.target && e.target.id === 'ruAddForm') { e.preventDefault(); ruAddPerson($('#ruAddSave')); } });
document.addEventListener('change', e => { const t = e.target; if (t && t.dataset && t.dataset.teamrole && S) ruChangeRole(t); });
document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('#view-rules button'); if (!t || t.disabled || !S) return;
  if (t.dataset.resetpw) ruResetPassword(t);
  else if (t.dataset.give) { S.ui.ruGive = t.dataset.give; renderRules(); const i = $('#ruGiveEmail'); if (i) i.focus(); }
  else if (t.dataset.givecancel) { S.ui.ruGive = null; renderRules(); }
  else if (t.dataset.givesave) {
    const m = (S.team || []).find(x => x.id === t.dataset.givesave); const i = $('#ruGiveEmail'); const email = i ? i.value.trim() : '';
    if (!m) return;
    if (!email) { liveShowError(t, 'Write the email address they sign in with.'); if (i) i.focus(); return; }
    ruGiveAccount(m, email, m.role === 'admin' ? 'admin' : m.role || 'posp', '', t);
  }
  else if (t.dataset.away) cmd('team.setAway', { id: t.dataset.away, away: t.dataset.awayto === '1' }, { el: t });
});
