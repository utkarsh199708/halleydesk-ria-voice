/* The shell: counts in the rail, the calling-hours chip, tabs, toasts and the shared events.
   Start-up is in live/boot.js, after the person has signed in. */
function renderCounts() {
  const c1 = $('#cnt-renewals'); if (c1) c1.textContent = S.policies.length;
  const c2 = $('#cnt-leads'); if (c2) c2.textContent = S.leads.length;
  const c3 = $('#cnt-log'); if (c3) c3.textContent = S.calls ? S.calls.length : '';
}
function renderWindowChip() {
  const el = $('#windowChip'); if (!el || !S) return;
  const ok = inCallingWindow();
  el.innerHTML = '<span class="dot ' + (ok ? 'ok' : 'warn') + '" aria-hidden="true"></span><span>Calling hours ' + esc(windowLabel()) + ', ' + (ok ? 'open now' : 'closed now') + '</span>';
}
function renderAll() {
  renderCounts(); renderWindowChip(); renderLiveDot(); renderBrand();
  const t = S.ui.tab;
  if (t === 'renewals') renderRenewals();
  if (t === 'schedule') renderSchedule();
  if (t === 'leads') renderLeads();
  if (t === 'dashboard') renderDashboard();
  if (t === 'log') renderLog();
  if (t === 'rules') renderRules();
  if (t === 'call') renderCallView();
  if (t === 'tasks') renderTasks();
  if (t === 'activity') renderActivity();
  if (t === 'compliance') renderCompliance();
  if (t === 'score') renderScore();
  if (t === 'agents') renderAgents();
  if (t === 'integrations') renderIntegrations();
}
function showTab(t, fromHistory) {
  const changed = S.ui.tab !== t;
  if (!fromHistory && LIVE.booted && location.hash !== '#' + t) { try { history[changed && location.hash ? 'pushState' : 'replaceState'](null, '', '#' + t); } catch (e) { /* a page without history */ } }
  if (changed) { const tb = $('#toasts'); if (tb) tb.innerHTML = ''; }
  S.ui.tab = t;
  $$('.tab').forEach(b => { const on = b.dataset.tab === t; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; });
  $$('.view').forEach(v => { v.hidden = v.id !== 'view-' + t; });
  renderAll();
  renderCounts();
  if (changed) {
    try { window.scrollTo(0, 0); } catch (e) {}
    const cur = $('#tab-' + t); const strip = cur && cur.parentElement;
    if (cur && strip && strip.scrollWidth > strip.clientWidth) { try { strip.scrollLeft = Math.max(0, cur.offsetLeft - (strip.clientWidth - cur.offsetWidth) / 2); } catch (e) {} }
  }
}

function toast(msg) {
  const box = $('#toasts'); if (!box) return;
  if (!msg) return;
  const d = document.createElement('div'); d.className = 'toast'; d.textContent = msg; box.appendChild(d);
  setTimeout(() => { d.remove(); }, 4200);
  while (box.children.length > 3) box.firstChild.remove();
}

/* ===================== Events ===================== */
let shellSearchTimer = 0;
document.addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t || t.disabled || !S) return;
  if (t.dataset.tab) { showTab(t.dataset.tab); return; }
  if (t.dataset.bucket) { S.ui.bucket = Number(t.dataset.bucket); renderRenewals(); return; }
  if (t.dataset.sched) { S.ui.selected = t.dataset.sched; showTab('schedule'); return; }
  if (t.dataset.pick) { S.ui.selected = t.dataset.pick; renderSchedule(); const b = $('[data-pick="' + t.dataset.pick + '"]'); if (b) b.focus(); return; }
  if (t.dataset.tpl) { S.ui.tplKind = t.dataset.tpl; renderSchedule(); return; }
  if (t.dataset.tpllang) { S.ui.tplLang = t.dataset.tpllang; renderSchedule(); return; }
  if (t.dataset.goto) {
    showTab(t.dataset.goto);
    const a = t.dataset.ruanchor && document.getElementById(t.dataset.ruanchor);
    if (a) { try { a.scrollIntoView({ block: 'start' }); a.focus({ preventScroll: true }); } catch (er) { /* not focusable */ } }
    return;
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'rSearch' && S) {
    S.ui.search = e.target.value; S.ui.rnShow = 0;
    /* a long list is searched once typing pauses, so each key stays quick */
    clearTimeout(shellSearchTimer);
    shellSearchTimer = setTimeout(() => { const el = $('#rSearch'); if (!el) return; const pos = el.selectionStart; renderRenewals(); const s = $('#rSearch'); if (s) { s.focus(); try { s.setSelectionRange(pos, pos); } catch (er) {} } }, S.policies.length > 300 ? 180 : 0);
  }
});
document.addEventListener('keydown', e => {
  if (e.target.classList && e.target.classList.contains('tab') && (e.key === 'Home' || e.key === 'End')) { const tabs = $$('.tab'); const n = e.key === 'Home' ? tabs[0] : tabs[tabs.length - 1]; e.preventDefault(); n.focus(); n.click(); return; }
  if (e.target.classList && e.target.classList.contains('tab') && (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    const tabs = $$('.tab'); const i = tabs.indexOf(e.target); const n = tabs[(i + ((e.key === 'ArrowRight' || e.key === 'ArrowDown') ? 1 : tabs.length - 1)) % tabs.length]; n.focus(); n.click();
  }
});
// Tooltips for chart marks
document.addEventListener('mousemove', e => {
  const tip = $('#tip'); const el = e.target.closest ? e.target.closest('[data-tip]') : null;
  if (!tip) return;
  if (!el) { tip.hidden = true; return; }
  tip.textContent = el.getAttribute('data-tip'); tip.hidden = false;
  const x = Math.min(window.innerWidth - tip.offsetWidth - 8, e.clientX + 12); tip.style.left = x + 'px'; tip.style.top = (e.clientY + 14) + 'px';
});
/* the calling hours open or close while the page is open: the chip, and the screens that offer Start AI call */
let shellHoursWere = null;
setInterval(() => {
  if (!S) return;
  renderWindowChip();
  const now = inCallingWindow();
  if (shellHoursWere !== null && now !== shellHoursWere && LIVE.booted) { const snap = liveSnapshot(); renderAll(); liveRestore(snap); }
  shellHoursWere = now;
}, 30000);

/* The open screen is in the address (#leads), so reload keeps it and Back goes to the screen before. */
const SHELL_TABS = ['renewals', 'score', 'schedule', 'call', 'leads', 'tasks', 'log', 'dashboard', 'rules', 'compliance', 'activity', 'agents', 'integrations'];
function shellTabFromHash() { const h = String(location.hash || '').replace(/^#/, ''); return SHELL_TABS.indexOf(h) >= 0 ? h : ''; }
window.addEventListener('popstate', () => { const t = shellTabFromHash(); if (t && S && LIVE.booted && S.ui.tab !== t) showTab(t, true); });
