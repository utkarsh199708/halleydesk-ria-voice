"""A POSP signs in and sees only their own customers on every screen, with no administrator
controls."""
from lib import *

with sync_playwright() as p:
    br = browser(p)
    a = sign_in_admin(br)
    others = a.state('S.policies.filter(p => p.agent !== "%s").map(p => p.name)' % POSP_NAME)
    mine = a.state('S.policies.filter(p => p.agent === "%s").map(p => p.name)' % POSP_NAME)
    a.close()
    v = sign_in_as(br, POSP)
    check(v.state('S.user.role') == 'posp', 'the POSP is signed in')
    check(v.state('S.policies.every(p => p.agent === "%s" || p.handler === "%s")' % (POSP_NAME, POSP_NAME)), 'the state holds only their own customers')
    check(v.state('S.policies.length') == len(mine), 'all %d of their customers are there' % len(mine))
    check(v.state('S.leads.every(l => l.agent === "%s" || l.handler === "%s")' % (POSP_NAME, POSP_NAME)), 'only their own leads')
    check(v.state('S.calls.every(c => getPolicy(c.policyNo) ? getPolicy(c.policyNo).agent === "%s" : c.agent === "%s")' % (POSP_NAME, POSP_NAME)), 'only calls to their own customers')
    for t in SCREENS:
        v.tab(t)
        if t == 'compliance':
            for part in ['consent', 'checks', 'record', 'incidents']:
                v.page.click('.cp-nav [data-cppart="%s"]' % part)
                text = v.page.inner_text('#view-compliance')
                leak = [n for n in others if n in text]
                check(not leak, 'compliance, %s: no other owner\'s customer%s' % (part, (' (' + ', '.join(leak[:3]) + ')') if leak else ''))
            v.page.click('.cp-nav [data-cppart="script"]')
        text = v.page.inner_text('#view-' + t)
        leak = [n for n in others if n in text]
        check(not leak, t + ': no other owner\'s customer on screen' + (' (' + ', '.join(leak[:3]) + ')' if leak else ''))
    v.tab('rules')
    check(v.page.is_visible('#ruReadOnly') and v.page.query_selector('#ruImport') is None and v.page.query_selector('#ruTeam') is None, 'no rule changes, list loading or team administration')
    v.tab('leads')
    check(v.page.query_selector('#view-leads [data-ldpay]') is None and v.page.query_selector('#view-leads [data-ldreassign]') is None and v.page.query_selector('#ldOwner') is None, 'no payments, reassigning or owner filter on Leads')
    v.tab('compliance')
    check(v.page.query_selector('[data-cpapprove]') is None, 'no script approval')
    v.tab('activity')
    check(v.page.query_selector('#acExport') is None, 'no Activity export')
    r = v.api('POST', '/api/cmd/rules.update', {'maxAttempts': 2})
    check(r['status'] == 403, 'the server refuses a rule change from a POSP')
    other = a_no = None
    v.clean('POSP')
    br.close()
finish('t08_posp')
