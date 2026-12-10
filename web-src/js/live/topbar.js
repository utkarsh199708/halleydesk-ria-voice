/* =====================================================================
   Live mode: the Halley Desk top bar (docs/halley-desk-sign-in.md, section 10).
   Drawn only for a person signed in through the shared sign-in (LIVE.user.sso). Nobody else causes any
   request for it, and without it the page, its styles and its requests are as before.
   The server gives the bar as data (GET /auth/hd/bar), from the person's own session: only the products
   the person has. This file writes the same elements, classes and attributes as the shared sample
   (home/topbar/topbar.html), with text set as text, never as HTML. The switcher is a native <details>.
   "Sign out" is a plain form that posts to /auth/hd/logout with the session's form token.
   ===================================================================== */
const HDBAR = { timer: 0, observer: null, loading: false };
const HDBAR_EVERY_MS = 5 * 60 * 1000;

function hdEl(tag, attrs, kids) {
  const el = document.createElement(tag);
  if (attrs) Object.keys(attrs).forEach(k => { if (attrs[k] !== undefined && attrs[k] !== null) el.setAttribute(k, attrs[k]); });
  (kids || []).forEach(k => el.appendChild(typeof k === 'string' ? document.createTextNode(k) : k));
  return el;
}
/* an address from the server: only http(s), so nothing else can become a link */
function hdUrl(u) { return typeof u === 'string' && /^https?:\/\//i.test(u) ? u : null; }

/* the markup of the shared sample, filled in from the bar the server gave */
function hdBarMarkup(bar) {
  const home = hdUrl(bar.home);
  const mark = home
    ? hdEl('a', { class: 'hd-topbar__mark', href: home }, [hdEl('span', { class: 'hd-topbar__glyph', 'aria-hidden': 'true' }), 'Halley Desk'])
    : hdEl('span', { class: 'hd-topbar__mark' }, [hdEl('span', { class: 'hd-topbar__glyph', 'aria-hidden': 'true' }), 'Halley Desk']);
  const items = [];
  if (home) items.push(hdEl('li', null, [hdEl('a', { href: home }, ['Home'])]));
  (bar.items || []).forEach(it => {
    const url = hdUrl(it.url);
    if (url) items.push(hdEl('li', null, [hdEl('a', { href: url, 'aria-current': it.current ? 'true' : null }, [String(it.name)])]));
    else items.push(hdEl('li', null, [hdEl('span', { class: 'hd-topbar__pending' }, [String(it.name) + ' ', hdEl('span', { class: 'hd-topbar__note' }, ['not set up yet'])])]));
  });
  const nav = hdEl('nav', { class: 'hd-topbar__switcher', 'aria-label': 'Products' }, [
    hdEl('details', null, [
      hdEl('summary', null, [hdEl('span', { class: 'hd-visually-hidden' }, ['Switch product. You are in ']), String(bar.currentName)]),
      hdEl('ul', null, items),
    ]),
  ]);
  const who = hdEl('p', { class: 'hd-topbar__who' }, [
    hdEl('span', { class: 'hd-topbar__name' }, [hdEl('span', { class: 'hd-visually-hidden' }, ['Signed in as ']), String(bar.name)]),
    hdEl('span', { class: 'hd-topbar__tenant' }, [String(bar.tenant)]),
  ]);
  const so = bar.signOut || {};
  const form = hdEl('form', { class: 'hd-topbar__signout', method: 'post', action: so.action || '/auth/hd/logout' }, [
    hdEl('input', { type: 'hidden', name: so.field || 'csrf', value: String(so.token || '') }),
    hdEl('button', { type: 'submit' }, ['Sign out']),
  ]);
  return hdEl('header', { class: 'hd-topbar', id: 'hdTopbar' }, [hdEl('div', { class: 'hd-topbar__row' }, [mark, nav, who, form])]);
}

function hdBarStyles() {
  if (document.getElementById('hdTopbarCss')) return;
  document.head.appendChild(hdEl('link', { rel: 'stylesheet', href: 'topbar/topbar.css', id: 'hdTopbarCss' }));
  document.head.appendChild(hdEl('link', { rel: 'stylesheet', href: 'topbar/fit.css', id: 'hdTopbarFit' }));
}

function hdBarDraw(bar) {
  hdBarStyles();
  const header = hdBarMarkup(bar);
  const old = document.getElementById('hdTopbar');
  // an open switcher stays open when the bar is drawn again
  const wasOpen = old && old.querySelector('details') && old.querySelector('details').open;
  if (wasOpen) header.querySelector('details').open = true;
  if (old) { old.replaceWith(header); }
  else {
    /* the skip link first, then the bar; the page's own skip link stands aside while the bar is there */
    const skip = hdEl('a', { class: 'hd-skip', href: '#main', id: 'hdSkip' }, ['Skip to the page']);
    document.body.insertBefore(header, document.body.firstChild);
    document.body.insertBefore(skip, header);
    const own = document.querySelector('a.skip'); if (own) own.hidden = true;
    const main = document.getElementById('main'); if (main && !main.hasAttribute('tabindex')) { main.setAttribute('tabindex', '-1'); main.dataset.hdTabindex = '1'; }
  }
  document.body.classList.add('rv-hd-bar');
  const measure = () => { const h = document.getElementById('hdTopbar'); if (h) document.body.style.setProperty('--rv-hd-bar-h', h.offsetHeight + 'px'); };
  measure();
  if (window.ResizeObserver) {
    if (HDBAR.observer) HDBAR.observer.disconnect();
    HDBAR.observer = new ResizeObserver(measure);
    HDBAR.observer.observe(header);
  }
}

/* take the bar away (signed out, or the server no longer gives one) */
function hdBarRemove() {
  clearTimeout(HDBAR.timer); HDBAR.timer = 0;
  if (HDBAR.observer) { HDBAR.observer.disconnect(); HDBAR.observer = null; }
  ['hdTopbar', 'hdSkip'].forEach(id => { const el = document.getElementById(id); if (el) el.remove(); });
  const own = document.querySelector('a.skip'); if (own) own.hidden = false;
  const main = document.getElementById('main'); if (main && main.dataset.hdTabindex) { main.removeAttribute('tabindex'); delete main.dataset.hdTabindex; }
  document.body.classList.remove('rv-hd-bar');
  document.body.style.removeProperty('--rv-hd-bar-h');
}

/* ask the server for the bar; again every five minutes, so products added or taken away show up */
async function hdBarLoad() {
  clearTimeout(HDBAR.timer); HDBAR.timer = 0;
  if (!LIVE.user || !LIVE.user.sso) { hdBarRemove(); return; }
  if (HDBAR.loading) return;
  HDBAR.loading = true;
  try {
    const res = await fetch('/auth/hd/bar', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
    const data = res.ok ? await res.json() : null;
    if (data && data.ok && data.bar && LIVE.user && LIVE.user.sso) hdBarDraw(data.bar);
    else if (res.status === 401 || res.status === 404 || res.status === 403) hdBarRemove();
  } catch (e) { /* the server cannot be reached just now: the bar stays as it is */ }
  finally { HDBAR.loading = false; }
  if (LIVE.user && LIVE.user.sso) HDBAR.timer = setTimeout(hdBarLoad, HDBAR_EVERY_MS);
}
