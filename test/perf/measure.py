"""Speed with a long renewal list, as a person sees it in the browser.

Loads PERF_POLICIES policies (default 2000; a quarter of them a POSP's), then measures, each as
the median of a few runs:
  first load        sign-in done -> the Renewals screen drawn, and the bytes of the state on the wire
  same person       a change made on the page (do not call for one customer) -> on that person's screen
  other person      the same kind of change made by someone else -> on the open page of a second person
Bytes are what crossed the wire (compressed when the server compresses) and, in brackets, the size
after decompression. Run by test/perf/run.sh, which starts the server.
"""
import datetime
import os
import statistics
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'e2e'))
from lib import *  # noqa: E402,F403

N = int(os.environ.get('PERF_POLICIES', '2000'))
RUNS = int(os.environ.get('PERF_RUNS', '5'))
OWNERS = ['Deepa Rani', 'Kowsalya Ravi', 'Vasanth Raj', 'Arun Kumar Pandian']
LANGS = ['Tamil', 'English', 'Tamil', 'English', 'Hindi']


def big_list(n):
    t = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None) + datetime.timedelta(minutes=330)
    rows = ['policy_no,customer_name,phone,preferred_language,vehicle,registration_no,insurer,expiry_date,last_year_premium,renewal_premium,ncb_percent,assigned_agent,do_not_call']
    for i in range(n):
        day = (t + datetime.timedelta(days=2 + i % 26)).strftime('%Y-%m-%d')
        last = 4000 + (i * 37) % 26000
        rows.append('PF-%05d,Customer %d Kumar,9%09d,%s,Sedan 1.5L Diesel,TN %02d AB %04d,Insurer %s,%s,%d,%d,%d,%s,n' % (
            i, i, 800000000 + i, LANGS[i % len(LANGS)], i % 90 + 1, i % 9999, 'ABC'[i % 3], day, last, last + 500 + i % 900, [0, 20, 25, 35, 45, 50][i % 6], OWNERS[i % 4]))
    return '\n'.join(rows) + '\n'


class Wire:
    """Bytes of /api/ replies seen by one page: on the wire and decompressed."""

    def __init__(self, page):
        self.items = []
        page.on('requestfinished', self.done)

    def done(self, req):
        if '/api/' not in req.url or '/api/events' in req.url:
            return
        try:
            sizes = req.sizes()
            resp = req.response()
            body = len(resp.body()) if resp else 0
        except Exception:
            return
        t = req.timing
        self.items.append((req.url.split('/api/')[1].split('?')[0], sizes.get('responseBodySize', 0) + sizes.get('responseHeadersSize', 0), body, t.get('responseEnd', 0) - t.get('requestStart', 0)))

    def take(self):
        out, self.items = self.items, []
        return out


def kb(n):
    return '%.1f KB' % (n / 1024) if n < 1024 * 1024 else '%.2f MB' % (n / 1024 / 1024)


def summary(items):
    wire = sum(i[1] for i in items)
    raw = sum(i[2] for i in items)
    return '%s (%s)' % (kb(wire), kb(raw)), ['%s %.0f ms' % (i[0], i[3]) for i in items]


def med(xs):
    return statistics.median(xs) if xs else float('nan')


with sync_playwright() as p:
    br = browser(p)
    a = sign_in_admin(br)
    t0 = time.time()
    rows = big_list(N).splitlines()
    for start in range(1, len(rows), 5000):  # a file holds at most 5,000 rows
        part = '\n'.join([rows[0]] + rows[start:start + 5000]) + '\n'
        r = a.page.evaluate('''async (csv) => {
          const r = await fetch('/api/import', { method: 'POST', credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch', 'Content-Type': 'application/json' }, body: JSON.stringify({ csv, fileName: 'perf.csv' }) });
          return { status: r.status, body: await r.json() };
        }''', part)
        if r['status'] != 200:
            raise SystemExit('the list did not load: %s' % r)
    print('loaded in %.1f s: %s' % (time.time() - t0, {k: v for k, v in r['body']['result'].items() if isinstance(v, (int, str))}))
    a.page.wait_for_function('n => S.policies.length >= n', arg=N, timeout=180000)

    # first load, as the renewal desk (sees everything) and as a POSP (a quarter)
    first = {}
    for who in [DESK, POSP]:
        times, last = [], None
        for _ in range(RUNS):
            s = Session(br)
            w = Wire(s.page)
            s.open()
            s.sign_in(who, TEAM_PASS)
            s.page.wait_for_selector('#app:not([hidden])', timeout=60000)
            t = s.page.evaluate('() => performance.now()')
            w.take()
            s.page.reload()
            s.page.wait_for_function('() => { try { return !!(S && S.policies && document.querySelector("#view-" + S.ui.tab).children.length > 0); } catch (e) { return false; } }', timeout=60000)
            t1 = s.page.evaluate('() => performance.now()')
            nav = s.page.evaluate('() => performance.getEntriesByType("navigation")[0].startTime')
            times.append(t1 - nav)
            last = w.take()
            s.close()
        first[who] = (med(times), summary([i for i in last if i[0].startswith('state')]), summary(last))

    # a change by the same person, then the same kind of change arriving in another person's page
    d = sign_in_as(br, DESK)
    dw = Wire(d.page)
    aw = Wire(a.page)
    same_t, same_b, other_t, other_b = [], None, [], None
    d.page.evaluate('''() => { window.__ph = []; for (const n of ['liveMerge', 'liveRenderAll', 'liveSnapshot', 'liveRestore', 'api', 'liveSync']) { const f = window[n]; window[n] = function () { const t = performance.now(); const r = f.apply(this, arguments); const done = () => window.__ph.push(n + ' @' + Math.round(t - (window.__t0 || 0)) + ' ' + Math.round(performance.now() - t)); if (r && r.then) r.then(done, done); else done(); return r; }; } }''')
    for i in range(RUNS):
        no = 'PF-%05d' % (4 * i)  # Deepa's customers
        aw.take()
        dt = d.page.evaluate('''async (no) => {
          const t = performance.now(); window.__t0 = t; window.__ph.push('|');
          const r = await cmd('dnc.add', { policyNo: no, note: 'perf' });
          await new Promise(res => requestAnimationFrame(() => res()));
          return r.ok ? performance.now() - t : -1;
        }''', no)
        same_t.append(dt)
        d.page.wait_for_timeout(300)
        same_b = summary(dw.take())
        d.page.wait_for_timeout(600)
        a.page.wait_for_function('no => getPolicy(no) && getPolicy(no).dnc', arg=no, timeout=30000)
        a.page.wait_for_timeout(300)
        aw.take()
        dw.take()
        # the other person: the admin's page is open on Renewals, the desk makes the change
        no2 = 'PF-%05d' % (4 * i + 400)
        a.page.evaluate('''(no) => { window.__seen = 0; const tick = () => { const p = getPolicy(no); if (p && p.dnc) { window.__seen = Date.now(); return; } requestAnimationFrame(tick); }; requestAnimationFrame(tick); }''', no2)
        start = d.page.evaluate('''async (no) => { const t = Date.now(); await api('POST', '/api/cmd/dnc.add', { policyNo: no, note: 'perf' }); return t; }''', no2)
        a.page.wait_for_function('() => window.__seen > 0', timeout=30000)
        seen = a.page.evaluate('() => window.__seen')
        a.page.wait_for_timeout(400)
        other_t.append(seen - start)
        other_b = summary(aw.take())
        d.page.wait_for_timeout(600)
        dw.take()

    # the way every change reached every page before deltas: the whole state fetched and drawn again
    full_t = []
    for i in range(RUNS):
        dw.take()
        full_t.append(d.page.evaluate('async () => { const t = performance.now(); await liveRefresh(); await new Promise(r => requestAnimationFrame(() => r())); return performance.now() - t; }'))
    d.page.wait_for_timeout(300)
    full_b = summary(dw.take())
    print('client phases (same person):', d.page.evaluate('() => window.__ph.join(", ")')[:300])
    db = 'PostgreSQL' if os.environ.get('DATABASE_URL') else 'PGlite'
    print()
    print('%d policies, %s, median of %d' % (N, db, RUNS))
    print('| What | Time | Bytes on the wire (decompressed) | Requests |')
    print('|---|---|---|---|')
    for who, (t, sb, ab) in first.items():
        print('| First load, %s | %.0f ms | state %s; all API %s | %s |' % ('desk' if who == DESK else 'POSP', t, sb[0], ab[0], ', '.join(ab[1])))
    print('| Change by the same person | %.0f ms | %s | %s |' % (med(same_t), same_b[0], ', '.join(same_b[1])))
    print('| Change in another person\'s open page | %.0f ms | %s | %s |' % (med(other_t), other_b[0], ', '.join(other_b[1])))
    print('| Whole state fetched and drawn again (how every change arrived before) | %.0f ms | %s | %s |' % (med(full_t), full_b[0], ', '.join(full_b[1])))
    br.close()
