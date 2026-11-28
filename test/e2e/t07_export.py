"""Files out: the desk downloads the renewals file and the call log; a POSP cannot."""
from lib import *

with sync_playwright() as p:
    br = browser(p)
    d = sign_in_as(br, DESK)
    d.tab('rules')
    with d.page.expect_download() as dl:
        d.page.click('#view-rules [data-export="renewals"]')
    text = open(dl.value.path(), encoding='utf-8-sig').read()
    check(text.startswith('"policy_no"') or text.startswith('policy_no'), 'the renewals file has its heading row (' + dl.value.suggested_filename + ')')
    check(text.count('\n') >= d.state('S.policies.length'), 'one row per policy')
    check(not PHONE.search(text), 'no full phone number in the file')
    d.tab('log')
    if d.state('S.calls.length'):
        with d.page.expect_download() as dl2:
            d.page.click('#lgOutcomes')
        check(dl2.value.suggested_filename.startswith('renewal-voice-outcomes'), 'the outcome file downloads from the call log')
    d.tab('activity')
    check('downloaded' in d.page.inner_text('#view-activity'), 'each download is in the Activity log')
    d.clean('export')
    d.close()
    v = sign_in_as(br, POSP)
    v.tab('rules')
    check(v.page.is_disabled('#view-rules [data-export="renewals"]'), 'a POSP is not offered the downloads')
    # the server refuses exactly what the screens do not offer a POSP, and allows the one they do
    for name in ['renewals', 'outcomes', 'leads', 'calls', 'activity', 'estimates']:
        r = v.api('GET', '/api/export/' + name)
        check(r['status'] == 403, 'a POSP cannot download ' + name + ' from the server either (' + str(r['status']) + ')')
    check(v.state('S.user.can.export') is False, 'the screens know a POSP may not download')
    v.tab('log')
    check(v.page.is_disabled('#lgExport') and v.page.is_disabled('#lgOutcomes'), 'the call log offers a POSP no download')
    v.tab('activity')
    check(v.page.query_selector('#acExport') is None, 'the Activity screen offers a POSP no download')
    r = v.api('GET', '/api/export/consent')
    check(r['status'] == 200, 'the consent register, offered to everyone on Script and consent, downloads (' + str(r['status']) + ')')
    v.close()
    br.close()
finish('t07_export')
