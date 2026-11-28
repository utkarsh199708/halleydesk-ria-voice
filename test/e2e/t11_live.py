"""Live updates as small pieces, and the fixes of the second test round on the screens:
a change made by one person reaches another person's open page as a delta (not the whole state), and a POSP's page
never receives a record of someone else's customer that way; a renewal owner from a list gets an account with one
Activity entry; a signed-out person gets back what they were typing; a played customer names a time in their own
words; a call stopped from the screen is recorded as stopped by that person."""
from lib import *
import json


class Replies:
    """The bodies of the state and delta replies one page receives."""

    def __init__(self, page):
        self.items = []
        page.on('response', self.seen)

    def seen(self, r):
        if '/api/state' not in r.url:
            return
        try:
            self.items.append((r.url.split('/api/')[1].split('?')[0], r.text()))
        except Exception:
            pass

    def take(self):
        out, self.items = self.items, []
        return out


with sync_playwright() as p:
    br = browser(p)
    a = sign_in_admin(br)
    d = sign_in_as(br, DESK)
    v = sign_in_as(br, POSP)
    dr, vr = Replies(d.page), Replies(v.page)
    d.page.wait_for_timeout(500); dr.take(); vr.take()

    # ---- a change reaches the other pages as a delta
    others = a.state('S.policies.filter(p => p.agent !== "%s" && !p.dnc && !liveCallOn(p.no)).map(p => ({ no: p.no, name: p.name }))' % POSP_NAME)
    check(len(others) > 0, 'a customer who is not the POSP\'s is on the list')
    target = others[0]
    r = a.api('POST', '/api/cmd/dnc.add', {'policyNo': target['no'], 'note': 'e2e delta'})
    check(r['status'] == 200, 'the administrator records a do-not-call request')
    d.wait_state('() => getPolicy("%s") && getPolicy("%s").dnc' % (target['no'], target['no']))
    v.page.wait_for_timeout(800)
    got = dr.take()
    check(got and all(k == 'state/delta' for k, _ in got), 'the desk\'s open page got the change as a delta, not the whole state: ' + ', '.join(k for k, _ in got))
    seen = vr.take()
    check(any(k == 'state/delta' for k, _ in seen), 'the POSP\'s page caught up too')
    check(all(target['no'] not in body and target['name'] not in body for _, body in seen), 'the POSP\'s page received nothing of a customer who is not theirs')
    check(not v.state('S.policies.some(p => p.no === "%s")' % target['no']), 'and holds nothing of them')
    d.clean('delta desk'); v.clean('delta posp')

    # ---- a renewal owner first named in a list gets an account: one request, one Activity entry
    import datetime
    day = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(minutes=330, days=12)).strftime('%Y-%m-%d')
    csv = ('policy_no,customer_name,phone,preferred_language,vehicle,registration_no,insurer,expiry_date,last_year_premium,renewal_premium,ncb_percent,assigned_agent,do_not_call\n'
           'E2E-L-0001,Bhavani Shankar,9876501111,English,Sedan 1.5L Diesel,TN 01 AB 4321,Insurer A,%s,9800,10200,20,Meena Owner,n\n' % day)
    r = a.page.evaluate('''async (csv) => { const r = await fetch('/api/import', { method: 'POST', credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch', 'Content-Type': 'application/json' }, body: JSON.stringify({ csv, fileName: 'owners.csv' }) }); return r.status; }''', csv)
    check(r == 200, 'a list naming a new owner loads')
    a.wait_state('() => (S.team || []).some(m => m.name === "Meena Owner")')
    a.tab('rules')
    mid = a.state('S.team.find(m => m.name === "Meena Owner").id')
    a.page.click('#view-rules [data-give="%s"]' % mid)
    a.page.fill('#ruGiveEmail', 'meena.owner@demo.invalid')
    a.page.click('#view-rules [data-givesave="%s"]' % mid)
    a.page.wait_for_selector('#ruTeam .lv-pass', timeout=20000)
    check('shown only now' in a.page.inner_text('#ruTeam'), 'the first password is shown once')
    a.wait_state('() => S.team.some(m => m.name === "Meena Owner" && m.id !== "%s")' % mid)
    check(a.state('S.policies.find(p => p.no === "E2E-L-0001").agent') == 'Meena Owner', 'the customer stays with Meena Owner')
    texts = a.state('S.audit.filter(e => /Meena Owner/.test(e.text) && e.action === "team").map(e => e.text)')
    check(len(texts) == 1 and texts[0].startswith('Gave Meena Owner an account'), 'one Activity entry for it: ' + json.dumps(texts))
    a.shot('rules-give-account-1440')

    # ---- signed out by the server while typing: the words come back after signing in again
    a.page.fill('#ruStopWhy', 'insurer prices are changing today')
    a.page.evaluate("fetch('/api/logout', { method: 'POST', credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch' } })")
    a.page.wait_for_timeout(300)
    a.page.evaluate("liveSync().catch(() => {})")
    a.page.wait_for_selector('#siForm', timeout=15000)
    check('signed out' in a.page.inner_text('#signin').lower(), 'the sign-in screen says the session ended')
    a.sign_in(ADMIN_EMAIL, ADMIN_PASS)
    a.wait_app()
    check(a.state('S.ui.tab') == 'rules', 'back on the screen they were on')
    check(a.page.input_value('#ruStopWhy') == 'insurer prices are changing today', 'what they were typing is back')
    a.page.fill('#ruStopWhy', '')

    # ---- a played customer names a time in their own words; a call stopped from the screen
    if in_calling_hours_possible() and not a.state('liveCallBlock()'):
        a.tab('call')
        pick = pick_for_call(a)
        check(pick is not None, 'a customer Ria may call now')
        a.page.check('#clPlay')
        a.page.click('#btnStart')
        for rid in ['me', 'busy']:
            a.page.wait_for_selector('#opts [data-reply="%s"]:not([disabled])' % rid, timeout=120000)
            a.page.click('#opts [data-reply="%s"]' % rid)
        a.page.wait_for_selector('#clTimeWords', timeout=20000)
        a.page.fill('#clTimeWords', 'tomorrow after six')
        a.page.locator('#clTray').screenshot(path=os.path.join(SHOTS, 'call-own-words-tray-1440.png'))
        a.page.click('#clTimeSay')
        a.page.wait_for_function('() => /6:30 PM/.test(document.querySelector("#transcript").innerText)', timeout=20000)
        check(True, 'Ria repeats back the time typed in words: tomorrow, 6:30 PM')
        a.shot('call-own-words-1440')
        a.page.click('#btnStop')
        a.wait_state('() => !!S.calls.find(c => c.policyNo === "%s" && c.outcome === "stopped_by_team")' % pick, timeout=20000)
        call = a.state('S.calls.find(c => c.policyNo === "%s" && c.outcome === "stopped_by_team")' % pick)
        check(call['summary'].startswith('Lalitha Sekar stopped the call from the Live call screen'), 'the call says who stopped it: ' + call['summary'][:80])
        check('customer ended' not in call['summary'].lower(), 'and not that the customer hung up')
        a.tab('activity')
        check('stopped the AI call to' in a.page.inner_text('#view-activity'), 'the Activity entry says it was stopped from the screen')
    else:
        print('  note: outside calling hours, the played-call checks cannot run now')
    a.clean('admin')
    for s in (a, d, v):
        s.close()
    br.close()
finish('t11_live')
