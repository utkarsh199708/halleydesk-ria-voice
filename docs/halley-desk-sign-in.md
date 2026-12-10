# Signing in with Halley Desk

Ria Voice can accept the Halley Desk shared sign-in: one sign-in for every Halley Desk
product, kept by the Halley Desk identity service (Keycloak, realm `halleydesk`). It is
**off by default**. With it off, Ria Voice behaves as it did before: people sign in with
the email and password of their account here, the server makes no request to the identity
service, and the four routes below answer `404`.

This document says how to switch it on, what each setting means, which roles get in, what
happens to the accounts that already exist, the limits, and what has not been checked.

The code: `src/server/auth/hd-sso.ts` (talking to the identity service and checking its
tokens), `src/server/auth/hd-session.ts` (accounts and sessions), `src/server/http/hd.ts`
(the routes), `src/server/db/migrations/004_hd_sso.sql` (the database columns).

## 1. How to switch it on

1. In the identity service, register Ria Voice as a confidential client of the realm, with
   the authorization code flow, PKCE (S256) and refresh tokens. Give it:

   | In the identity service | Value |
   |---|---|
   | Client id | `ria-voice` (the same in `HD_SSO_CLIENT_ID`) |
   | Redirect address | `<public address>/auth/hd/callback` |
   | Back-channel logout address | `<public address>/auth/hd/backchannel-logout`, with the session id sent |
   | Address after sign-out | `<public address>/` |
   | How the client proves itself at the token endpoint | client id and secret, HTTP Basic |
   | Signing of id tokens | RS256 |

   `<public address>` is the address people type to reach Ria Voice, for example
   `https://voice.demo-motors.example`.

2. The id token must carry the claims Ria Voice checks: `sub`, `sid`, `email`,
   `email_verified`, `products` (a list that contains `ria-voice`), `tenant`, `roles` (a
   list), `dealer` for people with the dealer role, and `name` (or `given_name` and
   `family_name`).

3. Set the settings in section 2 on the Ria Voice server and start it again. The start-up
   log then says "Halley Desk shared sign-in is on (HD_SSO=on)." A missing or wrong setting
   stops the start and is named; its value is never printed.

4. Open Ria Voice. The sign-in screen shows "Sign in with Halley Desk" above the email and
   password form.

5. When everybody signs in that way, you can set `HD_SSO_ONLY=on` to switch the email and
   password form off (section 5).

To switch it off again, set `HD_SSO=off` (or remove it) and start the server again.
Sessions that were started through Halley Desk stop being accepted; password sessions
carry on.

## 2. Settings

| Setting | Meaning |
|---|---|
| `HD_SSO` | `on` or `off`. Default `off`. Nothing below is read while it is off. |
| `HD_SSO_ONLY` | `on` or `off`. Default `off`. `on` switches the email and password sign-in off. Needs `HD_SSO=on`. |
| `HD_SSO_ISSUER` | The address of the realm, exactly as the identity service names itself, for example `https://id.demo-motors.example/realms/halleydesk`. Must start with `https://` (plain `http://` is accepted for `localhost` and `127.0.0.1` only). |
| `HD_SSO_CLIENT_ID` | The client id registered for Ria Voice. Must be `ria-voice`, the name the `products` claim is checked for. |
| `HD_SSO_CLIENT_SECRET` | Secret. The client secret the identity service generated, at least 32 characters. It is sent only to the identity service's token endpoint and is never logged. The keys that protect the sign-in cookie and the stored tokens are made from it, so changing it ends every session started through Halley Desk (people sign in again). |
| `HD_SSO_TENANT` | The organisation this Ria Voice belongs to, as its tenant alias, for example `demo-motors`: lower-case letters, digits and hyphens, starting with a letter or digit, at most 63 characters. A person whose token names another tenant is refused. |
| `HD_SSO_PUBLIC_URL` | The public address of Ria Voice, without a path. The redirect address is this plus `/auth/hd/callback`. It should be the same address as `PUBLIC_URL`; the start-up log says so when the two differ. |

## 3. Routes

All four answer with `Cache-Control: no-store`. With `HD_SSO=off` all four answer `404`.

| Route | What it does |
|---|---|
| `GET /auth/hd/login` | Starts a sign-in: sets a short-lived cookie that only this server can read and sends the browser to the identity service. `?return_to=/path` names a page of Ria Voice to open afterwards; anything that is not a local path is ignored. |
| `GET /auth/hd/callback` | Where the identity service sends the browser back. Checks everything in section 7, finds or makes the account, starts the session and opens Ria Voice. A person who may not come in sees a plain page that says why, with a link to sign out of Halley Desk and a link to try again. |
| `POST /auth/hd/backchannel-logout` | Called by the identity service, not by a browser, when a person signs out of Halley Desk or an administrator ends their session. Body: `logout_token=<signed token>`. Ends the matching sessions here. Replies `200`, `400` when the token is refused, `503` when the token could not be checked just now (the identity service may try again). |
| `GET /auth/hd/logout` | Ends the session here and sends the browser to the identity service to sign out there, then back to the Ria Voice sign-in screen. The "Sign out" button uses it for people who came in through Halley Desk. |

The server tells the web app whether to show the button with a reply header on `/api/`
routes: `x-hd-sign-in: on` or `x-hd-sign-in: only`. With `HD_SSO=off` the header is not
sent. `GET /api/me` adds `"sso": true` to the user of a session that came through Halley
Desk.

## 4. Roles

| Role in Halley Desk | Role in Ria Voice |
|---|---|
| `administrator` | Administrator (`admin`) |
| `operations` | Renewal desk (`desk`) |
| `dealer` | POSP (`posp`). The token must also carry a dealer code. |
| `finance` | No access. The person sees a page that says so. |
| `compliance` | No access. |
| `read-only` | No access. |

A person with several roles gets the highest one that maps (administrator, then
operations, then dealer). A token whose `roles` list holds a value that is not in this
table is refused as a whole, so a new role cannot let somebody in by accident.

The role is read at sign-in and again at every check (section 6). It decides whether the
person may come in. It does not rewrite an account that already exists: see the next
section.

## 5. What happens to the accounts that already exist

Nothing changes for anybody until they use "Sign in with Halley Desk". Passwords stay as
they are, and both ways of signing in work side by side until `HD_SSO_ONLY=on`.

At a person's first shared sign-in, Ria Voice looks for their account:

1. An account already linked to that Halley Desk person (their `sub`, kept in
   `users.hd_sub`).
2. Otherwise an account with the same email address, upper and lower case ignored. The
   address must be confirmed in Halley Desk (`email_verified`). The account is linked from
   then on, and the Activity log says "The account of ... was linked to their Halley Desk
   sign-in, matched by email address. Name and role were not changed."
3. Otherwise a new account is made with the name, email and mapped role from the token,
   and the Activity log says so. It has a random password nobody knows, so it can only be
   used through Halley Desk until an administrator sets a password.

Rules that protect the records already here:

- **Name, id and role of an existing account are never overwritten.** Customers, tasks and
  the Activity log are tied to the account's name, so a different spelling in Halley Desk
  must not move them. To change a name or role, an administrator changes it in Ria Voice
  as before.
- **The identity service is never given less say than the account.** If the account here
  has a higher role than the highest one the token maps to (say the account is
  Administrator and the token says `operations`), the person is refused and told that the
  two roles must be made to agree. An account with a lower role than the token signs in
  with the account's role.
- **No second account under a name already in use.** If no account matches and the name
  in the token is already the name of another account, or of a person on the team who has
  no account yet, no account is made and the person is told to ask an administrator. The
  administrator gives that person an account with the same email address as in Halley
  Desk ("Give an account" beside their name under Team and accounts); the next sign-in links it by email.
  The same page is shown when the name cannot be used for an account here (longer than
  80 characters, for example).
- **A switched-off account stays switched off.** Signing in through Halley Desk does not
  enable it.
- **An account linked to one Halley Desk person is not handed to another** who arrives
  with the same email address.
- A person who signs in through Halley Desk is never asked to choose a new password.

With `HD_SSO_ONLY=on`: `POST /api/login` answers `403 shared_sign_in_only`, sessions that
were started with a password stop being accepted, and the sign-in screen shows only the
Halley Desk button. Accounts and their passwords are kept, so setting it back to `off`
restores the old sign-in. Keep a way in for the first administrator before you set it:
their account must match by email or already be linked.

## 6. Limits

| What | Limit |
|---|---|
| A session started through Halley Desk | Ends 12 hours after sign-in, or after 60 minutes without a request, whichever comes first (and never later than the limits for password sessions). |
| Check with the identity service | Every 5 minutes of use, on the next request, Ria Voice asks the identity service whether the session still stands (a token refresh) and reads the person's roles, tenant and products again. One request asks; others for the same session at that moment wait for its answer. |
| The identity service says no | The session is deleted and the request answers `401`. Said no means: the refresh is refused, the person behind the session changed, or the new token no longer lets the person in (role removed, product removed, other tenant). |
| The identity service cannot be reached, or its answer cannot be read | The session carries on. Ria Voice tries again no sooner than 30 seconds later, and ends the session when 10 minutes have passed since the check was due. |
| Sign-out in Halley Desk | The identity service calls the back-channel logout route and the matching sessions here are deleted at once. If that call does not arrive, the 5-minute check ends the session. |
| Time to finish a sign-in at the identity service | 10 minutes from "Sign in with Halley Desk". |
| Clock difference allowed in tokens | 30 seconds. |
| Logout tokens | Accepted when issued within the last 5 minutes. |
| The identity service's description of itself (discovery) and its key list | Kept for 1 hour. The key list is read again when a token is signed with a key that is not on it, or when it could not be read, but never more often than once in 10 seconds, whether the last read worked or not: tokens that anyone can send do not become a stream of requests to the identity service. Within those 10 seconds a token that needs the list is answered as "could not be checked" (`503` on the back-channel logout route). |
| Each request to the identity service | 10 seconds, 1 MB, redirects are not followed. |

What is stored for a shared session, in the `sessions` table: the person's `sub` and
`sid`, the roles last accepted, and the refresh token and id token, both locked with
AES-256-GCM under keys made from the client secret. The tokens are deleted with the
session. None of this is written to the log or the Activity log.

## 7. What is checked at sign-in

- The browser comes back with the same `state` that the cookie holds, within 10 minutes,
  and, when the identity service sends `iss`, it is the issuer.
- The code is exchanged with the PKCE verifier that only this browser's cookie holds.
- The id token is signed with RS256 by a key on the identity service's key list, and names
  that key (`kid`); no other algorithm is accepted, and a token that names no key is
  refused without the key list being read.
- `iss` is `HD_SSO_ISSUER`, `aud` contains the client id, `azp` (when present) is the
  client id, `exp` has not passed, `iat` is not in the future, `nonce` is the one this
  sign-in started with.
- `sub` and `sid` are present, `products` contains `ria-voice`, `tenant` is
  `HD_SSO_TENANT`, `roles` holds only known roles, a dealer has a dealer code, the email
  is present and confirmed.
- The discovery document names the same issuer as the setting and all four addresses Ria
  Voice uses (authorization, token, key list and end-session), each `https://` (or local
  `http://`). A document without an end-session address is refused.

Every one of these has a test with a token or an answer that fails it
(`test/server/hd-sso.test.ts`, `test/server/hd-routes.test.ts`). The tests run against a
stand-in for the identity service inside the test process (`test/server/hd-idp.ts`), with
keys and a client secret made at run time.

## 8. Things to know

- With the setting off, one detail differs from before: `POST /auth/hd/backchannel-logout`
  answers `404`. Before this change, a `POST` to an address the server did not know was
  answered `403` by the same-site rule. The three `GET` routes answered `404` before and
  still do.
- The dealer code is required for the dealer role but is not used further: which
  customers a POSP sees is decided, as before, by who owns them in Ria Voice.
- Signing out from the refusal page reaches the identity service without the id token
  (none was kept), so the identity service may ask the person to confirm.
- "One request asks, the others wait" (section 6) holds inside one server process. Ria
  Voice runs as one process today. With several, two processes could ask at the same
  moment, and an identity service that allows a refresh token to be used only once could
  then end the session.
- The identity service must send a refresh token. Without one the sign-in stops with
  "try again later", because the 5-minute check could not be made.
- If the identity service cannot be reached during a sign-in, the person sees a page that
  says so (`503`); nobody is signed in on a guess.

## 9. What was not checked

- **It has not been run against the real identity service.** Every test, and the one
  run in a browser, used the stand-in. The claim names (`products`, `tenant`, `roles`,
  `dealer`), the back-channel logout call and the sign-out redirect follow the ticket and
  the OpenID Connect documents, not an observed Keycloak.
- **It has not been run in a browser against a real deployment.** The sign-in, the
  sign-out and the refusal page were run once in headless Chromium against a local demo
  server and the stand-in. No other browser, no phone, and no real person at a real
  sign-in page.
- Not run on PostgreSQL in this work: the tests used the built-in database. The migration
  uses plain `ALTER TABLE ... ADD COLUMN` and partial indexes.
- Not checked with more than one server process (section 8).
- Not load tested: many people whose 5-minute checks fall due at the same moment.
- How the identity service behaves when it rotates refresh tokens, beyond storing the new
  one each time.

## 10. The Halley Desk top bar

A person signed in through Halley Desk sees the Halley Desk top bar above Ria Voice's own
screens: the Halley Desk mark (a link to the home page), a product switcher (Home, then the
products the person has, in the fixed order, with Ria Voice marked as the current one), their
name and organisation, and "Sign out". The design and markup are the shared ones; the
stylesheet `web-src/topbar/topbar.css` is a byte-for-byte copy of the shared `topbar.css` (a
test checks its sha256). Do not change it here.

With `HD_SSO=off`, or for a person who signed in with a password, there is no bar: the page
makes no request for it, loads no stylesheet for it and its layout is unchanged.

How it gets its data: the web app is a single-page app, so the server gives the bar as data
on `GET /auth/hd/bar` (same origin, `no-store`), built from the person's own shared session:
the `products` and `name` the identity service last gave are kept with the session and read
again at every five-minute check. Only products the person has are in the reply. Without a
shared session it answers `401`, with `HD_SSO=off` `404`, and no bar is drawn. The page
(`web-src/js/live/topbar.js`) writes the shared markup from it with text as text, loads
`topbar/topbar.css` and `topbar/fit.css` (Ria Voice's own layout adjustment: the rail is
shorter by the bar's height on wide screens), and asks again every five minutes.

"Sign out" in the bar is a form sent by POST to `/auth/hd/logout`. A plain form cannot carry
the `X-Requested-With` header the product requires of changes, so this route has its own
protection: a form token made from the session cookie with a key derived from the client
secret, and, where the browser sends `Sec-Fetch-Site`, that it is `same-origin`. The `Origin`
header is not used, so `Referrer-Policy: no-referrer` stays. The `GET /auth/hd/logout` route
and the rail's own "Sign out" button are kept as they were.

With `HD_SSO=on` the Content-Security-Policy's `form-action` also allows the issuer's origin
(`HD_SSO_ISSUER`), because after "Sign out" the browser is sent on to the identity service. If
the identity service's end-session address is on another origin than the issuer, the browser
will block that redirect: add it to the policy.

| Setting | Meaning |
|---|---|
| `HD_HOME_URL` | The Halley Desk home page, for example `http://localhost:4370`. Not set: the mark is plain text and the list has no Home. |
| `HD_HOME_URL_RENEWALS`, `HD_HOME_URL_RIA_VOICE`, `HD_HOME_URL_SOLUTIONAI`, `HD_HOME_URL_RIA`, `HD_HOME_URL_RECONMATE_RUNS`, `HD_HOME_URL_RECONMATE_PAYOUTS` | Where each product is: an address that takes a signed-in person straight in (its front page, or its `/auth/hd/login`). The same six values in every product. Not set: shown as "not set up yet" to people who have it. |
| `HD_SSO_TENANT_NAME` | Optional. The organisation's display name, for example `Demo Motors`. Not set: the tenant alias (`HD_SSO_TENANT`) is shown. |

They are read when the server starts, only with `HD_SSO=on`, and checked like
`HD_SSO_ISSUER`: `https://`, or `http://` on `localhost`, `127.0.0.1` or `::1` only, no user
name or password, no `?` or `#` part (a path is allowed). A wrong one stops the start and is
named; its value is not printed. Nothing about the bar is built into the web app.

What was checked: the tests in `test/server/hd-bar.test.ts` (the items, their order, a product
the person lacks being absent from the reply, `aria-current="true"` on Ria Voice only, "not set
up yet", names written as text, the products read again at the five-minute check, the sign-out
form and its token, the security headers, the settings, nothing with `HD_SSO=off`, the
stylesheet's sha256). The markup test runs `topbar.js` against a small stand-in for the DOM, not
a browser.

What was not checked: the bar with the real identity service or a real deployment; screen
readers; browsers other than the one named in the change's report.
