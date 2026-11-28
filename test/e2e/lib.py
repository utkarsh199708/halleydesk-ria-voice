"""Shared helpers for the end-to-end scripts: the server under test, browser sessions that
sign in, console and network watchers, screenshots and plain assertions.

The runner (run.sh) starts the server in demo mode and passes, in the environment:
  E2E_BASE           http://localhost:<port>
  E2E_ADMIN_EMAIL    the first administrator (must choose a new password at first sign-in)
  E2E_ADMIN_PASS     that first password
  E2E_TEAM_PASS      the demo team's password, read from the server's start-up log
  E2E_SHOTS          folder for screenshots
"""
import json
import os
import re
import sys
import time
import urllib.request

from playwright.sync_api import sync_playwright

BASE = os.environ.get('E2E_BASE', 'http://localhost:8811')
SHOTS = os.environ.get('E2E_SHOTS', os.path.join(os.path.dirname(__file__), 'shots'))
ADMIN_EMAIL = os.environ.get('E2E_ADMIN_EMAIL', 'admin@demo.invalid')
ADMIN_FIRST = os.environ.get('E2E_ADMIN_PASS', 'first-password-123')
ADMIN_PASS = os.environ.get('E2E_ADMIN_NEW', 'admin chose this password 42')
TEAM_PASS = os.environ.get('E2E_TEAM_PASS', '')
DESK = 'deepa@demo.invalid'
DESK2 = 'kowsalya@demo.invalid'
POSP = 'vasanth@demo.invalid'
POSP_NAME = 'Vasanth Raj'
SCREENS = ['renewals', 'score', 'schedule', 'call', 'leads', 'tasks', 'log', 'dashboard', 'rules', 'compliance', 'activity']
CHROME = '/usr/bin/google-chrome'

FAILURES = []


def check(cond, what):
    """Record a failed expectation and go on, so one run reports every problem."""
    if cond:
        print('  ok   ' + what)
    else:
        print('  FAIL ' + what)
        FAILURES.append(what)
    return cond


def finish(name):
    if FAILURES:
        print(name + ': %d failed' % len(FAILURES))
        for f in FAILURES:
            print('  - ' + f)
        sys.exit(1)
    print(name + ': all passed')


def browser(p):
    return p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'], headless=True)


class Session:
    """One signed-in person in their own browser context, with what went wrong on the page."""

    def __init__(self, br, width=1440, height=1000):
        self.ctx = br.new_context(viewport={'width': width, 'height': height}, accept_downloads=True)
        self.page = self.ctx.new_page()
        self.errors = []
        self.off_origin = []
        self.server_errors = []
        origin = BASE.rstrip('/')
        # A refusal the test asked for (a wrong password, a role refused) shows in the console as a failed
        # resource; those are expected. Script errors, warnings and any 5xx reply are not.
        self.page.on('console', lambda m: self.errors.append(m.type + ': ' + m.text) if m.type in ('error', 'warning') and 'Failed to load resource' not in m.text else None)
        self.page.on('response', lambda r: self.server_errors.append(str(r.status) + ' ' + r.url) if r.status >= 500 else None)
        self.page.on('pageerror', lambda e: self.errors.append('pageerror: ' + str(e)))
        self.page.on('request', lambda r: None if r.url.startswith(origin) or r.url.startswith('data:') or r.url.startswith('blob:') else self.off_origin.append(r.url))

    def open(self):
        self.page.goto(BASE + '/')
        self.page.wait_for_selector('#signin:not([hidden]), #app:not([hidden])')
        return self

    def sign_in(self, email, password, expect_ok=True):
        p = self.page
        p.wait_for_selector('#siEmail')
        p.fill('#siEmail', email)
        p.fill('#siPass', password)
        p.click('#siGo')
        if expect_ok:
            p.wait_for_selector('#app:not([hidden]), #siPwForm', timeout=15000)
        return self

    def wait_app(self):
        self.page.wait_for_selector('#app:not([hidden])', timeout=15000)
        self.page.wait_for_function('() => { try { return !!(S && S.policies && document.querySelector("#view-" + S.ui.tab).children.length > 0); } catch (e) { return false; } }')
        return self

    def tab(self, name):
        self.page.click('#tab-' + name)
        self.page.wait_for_function('n => S.ui.tab === n && document.querySelector("#view-" + n).children.length > 0', arg=name)
        self.page.wait_for_timeout(150)
        return self

    def state(self, expr):
        return self.page.evaluate(expr)

    def wait_state(self, expr, timeout=15000):
        self.page.wait_for_function(expr, timeout=timeout)

    def shot(self, name):
        os.makedirs(SHOTS, exist_ok=True)
        path = os.path.join(SHOTS, name + '.png')
        self.page.screenshot(path=path, full_page=True)
        return path

    def api(self, method, path, body=None):
        """A request from inside the page, as the screens make it (cookie, X-Requested-With)."""
        return self.page.evaluate('''async ([m, p, b]) => {
          const r = await fetch(p, { method: m, credentials: 'same-origin', headers: Object.assign({ 'X-Requested-With': 'fetch' }, b ? { 'Content-Type': 'application/json' } : {}), body: b ? JSON.stringify(b) : undefined });
          let d = null; try { d = await r.json(); } catch (e) {}
          return { status: r.status, body: d };
        }''', [method, path, body])

    def clean(self, what):
        check(not self.errors, what + ': no console errors' + ('' if not self.errors else ' (' + '; '.join(self.errors[:3]) + ')'))
        check(not self.off_origin, what + ': no request off the origin' + ('' if not self.off_origin else ' (' + ', '.join(self.off_origin[:3]) + ')'))
        check(not self.server_errors, what + ': no server error' + ('' if not self.server_errors else ' (' + ', '.join(self.server_errors[:3]) + ')'))

    def close(self):
        self.ctx.close()


def sign_in_admin(br, width=1440):
    """The administrator, choosing a new password the first time the server asks for one."""
    s = Session(br, width).open()
    s.sign_in(ADMIN_EMAIL, ADMIN_PASS, expect_ok=False)
    p = s.page
    p.wait_for_selector('#app:not([hidden]), #siPwForm, .lv-err', timeout=15000)
    if p.query_selector('.lv-err'):
        p.fill('#siPass', ADMIN_FIRST)
        p.click('#siGo')
        p.wait_for_selector('#siPwForm', timeout=15000)
    if p.query_selector('#siPwForm'):
        p.fill('#siCur', ADMIN_FIRST)
        p.fill('#siNew', ADMIN_PASS)
        p.fill('#siNew2', ADMIN_PASS)
        p.click('#siPwGo')
    return s.wait_app()


def sign_in_as(br, email, width=1440):
    s = Session(br, width).open()
    s.sign_in(email, TEAM_PASS)
    return s.wait_app()


def ready(timeout=60):
    t0 = time.time()
    while time.time() - t0 < timeout:
        try:
            with urllib.request.urlopen(BASE + '/readyz', timeout=2) as r:
                if r.status == 200:
                    return json.loads(r.read())
        except Exception:
            pass
        time.sleep(0.5)
    raise SystemExit('the server did not become ready at ' + BASE)


def in_calling_hours_possible():
    """Calls can only be dialled between 9 AM and 9 PM India time, whatever the rules say."""
    ist = time.gmtime(time.time() + 330 * 60)
    mins = ist.tm_hour * 60 + ist.tm_min
    return 9 * 60 <= mins < 21 * 60 - 5


PHONE = re.compile(r'(?<!\d)(\+?91[ -]?)?[6-9]\d{4}[ -]?\d{5}(?!\d)')


def pick_for_call(s, where='true', tries=30):
    """Put the Live call screen on a customer Ria may call now and return the policy number (None if there is none).
    The scheduler calls customers on its own on the two lines of demo mode, so the customer chosen must be one it is
    not calling at this moment, and the screen must not be showing one of its calls."""
    for _ in range(tries):
        no = s.state('(() => { const p = S.policies.filter(p => !p.noCall && !liveCallOn(p.no) && (%s)).sort((x, y) => daysLeft(x) - daysLeft(y))[0]; return p ? p.no : null; })()' % where)
        if no is None:
            return None
        ok = s.page.evaluate('''(no) => { LC.sel = null; S.ui.pick = no; S.ui.lang = null; lcPaint();
          const sel = document.getElementById("cPick"); const o = sel && [...sel.options].find(x => x.value === no);
          return !!(o && !o.disabled && !sel.disabled && sel.value === no); }''', no)
        if ok:
            s.page.click('#view-call [data-lang="en"]')
            if s.page.is_enabled('#btnStart') or s.state('liveCallBlock()'):
                return no
        s.page.wait_for_timeout(1000)
    return None
