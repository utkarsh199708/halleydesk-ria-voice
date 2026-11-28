#!/usr/bin/env python3
"""Screenshots of the Renewal likelihood screen. Usage: python3 tools/ml/shots.py /abs/dist/index.html /abs/outdir /abs/sample-list.csv
For each width (1440x900, 1024x768, 390x844): the sample list, one breakdown open, after several calls, the imported list,
and a 200-policy list. Prints console errors."""
import sys, os, asyncio, json, datetime
from playwright.async_api import async_playwright
src, out, csvp = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2]), os.path.abspath(sys.argv[3]); os.makedirs(out, exist_ok=True)
SIZES = [(1440, 900, 'w'), (1024, 768, 'm'), (390, 844, 'p')]


def big_csv():
    head = 'policy_no,customer_name,phone,preferred_language,vehicle,registration_no,insurer,expiry_date,last_year_premium,renewal_premium,ncb_percent,assigned_agent,do_not_call,whatsapp_consent,alt_quote_1_insurer,alt_quote_1_premium,alt_quote_2_insurer,alt_quote_2_premium,years_with_us,claim_last_year,on_loan'
    vs = ['Hatchback 1.2L Petrol', 'Sedan 1.5L Diesel', 'Motorcycle 125cc', 'Scooter 110cc', 'Compact SUV 1.5L Diesel', 'MPV 1.5L Diesel']
    ags = ['Deepa Rani', 'Kowsalya Ravi', 'Vasanth Raj', 'Arun Kumar Pandian']
    rows = [head]; t = datetime.date.today()
    for i in range(200):
        h = (i * 7919) % 1000
        last = [9600, 15800, 1500, 1840, 21000, 14600][i % 6] * (0.8 + (h % 40) / 100)
        ren = last * (0.95 + (h % 25) / 100)
        exp = t + datetime.timedelta(days=i % 31)
        q = '' if i % 5 == 0 else 'Insurer B,%d,Insurer C,%d' % (ren * 0.94, ren * 0.9)
        rows.append('T-%04d,Customer %03d,98%08d,%s,%s,TN 0%d AB %04d,Insurer A,%s,%d,%d,%d,%s,%s,%s,%s,%s,%s,%s' % (
            i, i, i, 'Tamil' if i % 2 else 'English', vs[i % 6], i % 9, i, exp.isoformat(), last, ren, [0, 20, 25, 35, 45, 50][h % 6], ags[i % 4],
            'Y' if i % 37 == 0 else 'N', 'Y' if i % 4 else 'N', q or ',,,', (h % 9) + 1 if i % 3 else '', 'N' if i % 4 else '', 'Y' if i % 6 == 0 else ''))
    p = os.path.join(out, 'list-200.csv'); open(p, 'w').write('\n'.join(rows) + '\n'); return p


async def shoot(b, w, h, tag, errs, big):
    pg = await b.new_page(viewport={"width": w, "height": h})
    pg.on("pageerror", lambda e: errs.append("pageerror: " + str(e)[:200]))
    pg.on("console", lambda m: errs.append("console: " + m.text[:200]) if m.type in ("error", "warning") else None)
    await pg.goto("file://" + src); await pg.wait_for_timeout(500)
    await pg.evaluate("() => { CONFIG.enforceCallingWindowInDemo = false; document.getElementById('demoMenu').open = true; }")
    shot = lambda n, full=True: pg.screenshot(path=os.path.join(out, '%s-%s.png' % (tag, n)), full_page=full)
    await pg.click('#tab-score'); await pg.wait_for_timeout(300)
    await shot('1-sample')
    ov = await pg.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
    if ov > 0: errs.append('horizontal scroll %s at %d' % (ov, w))
    await pg.click('#view-score [data-scopen="HD-MOT-2026-00102"]'); await pg.wait_for_timeout(250)
    await pg.locator('#view-score tr.sc-detail').screenshot(path=os.path.join(out, '%s-2-breakdown.png' % tag))
    await pg.click('#view-score [data-scsort="help"]'); await pg.wait_for_timeout(200)
    await shot('3-help', False)
    # several calls: renew, price objection, no answer, not interested
    await pg.evaluate("() => { window.speak = () => new Promise(r => setTimeout(r, 20)); }")
    for no, steps in [('HD-MOT-2026-00107', ['me', 'go', 'renew', 'wa']), ('HD-MOT-2026-00102', ['me', 'go', 'price', 'q1', 'okq']),
                      ('HD-MOT-2026-00103', None), ('HD-MOT-2026-00114', ['me', 'go', 'notint'])]:
        await pg.evaluate("(a) => startCall(a[0], a[1] ? {} : { noAnswer: true }).catch(() => {})", [no, steps])
        if steps:
            for s in steps:
                await pg.wait_for_selector('#opts [data-intent="%s"]' % s, timeout=30000); await pg.click('#opts [data-intent="%s"]' % s)
        await pg.wait_for_function("() => call.ended === true", timeout=30000); await pg.wait_for_timeout(300)
    await pg.click('#tab-score'); await pg.wait_for_timeout(300)
    await pg.click('#view-score [data-scsort="estimate"]'); await pg.wait_for_timeout(200)
    await shot('4-after-calls')
    await pg.evaluate("(t) => loadCsvText(t, 'list.csv')", open(csvp, encoding='utf-8').read()); await pg.wait_for_timeout(300)
    await pg.click('#tab-score'); await pg.wait_for_timeout(300)
    await shot('5-imported')
    first = await pg.evaluate("() => S.policies[0].no")
    await pg.click('#view-score [data-scopen="%s"]' % first); await pg.wait_for_timeout(200)
    await pg.locator('#view-score tr.sc-detail').screenshot(path=os.path.join(out, '%s-6-imported-breakdown.png' % tag))
    if big:
        await pg.evaluate("(t) => loadCsvText(t, 'list-200.csv')", open(big, encoding='utf-8').read()); await pg.wait_for_timeout(300)
        await pg.click('#tab-score'); t0 = await pg.evaluate("() => { const t = performance.now(); renderScore(); return performance.now() - t; }")
        print('%s: 200 policies render in %.0f ms, rows %s' % (tag, t0, await pg.locator('#view-score tr.sc-row').count()))
        await shot('7-200', False)
        ov = await pg.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
        if ov > 0: errs.append('horizontal scroll %s at %d with 200' % (ov, w))
    await pg.close()


async def main():
    big = big_csv()
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        errs = []
        for w, h, tag in SIZES:
            await shoot(b, w, h, tag, errs, big)
        await b.close()
    print('screenshots in', out); print('errors:', sorted(set(errs)) if errs else 'none')
asyncio.run(main())
