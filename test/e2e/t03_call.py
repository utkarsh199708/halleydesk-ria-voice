"""A call started from the Live call screen and played through "Play the customer yourself" to a
renewal agreed. Then the lead, the team task, the call log entry with its checks, the dashboard
and the Activity entry all show it, and a second browser (the desk, on Leads) gets the change
without reloading."""
from lib import *
import json

PATH = ['me', 'go', 'renew', 'wa']

with sync_playwright() as p:
    br = browser(p)
    a = sign_in_admin(br)
    # a customer of the POSP whom Ria may call now, soonest expiry first (the scheduler may have called some already)
    d = sign_in_as(br, DESK)
    d.tab('leads')
    a.tab('call')
    no = pick_for_call(a, 'p.agent === "%s"' % POSP_NAME, tries=5) or pick_for_call(a)
    target = a.state('(() => { const p = getPolicy("%s"); return p ? { no: p.no, name: p.name, days: daysLeft(p), wa: p.wa } : null; })()' % no) if no else None
    check(target is not None, 'a customer Ria may call is on the list')
    open('/tmp/hd-e2e-target.json', 'w').write(json.dumps(target))
    a.page.check('#clPlay')
    if not in_calling_hours_possible() or a.state('liveCallBlock() === "Outside calling hours"'):
        check(a.page.is_disabled('#btnStart') and 'calling hours' in a.page.inner_text('#clBlock').lower(), 'outside calling hours Start AI call is not offered, and the screen says why')
        r = a.api('POST', '/api/cmd/calls.start', {'policyNo': target['no']})
        check(r['status'] == 409 and 'calling hours' in r['body']['error']['message'].lower(), 'outside 9 AM to 9 PM India time the server refuses the call too')
        print('  note: outside calling hours, the rest of the call test cannot run now')
        a.clean('live call'); d.clean('desk'); br.close(); finish('t03_call'); raise SystemExit(0)
    a.page.click('#btnStart')
    # the scheduler may be using every line for its own calls: the call waits for a free one, as the screen says
    a.page.wait_for_selector('#opts .opt', timeout=120000)
    check(True, 'the call started and the customer\'s possible replies show as buttons')
    a.page.wait_for_timeout(600)
    a.shot('call-live-1440')
    check('AI assistant' in a.page.inner_text('#transcript'), 'Ria\'s first line, with the AI disclosure, is on the transcript')
    for rid in PATH if target['wa'] else ['me', 'go', 'renew', 'sms']:
        a.page.wait_for_selector('#opts [data-reply="%s"]:not([disabled])' % rid, timeout=20000)
        a.page.click('#opts [data-reply="%s"]' % rid)
    a.page.wait_for_selector('#sumBox .cl-sum-out', timeout=20000)
    a.wait_state('() => !!S.calls.find(c => c.policyNo === "%s" && c.outcome === "renewal_agreed")' % target['no'])
    a.page.wait_for_function('() => /Renewal agreed/.test(document.querySelector("#sumBox").innerText)')
    check(True, 'the call ended with the outcome on the stage: renewal agreed')
    guards = a.page.inner_text('#guards')
    check('Says she is an AI' in guards and 'Identity confirmed' in guards, 'the checks on the call are shown')
    a.page.wait_for_timeout(600)
    a.shot('call-ended-1440')
    lead = a.state('S.leads.find(l => l.policyNo === "%s")' % target['no'])
    check(lead and lead['outcome'] == 'renewal_agreed' and lead['temp'] == 'hot', 'the lead is hot with the outcome renewal agreed')
    a.tab('leads')
    check(target['name'] in a.page.inner_text('#ld-lane-hot'), 'the lead is in the Hot lane')
    if target['days'] <= 3:
        a.tab('tasks')
        check('Help ' + target['name'].split(' ')[0] + ' complete the payment' in a.page.inner_text('#view-tasks'), 'a team task to help with the payment (3 days or less left)')
    a.tab('log')
    log = a.page.inner_text('#view-log')
    check(target['name'] in log and 'Renewal agreed' in log, 'the call log has the call')
    check('Said she is an AI assistant' in log and 'Confirmed identity before policy details' in log, 'the call log entry shows its checks')
    a.tab('dashboard')
    check(a.state('S.dashboard.agreed.n') >= 1 and a.state('S.dashboard.calls.made') >= 1, 'the dashboard counts the agreed renewal and the call')
    check('Renewals agreed' in a.page.inner_text('#view-dashboard'), 'the dashboard shows the figures')
    a.tab('activity')
    check('Started an AI call to ' + target['name'] in a.page.inner_text('#view-activity'), 'the Activity log has the call')
    # the desk's browser was not reloaded
    d.wait_state('() => !!S.leads.find(l => l.policyNo === "%s" && l.outcome === "renewal_agreed")' % target['no'], timeout=15000)
    d.page.wait_for_function('n => document.querySelector("#ld-lane-hot").innerText.includes(n)', arg=target['name'])
    check(True, 'the second browser (desk, on Leads) shows the new lead without a reload')
    a.clean('live call'); d.clean('desk watching')
    br.close()
finish('t03_call')
