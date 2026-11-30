"""The renewal list: the broker's sample file and a small file with real-looking numbers and
broken rows. The server's summary and warnings show on the Rules screen; the rejected rows
come back as a file, with every phone number hidden."""
from lib import *
import datetime, os, tempfile

SAMPLE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'core', 'data', 'test', 'sample-list.csv')

def own_file():
    t = datetime.datetime.utcnow() + datetime.timedelta(minutes=330)
    day = lambda n: (t + datetime.timedelta(days=n)).strftime('%Y-%m-%d')
    rows = [
        'policy_no,customer_name,phone,preferred_language,vehicle,registration_no,insurer,expiry_date,last_year_premium,renewal_premium,ncb_percent,assigned_agent,do_not_call',
        'E2E-0001,Meena Krishnan,9876543210,Tamil,Hatchback 1.2L Petrol,TN 01 AB 1234,Insurer A,%s,9800,10200,20,Vasanth Raj,n' % day(12),
        'E2E-0002,Rahul Verma,+91 98450 12345,Hindi,Sedan 1.5L Diesel,KA 05 MN 4321,Insurer B,%s,21000,21900,35,Deepa Rani,n' % day(18),
        'E2E-0003,Fatima Begum,91234 56789,English,Scooter 110cc,TN 09 CD 5678,Insurer C,%s,1900,2050,0,Kowsalya Ravi,' % day(25),
        ',No Policy Number,9988776655,English,Sedan,TN 02 XY 9999,Insurer A,%s,5000,5200,20,Deepa Rani,n' % day(10),
        'E2E-0005,Bad Premium,9123456780,English,Sedan,TN 03 XY 1111,Insurer A,%s,5000,lots,20,Deepa Rani,n' % day(10),
    ]
    f = os.path.join(tempfile.mkdtemp(), 'e2e-renewals.csv')
    open(f, 'w').write('\n'.join(rows) + '\n')
    return f

with sync_playwright() as p:
    br = browser(p)
    a = sign_in_admin(br)
    a.tab('rules')
    before = a.state('S.policies.length')
    a.page.set_input_files('#ruFile', SAMPLE)
    a.page.wait_for_selector('#ruReport .ru-rfigs', timeout=20000)
    rep = a.page.inner_text('#ruReport')
    check('sample-list.csv' in rep and 'Loaded' in rep, 'the sample list is loaded and the summary shows: ' + ' '.join(rep.split()[:12]))
    a.shot('import-sample-1440')
    a.page.set_input_files('#ruFile', own_file())
    a.page.wait_for_function('() => /e2e-renewals.csv/.test(document.querySelector("#ruReport").innerText)', timeout=20000)
    rep = a.page.inner_text('#ruReport')
    check('Rejected' in rep, 'the small file loads with rejected rows counted')
    a.wait_state('() => S.policies.some(p => p.no === "E2E-0001")')
    check(a.state('S.policies.length') > before, 'the new policies are on the list')
    phones = a.state('S.policies.filter(p => p.no.startsWith("E2E-")).map(p => p.phone).join(" ")')
    check(not PHONE.search(phones) and 'XX' in phones, 'only hidden numbers reach the screen: ' + phones)
    check(a.state('getPolicy("E2E-0003").dnc'), 'a blank do-not-call cell loads as do not call')
    a.shot('import-own-1440')
    with a.page.expect_download() as dl:
        a.page.click('#ruRejects')
    path = dl.value.path()
    text = open(path, encoding='utf-8-sig').read()
    check('reason' in text.lower() and 'No Policy Number' in text and 'Bad Premium' in text, 'the rejected rows come back as a file with the reason')
    check(not PHONE.search(text), 'the reject file holds no full phone number')
    a.tab('activity')
    check('e2e-renewals.csv' in a.page.inner_text('#view-activity'), 'the load is in the Activity log')
    a.clean('import')
    a.close()
    br.close()
finish('t06_import')
