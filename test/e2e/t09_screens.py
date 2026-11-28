"""Every screen renders with the server's data, with no console error and no request off the
origin, and is photographed at 1440 and 390 pixels wide (administrator; the POSP at 1440)."""
from lib import *

with sync_playwright() as p:
    br = browser(p)
    for width in (1440, 390):
        a = sign_in_admin(br, width)
        for t in SCREENS:
            a.tab(t)
            check(len(a.page.inner_text('#view-' + t)) > 40, '%s at %d renders' % (t, width))
            if t == 'leads' and a.page.query_selector('#view-leads [data-ldmore]'):
                a.page.click('#view-leads [data-ldmore]')
            sw = a.page.evaluate('document.documentElement.scrollWidth')
            check(sw <= width + 1, '%s at %d has no sideways page scroll (%d)' % (t, width, sw))
            a.shot('%s-%d' % (t, width))
        a.clean('admin screens at %d' % width)
        a.close()
    v = sign_in_as(br, POSP)
    for t in SCREENS:
        v.tab(t)
        v.shot('posp-%s-1440' % t)
    v.clean('POSP screens')
    s = Session(br, 390).open()
    s.shot('signin-390')
    s.close()
    br.close()
finish('t09_screens')
