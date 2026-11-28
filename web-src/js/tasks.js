/* =====================================================================
   Team tasks. What the broker's own people need to do after Ria's calls:
   handovers, advisor callbacks, payments at risk, numbers to correct,
   do-not-call requests to confirm, customer replies and missed call backs,
   complaints. The server works every task out from a lead, a policy, a reply or
   a complaint (src/core/people/tasks) and groups them; overdue ones come first.
   A POSP sees the tasks on their own customers.
   ===================================================================== */
function tkTasks() { return (S.tasks && S.tasks.list) || []; }
function renderTaskCount() {
  const c = $('#cnt-tasks'); if (!c || !S) return;
  const n = tkTasks().filter(t => !t.done).length; c.textContent = n || '';
}
function tkDueCell(t) {
  if (t.done) return '<div>Done</div><div class="sub2">' + esc(t.done.by ? t.done.by + ', ' : '') + esc(t.done.at ? tmWhen(t.done.at) : '') + '</div>';
  if (t.overdue) return '<span class="pill p-warm tk-over">' + (t.urgent ? 'Urgent' : 'Overdue') + '</span><div class="sub2">' + (t.dueAt ? 'Since ' + esc(tmClock(t.dueAt)) : 'Was due ' + esc(lowerFirst(t.dueWords))) + '</div>';
  return '<div>' + esc(t.dueWords) + '</div>';
}
const TK_GROUPS = [['overdue', 'Overdue', 'Past their time, or a handover nobody took'], ['today', 'Due today', ''], ['later', 'Later', ''], ['done', 'Done', '']];
function renderTasks() {
  const v = $('#view-tasks'); if (!v || !S) return;
  const all = tkTasks(); const seeAll = can('seeAll');
  const who = seeAll ? (S.ui.taskOwner || 'all') : 'all';
  const mine = all.filter(t => who === 'all' || t.owner === who);
  const open = mine.filter(t => !t.done), done = mine.filter(t => t.done);
  const me = currentUser().name;
  const row = t => {
    const acts = [];
    if (t.done) acts.push('<button type="button" class="tk-link" data-taskundo="' + esc(t.id) + '">Reopen</button>');
    else {
      if (t.kind === 'inbound' && t.inId) { const p = getPolicy(t.policyNo); acts.push('<button type="button" class="btn btn-sm" data-inbook="' + esc(t.inId) + '"' + (p && (p.paused || p.dnc) ? ' disabled title="' + esc(CONFIG.agentVoiceName) + ' is paused for this customer"' : '') + '>Book ' + esc(CONFIG.agentVoiceName) + '’s call back</button>'); }
      acts.push('<button type="button" class="btn btn-sm" data-taskdone="' + esc(t.id) + '">Mark done</button>');
    }
    if ((S.calls || []).some(c => c.policyNo && c.policyNo === t.policyNo)) acts.push('<button type="button" class="tk-link" data-logopen="' + esc(t.policyNo) + '">See the call</button>');
    const r = tmRoleOf(t.owner);
    return '<tr class="' + (t.done ? 'tk-done' : '') + (t.overdue ? ' tk-overdue' : '') + '" data-task="' + esc(t.id) + '">' +
      '<td class="nw tk-due">' + tkDueCell(t) + '</td>' +
      '<td><div class="nm">' + esc(t.what) + '</div><div class="sub2">' + esc(t.why) + '</div></td>' +
      '<td><div>' + esc(t.name) + '</div><div class="sub2 mono">' + esc(t.reg || '') + '</div></td>' +
      '<td class="nw"><div>' + esc(t.owner || '') + (t.owner === me ? '<span class="sr-only"> (you)</span>' : '') + '</div><div class="sub2">' + (r === 'posp' ? '<abbr title="Point of sales person">POSP</abbr>' : esc(tmRoleWord(r))) + '</div></td>' +
      '<td class="tk-act" data-errhost>' + acts.join('') + '</td></tr>';
  };
  const group = (title, list, note) => list.length ? '<tr class="tk-sep"><th colspan="5" scope="rowgroup">' + title + '<span class="tk-sep-n">' + list.length + '</span>' + (note ? '<span class="tk-sep-d">' + note + '</span>' : '') + '</th></tr>' + list.map(row).join('') : '';
  const team = (S.team || []).filter(m => m.role !== 'admin' || m.name === me);
  const teamLine = '<section class="tk-team" aria-label="Who is in today"><h2 class="tk-th">Who is in today</h2><ul class="tk-people">' + team.map(m => {
    const may = can('setAwayOthers') || m.name === me;
    return '<li data-errhost><span class="pill ' + (m.away ? 'p-neutral' : 'p-won') + '">' + (m.away ? 'Away' : 'In') + '</span><span class="tk-pn">' + esc(m.name) + '</span><span class="sub2">' + (m.role === 'posp' ? 'POSP' : m.role === 'admin' ? 'administrator' : 'desk') + '</span>' +
      (may ? '<button type="button" class="tk-link" data-away="' + esc(m.id) + '" data-awayto="' + (m.away ? '0' : '1') + '" aria-label="' + esc((m.away ? 'Mark ' + m.name + ' in' : 'Mark ' + m.name + ' away')) + '">' + (m.away ? 'Mark in' : 'Mark away') + '</button>' : '') + '</li>';
  }).join('') + '</ul><p class="sub2 tk-rule">' + esc(LIVE.state && LIVE.state.handoverRule || '') + '</p></section>';
  const focusId = document.activeElement && document.activeElement.id;
  const owners = (S.team || []).map(m => m.name);
  v.innerHTML =
    '<div class="view-head"><div><h1>Team tasks</h1><div class="muted">What your people need to do after ' + esc(CONFIG.agentVoiceName) + '\'s calls and customers\' replies. Each task has one owner, overdue ones come first, and it closes when it is marked done.' + (seeAll ? '' : ' You see the tasks on your own customers.') + '</div></div>' +
    (seeAll ? '<div class="row"><label class="tk-ownk" for="tkOwner">Owner</label><select id="tkOwner"><option value="all"' + (who === 'all' ? ' selected' : '') + '>Everyone</option>' +
      owners.map(n => '<option value="' + esc(n) + '"' + (who === n ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select></div>' : '') + '</div>' +
    teamLine +
    (open.length ? '' : '<p class="empty-note"><b>Nothing waiting for ' + (who === 'all' ? (seeAll ? 'your team' : 'you') : esc(who)) + '.</b> A handover, a price question for an advisor, a customer reply, a wrong number or a payment at risk appears here after a call.</p>') +
    (open.length || done.length
      ? '<div class="table-wrap"><table class="tk-table"><thead><tr><th>Due</th><th>Task</th><th>Customer</th><th>Owner</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>' +
        TK_GROUPS.map(g => group(g[1], (g[0] === 'done' ? done : open.filter(t => t.group === g[0])), g[2])).join('') + '</tbody></table></div>'
      : '');
  if (focusId === 'tkOwner') { const s = $('#tkOwner'); if (s) s.focus(); }
}
document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('#view-tasks button'); if (!t || t.disabled || !S) return;
  if (t.dataset.taskdone) cmd('tasks.markDone', { taskId: t.dataset.taskdone }, { el: t, ok: 'Task marked done.' });
  else if (t.dataset.taskundo) cmd('tasks.reopen', { taskId: t.dataset.taskundo }, { el: t });
  else if (t.dataset.inbook) cmd('tasks.bookCallback', { inboundId: t.dataset.inbook }, { el: t, ok: CONFIG.agentVoiceName + '’s call back is booked.' });
  else if (t.dataset.away) cmd('team.setAway', { id: t.dataset.away, away: t.dataset.awayto === '1' }, { el: t });
});
document.addEventListener('change', e => { if (e.target && e.target.id === 'tkOwner' && S) { S.ui.taskOwner = e.target.value; renderTasks(); } });
