"""What the independent QA round fixed, kept fixed:
- Stop all calling: the administrator stops it with a reason, every screen of another person shows the bar, Start AI
  call is not offered, and starting again clears the bar. The approved-script switch is on the Rules screen.
- A renewal owner first named in a list gets an account under the same name without a second, orphaned account,
  the first password is shown, and the owner keeps their customers.
- The open screen is in the address: Back goes to the screen before, reload stays on it.
- A long list draws in pages; a very long customer name wraps inside its column.
- A sent message never shows a raw {{placeholder}}; call times never show NaN or fractions.
- Activity does not repeat the name as the role; a stale action is refused with a clear message and the screen
  shows what the server now holds; the server-unreachable bar comes and goes.
- During calling hours, a played call offers what a real customer also does: says nothing, says something unclear,
  hangs up, names a time of their own."""
from lib import *
import datetime, os, tempfile

LONG = 'Venkatanarasimharajuvaripeta Subramaniam Balasubramanian Lakshminarayanan'


def long_file(n):
    t = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(minutes=330)
    day = lambda k: (t + datetime.timedelta(days=k)).strftime('%Y-%m-%d')
    rows = ['policy_no,customer_name,phone,preferred_language,vehicle,registration_no,insurer,expiry_date,last_year_premium,renewal_premium,ncb_percent,assigned_agent,do_not_call']
    for i in range(n):
        name = LONG if i == 0 else 'Customer %03d Iyer' % i
        owner = 'Revathi Owner Test' if i < 3 else 'Deepa Rani'
        rows.append('QA-%04d,%s,98%08d,English,Hatchback 1.2L Petrol,TN 01 QA %04d,Insurer A,%s,9800,10200,20,%s,n' % (i, name, 40000000 + i, i, day(5 + i % 24), owner))
    f = os.path.join(tempfile.mkdtemp(), 'qa-long-list.csv')
    open(f, 'w').write('\n'.join(rows) + '\n')
    return f


with sync_playwright() as p:
    br = browser(p)
    a = sign_in_admin(br)

    # ---- the long list, its new owner, paging and the long name
    a.tab('rules')
    a.page.set_input_files('#ruFile', long_file(130))
    a.page.wait_for_function('() => /qa-long-list.csv/.test((document.querySelector("#ruReport") || {}).innerText || "")', timeout=30000)
    a.wait_state('() => S.policies.some(p => p.no === "QA-0129")')
    a.tab('renewals')
    total = a.state('S.policies.length')
    check(a.state('document.querySelectorAll("#view-renewals tbody tr.rn-row").length') == 100 and a.page.is_visible('#rnMore'),
          'a list of %d policies draws its first 100 rows, with Show more' % total)
    a.page.click('#rnMore')
    check(a.state('document.querySelectorAll("#view-renewals tbody tr.rn-row").length') == min(200, total), 'Show more draws the next rows')
    cell = a.page.query_selector('#view-renewals tr[data-row="QA-0000"] .rn-c-cust')
    check(cell is not None and a.page.evaluate('c => c.scrollWidth <= c.clientWidth + 1', cell), 'a very long customer name wraps inside its column')
    a.page.fill('#rSearch', 'QA-0129')
    a.page.wait_for_function('() => document.querySelectorAll("#view-renewals tbody tr.rn-row").length === 1', timeout=5000)
    check(True, 'search finds one customer in the long list')
    a.page.fill('#rSearch', '')

    # ---- a renewal owner from the list gets an account, once
    a.tab('rules')
    a.wait_state('() => !!LIVE.users')
    a.page.fill('#ruAddName', 'Revathi Owner Test')
    a.page.fill('#ruAddEmail', 'revathi.owner@demo.invalid')
    a.page.select_option('#ruAddRole', 'posp')
    a.page.click('#ruAddSave')
    a.page.wait_for_selector('#ruTeam .lv-pass', timeout=20000)
    users = a.api('GET', '/api/users')['body']['users']
    same = [u for u in users if u['name'] == 'Revathi Owner Test']
    check(len(same) == 1, 'one account for the owner named in the list, not a second one')
    check('First password' in a.page.inner_text('#ruTeam .lv-pass'), 'the first password is shown once')
    a.wait_state('() => S.team.filter(m => m.name === "Revathi Owner Test").length === 1')
    member = a.state('S.team.find(m => m.name === "Revathi Owner Test")')
    check(member and same and member['id'] == same[0]['id'], 'the team member is the account')
    check(a.state('S.policies.filter(p => p.agent === "Revathi Owner Test").length') == 3, 'the owner keeps their three customers')
    check(not a.state('S.team.some(m => /from the list/.test(m.name))'), 'no temporary name is left on the team')
    a.page.fill('#ruAddName', 'Deepa Rani')
    a.page.fill('#ruAddEmail', 'deepa.two@demo.invalid')
    n_before = len(a.api('GET', '/api/users')['body']['users'])
    a.page.click('#ruAddSave')
    a.page.wait_for_selector('#ruAddForm .lv-err')
    check('already a Deepa Rani' in a.page.inner_text('#ruAddForm .lv-err') and len(a.api('GET', '/api/users')['body']['users']) == n_before,
          'a name already on the team with an account is refused before any account is made')

    # ---- stop all calling
    d = sign_in_as(br, DESK)
    a.tab('rules')
    a.page.click('#ruStopAll')
    a.page.wait_for_selector('#ruStop .lv-err')
    check(not a.state('CONFIG.callingPaused.on'), 'calling is not stopped without a reason')
    a.page.fill('#ruStopWhy', 'Insurer prices change today')
    a.page.click('#ruStopAll')
    a.wait_state('() => CONFIG.callingPaused.on === true')
    d.wait_state('() => CONFIG.callingPaused.on === true && !document.getElementById("liveBar").hidden', timeout=10000)
    for t in ('renewals', 'leads', 'call', 'dashboard'):
        d.tab(t)
        check('All calling is stopped' in d.page.inner_text('#liveBar') and 'Insurer prices change today' in d.page.inner_text('#liveBar'),
              'the desk sees the stopped-calling bar, with the reason, on %s' % t)
    d.tab('call')
    check(d.page.is_disabled('#btnStart'), 'Start AI call is not offered while calling is stopped')
    d.tab('renewals')
    d.shot('qa-stopped-1440')
    check(d.page.query_selector('#ruResume') is None, 'only the administrator gets the control to start again')
    a.page.click('#ruResume')
    a.wait_state('() => CONFIG.callingPaused.on === false')
    d.wait_state('() => document.getElementById("liveBar").hidden === true', timeout=10000)
    check(True, 'starting calling again clears the bar for the desk')
    check(a.page.is_visible('#ruLangApproval'), 'the approved-script switch is on the Rules screen')
    was = a.state('CONFIG.languages.requireApproval')
    a.page.click('#ruLangApproval')
    a.wait_state('() => CONFIG.languages.requireApproval === %s' % ('false' if was else 'true'))
    a.page.click('#ruLangApproval')
    a.wait_state('() => CONFIG.languages.requireApproval === %s' % ('true' if was else 'false'))
    check(True, 'the approved-script switch is saved both ways')

    # ---- the screen is in the address
    a.tab('leads')
    check(a.page.evaluate('location.hash') == '#leads', 'the open screen is in the address')
    a.tab('dashboard')
    a.page.go_back()
    a.wait_state('() => S.ui.tab === "leads"')
    check(True, 'Back goes to the screen before')
    a.page.reload()
    a.wait_app()
    check(a.state('S.ui.tab') == 'leads', 'reload stays on the same screen')

    # ---- words: messages, call times, Activity
    check(a.state('msgHtml("Link: {{payment_link}}. Thanks").indexOf("{{") < 0 && /payment link/.test(msgHtml("Link: {{payment_link}}"))'),
          'a sent message shows a value filled in later as words, not as {{payment_link}}')
    check(a.state('[mmss(0.5), mmss(2.4), mmss(undefined), mmss(NaN), mmss(75)].join("|")') == '0:01|0:02|||1:15', 'call times are whole seconds, never NaN')
    a.tab('activity')
    dup = a.state('Array.from(document.querySelectorAll("#view-activity .ac-c-who")).some(c => { const n = c.querySelector(".ac-who"), r = c.querySelector(".sub2"); return n && r && n.textContent === r.textContent; })')
    check(not dup, 'Activity does not repeat a name as its role')
    check(not a.state('Array.from(document.querySelectorAll("#view-activity .ac-c-cust .sub2")).some(e => e.textContent === "Not about one customer")'), 'Activity leaves the customer cell empty when an entry is about nobody in particular')

    # ---- a stale action, and the unreachable-server bar
    d.tab('leads')
    a.tab('leads')
    lid = a.state('(S.leads.find(l => !l.lost && !l.paid && l.temp !== "closed") || {}).id || null')
    if lid:
        a.page.evaluate('id => { S.ui.ldOpen[id] = true; S.ui.ldForm = { id, kind: "lost" }; renderLeads(); }', lid)
        a.page.evaluate('() => { liveDisconnect(); LIVE.source = { close() {} }; }')  # this page hears no more updates
        d.page.evaluate('id => { S.ui.ldOpen[id] = true; S.ui.ldForm = { id, kind: "lost" }; renderLeads(); }', lid)
        d.page.click('#view-leads [data-lead="%s"] [data-ldlostsave]' % lid)
        d.wait_state('() => !!S.leads.find(l => l.id === "%s").lost' % lid)
        a.page.click('#view-leads [data-lead="%s"] [data-ldlostsave]' % lid)
        a.wait_state('() => !!S.leads.find(l => l.id === "%s").lost' % lid, timeout=10000)
        msg = a.page.inner_text('#toasts') + ' ' + ' '.join(e.inner_text() for e in a.page.query_selector_all('.lv-err'))
        check('already' in msg.lower(), 'a stale action is refused in words, and the screen then shows what the server holds: "%s"' % msg.strip()[:80])
        d.page.evaluate('id => cmd("leads.reopen", { leadId: id })', lid)
    a.page.evaluate('() => liveOffline()')
    a.page.wait_for_timeout(3000)
    check(a.page.is_visible('#liveBar') and 'cannot be reached' in a.page.inner_text('#liveBar'), 'a lost connection is said in a bar above the screen')
    a.page.evaluate('() => liveOnline()')
    check(not a.page.is_visible('#liveBar'), 'the bar goes when the server is back')

    # ---- a played call: what else a customer does (calling hours only)
    a.tab('call')
    target = None if a.state('liveCallBlock()') else pick_for_call(a, 'p.no.startsWith("QA-")')
    if target:
        a.page.check('#clPlay')
        a.page.click('#btnStart')
        a.page.wait_for_selector('#opts .opt:not([disabled])', timeout=45000)
        check(a.page.is_visible('[data-qaction="silence"]') and a.page.is_visible('[data-qaction="unclear"]') and a.page.is_visible('[data-qaction="hangup"]'),
              'the tray offers says nothing, says something unclear and hangs up')
        a.page.click('#opts [data-reply="me"]')
        a.page.wait_for_selector('#opts [data-reply="go"]:not([disabled])', timeout=20000)
        a.page.click('#opts [data-reply="go"]')
        a.page.wait_for_selector('#opts [data-reply="later"]:not([disabled])', timeout=20000)
        a.page.click('#opts [data-reply="later"]')
        a.page.wait_for_selector('#clTime', timeout=20000)
        choice = a.page.evaluate('() => { const s = document.getElementById("clTime"); const o = s.options[s.options.length - 1]; s.value = o.value; return o.textContent; }')
        a.page.click('#clTimeGo')
        clock = choice.split(', ')[1]
        a.page.wait_for_function('c => document.getElementById("transcript").innerText.split(c).length > 2', arg=clock, timeout=20000)
        check(True, 'the customer can name a time of their own, and Ria repeats it back (%s)' % choice)
        if a.page.is_visible('[data-qaction="hangup"]'):
            a.page.click('[data-qaction="hangup"]')
        a.page.wait_for_selector('#sumBox .cl-sum-out', timeout=20000)
        check(True, 'hanging up ends the call with its outcome on the stage')
    else:
        print('  note: outside calling hours, the played-call part cannot run now')

    a.clean('QA admin'); d.clean('QA desk')
    br.close()
finish('t10_qa')
