"""Recorded voice on the Live call screen: in the simulator, each line Ria says on the call on screen is played from
its recording (the voice pack the web build includes), one after another; the customer speaking stops her; with the
switch off nothing plays; and every line of a sample customer's call has a recording on the day the samples are made."""
from lib import *

with sync_playwright() as p:
    br = browser(p)
    a = sign_in_admin(br)
    voice = []
    a.page.on('response', lambda r: voice.append((r.status, r.url)) if '/voice/' in r.url else None)
    a.tab('call')
    a.wait_state('() => !!RV.state.langs')
    check(a.state('RV.available() && RV.has("en") && RV.has("ta")'), 'the voice pack is loaded, with English and Tamil recordings')
    check(a.page.is_visible('#clSound') and a.page.is_checked('#clSound'), 'the Live call screen has the switch for Ria\'s voice, on by default')
    no = pick_for_call(a)
    check(no is not None, 'a customer Ria may call is on the list')
    if not in_calling_hours_possible() or a.state('liveCallBlock() === "Outside calling hours"'):
        print('  note: outside calling hours, the call part of the voice test cannot run now')
        a.clean('voice'); br.close(); finish('t12_voice'); raise SystemExit(0)

    # ---- the person plays the customer: Ria's lines are played in order, and a reply stops her
    a.page.check('#clPlay')
    a.page.click('#btnStart')
    a.page.wait_for_selector('#opts .opt', timeout=120000)
    a.wait_state('() => RV.state.played >= 1', timeout=20000)
    check(True, 'her first line is played from its recording')
    check(a.state('!!RV.state.cur || RV.state.played >= 2'), 'the lines of her opening play one after another')
    a.page.wait_for_selector('#opts [data-reply="me"]:not([disabled])', timeout=20000)
    a.page.click('#opts [data-reply="me"]')
    check(a.state('RV.state.q.length === 0'), 'the customer speaking stops her: nothing of the old turn is left waiting')
    before = a.state('RV.state.played')
    a.wait_state('() => RV.state.played > %d' % before, timeout=20000)
    check(True, 'her answer to the customer is played')

    # ---- with the switch off nothing more is played
    a.page.uncheck('#clSound')
    check(a.state('!RV.state.cur && RV.state.q.length === 0 && !RV.state.on'), 'switching her voice off stops it at once')
    a.page.wait_for_selector('#opts [data-reply="go"]:not([disabled])', timeout=20000)
    off = a.state('RV.state.played')
    a.page.click('#opts [data-reply="go"]')
    a.page.wait_for_selector('#opts .opt:not([disabled])', timeout=20000)
    a.page.wait_for_timeout(1500)
    check(a.state('RV.state.played') == off, 'with her voice off the next lines are text only')
    a.page.check('#clSound')
    a.page.click('#btnStop')
    a.page.wait_for_selector('#sumBox .cl-sum-out', timeout=30000)

    check(a.state('RV.state.missed') == 0, 'every line of the call had a recording')
    ok = [u for s, u in voice if s in (200, 206, 304)]
    bad = [(s, u) for s, u in voice if s not in (200, 206, 304)]
    check(len(ok) >= 1 and not bad, 'the recordings are served by this server' + ('' if not bad else ' (%s)' % bad[:2]))
    a.shot('call-voice-1440')
    a.clean('voice')
    br.close()
finish('t12_voice')
