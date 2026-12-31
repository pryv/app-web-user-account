# Changelog

## Unreleased

### Security

- Lockfile: `ws` 8.23.1 to 8.23.4 (a transitive dependency of `@pryv/socket.io` through `engine.io-client`), which
  fixes four denial-of-service advisories in `ws`. No change to the application code.

## 0.47.0 - 2026-12-27

Relationship reach on accept, through `@pryv/cmc` 3.30.0: applications of a requesting practice may read, through the
consent grant, what the accepting account shares, each read through a short-lived, read-only access. It needs a core
on open-pryv.io 2.0.0-rc.112 or later with `cmc.reach.enabled` set (off by default on every core); against a core or
an offer without reach the pages are as before. Checked live with an API probe on sandbox.pryv.me (an invitation
asking for reach, accept, roster, a reach access minted, reach turned off: 14/14 with `@pryv/cmc` 3.30.0).

### Added

- **Approving an offer that asks for reach: a line of its own, ticked by default.** On `/cmc-accept` and on the
  consent invites of `/auth`, an offer carrying `request.features.reach: true` (never a membership) shows "Connected
  systems and apps of this practice may read the data you share", which the person may untick before approving. The
  accept then carries `content.features.reach: true` only when it stayed ticked; unticked, nothing is sent (silence is
  off). The page passes the choice as `opts.features.reach` of `cmc.acceptInvite`, which writes it on the accept
  trigger (`@pryv/cmc` 3.30.0). The line also needs a delegable offer (`accessType: 'app'`), the only kind the
  platform and the library accept with reach: it is no longer shown on a non-delegable offer, where it never had an
  effect.
- **The page of a consent grant lists who reads through it.** On the access details page of a grant this account gave
  (Connected apps, Details), a "Connected systems of this practice" card lists the live reach accesses of that
  relationship as "Read by {application} for {practice}" (e.g. "Read by Clinic dashboard for drclinic@example.test"), until when, each linking to its own page. In Connected apps,
  each reach access says the same on its card.
- **"Stop connected systems of this practice reading".** The same card turns reach off after a confirmation: it writes
  `consent/scope-update-cmc` with `features: { reach: false }` on the relationship's collectors stream and waits for
  the outcome. Afterwards the card says reach is off and that only a new invitation from the practice turns it back
  on. When some reach accesses could not be deleted yet (`cmc-scope-update-reach-children-left`, retried by the
  platform), it reads "Being removed", not an error; the same shows when the page is opened while accesses are left.

### Changed

- **Dependencies:** `@pryv/cmc` ^3.30.0 (from ^3.27.0), which writes the reach choice on the accept trigger itself;
  the page no longer wraps the connection it hands the library.

## 0.46.0 - 2026-12-23

For open-pryv.io 2.0.0-rc.112, whose registry clients can be bound to one account (`accountBinding`): the consent
page now says in its own words when an app is bound to no account or to another one. Against an earlier core those
refusals never happen and the page is as before. Also: the reset password page asks for the new password twice,
and fixes of the consent rows and the account nav links.

### Changed

- **Consent page: an app bound to one account says so in the page's own words.** From open-pryv.io 2.0.0-rc.112 a
  registry client registered with `accountBinding` serves only the account the platform operator binds it to; the
  core refuses the signed-in offer and Accept with `403 access_denied` and `reason: "client-not-bound"` (no account
  bound yet) or `"client-bound-elsewhere"` (another account). The page now shows "This app is not set up for any
  account yet. Contact the platform operator." and "This app is set up for another account. Sign in with that
  account, or contact the platform operator." instead of the core's English message (`consentRefusalKey`,
  `src/lib/oauth2Flow.ts`).
- **Consent page: an authorization the app started for another account says so in the page's own words.** When the
  app's launch is bound to one account and another one signs in, the core refuses the signed-in offer and Accept with
  `403 access_denied` and `reason: "launch-wrong-account"`; the page now shows "The app started this authorization
  for another account. Sign in with that account, or go back to the app and start again." instead of the core's
  English message.
- **Reset password: the new password is typed twice, and a reset link that names the account shows the login
  read-only.** The "Set a new password" step (`?resetToken=`) now asks for the new password twice, says "The two
  passwords do not match." and offers no submit while they differ. When the link also carries `&username=` (reset
  mails from a coming open-pryv.io release add it), the login is shown read-only and sent as is; without it (today's
  mails) the "Username or email" field stays editable as before.

### Fixed

- **Consent rows wrap at spaces.** A permission row split its label and hints in the middle of words in a narrow
  card ("Cerebrospinal fluid res/ults", "(already allowe/d)"); only a token longer than the row is broken now.
- **Account nav links no longer carry the current page's filters.** On the Audit trail with filters
  (`?app=…&kind=…&from=…`), every other account tab link carried them too. The nav links now keep only the platform
  (`pryvServiceInfoUrl`), the hand-off params (`username`, `backUrl`, `backLabel`) and `lang`
  (`accountNavPath`, `src/lib/sessionPaths.ts`).

### Security

- Build tool `vite` raised to 8.4.4 (GHSA-p4f5-76q4-ffq7, critical: a network-exposed development server allowed
  remote code execution; development server only, nothing in the built site changes in behaviour).
- Test dependency `parse5` (under `jsdom`) at 8.1.1 in the lockfile (GHSA-wp8c-jm64-5g84, high: denial of service
  on crafted input). Test environment only, nothing shipped changes. `npm audit`: 0.

## 0.45.2 - 2026-12-16

Two fixes of the account pages; no core change needed (works with the cores 0.45.0 supports).

### Fixed

- **Account pages: a session the platform no longer accepts now leads to sign-in instead of failing calls.** A
  stored token dies when a sign-in with the same app id elsewhere replaces it on its access, or when it is revoked;
  the account pages still looked signed in, and actions such as turning MFA on or off failed with
  `403 invalid-access-token` ("Cannot find access from token."). The account shell now checks the stored session
  once with the platform (`accessInfo`) when it opens, and the Security page's MFA activate and deactivate do the
  same on that answer: the session is dropped and the visitor goes to `/signin`, coming back to the page asked for
  (`returnTo`) with the entry link's `backUrl` / `backLabel` and platform kept (`useDropRejectedSession`,
  `src/lib/rejectedSession.ts`). A network error or a server failure keeps the session, and a suspended account
  (`403 account-suspended`) keeps it too and shows its own screen.
- **Ending the session from a page keeps the platform.** The router applies a navigation as a transition, so the
  session was cleared first and the page re-rendered without it on the way to `/signin`. On the account pages the
  account guard then sent the visitor to `/signin` without `pryvServiceInfoUrl` (the deployment's default platform
  was used) and with the page left as `returnTo`. This hit Sign out (account pages and the suspended screen),
  revoking the session's own access (access details), and deleting the account (Data rights), which now lands on
  `/signin` on the deleted account's platform with nothing to return to. "Switch account" on `/cmc-accept`,
  `/cmc-scope-update` and `/transfer-claim` showed the page's signed-out card for a moment. The session is now
  dropped in the same transition as the navigation, and the suspended screen's record is forgotten once the
  sign-in page is shown (cleared at once, it showed the account pages for a moment on the way out).

## 0.45.1 - 2026-12-15

A fix of the `/auth` page; no core change needed (works with the cores 0.45.0 supports).

### Fixed

- **`/auth`: Accept on a request that expired or was answered meanwhile no longer costs the app its access**
  (issue 40). Accept wrote first (the app's mismatching access deleted and a new one created, or the existing one
  updated) and learned only from the ACCEPTED post that the request had expired; the refusal then removed the
  fresh access too, leaving the app with none. Accept now reads the request again (`GET {poll}?authPage=1`)
  before anything is written: a request gone (4xx: expired, unknown key) says it has expired
  (`consent.refusalExpired`), one no longer pending says it was already answered (`consent.alreadyAnswered`), one
  another browser claimed shows that card, and a read that fails says the server could not be reached; in each case
  no access is deleted, created or updated, no consent invite answered and nothing posted. The read carries the
  same decide challenge as the page's first read (the claim this page load holds, even when another tab stored its
  own verifier since), so the core echoes it again and the decision still carries the verifier. A short window
  remains between that read and the ACCEPTED post.

## 0.45.0 - 2026-12-11

For open-pryv.io 2.0.0-rc.106, which can suspend an account before the erasure of its automatic deletion
(`account.autoDeletion.suspension.graceDays`, off by default) and takes an optional decide proof on access requests.

### Added

- **The suspended screen.** When any call of the session meets `403 account-suspended`, and right after a sign-in
  (password, second factor, third-party provider) before any `returnURL` is followed, the app shows a dedicated
  screen in place of its pages (`src/components/AccountSuspended.tsx`, gated in the layout): the account (named
  when the schedule carries its `username`, "This account" from an older core) is suspended and will be erased on the date the core gives (`error.data.eraseAt`, or `eraseAt` of the schedule),
  why (a passed date, or the period without use), a **Reactivate my account** button, the line that the data can be
  downloaded only once the account is reactivated, and Sign out (and Back to the delegate's own account for a
  session acting for it). Reactivate calls `account.reactivate` (`POST account/auto-deletion/reactivate`, no
  password); the screen then says the account is active again, and, when the holder's own deletion date had passed
  (`reactivated.dateCleared`), that it was removed and the platform's policy applies again; Continue returns to the
  page. A delegate refused on a date the holder chose (`auto-deletion-delegate-refused`), an erasure already
  started (`invalid-operation`, reason `erasure-in-progress`) and an account no longer suspended are said. The
  schedule is read on its HTTP route (`GET account/auto-deletion`), which a suspended account still answers; the
  batch call is refused. New texts `suspended.*`.
- **Automatic deletion card:** on a platform with a grace period (`features.autoDeletion.suspensionGraceDays`), a
  scheduled deletion adds that the account is suspended at the date and erased that many days later unless
  reactivated (`data.autoDeletion.graceNote`); a transfer does not (it is never suspended). A schedule read as
  suspended (`suspended`, `suspendedAt`, `eraseAt`) shows since and until when, without the form
  (`data.autoDeletion.statusSuspended`).

- **Access requests: the decide proof.** `/auth` claims the access request on its first read: it sends
  `Pryv-Decide-Challenge` (base64url SHA-256 of a 32-byte verifier made with Web Crypto) with
  `GET {poll}?authPage=1` (the core answers `decideChallengeMethod: 'S256'` when it bound the request), and every
  decision it posts (ACCEPTED, REFUSED) carries `Pryv-Decide-Verifier`, to that poll URL only: the verifier the
  echo was obtained with, else the stored one, so a claim whose answer was lost still decides (a core that did not
  bind the request ignores the header), and a second tab storing its own does not swap it. The verifier is kept in
  `localStorage` (`decide-proof:<poll URL>`, one hour at most, swept when expired, removed once the request is
  decided; in memory when storage is unavailable), so a reload, the register route and a password-reset link
  opened in another tab keep the same claim (`src/lib/decideProof.ts`). A link that leaks after the page opened
  it can no longer accept or refuse the request in the user's place. A read answered
  `409 access-request-claimed` (the link was opened in another browser or device first) and a decision answered
  `401 invalid-decide-verifier` show a card saying so (`consent.claimedElsewhere`) in place of the sign-in form or
  the consent screen (the register route reached from such a request shows the same card instead of its form, so
  no account is created without the request's external id); `400 decide-proof-required` shows `consent.decideProofRequired` and logs the id. A core
  without the feature echoes nothing and the page reads and decides exactly as before; when the read with the
  header fails at the network level (a proxy that refuses the header), it is made once more without it. Needed
  before an operator turns on the core's `access.requireDecideProof`.

### Changed

- A `403 account-suspended` is not a rejected session: the stored session is kept (its token is good), where a
  revoked or expired token still drops it.

### Fixed

- **A wide app logo is no longer cropped on the consent screens** (issue 39). `AppIcon` drew every logo in a fixed
  square with `object-cover`, so a word-mark (e.g. 1024x400) showed only its middle. The height stays fixed and the
  width follows the logo up to a cap (`max-w-24`, `max-w-16` at the small size), with `object-contain`; square icons
  look as before.

## 0.44.0 - 2026-12-04

For open-pryv.io 2.0.0-rc.99, whose verification mails carry a short code next to the link, whose
`delegations.createAccount` records an unproved address as pending where registration requires a proved one and
follows the platform's registration policy, and which bounds delegation invites and managed-account creations.

### Added

- **Verify an email address with the code from the mail.** `/verify-email` accepts the short code (`XXXX-XXXX`, any
  case, with or without the dash) as well as the long one of earlier mails: a value of 16 characters or less is sent
  as `code`, a longer one as the link's `token`; a code of the wrong length is said before any call (new text
  `emailVerification.errorCodeLength`), and the field shows a short code grouped as the mail prints it. The consent
  screens (`/auth`, `/cmc-accept`) that wait for a verified address now have a code field in place (new texts
  `consent.verifyEmailCodeLabel`, `consent.verifyEmailCodeSubmit`, `consent.verifyEmailCodeChecking`,
  `consent.verifyEmailCodeInvalid`): enter the code from the mail and the consent unlocks, without leaving the page;
  the code is sent with the address it was mailed to. Against an earlier core the same fields take the long code its
  mails print, and a short value is answered as an invalid code. `consent.verifyEmailWaiting`,
  `emailVerification.pageSubtitle` and `emailVerification.errorLinkInvalid` mention the code.
- **Creating a managed account: what became of its address.** Where the platform requires a proved address at
  registration, open-pryv.io from 2.0.0-rc.99 creates the account with no email and mails a verification link to the
  address given; the success notice now says so (new texts `delegation.noticeManagedEmailPendingSent`,
  `delegation.noticeManagedEmailPendingNotSent`). It needs an `@pryv/delegation` that passes the core's
  `emailStatus` on (3.23.0, now the dependency); against an earlier core the notice is as before.
- **Create a managed account: an invitation-token field, shown once the core asks for one.** From open-pryv.io
  2.0.0-rc.99 `delegations.createAccount` follows the platform's registration policy: where registration needs an
  invitation token, the core refuses a creation without a valid one (`400 invitationToken-invalid`). The form then
  says so (new text `delegation.errInvitationTokenInvalid`) and shows an "Invitation token" field
  (`delegation.invitationTokenLabel`, `delegation.invitationTokenHint`); the token is sent with the next try. The
  platform does not tell beforehand whether a token is needed, so a first try without one is refused, and on such a
  platform it counts toward the daily creation limit. The token goes through `@pryv/delegation` 3.23.0, which
  forwards it.
- **Messages for the delegation limits of open-pryv.io 2.0.0-rc.99:** an invite refused because the invited account
  has too many invitations awaiting its answer, or because this account sent as many as it may (with the limit when
  the core gives it), `delegation-too-many-pending-invites`; a managed-account creation past the daily limit, with
  when to try again, `delegation-too-many-accounts-created`; an email another account already uses,
  `409 item-already-exists` (the core answered it as a taken username before; like a refused token, it counts toward
  the daily creation limit). New texts
  `delegation.errTooManyInvitesReceived`, `errTooManyInvitesSent`, `errTooManyInvitesSentLimit`,
  `errTooManyAccountsCreated`, `errTooManyAccountsCreatedRetry`, `errEmailTaken`.

### Changed

- **An expired invitation:** accepting one now reads "This invitation has expired: ask the account to invite you
  again." and the list is reloaded, since from open-pryv.io 2.0.0-rc.99 the core removes the expired invite when it
  refuses it (`410 delegation-invite-expired`).
- **lib-js dependencies:** `pryv` ^3.23.0 (from ^3.20.0), `@pryv/delegation` ^3.23.0 (from ^3.20.0),
  `@pryv/socket.io` ^3.23.0 (from ^3.13.0), `@pryv/cmc` ^3.27.0 (from ^3.24.0), the releases for open-pryv.io
  2.0.0-rc.99.

## 0.43.0 - 2026-12-03

For open-pryv.io 2.0.0-rc.98, which refuses delegation chains: a session acting for an account no longer offers
what a delegate token cannot do. Against an earlier core, the same actions are hidden while acting too.

### Changed

- **A session acting for an account no longer offers what a delegate token cannot do.** From open-pryv.io
  2.0.0-rc.98 a delegate token (the session "Open" starts on a managed account) does not act as a delegate of the
  accounts that account manages: the core answers `403 delegation-chain-not-allowed` to accepting an invite,
  creating a managed account and getting a token for a managed account. While acting (the local "act as" record,
  or the core's `access-info` reporting a delegate token), the delegation page no longer shows the creation form,
  the Accept buttons or the Open buttons, and says why (new texts `delegation.actingNoCreate`,
  `delegation.actingNoManage`); refusing an invite, dismissing a stale row and inviting a delegate stay. In `/auth`,
  a session that is itself a delegate token is not offered the accounts it manages: the access is for the
  signed-in account, and an app that asked for a managed account only gets the "cannot be used" screen with the new
  cause `delegate-session` (text `consent.managedUnavailableDelegateSession`). The error id is shown as a clear
  message wherever a delegation error is (new text `delegation.errChainNotAllowed`). Signed in directly, nothing
  changes.
- **`ws` 8.23.1 through an npm `overrides` entry** (from 8.21.0, pulled by `@pryv/socket.io` → `socket.io-client`
  → `engine.io-client`, which pins `~8.21.0`): picks up the fix for GHSA-37g9-w4hg-h9qr (memory exhaustion through
  unbounded pong replies). `ws` is the Node.js WebSocket implementation; the browser build uses the native
  WebSocket and does not contain it, so the change is precautionary. The override can go once `engine.io-client`
  accepts `ws` 8.23 or later.

## 0.42.0 - 2026-12-02

`/auth` says why the register refused an accepted access (an expired request, or the HTTP status and error id),
and a second Accept after a refused one works when the existing access was updated in place.

### Fixed

- **`/auth` says why the register refused an accepted access, instead of always "does not match what this app
  requested".** That text is now used only for an `invalid-consent-grant` (with its reason, as before). A request
  the core no longer knows (`unknown-access-key`: expired, or lost to a core restart, since pending requests live in
  the core's memory) reads "This request has expired. Start again from the app." (new text
  `consent.refusalExpired`); any other refusal gets a generic text naming the HTTP status and error id, for example
  `(HTTP 500 · unexpected-error)` (new text `consent.refusalOther`). The core's message and the offending
  permissions are kept on `AccessStateUpdateResult` (`message`, `offending`) and logged to the console as plain
  text; they are never rendered.
- **A second Accept after a refused one works when the existing access was updated in place.** The core versions
  an updated access (its id becomes `<base>:<serial>`), and the page retried with the id it had before the update,
  which the core answers with 409 ("update access failed (409)"). The retry now updates the access the first
  update returned. Likewise, when the existing access was replaced (deleted, then created afresh), the retry no
  longer tries to delete it a second time.

## 0.41.0 - 2026-12-01

`/auth` names a catalogued app only for a browser arriving from one of the entry's new `origins`; add them to your
catalog before upgrading, or the page shows the app id.

### Security / operator action

- **`/auth` shows a catalog name and icon only when the entry lists `origins` and the user arrives from one of
  them; add `origins` to your catalog before upgrading. Without it the app id is shown.** An access request is not
  authenticated, and whoever creates one reads its outcome, so a catalogued `requestingAppId` proved nothing: a
  link to `/auth` sent by anyone showed the curated name and icon of the app it named. The page now records the
  origin of the referrer it was first opened with, once per request key in the tab (a later load of the same
  request, back from a sign-in through another site, keeps it), and names the app from the catalog only when that
  origin is one of the entry's `origins` (an exact `https://host[:port]`, `http://` on a loopback host only for
  local development, or `https://*.example.com` for any host under that domain; at most 32). The request key is
  the poll state's `key`, or the one at the end of the poll URL when the poll state carries none. Otherwise the
  request is shown as an
  uncatalogued one: the declared name with its "not verified" note, or the raw id; a declared name that reads as
  the app's own catalog name is refused too, and the declared purpose is shown attributed to the id. No referrer,
  another origin or the account app's own origin are never vouched. Flows a server starts (a link in a mail, a
  302 from another site) cannot show a catalog name on `/auth`: use OAuth2 there. `/oauth2-authorize` is
  unchanged and still names a catalogued app without `origins`. Works with every core version; no core setting
  involved (`access.returnOrigins` restricts where a request may send the user back, it does not prove who
  created it). List only origins the app fully controls. Older account apps ignore `origins`, so the catalog can
  be updated first.

## 0.40.0 - 2026-12-01

Access requests can name themselves on `/auth` as a marked claim (open-pryv.io 2.0.0-rc.94 or later; older cores
unchanged); the catalogue's `partnerApps[]` name requesting apps too; on small screens the account sections sit
behind a menu button and form fields use 16px text on touch screens (no iOS focus zoom); `react-router-dom` 7.18.7.

### Added

- **An access request can name itself on `/auth`.** When the operator's catalog does not know the request's
  `requestingAppId`, the name the request declared (`requesterDisplay.name`, plain text or a map by language) is
  shown on the sign-in prompt, the Welcome back card and the consent panel, always with fixed small print under
  it: "Name and logo provided by the app, not verified. Identifier: `<id>`" (`consent.declaredNote`); the
  "Who is this for?" step and the managed-account notice carry the note too. The catalog still wins; a declared
  name is held back until the catalog lookup settled, is refused when it holds invisible or format characters
  (variation selectors included, except U+FE0F after a symbol or an emoji; zero-width joiner and non-joiner are
  refused on purpose) or no letter or digit, and is not shown when it reads as another catalogued app's name
  (case, width, accents, spacing and punctuation ignored): the raw id is shown then. A declared logo is shown only
  when the core serves it (hosts listed in its `access:logoHosts`) and over https; a declared purpose is shown as
  plain text in a fixed frame, "{{app}} says: “...”" (`consent.declaredPurpose`), and not for a catalogued app.
  Name and purpose are capped at 64 and 140 UTF-16 code units of their NFC, trimmed form, as the core counts (most
  characters count for one, emoji for two). The declared identity needs open-pryv.io 2.0.0-rc.94 or later; with
  an older core the page shows the raw id as before.
- **The catalog's `partnerApps[]` entries now name a requesting app too**, on `/auth`, `/oauth2-authorize` and
  the CMC pages (same entry shape as `apps[]`; the first entry of an id wins, so an id in both keeps its `apps[]`
  entry). A partner app listed there used to show its raw id.

### Changed

- **Account sections on small screens:** below the `lg` breakpoint the row of tabs that scrolled sideways is
  replaced by a menu button that names the current section (hamburger icon) and opens the list of sections; it
  closes when a section is chosen, on Escape and on a press outside. From `lg` the vertical list is unchanged.
- **`react-router-dom` 7.18.7** (from 7.18.3): picks up the fix for GHSA-mjj8-rxh9-q8f5 (HTML escaping in meta
  refresh attributes, server rendering); this single-page app does not render on a server, so the bump is
  precautionary.
- **Form fields use 16px text on touch screens** (`pointer: coarse`), so iOS Safari no longer zooms the page in
  when a field takes focus and leaves it cut on both sides.
- **The `/auth` sign-in prompt** carries the app's icon (catalog or declared logo), like the OAuth2 one; its text
  is unchanged. With no `requestingAppId` at all, the consent heading reads "the requesting app" instead of
  being empty.
- **App icons** are removed when they fail to load, instead of a broken-image box.

- **Access activity:** `oauthApps.submit` and `oauthApps.withdraw` count as writes, in step with the core's usage
  counters (open-pryv.io release after 2.0.0-rc.92).

## 0.39.0 - 2026-11-28

Connected apps show the current validation of an OAuth app beside the level at consent (open-pryv.io 2.0.0-rc.92
or later); the consent pages requiring a verified email pick up a proof made elsewhere and keep a running cooldown;
readable tone texts; regional UI languages find their texts.

### Added

- **The current validation of a connected app, beside the level at consent.** Connected apps (each OAuth app's
  card) and the access page show "Validation at consent" next to "Current validation", asked once per page at the
  core of the session (`POST /oauth2/clients/validation`, personal token, at most 50 client ids per request). A
  notice says when the app lost validation since it was allowed, or when the platform no longer serves it (it can
  no longer renew its access); a higher level is said as information. The line is shown only on an access the
  core stamped as minted for the app (a consent grant's `clientData.oauth.grantOf`, or an app session named
  `oauth:<clientId>` carrying its `dataGrantId`), never on an access merely named after it. The texts are this app's catalog
  (`oauth.validation.atConsent`, `current`, `notice_*`). A core without the route (404), a token it refuses (a
  delegate's session) or any failure shows nothing new and no error. Needs open-pryv.io 2.0.0-rc.92 or later.

### Fixed

- **A proof made elsewhere is seen without a reload** on the consent pages requiring a verified email: while the
  address is not verified, the account is read again when the page gets the focus back or becomes visible (no
  timer; a failed read keeps what is shown). (#37)
- **The cooldown notice says the link is in the welcome email.** (#37)
- **A verification mail's cooldown survives a reload**: the consent pages read it from the account
  (`emails[].verificationCooldownUntil`) and show the cooldown notice instead of "Send the verification email",
  for the account's address and for one being added; "Send again" comes back when it ends. The time is read on
  the core's clock (the client's measured offset), so a device clock running slow or fast does not move it; a
  refused resend's `retryAfterSeconds` still decides. Needs an open-pryv.io release after 2.0.0-rc.92 (rc.92 does
  not send the field yet); an older core (no field) behaves as before. (#37)
- **"Use another address" has a Cancel** that leaves the form, reads the account again and gives the focus back
  (an address being added and waited for is waited for again). (#37)
- **The "Email verified" page offers "Sign in" unless a session of that account is held** (in this tab or another)
  and still answers; another account's session still gets "Sign in". (#37)
- **`:system:email` is named "Email address"** on the permission rows (`consent.streamLabelEmail`), instead of its
  raw id; a deployment's stream labels still win, no name from the request does (offer entry labels included,
  also on `/oauth2-authorize`). (#37)
- **The required-verification notice is a warning** (`Alert` gains a `warning` tone: warning frame and icon,
  text in the ink colour for contrast) while Approve is blocked. (#37)
- **Readable info, warning, success and danger texts.** The tone colours read below the 4.5:1 text minimum on a
  light card (info `#5bc0de` and warning `#f0ad4e` about 2:1, success `#5cb85c` about 2.5:1, danger `#d9534f`
  about 4:1). Info, warning and success texts (alerts, the access card's "expired" and alias badges, the
  validation badges, the email, membership-sweep and audit status badges, the current validation's warning line)
  are now in the ink colour (about 16:1 in light, 12:1 in dark), the tone kept on their frame or icon. Red text
  (errors, destructive buttons, "removed" badges) takes a new `--color-danger-ink` token (`#a94442` in light,
  `#f28b87` in dark: at least 5.2:1 and 6.2:1 on the card and the danger tint); frames and tints keep
  `--color-danger`. An operator re-branding the danger colour overrides `--color-danger-ink` too.
- **Regional UI languages find their texts** (catalogue descriptions, offer texts, legal links): the full tag
  (`pt-BR`), then its shorter prefixes down to its base, then another region of it, then English, through one
  shared helper
  (`lib/localeMatch.ts`); the catalogue parser keeps every language of a text, not only `en` / `fr` / `es`. (#38)

## 0.38.0 - 2026-11-27

The OAuth2 consent screen shows who vouches for the app (the validation badge of open-pryv.io 2.0.0-rc.91 or
later) and the host of a client known by its metadata document next to its name.

### Added

- **Who vouches for the app, on the OAuth2 consent screen.** `/oauth2-authorize` shows the badge the core answers
  in the offer's `client.validation`: "App Validated", "Publisher Validated" (with the publisher's name when the
  core gives one) or "Non-Validated", each with a one-line explanation, and for a Non-Validated app a caution line.
  `ConsentPanelProps` gains `validation`, rendered by the default `ConsentPanel` (a fork replacing the panel gets
  it as a prop); the texts are this app's catalog (`oauth.validation.*`), the level is the core's only. A core that
  does not send it (older cores) shows no badge and no error. Needs open-pryv.io 2.0.0-rc.91 or later.
- **The level stamped at consent** (`clientData.oauth.client.validation.level`) is a row of its own on the access
  card and the access page, labelled "Validation at consent", its value in words. The core sends the badge and
  the stamped level on every platform (also when the operator keeps `oauth.clientRegistration.mode: curated`):
  additive fields, and existing grants are stamped with the level at their next consent.
- **A developer's client is named by its registered name** on the access card (stamp `origin: "developer"`), as
  an operator's client is.

### Fixed

- **The OAuth2 consent page shows the host of a client known by its metadata document** (`client.metadataHost` of
  the core's offer) next to its name, on the sign-in and on the consent screen, as plain text in its own element
  (`#oauthAppPromptHost`, `#consentAppHost`; the Unicode form as a tooltip only), and the host alone when the
  client has no name. Before, only the name was shown, which the core's documentation forbids (the name is the
  document's own claim, the host is what is checked). `ConsentPanelProps` gains `appHost`. The name and the
  publisher's name are isolated for bidirectional text (`<bdi>`) and the host is laid out left to right and
  isolated, so a right-to-left name never reorders the host; a long name wraps instead of pushing the host out.

## 0.37.0 - 2026-11-26

Consent offers can require a verified email address: both consent pages help the person prove the address on
the spot (open-pryv.io 2.0.0-rc.88 or later enforces it, `@pryv/cmc` 3.24.0 reads it). Also: change your username
from the profile, 10-symbol registration codes, and the parts listed below that wait for the open-pryv.io release
after 2.0.0-rc.88.

### Added

- **Change your username from the profile.** The username card shows how many changes are left
  (`account.usernameChanges`; the operator's `auth.usernameChangeLimit`, 2 by default) and, while some
  are, a form calling `account.changeUsername` after a confirmation in the app's own dialog. Taken,
  reserved and badly formed names are refused with a message in words, and steps the core reports as
  not completed are listed. The session then moves to the endpoint of the new name (same token); the
  former name keeps leading to the account, so connected apps keep working. Not offered while acting
  for another account, in a delegate's session, or with a core that does not answer the counts
  (username changes need open-pryv.io 2.0.0-rc.6 or later).
- **Consent offers requiring a verified email** (`requireVerifiedEmail: true` on a `consent/request-cmc`
  request, pryv/open-pryv.io#173). On `/auth` (consent invites) and `/cmc-accept`, such an offer can be
  approved only once the primary address of the account that answers it is proved; declining stays
  possible. The page mails the verification link (or takes a new address, makes it primary once
  verified and drops the placeholder it replaces) and updates by itself when the link is opened. With
  `for: "target"` on a managed account, the managed account's own address counts. A refusal by the
  platform (`cmc-verified-email-required`) has its own message: `/cmc-accept` stays open and sends the
  app no outcome, `/auth` stays open for a mandatory invite while nothing was accepted yet. Read with
  `@pryv/cmc` 3.24.0 or later (with an older one, only the platform's refusal is handled); enforced
  by open-pryv.io 2.0.0-rc.88 or later.
- **Connected apps: an access created with `randomAlias` is marked**, with the name the app knows the
  account by (`alias`) instead of the username.

- **The auth page reads the access request with `?authPage=1`.** A core with
  `access.openedOnlyByAuthPage` on (open-pryv.io, the release after 2.0.0-rc.88) then gives the request
  its full lifetime only when this page opens it, not when the app polls; other cores ignore the
  parameter.
- **Account deletion card: a transfer the platform's support cancelled says so** (`closedReason: "operator"`,
  written by the administrator's reset of a schedule in open-pryv.io, the release after 2.0.0-rc.88; it showed the
  generic "cancelled" line).

### Fixed

- **Adding a missing email on a consent screen works where registration requires a verified address**: the
  form set the address directly, which such a platform refuses. It now adds it, mails the link, and makes
  it the account's address once verified. Other platforms are unchanged.
- **The sign-in page names a requesting app only when one is asking** (a pending access request); opened
  directly it says "Sign in to your account." (new text `signin.subtitleNoRequest`; `signin.subtitle` is
  unchanged).

### Changed

- `/auth` accepts mandatory consent invites first, as before; in each group, those requiring a verified email
  now come first.
- **The registration email code field takes 10 symbols, shown `XXXXX-XXXXX`** (it cut the input at 8). A core from
  the release after open-pryv.io 2.0.0-rc.88 mints 10-symbol codes: deploy this app version before or with that
  core. Codes of 8 symbols from an older core still go through.
- **Usage charts count `webhooks.rotateSecret` as a write** (`rotate` joins the write prefixes, same
  rule as the core).
- Docs: the README `returnPolicy` and `appCatalogUrl` rows say where to restrict an access request's own
  `returnURL`: on the core (`access.returnOrigins`, open-pryv.io, the release after 2.0.0-rc.88), not in this
  app's settings.
- `@pryv/cmc` ^3.24.0 (was ^3.23.1).
- Tests: page-render tests get a 15 s timeout (they overran 5 s at random on a loaded machine).

## 0.36.0 - 2026-11-18

The OAuth consent screen shown again to an app already allowed lists the streams it keeps outside the
request apart, and explains the core's new `request-no-reach` refusal (open-pryv.io 2.0.0-rc.87 or
later; with an older core the list is shown as before).

### Changed

- **OAuth consent shown again to an app the user already allowed: the streams it holds outside
  this request are listed apart**, under "Already allowed, not asked for now", after the entries
  it asks for (a stream an offer group names stays in its group; more than 3 open collapsed). The
  core then gives the app access to what it asks for only and keeps the others allowed for later.
  A consent keeping none of the entries asked now is refused by the core (`request-no-reach`); the
  page says to tick one of them or refuse. Needs an open-pryv.io core that marks the requested
  entries (`requested: true` on the composed offer); with an older core the list is shown as
  before. The flag never travels on the grant.

## 0.35.0 - 2026-11-18

An Activity chart on the Audit trail tab and a complete 7-day chart on the access page, both counted
by the core (`audit.getSummary`, open-pryv.io 2.0.0-rc.86 or later; older cores fall back as before),
the host the answer returns to on the `/auth` consent screen, and the sign-in fix of issue #35.

### Added

- **Audit trail tab: an Activity chart with a period picker.** Reads and writes per hour (last 24
  hours), per day (last 7 or 30 days) or per week (last 52 weeks, from Mondays), with the total,
  session, other and error counts, for the accesses the view is filtered to (`access`, `app`) or the
  whole account. Counted by the core's `audit.getSummary` in the browser's time zone; the Kind and
  Action filters apply to the list only. Shown only on a core with that method and an active audit
  trail. Component `src/routes/account/TrailSummary.tsx`, helpers `src/lib/summary.ts`.
- **`/auth` consent screen: the host the answer goes back to.** When the access request carries a
  `returnURL` the browser will be sent to (redirect mode), the screen says so under the app's name:
  "Your answer takes you back to {host}" (the host only, never the path or the query). Nothing is
  shown for a pop-up or polling-only request, in CLI mode, or for a `returnURL` that is not an
  http(s) URL. Locale key `consent.returnsTo`.

### Changed

- **Access page: the 7-day chart is counted by the core.** The Activity card asks
  `audit.getSummary` (day buckets, browser time zone, the access's base id, every version) with the
  last-error call in one batch, so the chart is complete whatever the volume (no "1000+" window). On
  a core without the method (`invalid-method` in a batch, `unknown-resource` over HTTP) it falls back
  to the former `events.get` window counted in the browser; when the platform's audit trail is off
  (`unavailable-method`) the chart is left out and the rest of the card stays. `ActivityChart` now
  draws any number of hour, day or week buckets.

### Fixed

- **Audit trail: the Kind filter on a core with the SQLite audit engine.** That engine lists the
  methods of the account lowercased (`callbatch`, `getaccessinfo`), and the class of a camelCase name
  (`usernameChanges`, `controlledStatus`, `extIdHolds`, `adminRelease`, `extIdRelease`) was lost, so
  `kind=read` / `kind=write` left those methods out. `classifyMethod` now ignores case.
- **Sign-in: no "Welcome back" card while a completed sign-in continues** ([#35](https://github.com/pryv/app-web-user-account/issues/35)).
  After a password sign-in, `/signin` showed the "You are already signed in" card until the
  operator's sign-in gate had answered and the page had left, for the whole check with a gate doing
  I/O. The form now stays busy ("Signing in…") until the page leaves; the card shows only for a
  session found on arrival, and as the fallback when continuing fails.

## 0.34.0 - 2026-11-13

Account section: a wide layout, one access card for sessions and apps, an Activity card with
per-access call counts and an Audit trail tab (the call counts need open-pryv.io 2.0.0-rc.84 or
later; older cores show the rest without them).

### Added

- **Audit trail tab (`/account/audit`), linkable and filtered by the URL.** Every audited call on
  the account, newest first, with an Access column naming the access that made it (linking to its
  page, marked when removed). Filters, all optional and read from the address: `app=<clientId |
  access name>` (the OAuth grant and its sessions, exchange-derived ones included, plus every access
  of that name; wins over `access`; no match shows a notice and lists nothing), `access=<id>` (a
  revoked access still lists its rows; a value that is not an id is ignored, an unknown id is never
  echoed), `from=` / `to=` (Unix seconds or ISO 8601; a date-only `to`
  covers that day), `kind=read | write | session | error` and `action=<methodId>` (wins over a class
  `kind`). Apply writes the filters back with a history replace, the hand-off parameters kept; `as`
  is read once and dropped, as on the access page. Example:
  `/account/audit?app=<clientId>&from=2026-10-01&kind=write&backUrl=...&backLabel=...`. Helpers:
  `src/lib/trail.ts` (URL contract), `buildTrailGetParams` in `src/lib/audit.ts`.
- **Access page: an Activity card replaces the trail table.** Lifetime call counts (total, reads,
  writes, session, other) when the core returns `usage` on `accesses.get` (shown only then), the
  last error ever recorded, a 7-day read/write chart by local day (inline SVG in the theme tokens,
  with a screen-reader table; "1000+" and the incomplete days marked when the window is full) with
  the session, other and error counts, and a "Raw data" link to the Audit trail filtered on the
  access. Two `events.get` calls on the access's audit stream; batch envelopes are not counted.
  Method classes in `src/lib/methodClasses.ts` (`classifyMethod`, `METHOD_CLASSES`), the same rules
  as the core's.
- **Extension point `src/extensions/accessNaming.ts`**: `useAccessNaming(connection, { access,
  sessions })`, a React hook returning `{ label, host?, icon? }` or `null` (default naming), may
  resolve asynchronously. Names the access cards and the Audit trail's Access column.
  `AccessNaming` gains `icon?: CatalogIcon`.
- **Extension point `src/extensions/clientDataLabels.ts`**: `clientDataLabel(path)` returns a
  catalog key or text for a client data row, or `null` for the built-in labels.
- **`useAccountTabs()` in `src/accountTabs.tsx`**: the nav and the routes read the tabs through
  it; a fork replaces its body to hide tabs at run time (it returns a subset of `ACCOUNT_TABS`).
- **Layout tokens** `--layout-narrow-max`, `--layout-account-max`, `--layout-nav-width` in
  `src/index.css`.

### Changed

- **Account section: wide, responsive layout.** `/account/...` pages use up to 64rem (auth and
  consent pages keep the narrow column). Below 1024 px the tabs are one row that scrolls sideways
  (no more wrapping); from 1024 px the nav is a vertical list in a left column with the page beside
  it, and the Profile and Security cards pair in two columns.
- **One access card for sessions and apps.** Security (personal sessions) and Connected apps show
  the same `AccessCard`: name with an icon slot and host, badges (this session, expired, removed),
  kind and counts, created / last used / expires, the client data behind a closed disclosure, and
  Details. Fixed on the way: a session's Details link on Security dropped the query
  (`pryvServiceInfoUrl`, `backUrl`, `backLabel`); it now keeps it.
- **Change password moves from Profile to Security**, and its link keeps the query.
- **Client data as a labelled list** instead of a JSON dump, on the access cards and the access
  page: dotted paths down to three levels, lists for arrays, a collapsed raw view for anything
  deeper or longer, credentials in URLs masked, URLs never made links; known keys labelled ("App
  host", "Counterparty endpoint", ...).
- Catalog: `profile.password` / `profile.changePassword` become `security.password` /
  `security.changePassword`; `common.details`, `audit.errorsOnly`, `apps.thisSession` and the other
  keys of the removed rows are gone (`common.thisSession` stays). A fork's own locale files follow
  the rename, and a fork that reused `common.details` elsewhere brings it back in its own catalog.
- `Button`: a `className` with its own width (`w-auto`, `w-32`, ...) now wins over the default
  `w-full`; a responsive or min/max width (`sm:w-auto`, `min-w-0`) keeps `w-full` beside it.

## 0.33.0 - 2026-11-12

The password-reset page says so when the platform sends no reset mail (needs open-pryv.io 2.0.0-rc.83 or later;
older cores keep today's behaviour).

### Changed

- **Password reset: a platform that sends no reset mail says so.** When the core advertises
  `features.passwordResetByEmail: false` (reset mail switched off, or mail not configured), the
  reset-request page shows "contact the platform operator" instead of a form whose "check your email"
  answer would never be followed by a mail. An older core (field absent) or an unreadable service-info
  keeps the form; the set-password step (link with a reset token) is unchanged.

## 0.32.1 - 2026-11-11

The OAuth2 consent page ends its own session when the core refuses the authorization's signed state.

### Fixed

- **OAuth2 consent: a state the core refuses ends the page's own session.** When Accept or Reject
  is answered `400 invalid_request` `signed state <reason>` (`bad_signature`, `malformed`,
  `expired`, `not_yet_valid`: a forged or stale authorization link), nothing on the page can
  succeed any more. The page now ends the personal session it opened for the consent (a session
  this app keeps open in the browser is left alone, as on success) and shows the error card an
  offer by reference already gets for such a state before sign-in. Before, the session stayed open
  in the tab behind an inline error. Helper `isInvalidStateError` in `src/lib/oauth2Flow.ts`.

## 0.32.0 - 2026-11-11

`trustedApiOrigins` accepts a one-label wildcard, for platforms whose accounts have their own host.

### Added

- **`trustedApiOrigins` accepts a one-label wildcard, `https://*.example.com[:port]`**
  (`settings.json` and `VITE_OAUTH_TRUSTED_API_ORIGINS`), for a platform whose accounts are reached
  at their own host (`https://{username}.example.com/`, e.g. an open-pryv.io core with
  `oauth.perUserIssuer` on), where the consent page's `pryvApi` is a different origin per account.
  It matches every host exactly one label under `example.com` on that scheme and port: never
  `example.com` itself, never two labels down, https only, at least two labels after `*.` (never a
  top-level domain), no IP address. There is no public-suffix list: list only a domain you control
  (`*.co.uk` or `*.github.io` would trust every site under it). It applies to the consent page's
  `pryvApi` check and to
  access-request poll URLs. Before, such an entry was kept as a literal and matched nothing. `*`
  anywhere else still makes the entry invalid. `returnPolicy.trustedOrigins` stays exact.
  Helpers: `src/lib/originMatch.ts` (`trustedOriginEntry`, `originTrusted`).

## 0.31.1 - 2026-11-11

The reset password page drops the reset token from the URL once read, and takes a `?username=`
hint.

### Fixed

- **Reset password: the reset token leaves the address bar.** The page opened from the reset email
  read `resetToken` from the URL and left it there, in the history entry and in any outbound
  Referer, while the email verification page already dropped its own token. The page now reads it
  once and drops it from the URL with a router replace (the other parameters stay), so a later
  navigation cannot bring it back.
- **Reset password: `?username=` pre-fills the username field**, a hint as on `/signin` (an app
  sending the user to `/reset-password?username=<name>` saves them typing it). The field stays
  editable.

## 0.31.0 - 2026-11-11

Connected apps lists each OAuth app once, by the name the core stamps on its accesses, with its
sessions folded under its consent.

### Changed

- **Connected apps: an OAuth app is listed by its name, once.** A row was named by the raw access
  name (`oauth-grant:<clientId>`, `oauth:<clientId>`), and each session of the app was a row of its
  own. A row now reads the name the core stamps on the access (`clientData.oauth.client`): the name
  the operator registered for a registry client (open-pryv.io 2.0.0-rc.80), or a metadata-document
  client's name with its host beside it, never the name alone (its host alone when it has none).
  An access without a stamp (made before the core stamped it) shows its client id, or its access
  name for a metadata-document client (whose row key `url~…` is no name). Each session of the app
  is folded under its consent grant, whose row counts the active sessions and carries "this
  session" when the current one is among them; revoking the grant ends its sessions. An access the
  app created and a resource server's derived session stay rows of their own. The helpers
  are in `src/lib/oauthClient.ts` (`oauthClientOf`, `accessNaming`, `entryNaming`,
  `foldOAuthSessions`), for a deployment that names apps from its own catalogue.

## 0.30.0 - 2026-11-11

The OAuth2 consent page names the case where the owner's own address is already used by another
app, with an extension slot under it, and says that a change of subject away from a pseudonym ends
that pseudonym.

### Added

- **OAuth2 consent: the owner's address used by another app reads as such, with an extension
  slot.** From open-pryv.io 2.0.0-rc.79 the core refuses a consent at one of the signed-in
  account's own address aliases that another app's grant holds with `403` `reason:
  "address-alias-held"`, at the signed-in offer or at Accept. The page shows its own wording for it
  (`oauth.errorAddressAliasHeld`) instead of the core's message, and renders the new
  `src/extensions/AddressAliasHelp.tsx` slot under it (nothing by default; a deployment can point to
  where it lists the account's addresses). An older core's `audience-account-mismatch` keeps the
  core's message, without the slot.

### Changed

- **OAuth2 consent: a change of subject away from a pseudonym says the old one stops working.**
  When the app knows the account by a pseudonym today (`subjectChange.from: "pseudonym"`), the core
  releases that pseudonym with the replaced grant: it no longer reaches the account, and an address
  alias the owner minted for the app is removed from the account. The warning now says so
  (`oauth.subjectChangeOldIdentifierEnds`).

## 0.29.2 - 2026-11-10

The OAuth2 consent page acknowledges a change of identifier within one mode, so a re-consent that
replaces the app's pseudonym by another is no longer refused.

### Fixed

- **OAuth2 consent: a change of identifier within one mode can be acknowledged.** The core reports
  `subjectChange: { "from": "pseudonym", "to": "pseudonym" }` when a consent replaces the app's
  pseudonym by another, for example at an account's address alias over a grant that carries a
  minted alias, or at the username's address over a grant that adopted an address alias. It
  requires `acknowledgeSubjectChange` for it. The page dropped such a change as malformed, so it
  never asked for the acknowledgement and the core refused every such consent
  (`subject-change-unacknowledged`). The page now shows it with its own wording
  (`oauth.subjectChangeNewIdentifier`) and the "I understand" box, as for a change of mode.

## 0.29.1 - 2026-11-09

The reset page no longer carries the reset token to the sign-in page (issue #33), and a consent
entry requested as `:local:<id>` keeps its resolved name.

### Fixed

- **Reset password: the "Back to sign in" links no longer carry `resetToken`** (#33). Both links of
  the reset page were built from the page's whole query string, so the reset token reached the
  sign-in URL and the browser history: still valid before the new password is set, spent after.
  They now keep the other parameters (`backUrl`, `backLabel`, `pryvServiceInfoUrl`, …) and drop
  `resetToken`.

- **`/auth` with a consent form: an entry requested as `:local:<id>` keeps its resolved name and
  its "already granted" mark.** The consent form's entries were matched to check-app's answer by
  their stream id as written, and a core that reads `:local:<id>` as `<id>` in check-app answers
  the canonical id, so such an entry fell back to the raw request. Stream ids are now compared as
  the core stores them (`:local:<id>` is `<id>`, the store root `:local:` is `*`), also in an OAuth2
  offer's `entryLabels` and `entryGroups` keys: `s|:local:diary|read` and `s|diary|read` name the
  same entry (the key as written wins when an offer gives both).

## 0.29.0 - 2026-11-06

Re-approving an app whose scope grew now creates the new streams and keeps the access (issue #32),
including a re-grant by the same delegate on an account they control.

The account transfer below is in the code since 0.28.0, but it is shown only when the platform
lists `transfer` in `features.autoDeletion.actions`, which no released open-pryv.io does yet.

### Added

- **Account transfer in the automatic deletion card.** When the platform lists `transfer` in
  `features.autoDeletion.actions`, a date or a period without use can hand the account's
  management over to someone instead of deleting it ("At that time": delete or transfer; with
  `delete` not offered, transfer is the only action and the date and period options stay
  offered). The owner gives the beneficiary's email (required), optionally a name and a date of
  birth (with a notice saying what they are for, who can read them and when they are deleted,
  naming the operator from `service.info().name`), when they are told (now, so they can decline,
  or only when the transfer starts) and the fallback if nobody takes it over in time (keep, the
  default, or delete when offered). A stored name and date of birth are never shown back: the
  card says they are stored, keeps them while both fields stay empty, warns that filling in
  either one replaces both, and offers to remove them; the notice is linked to both fields for
  screen readers. Setting or
  changing a transfer, and turning it into a deletion, asks the account password. The
  confirmation names the beneficiary, the claim window (`claimWindowDays`) and the fallback; the
  status says to whom and when the account will be transferred, and the transfer's state (told
  on, claim window open until, claimed and waiting, completed, declined, cancelled with its
  reason, lapsed). Attempts to claim the account with a wrong link are reported (how many, and
  when last): they are refused, claims are never paused, and the beneficiary's link keeps
  working. A refused transfer field (`auto-deletion-transfer-invalid`, by `param`, or by
  `reason` when "Tell them now" is not offered on the platform or a name and date of birth
  cannot be stored there) gets its own message.
- **`/transfer-claim`.** Landing page of the beneficiary's claim link
  (`?username=<owner>&token=<token>`). The owner and token move at once into the tab's
  sessionStorage (`pryv-transfer-claim`) and leave the address bar, so the sign-in or
  registration hop (`next=/transfer-claim`, now a hand-off route) never carries them. Signed in
  with their own account, the beneficiary accepts: the page claims on the owner's core
  (`POST account/auto-deletion/transfer-claim`), accepts the delegation invite on their own core
  (`delegations.acceptAttach`) and claims again, then points to "Accounts I manage"; when the
  owner's core has not seen the acceptance yet, the page says it is recorded and the transfer
  completes shortly. The link's `username` (the owner) is never read as the account expected to
  accept. A session acting for another account cannot accept. Refusals (invalid or expired link,
  already claimed, too many attempts, a former delegation the owner must remove first,
  delegation off on the platform, other delegation errors) are explained, and a failure that
  never reached the platform says so.
- **`/transfer-decline`.** Landing page of the beneficiary's decline link: the token and the
  owner's username leave the address bar, the Decline button calls
  `POST account/auto-deletion/transfer-decline` on the owner's core, no sign-in needed. Once
  the account was taken over, the page says it can no longer be declined.
- New catalog keys under `data.autoDeletion.transfer`, `data.autoDeletion.errors.transferInvalid`
  and `transfer`.

### Fixed

- **An account of another region no longer loops back to the sign-in.** When the consent page's
  core answers that the signed-in account is served by another core (`421 wrong_core`, on the
  signed-in offer or at Accept), the page ends the flow with a message saying the account is in
  another region (naming that core's host when the core gives a usable address) and offers only
  "Back to the app" (which refuses the authorization and ends the page's own session). Before, it
  showed "Your sign-in for this authorization has ended" or the core's raw message, and signing in
  again ended the same way. Needs an open-pryv.io that answers `wrong_core` there; with an older
  core the behaviour is unchanged. New catalog keys `oauth.otherCoreTitle`,
  `oauth.errorOtherCoreHost`, `oauth.errorOtherCore`.
- **Re-approving an app whose scope grew now creates the new streams.** The access update
  (`PUT /accesses/:id`, when the app's access already exists and differs) keeps each permission's
  `defaultName`, from which the core creates a stream that does not exist yet, as it does on
  create (open-pryv.io 2.0.0-rc.63, 2026-10-28, and later; earlier cores ignore it on update,
  or refuse it). Before, the update dropped it: the access covered a stream that was
  never created, and the app could not create it. A core that refuses `defaultName` on update
  (`400 invalid-parameters-format`) gets the old update, sent once more without it (issue #32).
- **Re-granting an app on an account you manage keeps its access.** When the access was granted
  through the same delegation, by the same delegate, it is now updated in place: it keeps its id,
  its token and the accesses the app created with it (deleting it deleted those too). Any other
  case (an access the owner granted, one granted by another delegate, the owner re-granting one a
  delegate granted) is still replaced, since the core records who granted an access only when it
  is created. While the account pages act for an account you manage, re-granting an app on your
  own account now also updates its access in place instead of replacing it.

## 0.28.1 - 2026-11-04

Keyboard fixes in dialogs; works with the same cores as 0.28.0. From the open-pryv.io release after
2.0.0-rc.71, `mfa/activate` answers `200` instead of `302`; this app reads either.

### Fixed

- **`/auth`: Escape on the "Link this record to your account?" dialog works as soon as it is
  shown.** The dialog opens after a network answer, and its key handler was attached in an effect
  that can run after the dialog is painted: an Escape pressed in that window was lost (and a Tab
  was not kept inside the dialog), and the question stayed open. The handler is now attached when
  the dialog is put on screen (the cause of an intermittent `[AXI4d]` test failure). The password
  prompt, the confirmation dialog and the delegate removal review, which can also open after a
  network answer, attach theirs the same way.
- **Delegation: the dialog that accepts an invite can be used from the keyboard.** It had no key
  handling: focus stayed on the page behind it, Escape did nothing and Tab left it. Focus now moves
  into it and comes back on close, Escape cancels (not while accepting, when Cancel is disabled too),
  and Tab stays inside, as in the other dialogs. In it and in the delegate removal review,
  Shift+Tab from the title no longer leaves the dialog.

## 0.28.0 - 2026-11-03

Grouped consent entries, level-less entry keys and the localized client name and description need
open-pryv.io 2.0.0-rc.71 or later; with an earlier core the consent pages behave as in 0.27.0, with
the sign-in fix below.

### Added

- **OAuth2 consent: entries shown in the groups the offer declares.** An offer with
  `entryGroups` (`[{ key, label, entries }]`, needs open-pryv.io 2.0.0-rc.71 or later for the
  platform's checks) is shown as: the entries no group names first, in the offer's order, then
  one section per group in the offer's order, then the feature restrictions no group names. A
  group's heading states its name (its key when it has no label), how many entries it holds, at
  which levels ("Read: 90, Add and modify: 2"), how many the app already holds as shown, how many
  it holds today at a lower level than now asked, how many are new or previously declined
  (required ones included), and, when the user has a choice, how many are required. A group of
  more than one entry opens collapsed behind a "Show the N entries" button. With a choice, each
  group has a box that is ticked when all of its optional entries are, unticked when none is,
  and partly ticked otherwise; using it ticks or unticks the group's optional entries only
  (required entries and restrictions never change; unticking entries the app already holds
  takes them away, as unticking them one by one does). Inside a group the rows, their element
  ids (`oauthScope-<i>`) and the per-entry choice are those of the flat list, with or without a
  choice, and Accept still posts the flat list of ticked entries. The group elements have their
  own ids (`oauthGroup-<n>`, with `-box`, `-toggle`, `-entries` and `-summary`). A group that
  names no entry of the screen is not shown; an offer whose groups name none shows the flat list
  as before. Malformed groups are ignored.
- **OAuth2 consent: level-less entry keys.** The offer's `entryLabels` and `entryGroups` may name
  an entry as `s|<streamId>` or `f|<feature>`, whatever level or setting the screen shows it at;
  the exact key (`s|<streamId>|<level>`, `f|<feature>|<setting>`) is looked up first.
- **OAuth2 consent: the client's links.** For a client registered without an app account, the
  consent screen (not the sign-in) links its registered website, privacy policy and terms of use,
  https addresses only, under fixed link texts ("Website", "Privacy policy", "Terms of use").
- New catalog keys: `consent.group*`, `oauth.appPromptPending`, `oauth.appPromptLineId`,
  `oauth.appIdMarked`, `oauth.appVerifying`, `oauth.clientWebsite`, `oauth.clientPolicy`,
  `oauth.clientTerms`.
- **Referrer policy.** `index.html` sets `<meta name="referrer" content="same-origin">`, so the
  address of a page opened from a mailed link (with its token) is never sent to another origin,
  whatever the browser's default.

### Fixed

- **OAuth2 sign-in: the requesting app is named only once the platform has answered who it is.**
  For a client registered without an app account, the sign-in showed the bare client id until
  the platform's answer arrived, and Sign in could be used before it. While that answer is
  pending, Sign in waits (the button and the Enter key) and the prompt names no app ("the
  requesting application is being verified"), unless the operator's app catalog names it, in
  which case a line says the request is being verified. Once it lands, the app's registered
  name and logo are shown (the logo only from an https address; an entry in the operator's app
  catalog still wins). A client with no registered name (or a blank one) is shown by its id,
  marked as such ("application id: …"), never as if it were a name, on the sign-in and on the
  consent screen; `#oauthClientIdText` then carries "Application id: <id>" instead of the bare
  id. A localized registered name is picked for the UI language (open-pryv.io 2.0.0-rc.71 or
  later sends it), with the plain registered name as the fallback; the registered description
  is shown on the consent screen (not on the sign-in), where the client id now also stays
  visible in small print under the name.
- **`/auth` consent: an untick right as the permissions appear is kept.** The choices were seeded
  in an effect, which left one frame where the boxes showed ticked while the choices were still
  empty: a click then was lost and the row ticked itself back. They are now seeded with the rows,
  as on the OAuth2 consent screen (the likely cause of an intermittent `[AUT4]` test failure).

## 0.27.0 - 2026-10-30

The offer by reference and the composed re-consent need open-pryv.io 2.0.0-rc.68 or later; with
an earlier core the consent pages behave as in 0.26.0.

### Added

- **OAuth consent for clients registered without an app account.** When the signed state carries
  the offer by reference (`offerRef`) instead of the offer itself, the consent page reads it from
  the core's `POST /oauth2/authorize/offer` and names the app from the client's own registration
  when the app catalog does not know it. A state with neither is still refused. Such a consent
  screen also says which id the app will see: a pseudonym, or the user's username.
- **OAuth consent rows name streams that do not exist yet.** An offer may carry `entryLabels`
  (keyed by entry: `s|<streamId>|<level>`, `f|<feature>|<setting>`; each a localized text map).
  A stream row is named by, in order: the offer's label for that entry, the deployment's stream
  labels, the stream's name in the account (read with the consent's session), the request's
  `name` / `defaultName`, the stream id. The level verb is always this app's own. New catalog key
  `consent.featureSecretSharingForbidden`: the `secretSharing: forbidden` restriction gets a
  sentence like the other known restrictions.
- **OAuth consent shown again to an app the user already allowed.** For an offer by reference,
  the page reads `POST /oauth2/authorize/offer` again once signed in, with `username` +
  `userToken`. A core that supports it answers the offer joined with what the app already
  holds: entries flagged `currentlyGranted` open ticked (locked when `mandatory`) and are marked
  "(already allowed)"; a held stream shown at a wider level than the app holds today
  (`currentLevel` differs from `level`) says both instead ("the app can already: Read; it now
  asks for: Add and modify"). New `optIn` entries open unticked, and entries the app only holds are
  named from the account's streams. Accept posts the answer's `shownDigest`, so the ticked set
  becomes the app's access: unticking an entry the app held takes it away. When the answer
  carries `subjectChange` (the app switches between a pseudonym and the account identity), a
  warning worded for the direction and an "I understand" checkbox are shown, Accept stays
  disabled until it is ticked, and Accept posts `acknowledgeSubjectChange: true`. A pseudonym
  offer also says that a pseudonym does not stop the data itself from identifying the user.
  Feature restrictions are locked lines (see Fixed). Accept asks to keep at least one stream
  ticked (restrictions alone grant nothing, and the core refuses them). A refusal saying the
  screen is out of date (`reason: "consent-out-of-date"`, or its wording from a core that sends
  no `reason`) disables Accept and asks the user to restart the authorization from the app. A
  refusal because an unticked entry sits under a kept one (`reason: "consent-widens-offer"`, or
  its wording) explains what to change on the screen; other refusals (`permission-level-conflict`,
  `keep-one-stream`, …) show the core's message. A session the
  core does not accept (`authenticated: false`) returns to the sign-in. A core that answers no
  `shownDigest` keeps the previous behaviour, and no digest is posted. New catalog keys
  `oauth.pseudonymLinkability`, `oauth.reconsentNotice`, `oauth.reconsentNoticeChoice`,
  `oauth.subjectChangeToAccount`, `oauth.subjectChangeToPseudonym`,
  `oauth.subjectChangeReplaces`, `oauth.subjectChangeAcknowledge`,
  `oauth.errorConsentOutOfDate`, `oauth.backToApp`, `consent.featureForbidden`,
  `consent.currentlyGranted`, `consent.currentlyGrantedOtherLevel`, `oauth.errorWidensOffer`.

### Fixed

- **A feature restriction can no longer be unticked on any consent screen.** On `/auth` (and in
  the shared consent rows `/cmc-accept`, `/cmc-scope-update` and the OAuth consent render), an
  offer that let the
  user choose could show a `setting: "forbidden"` feature entry as an optional checkbox when it
  was not `mandatory`; unticking it handed the app more than it asked for. A restriction is now
  always a locked, ticked "The app cannot …" line, whatever `mandatory` or `optIn` say, and is
  always part of the grant. An unknown restriction reads "The app cannot use …".
- **The OAuth consent signs in as this app.** The consent page signed in with the requesting
  client's id as appId, so the account kept a personal access named after a third-party client.
  It now uses an appId of its own, `pryv-app-web-user-account-consent`, so the personal access
  it leaves is named after this app's consent.
- **The OAuth consent's session ends with the consent.** Once Accept or Reject is answered, the
  page ends the personal session it opened (`auth/logout`), so it no longer outlives the consent.
  The consent's own appId means the core can only hand it another consent's session, never one
  the account app uses on another device; a session this app keeps open in the same browser is
  left alone too. Ending it is best effort and time-bounded: it never holds back the redirect.
  When two consents on two devices shared a session and the other one ended it first, Accept
  now asks for a new sign-in with a clear message instead of showing the core's raw refusal.

## 0.26.0 - 2026-10-30

### Added

- **Automatic deletion card.** A third card on "Your data", shown when the platform's service
  info carries `features.autoDeletion` (hidden otherwise). It reads `account.getAutoDeletion` and
  says in plain words whether the account will be deleted, on which date or after how many days
  without use, whether that is the user's own choice or the platform's default policy, when the
  account was last used (and whether by a delegate), when the next reminder goes out, why the
  date moved (minimum notice), and when reminders cannot be sent (no email address, schedule
  paused, mail not configured on the platform). The user can follow the platform's policy, opt
  out (when the operator allows it), pick a date (from today plus the platform's minimum lead) or a
  period without use (1, 2, 5 or 10 years within the platform's bounds, or a number of days),
  through `account.setAutoDeletion`. Each change is confirmed in the app's own dialog with a
  summary and the reminder schedule; arming or shortening a schedule asks the account password
  (and a "password required" refusal from the platform asks it then). A picked date is sent as
  the end of that day in the browser's time zone, as an ISO-8601 instant with its offset. Without
  a usable email address the user must tick "I understand I will get no reminder"
  (`acknowledgeNoReminders`). When the operator does not allow self-deletion, no schedule is
  offered. A session acting for a controlled account sees the schedule but not the controls. The
  platform's refusals (bounds, opt-out or override not allowed, deletion not allowed, no email,
  delegate, wrong password) get their own message. A link points to the export card first. New
  catalog keys under `data.autoDeletion`.

## 0.25.0 - 2026-10-27

### Added

- **Registration email slot.** New extension file `src/extensions/registerEmail.ts`:
  `registerEmailPolicy(search)` returns `{ prefill, required }`, so a deployment that invites
  people to register can create the account with the email it already knows. `prefill` is the
  email field's initial value; `required: true` makes the field required, refuses a blank email
  and never generates the random `@pryv.io` placeholder. The shipped stub returns
  `{ prefill: null, required: false }`: nothing changes by default. New catalog keys
  `register.emailHintMandatory`, `register.emailRequired`.

### Security

- **`returnURL` after a sign-in follows the return policy.** A completed sign-in (password,
  second factor, third-party provider, fresh registration, and the resume after the sign-in
  gate's page) used to send the browser to any http(s) `returnURL`, so an operator with
  `returnPolicy.otherOrigins` set to `"confirm"` or `"stay"` still had an open redirect at
  `/signin?returnURL=…`. It now takes the same decision as the other hand-offs: this app's origin
  and `trustedOrigins` are followed; any other origin lands on the account profile with a
  "Return to {host}" link the user clicks (`confirm`) or with a notice (`stay`). Without a
  policy, nothing changes. The policy does not cover an access request's own `returnURL` on
  `/auth`: that is the requesting app's redirect, answered on the consent screen. The
  "Return to {host}" link (here and on the hand-off pages) now carries `rel="noreferrer"`, so the
  other origin is not told which account page the user came from. New catalog key
  `signin.returnNotAllowed`.

## 0.24.0 - 2026-10-26

### Added

- **External ids on `/auth`, forced mode.** On a request whose `externalId.mode` is `"forced"`
  only the account linked to the id may accept; the core checks it at `ACCEPTED`. The page reads
  the account's own list of ids first (`GET {apiEndpoint}account/external-ids`, personal token,
  no value sent), for the stored session and after a fresh sign-in: an account holding no id in
  the namespace gets the sign-in form first ("This invitation is for the account linked to
  {label}. Sign in with that account."), no "Continue as X instead", and nothing is checked,
  accepted or minted; the stored session is left as it is. One holding an id there gets the
  "Welcome back" card with "If X is not the account linked to {label}, sign in with the other
  account." and goes on. On `400 external-id-mismatch` the access just created is deleted, the
  in-page sign-in dropped (never the stored session) and the form comes back saying why; on
  `503 external-id-check-unavailable` the accept is retried once, then reported as unverified.
  No link dialog, no `externalIdDeclined`, and the credential is always posted inline (never the
  page-made hand-off shape). The blinded value is still never rendered, stored, or put in a URL.
  New catalog keys `externalId.switchNotice`, `otherAccountNotice`, `otherAccountNoticeUnnamed`,
  `notHolder`, `refusalTooManyAttempts`. Needs open-pryv.io 2.0.0-rc.59 or later; on an older one
  forced requests are refused at creation and nothing reaches this page. Registering from such a
  request when an account already holds the id (`409 external-id-already-claimed`) says "An
  account is already linked to this record. Sign in with that account instead of creating a new
  one." (`externalId.registerRefusedClaimed`) instead of the server's text.

### Changed

- **Hint mode, the account switch.** When an account already holds the request's id and a
  session is stored, the page reads that account's own list of ids: one holding none in the
  namespace gets the sign-in form first (with "Continue as X instead" below it), one holding an
  id there gets the "Welcome back" card with the switch hint above instead of "Sign in with that
  account.".

## 0.23.0 - 2026-10-26

### Added

- **External ids on `/auth` (hint mode).** An access request may carry `externalId` (a record of
  the inviting service, for example a patient file, to link to the account). The page looks it up
  once the request is loaded (`POST {register}ext-id/cores`). When an account already holds it,
  the sign-in step says so ("{label}: a Pryv account is already linked to this record. Sign in
  with that account."), never which account. When none does, a built-in dialog asks after sign-in,
  before `ACCEPTED` is posted, whether to link it to the account signed in: "Link" claims it
  (`POST {apiEndpoint}account/external-ids`), "Not now" posts `externalIdDeclined: true`. A claim
  refused (the record is linked to another account, or this account already holds another record
  of that namespace) is said and the accept goes on without linking; too many attempts or no answer
  can be retried or skipped. A lookup that cannot tell (no answer, rate-limited) still asks: the
  claim decides. Asked once per account: a retried accept as the same account reuses the answer.
  Nothing is asked when the access is granted on a managed account.
  "Create account" from `/auth` links the new account at creation: the register page reads the id
  again from the poll and sends it in the create-account body; when the server could not link it
  (`externalIdLinked: false`), the consent step says so. The blinded value is never rendered,
  never in a URL, never in browser storage. New catalog keys under `externalId.*`. Needs
  open-pryv.io 2.0.0-rc.58 or later; with an older core nothing changes (its requests carry no
  external id).

### Dependencies

- vite 8.3.5, source-map-js 1.2.2, vitest and @vitest/coverage-v8 4.1.12 (development tooling
  advisories; nothing shipped changes).

## 0.22.0 - 2026-10-20

### Added

- **Group memberships (`/account/memberships`, new account tab "Group members").** An account
  that acts as a group (a practice, a research team) approves its members here. A person who wants
  to join hands over a membership request link (QR code or link); the administrator pastes it, or
  opens a link to this page carrying it as `capabilityUrl` (read once, then taken out of the
  address), sees who asks, for which teams, and which account is answering, and approves it for the
  teams ticked (`@pryv/cmc` `acceptMembership` with `grantedScopes`) or declines it
  (`declineMembership`). The page lists the members (account, teams, which delegate approved them,
  since when) with Revoke behind the page's own confirmation dialog (`revokeMembership`), and the
  recent offboarding sweeps: what was removed from other accounts when a membership ended, and each
  access that could not be removed yet with the date it expires ("Not finished", with "Check
  again" through `getSweepStatus` while accesses are left). It works with the account's own session
  or a delegate's, and shows no token. Needs `@pryv/cmc` 3.21.0 and a core that supports group
  memberships.
- **Consent screens say when an access can be passed on.** When an offer asks for a delegable
  access (`readOffer().accessType === 'app'`), `/cmc-accept` and each consent invite of `/auth`
  add: "This organisation can share this access with its team members. Each member's actions are
  recorded on your account." (catalog key `cmc.delegable`).
- **A membership request opened on `/cmc-accept` reads as one**: the title, the requester line
  ("asks to join this account's group as a member, for these teams") and a notice that it is a
  request to join the group, not a request for data (`readOffer().membership`). That page approves
  every team the request names; it links to Group members, where the teams can be chosen.

### Changed

- **The access details page names who acted, even after an access is gone.**
  - A deleted access now shows by name, with a "removed" mark and the date it was removed (the page
    also loads the account's deletion records, `accesses.get` `includeDeletions`); "This access is
    not listed anymore" is left for an access the platform no longer knows at all. The Revoke
    button is not offered for a removed access.
  - "Created by" and "Modified by" read "via <name of that access>", linking to its own page (marked
    "(removed)" when it was deleted), instead of the raw access id. A reference carrying a version
    (`<id>:<serial>`) or a caller label (`<id> <callerId>`) resolves to the same access; the raw
    reference stays when it names no access of the account.
  - An audit entry made with a caller label (`Authorization: <token> <callerId>`) shows it under
    its source, as "Caller label (not verified)": the caller chooses it, it is not an identity.
- `AccessExtras` (`src/extensions/AccessExtras.tsx`) now also mounts for a removed access, with
  `access.deleted` (`AccessDetails`) set to its deletion time.
- `@pryv/cmc` raised to `^3.21.0` (group memberships).

### Fixed

- "Data created / modified by this access" missed the events the access wrote with a caller label
  or under a later version of the access: they are now listed.
- The audit trail of an access that was updated listed only the calls made since its last update
  (the page read the version's own audit stream, `access-<id>:<serial>`): it now reads the access's
  base stream, which holds every call of every version. Links still open the access's current id.
- The "this session" mark, and the warning that revoking the session's own access signs you out,
  now also recognise that access when the page was opened with another version of its id.

## 0.21.0 - 2026-10-13

### Changed

- **Register: no pre-selected hosting when the platform offers more than one.** The hosting decides
  where the account's data is stored; the page selected the first one listed, so a user who never
  opened the list was registered there without choosing. With several available hostings the list
  now starts on "Choose where your data is hosted" and Create stays disabled until one is chosen. A
  single hosting is still selected for the user. Reported in #28.

### Added

- `useRegisterActs({ hosting })` (`src/extensions/registerActs.tsx`): the acts hook receives the
  chosen hosting (its `/reg/hostings` entry, `FlatHosting`, now exported from `src/lib/service.ts`)
  or `null` while none is chosen, so an operator can describe the location and record it with the
  registration acts. **A fork that replaces this file must accept the argument** (it may ignore it,
  e.g. `useRegisterActs(_input: RegisterActsInput)`): a hook declared with no parameter fails the
  build's type check. Depend on `input.hosting`, not on `input` (a new object every render).
- Register: Create also waits while the hosting list loads; before, a submit in that moment sent
  `auto`, which the platform resolves to its first hosting.

## 0.20.0 - 2026-10-10

### Added

- The consent screen names the `webhooks: forbidden` feature permission ("The app cannot register
  webhooks"), which open-pryv.io 2.0.0-rc.45 introduces; other unknown feature entries still show
  as `feature: setting`.

### Fixed

- **"Delete my account" (Data rights) reached no route and answered 404** on both path-style and
  DNS-style platforms: the app sent `DELETE {apiEndpoint}users/{username}`, while the platform
  serves the deletion at the root of a core. The app now asks the register for the user's home core
  (`POST {register}{username}/server`) and sends `DELETE {core}users/{username}` there with the
  personal token; when that lookup is unavailable it uses the user endpoint without its
  `{username}/` segment (the root of a path-style platform). Works with every released core. The
  platform must allow it: `user-account.delete` includes `personalToken` (not in the default
  configuration). Reported in #27.

## 0.19.0 - 2026-10-09

Needs open-pryv.io 2.0.0-rc.44 or later to turn MFA off or replace it (older cores ignore the
password and keep working as before).

### Changed

- **Turning MFA off, or enrolling over an active enrolment (which replaces it), asks for the
  account password** in an in-app dialog and sends it as the step-up open-pryv.io 2.0.0-rc.44
  requires (`mfa.deactivate`, `mfa.activate`). A wrong password shows "wrong password"; cancelling
  sends nothing.
- **SMS enrolment normalises the phone number to the international (E.164) form** the server now
  requires: spaces, dashes, dots, slashes and brackets are removed and a `00` prefix becomes `+`; a
  number that is still not international is refused with an explanation before anything is sent,
  and the field shows the expected format.

## 0.18.0 - 2026-10-08

### Added

- **Operators can restrict where a link sends users back to** (`settings.json` `returnPolicy`,
  [#25](https://github.com/pryv/app-web-user-account/issues/25)). After the user answered, `/cmc-accept`
  and `/cmc-scope-update` in redirect mode go to the link's `returnUrl`, and `/auth` in a tab goes to its
  `backUrl`; anyone can build such a link. `returnPolicy.trustedOrigins` lists the origins always
  followed (with this app's own); `returnPolicy.otherOrigins` says what happens with any other:
  `"follow"`, `"confirm"` (a "Return to {host}" link the user clicks, carrying the same result) or
  `"stay"`. Without `returnPolicy`, nothing changes: every http(s) address is followed, as before.
  Popup mode and the header's back link are not affected. See README "Deploy: settings.json".
  A `returnUrl` that is not an absolute http(s) URL is never followed (as before); the page now says
  so instead of staying silent.
- **Two extension points for acts a data controller must collect**
  ([#26](https://github.com/pryv/app-web-user-account/issues/26)), both doing nothing by default:
  - `src/extensions/registerActs.tsx` (`useRegisterActs`): content rendered above Create on the
    register page, holding Create until ready, and a callback run with the new account's connection
    after registration to record the acts (its failure does not fail the registration);
  - `src/extensions/signInGate.ts` (`pendingAccountActs`): a page shown after every completed sign-in
    (password, second factor, third-party provider, fresh registration, `/auth`) before the user goes
    on, which then resumes where the sign-in was going with `resumeAfterAccountActs`. The pending
    destination is kept in the tab's storage, never in the URL.

  See README "Extension points".

## 0.17.1 - 2026-10-06

### Fixed

- **`/signin` no longer looks up a host that cannot exist on a DNS-per-user platform**
  ([#24](https://github.com/pryv/app-web-user-account/issues/24)). To offer third-party sign-in, the
  page asked the core for its providers at the origin of a placeholder account (`_`); with an `api`
  template carrying the username in the host (`https://{username}.api.example.com/`) that is
  `https://_.api.example.com`, which never resolves, so every sign-in logged a failed lookup in the
  browser console. Third-party sign-in exists only on platforms without per-user hosts, so the page no
  longer probes such a platform. Path-style platforms are probed as before.

## 0.17.0 - 2026-10-06

### Fixed

- **A consent statement shows in the reader's language**
  ([#23](https://github.com/pryv/app-web-user-account/issues/23)). On `/auth` and `/cmc-accept`, a
  requester's consent text given in several languages showed whichever language it listed first. It
  now shows the interface language, then its base language (`fr` for `fr-CH`), then English, then
  the first one. A scope-update message on `/cmc-scope-update` and the texts of an OAuth2 offer now
  honour a regional variant too.

### Changed

- **The `/auth` path through "who is this for?" with consent invites is easier to read**
  ([#23](https://github.com/pryv/app-web-user-account/issues/23)):
  - right after creating an account in the same window, the next step opens with "Your account
    {username} is ready" and says what comes next, instead of the bare step;
  - on `/auth`, the optional password of the managed-account creation form is folded ("Set a password
    for this account (optional)"); username and email stay in sight. `/account/delegation` is
    unchanged;
  - each consent invite leads with the requester's statement at body size, then who asks and what is
    shared; the app's own message is shown in full, at body size, without the scroll box;
  - when the request went through "who is this for?", the invites are grouped under "Consents for
    you ({username})" and "Consents for {username}, the account you look after", instead of one account
    line per invite. Display only: the outcomes posted keep the request's order;
  - "Consent invite {n} of {count}" is gone: each invite is headed "Consent request" with a Required or
    Optional badge. That declining a required invite refuses the whole request is said once in the
    line under the invites, and again in the decision line of a required invite once declined.

## 0.16.0 - 2026-10-06

### Fixed

- **`/cmc-accept` names the account that answers, and can be told which one to expect**
  ([#22](https://github.com/pryv/app-web-user-account/issues/22)). The page answers a consent offer
  with the account of the session the browser holds, and an open-link invite can be accepted by
  anyone: on a shared or family device, the wrong person could approve without being told. The page
  now says "You are approving as {username}" above Approve / Decline, with "Not you? Switch account"
  (sign out, sign in, back to the same offer), and offers neither until the signed-in account is
  known (when it cannot be read within a few seconds, it asks to sign in again). The calling app can
  name the account it expects with `username=`: when another account is signed in, the page asks to
  switch account instead of offering Approve. A value that cannot be a username is ignored.
- **`/cmc-accept` explains an invite approved by the account that created it**
  ([pryv/open-pryv.io#150](https://github.com/pryv/open-pryv.io/issues/150)). The platform refuses an
  approval from the invite's own requester (an account opening its own open-link invite) with
  `cmc-self-accept-forbidden`, which the page showed as a generic "could not approve". It now says
  "This invitation was created by this account ({username}); it must be approved by the person it was
  sent to. If that is you on another account, switch account" and replaces Approve / Decline with
  "Switch account". That screen shows only when the page is not driven by an app (link opened
  directly): in popup or redirect mode the calling app receives `cmc-self-accept-forbidden` and should
  open the page again with `username=` naming the account the invite was sent to. On `/auth`, a
  consent invite refused for this reason names the account the same way, without the switch-account
  advice.
- **`/cmc-scope-update` names the account that answers, and can be told which one to expect.** The
  page answered a scope update with the browser's session without saying which account it is. It now
  behaves as `/cmc-accept` (above): "You are approving as {username}" with "Not you? Switch account",
  no Approve / Decline until the account is known, and `username=` honoured the same way. The account
  line is not shown on a request already answered or one that could not be read.

## 0.15.0 - 2026-10-06

### Added

- **`/auth` and `/cmc-accept` say when a consent reads the account's email and the account has none**
  ([#21](https://github.com/pryv/app-web-user-account/issues/21)). An account created with the email
  left empty holds a placeholder address, and a requester whose permissions read the account's email
  (`:system:email`, or the whole `:_system:account`) gets that placeholder while the person approves
  believing they can be reached. The block now says so, names the requester, and offers to add an
  address right there (it becomes the account's email address, unverified). Approve stays available: the consent is the person's to give with or
  without an address. When the account's email cannot be read, nothing is shown. For an invite
  answered on a managed account, the notice names that account.

## 0.14.1 - 2026-10-06

### Fixed

- **The access details page no longer shows tokens.** Its "Client data" block
  printed an access's client data as raw JSON, and a grant minted by accepting
  a consent invite carries the counterparty's API endpoint there, whose user
  part is a working token (`https://<token>@<host>/<user>/`); the back-channel
  endpoint and a delegation invite's capability URL have the same shape. The
  owner can read them through the API anyway, but on screen they travel with a
  screenshot, a screen share or a support session. Every string that is a URL
  with a user part now shows `***` in its place (`https://***@<host>/<user>/`,
  scheme, host and path kept), in the client data, the audit trail and data
  rows and the error messages of the same page: a URL inside a longer text, in
  a query or a fragment, and one percent-encoded in a query value too. Display
  only: the access itself is unchanged. The helpers are `maskCredentials` and
  `maskUrlCredentials` in `src/lib/maskCredentials.ts`; the
  `AccessExtras` slot still receives the raw access (see Extension points).

## 0.14.0 - 2026-10-06

### Added

- **`/account/audit-access/<id>?as=<username>`: open a managed account's access
  from a link** ([#20](https://github.com/pryv/app-web-user-account/issues/20)).
  An app that lists the accesses of an account the signed-in person manages
  (a parent and their child's account, say) can now link to one of them and
  name the account with `as`. When the person actively manages that account,
  the page first shows "Open as {username}?" with an Open button; opening it
  does what Open on the Delegation page does (the pages act for that account,
  the banner says so on every page, "Back to {you}" returns to your own
  account), then shows the access with its Revoke and audit trail. Nothing
  switches without the click. When the person does not actively manage the
  account named, or the managed accounts cannot be listed, the page says so
  and shows the person's own account; a link naming the account the session
  already is changes nothing. The parameter is read once and removed from the
  address; it survives the sign-in of a signed-out visitor like the other
  account deep links.

## 0.13.1 - 2026-10-05

### Fixed

- **Dates no longer read as all-numeric month first**
  ([#19](https://github.com/pryv/app-web-user-account/issues/19)). Since
  0.13.0 dates follow the page's language, and in English that gave
  "10/5/2026" for 5 October, read as 10 May outside the US. Every date the
  pages show (the "since" dates of the delegation pages, "Already given on"
  on `/auth`, the access details and audit trail, a session's last use) now
  asks for the month's short name: "Oct 5, 2026" in English, "5 oct. 2026" in
  French, "5. Okt. 2026" in German. A few languages have none in that pattern
  and stay numeric (Finnish, Czech, Lithuanian), in their own day-first or
  year-first order. Date and time keep the seconds, as the audit trail did
  ("Oct 5, 2026, 2:00:07 PM"). A language the runtime cannot format in falls
  back to the browser's, in the same style. The helpers are `formatDate`
  and `formatDateTime` in `src/lib/dates.ts`; `formatSince` stays, built on
  `formatDate`.

## 0.13.0 - 2026-10-05

Works with open-pryv.io 2.0.0-rc.35: `cmcInvites[].accessName` (#15) and
`actAsManagedOnly` (#16) take effect once the platform runs a release that
supports them (newer than 2.0.0-rc.35); until then the page behaves as before
for those two.

### Added

- **`/auth`: each consent invite says whose consent it is**
  ([#13](https://github.com/pryv/app-web-user-account/issues/13)). When the
  request went through "who is this for?", each invite block's heading names
  the account it applies to, by the same rule its accept follows: "For you
  ({username})" for the signed-in account, "For {username}, whom you look
  after" for the managed account chosen there (a `for: "target"` invite reads
  "For you" when the carer picked their own account). Without that step the
  headings are unchanged.
- **`/auth`: a consent already given shows as given**
  ([#14](https://github.com/pryv/app-web-user-account/issues/14)). Once an
  invite's offer is read, the page looks on the account the invite applies to
  for a live grant minted from that offer (`clientData.cmc.role:
  "counterparty"` with the offer event's id in `clientData.cmc.offerEventId`).
  When there is one, the block reads "Already given on {date}" without Approve
  or Decline, counts as accepted (it satisfies `mandatory`), nothing is
  written, and its outcome is `{ acceptEventId, dataGrantAccessId }` from that
  grant (with `acceptedFor: "self"` when a `for: "target"` invite applies to
  the signed-in account). A withdrawn grant does not count; when the account's
  accesses cannot be listed, the invite is shown as before.
- **`/auth`: an invite can name the grant it creates**
  ([#15](https://github.com/pryv/app-web-user-account/issues/15)). A
  `cmcInvites` entry may carry `accessName` (1 to 256 characters); the page
  passes it to `@pryv/cmc` `acceptInvite`, as `/cmc-accept` does with its
  `accessName` query parameter, so the grant on the accepting account carries
  that name instead of the default one. Needs an open-pryv.io release newer
  than 2.0.0-rc.35 that accepts the field: an older core refuses a request
  whose entry carries it (`400 invalid-parameters`), so the page never sees it
  there. An entry without it behaves as before.
- **`/auth`: a request can ask for an account the user manages only**
  ([#16](https://github.com/pryv/app-web-user-account/issues/16)). When the
  poll state echoes `actAsManagedOnly: true`, "who is this for?" never offers
  the signed-in account: it lists the active managed accounts, preselects the
  one `actAs` names (else the one the account pages were acting for), else
  none, and Continue waits for a choice. With no managed account yet, the
  creation form opens directly (pre-filled with the `actAs` username) and the
  account created is selected; a session acting for a managed account keeps
  it preselected. When no managed account can be used (no delegation on the
  platform, the platform's info unreadable, a listing that failed with no
  creation possible, or none from an acting session), the page says why and
  offers Cancel only:
  `REFUSED` with `reasonId: "MANAGED_ACCOUNT_UNAVAILABLE"` and a `message`
  naming the cause. `for: "target"` invites are then always answered on the
  managed account. Needs an open-pryv.io release newer than 2.0.0-rc.35 that
  echoes the field; an older core drops it, and the page behaves per `actAs`
  as before (the user's own account offered with `"allow"`).
  `grantTargets` takes `{ managedOnly }`, `preselectedTarget` returns `null`
  when nothing applies, and `grantStep` in `src/lib/grantFor.ts` now decides
  what follows the sign-in.

### Changed

- **`/auth` no longer follows a `REDIRECTED` access state.** The platform
  stopped producing that status (a multi-core hand-off no page ever used), so
  `closeOrRedirect` drops the branch that followed its `redirectUrl`, and the
  `AccessState` type loses the status and the field.
- **`/auth` after "Create account": no "Welcome back"**
  ([#17](https://github.com/pryv/app-web-user-account/issues/17)). An account
  created from `/auth` in the same window now goes straight on to the request
  with its new session; `/register` tells `/auth` with a one-shot marker in the
  navigation's state, cleared once read. The card stays for a session stored
  before the request, where "Not me" protects a shared browser.
- **`/auth`: an access the app already holds lists friendly stream names**
  ([#18](https://github.com/pryv/app-web-user-account/issues/18)). Its
  permissions, read back from the account without display names, take the
  `defaultName` the request gives the same stream, so a returning person sees
  the same names as a new one. Display only: the access is unchanged.
- `readOfferRef` in `src/lib/cmcInvites.ts` returns an offer's scope and event
  id in one read; `readOfferScope` stays, built on it. `CmcOfferBlock` takes an
  optional `given` text that replaces its actions. `listGrants` lists an
  account's accesses once for all the invites answered on it.
- Modules split so the linter's fast-refresh rule passes with no warning
  (no behaviour change). For code a fork adds (an account tab, a page):
  `useSession` now comes from `src/lib/useSession.ts`; `signinPath`,
  `safeReturnTo`, `accountPath` and `HANDOFF_PARAMS` from
  `src/lib/sessionPaths.ts`; `storedServiceInfoUrl` and
  `storedParentConnection` from `src/lib/sessionStore.ts`; `parseInline` from
  `src/lib/markdownParse.ts`. `SessionProvider` and the `PryvConnection` /
  `ActingAs` types stay in `src/lib/session.tsx` (the extension slots'
  imports are unchanged), and `src/brand.tsx` keeps both `brand` and `Logo`.

### Fixed

- **`/auth`: no sign-in form while "Continue as" or "Continue for" runs.**
  Until check-app answered, the page fell back to the sign-in form (disabled,
  its links still active); it now shows a "Checking…" card.
- **Console warnings no longer log raw error objects.** `/auth` and
  `/cmc-accept` log a failed offer read, grant check, refusal or hand-off
  secret as one line (the platform error id and message, through
  `loggableError` in `src/lib/apiError.ts`), with URLs and `token@host` parts
  redacted, so a token-bearing endpoint or capability URL never reaches the
  console. The redaction reads at most the first 2000 characters, in linear
  time, so an over-long message from a remote platform cannot stall the page;
  a failed accesses listing is logged once, not once per invite.
- **`/auth`: an error after "Continue for" or "Continue as" shows where the
  person was.** A check-app failure, or a register refusal of the access the
  app already holds, after "Continue for" now brings back "who is this for?"
  with its choices and the reason, on the signed-in account's own credentials
  (the delegate token dropped), instead of the sign-in form. A register
  refusal after "Continue as", or right after signing in with the form, shows
  the reason on the Welcome back card of the session (kept: the person did
  sign in), so this visit and the next one open on the same card.
- **Dates follow the page's language.** `formatSince` (the "since" dates of
  the delegation pages and the "Already given on" date of `/auth`) formats in
  the i18n language instead of the browser's; a language the runtime cannot
  format in falls back to the browser's.

## 0.12.0 - 2026-10-04

### Added

- **Extension slot on the access details page**
  ([#12](https://github.com/pryv/app-web-user-account/issues/12)):
  `src/extensions/AccessExtras.tsx`, rendered on
  `/account/audit-access/:accessId` between the access details card and the
  audit trail card once the access is loaded, with
  `{ connection, access, isSelf }`. Renders nothing upstream; a fork replaces
  it to show what its integration knows about an access (see "Extension
  points" in the README). The `AccessDetails` type moves to `src/lib/audit.ts`
  so the slot can import it.

### Changed

- Removing a delegate with a keep list now goes through `@pryv/delegation`'s
  `detachDelegate(username, { keepAccessIds })` (3.15.0) instead of a raw API
  call; `pryv` and `@pryv/delegation` move to `^3.15.0`. Same request, same
  behaviour.

## 0.11.0 - 2026-10-01

### Added

- **`/auth`: consent invites inside the access request**
  ([#11](https://github.com/pryv/app-web-user-account/issues/11)). An access
  request carrying `cmcInvites` (`[{ capabilityUrl, mandatory?, for? }]`, read
  from the poll state of a core that supports them) shows, after the app
  access, one block per invite with its own Approve and Decline; the page's
  Accept becomes "Continue", enabled once every invite is decided. Continue
  decides, accepts, grants, in that order: each declined invite is answered
  with a refusal (best-effort, as on `/cmc-accept`), so its requester is told;
  a declined mandatory invite refuses the request (`REFUSED_MANDATORY_CONSENT`)
  before anything else is written; the
  approved invites are accepted (mandatory first) on the scope the requester
  stamped on its offer, `for: "self"` with the person's own session and
  `for: "target"` with the delegate token on the managed account the access is
  for (or as self, reported `acceptedFor: "self"`, when there is none); a
  mandatory accept that fails refuses the request (`MANDATORY_CONSENT_FAILED`)
  without a grant (a wait that times out is reported, not refused), an optional
  one is reported and the grant proceeds; then the
  app access is created and `ACCEPTED` carries one outcome per invite
  (`cmcInvites`), a hint for the requester. An access the app already holds
  waits for the invites instead of being handed over at once. A request without
  `cmcInvites` behaves exactly as before.

### Changed

- The `/cmc-accept` offer (requester, consent text, permissions, Approve and
  Decline) is now the shared `CmcOfferBlock` component, also used by `/auth`;
  `/cmc-accept` behaves as before.

## 0.10.0 - 2026-10-01

### Added

- **Removing a delegate: review the consents they gave**
  ([#10](https://github.com/pryv/app-web-user-account/issues/10)). On
  `/account/delegation`, removing a delegate who accepted cross-account consent
  requests for this account opens a review of those consents first: who asked,
  what is shared, when it was given and which delegate approved it, each with
  Keep or Withdraw and nothing chosen in advance; "Remove delegate" stays
  disabled until every consent has a decision. A consent whose requester never
  received it (a delivery that failed and awaits its retry) is listed as not
  delivered and is withdrawn; it cannot be kept. The removal then keeps the
  chosen consents (they become the owner's own) and withdraws the others (their
  requesters are told). A delegate who gave no consent is removed as before. If
  the consents cannot be listed, nothing is removed. Needs open-pryv.io
  2.0.0-rc.31 or later for a keep; until `@pryv/delegation` 3.15.0 passes the
  keep list, the page sends it on the session's connection.

## 0.9.0 - 2026-10-01

### Added

- **`/auth` continues to a consent offer in the same window**
  ([#8](https://github.com/pryv/app-web-user-account/issues/8)). An `authUrl`
  carrying a page-only `next=/cmc-accept?…` (or `/cmc-scope-update?…`, exact
  routes only, the offer page's own query inside `next`) continues to that page
  once the access is granted and the outcome posted, instead of closing: one
  window, one sign-in, two decisions. Accept only (Cancel and Reject never
  follow `next`), only without a `returnURL` (which keeps precedence) and not
  in CLI mode. `next` survives "Create account", "Forgot password?" and the
  sign-in, like `backUrl`. The README notes that the core keeps the `authUrl`
  query, so the capability URL, with the pending request.
- **`/auth`: create the managed account from the "who is this for?" step**
  ([#9](https://github.com/pryv/app-web-user-account/issues/9)). When the access
  request sends `actAs` (`"allow"` or a username) on a platform running
  account delegation, the step is shown even when the user manages no account
  yet, with "Create an account for someone you look after" below the choices:
  the same form and full-control warning as `/account/delegation`, submitted
  with the user's own session (never offered to a session acting for another
  account). The new account joins the choices, selected; the user then presses
  "Continue for {account}". An `actAs` naming an account the user does not
  manage yet opens the form pre-filled with that username. Requests without
  `actAs` are unchanged.

### Changed

- **`/cmc-accept` and `/cmc-scope-update` pin a pop-up's result to `returnUrl`
  when the referrer is this app.** After an in-window hop (from `/auth`) the
  referrer is the account app itself, and the result posted to the opener was
  pinned to it, so the app never received it. A referrer on the page's own
  origin now counts as absent: the pin is `returnUrl`'s origin (a referrer from
  another origin still comes first). Pass `mode=popup&returnUrl=<your origin>`.

## 0.8.1 - 2026-09-30

### Fixed

- **No "Back to {app}" link in a pop-up.** The header link to `backUrl` also
  rendered inside the sign-in pop-up an app opens on `/auth` (and on
  `/register` or `/reset-password` reached from it), and a click loaded the app
  inside the pop-up. The link (and "Continue to {app}" after a managed-account
  creation) is no longer shown in a window an app opened by
  script (`window.opener` set) or in a frame; a tab reached by a link or a
  redirect keeps it. To keep the link on pages you open with `window.open`, pass
  `noopener`. The pop-up closes on accept or cancel as before.
- **`/auth`: one sign-in at a time.** Sign in is disabled while "Continue as" is
  being checked, and "Continue as {username} instead" is disabled while a
  password sign-in runs, so a second sign-in cannot start under a running one.

### Documentation

- README: `actAs` on the access request (who the access is for, on a platform
  with account delegation) and the `delegation` hint in the `ACCEPTED` answer.
- README, deploying: refuse framing on every page (`Content-Security-Policy:
  frame-ancestors 'none'` and `X-Frame-Options: DENY`, with the nginx lines);
  the consent pages must not be framable by another site (clickjacking). A host
  that cannot send headers should not be a trusted auth URL.

## 0.8.0 - 2026-09-30

### Added

- **`/auth` honours the `username` sign-in hint**
  ([#4](https://github.com/pryv/app-web-user-account/issues/4)), as `/signin`
  does: the form is pre-filled. When the browser holds a session for another
  account, the pre-filled form comes first and that session is offered as
  "Continue as {username} instead" (it is never signed out by the hint); a hint
  matching the stored session, or none, keeps the "Continue as" card. Deliver it
  on your `authUrl` query.
- **Deep link to the creation form.** `/account/delegation?create=1` scrolls the
  "Create a managed account" form into view and puts the cursor in its username
  field. `?create=1` survives the sign-in of a signed-out user; `#create` is
  honoured too when the user is already signed in.
- **A way on after creating an account.** When the page was opened with
  `backUrl` (and `backLabel`), a successful creation shows "Continue to
  {backLabel}" with the host under the success notice, a link back to the app.
  The notice is brought into view and the link focused.

### Changed

- **The delegation page leads with account creation**
  ([#7](https://github.com/pryv/app-web-user-account/issues/7)). `/account/delegation`
  now shows "Create a managed account" first, then "Accounts I manage", then
  "My delegates". A carer sent there to create an account for someone they
  look after lands on the form instead of two empty lists. Titles and copy are
  unchanged.

### Fixed

- **`/auth`: Cancel and completion no longer leave a dead page in a tab**
  ([#6](https://github.com/pryv/app-web-user-account/issues/6)). After the user
  accepts or cancels, the page closes the window as before; a pop-up opened by
  the app closes. A tab the page did not open (a phone reached by redirection)
  cannot be closed by script: a moment later it now goes back to `backUrl` when
  the app gave one (carry `backUrl` / `backLabel` on your `authUrl`), and
  otherwise shows "This request is complete" instead of the page it was on. A
  pop-up, or a page shown in a frame, is never sent to `backUrl`; the buttons
  stay disabled once the decision is sent.
- **`/auth`: "Create account" stays in the same window**
  ([#5](https://github.com/pryv/app-web-user-account/issues/5)). "Create account"
  and "Forgot password?" opened a new tab, where the person completed the request
  while the original pop-up stayed orphaned on its sign-in form. Both now open in
  the same window; they carry the pending request and the app's way back
  (`backUrl` / `backLabel`), which also survive the return to `/auth` after the
  account is created, and a pop-up still closes on completion.
- **A refused managed-account creation no longer shows the password.** When the
  platform refused the call with an error the page did not map (a weak password,
  a refusal, a server error), the alert showed the client library's error text,
  which embeds the request parameters, password included. The page now shows the
  platform's own message, or a generic one.

## 0.7.2 — 2026-09-30

### Fixed

- **Deep links answer 200 on a dedicated origin.** `npm run build:root` now writes
  one page per route (`auth.html`, `register.html`, `account/profile.html`, ...),
  so a server with GitHub Pages semantics, such as an open-pryv.io hosted site,
  answers `/auth?…` and the other entry points with status 200 instead of the
  404 fallback page (which rendered the app, but with the wrong status). The
  `/account` shell keeps `account/index.html`; dynamic routes still use
  `404.html`.

## 0.7.1 — 2026-09-29

### Changed

- **`@pryv/cmc` 3.17.0.** The approval pages use the version whose accept result
  no longer declares `dataGrantApiEndpoint` (matching what this app already hands
  back), and whose popup helpers only trust the popup they opened. No behaviour
  change in this app.
- **Two production builds.** `npm run build:root` builds for the root of a
  dedicated origin (what a platform serves as a hosted site, and what a release
  ships as `app-web-user-account-<version>-root.tar.gz`); `npm run build:pages`
  builds the GitHub Pages copy under `/app-web-user-account/` again and no longer
  writes a `CNAME`. The reference copy moves to `https://account.pryv.me/`,
  served by the pryv.me platform itself; the GitHub Pages copy stays as a
  fallback demo on the shared `pryv.github.io` origin.

## 0.7.0 — 2026-09-25

### Added

- **Light / dark theme choice.** The operator sets the default in `settings.json`
  (`"theme": { "default": "system" | "light" | "dark" }`, `system` when unset,
  which follows the OS as before). A toggle in the header lets the user pick
  follow the system, light or dark; the pick is kept in `localStorage` under
  `pryv.theme` and survives a reload. `"userChoice": false` hides the toggle and
  always applies the operator default. The palette is driven by
  `<html data-theme="light|dark">`, so a rebrand can target either theme.

### Changed

- **Smaller font payload: only the weights and scripts the UI uses ship.**
  `src/brand.css` imported seven full fontsource faces, each carrying every
  script subset. It now imports the latin and latin-ext files of Roboto 400,
  500 and 700 and Roboto Condensed 500 and 700. Roboto 300 and Roboto
  Condensed 400 are dropped: no style uses them. The build output goes from
  100 font files (1.5 MB, 796 KB of it woff2) to 20 (392 KB, 200 KB woff2).
  A browser only ever downloaded the subsets a page displayed, so what changes
  is mostly deploy size and build time. The latin files are declared last, so
  a page in plain Latin text downloads only those.
- **i18n trade-off:** Cyrillic, Greek, Vietnamese and the math and symbol
  subsets no longer ship; latin-ext still covers Western and Central European
  languages. An operator adding a language in another script adds the matching
  subset imports to `src/brand.css` (README, Localisation, step 4); until then
  that text renders in the fallback system font. A unit test (`[FNTS]`) keeps
  full-weight imports from coming back by accident.
- **Consistent action icons.** On the Profile page, "Send verification link"
  and "Add an email" now carry an icon like their neighbour "Edit". The
  Previous / Next buttons of the access log use icons instead of the text
  arrows `←` / `→`, which screen readers announced as part of the button name.
  The icon rule is documented in `src/components/ui.tsx` and the README.
- **The cross-account approval page is covered end to end.** A hermetic
  Playwright spec drives `/cmc-accept` against mocked cores, from reading the
  offer to the result handed back: approve and decline in redirect mode, approve
  and a consumed link in popup mode (the opener receives the result and the
  popup closes), and the consumed-link notice shown as information. It checks
  the triggers written on the account and the exact result handed back.
- **The approval result is the outcome only, stated as such.** `/cmc-accept`
  hands back `{ ok, acceptEventId }` (or `{ ok: false, reason }`) by redirect or
  `postMessage`. It had a branch that sent a `dataGrantApiEndpoint` to
  operator-trusted origins, but `@pryv/cmc` never returns one: the platform
  records the data-grant access without its token. The dead branch and its
  origin check are removed; the requesting app obtains its endpoint on its own
  side with `@pryv/cmc` `waitForAccept` (`grantedAccessApiEndpoint`).
- **The reference copy moves to its own origin, `https://account.pryv.me/`.**
  It was served from `https://pryv.github.io/app-web-user-account/`, an origin
  shared with other project pages, any of which could read the signed-in
  session (and its personal token) from `localStorage`. `npm run build:pages`
  now builds for the root path and writes the `CNAME`; the old address
  redirects to the new one. Users of the published copy sign in again once.
  Self-hosted deployments are not affected.

### Fixed

- **The cross-account approval pages work on the development server.**
  `@pryv/cmc` is CommonJS and was re-exported with `export * as cmc`, which the
  Vite dev server does not pass through its CommonJS interop: `/cmc-accept` and
  `/cmc-scope-update` failed with "cmc.readOffer is not a function" under
  `npm run dev`. Production builds were not affected.

## 0.6.1 — 2026-09-25

### Fixed

- **`allowedServiceInfoUrls` no longer refuses every `/auth` request on real
  platforms** ([#3](https://github.com/pryv/app-web-user-account/issues/3)).
  The poll URL's platform was guessed from its path (`…/reg/access/<key>`), which
  never matched: open-pryv.io serves poll URLs from the core that took the
  request (`https://core-a.example.com/reg/access/<key>`) or from the register
  (`https://reg.example.com/access/<key>`). The poll URL is now accepted when it
  is served from an origin the allowed platform's own service info declares
  (`register`, `access`, `api`, and the hosts one label under a
  `https://{username}.example.com/` api, not the apex), plus the trusted API
  origins (`trustedApiOrigins` and `VITE_OAUTH_TRUSTED_API_ORIGINS`). It must be
  a bare https access-request URL. The allowed platform's service info is read
  from the operator-configured URL only, never from the poll host; if it cannot
  be read, the request is refused. Sign-in, the register / reset links and the
  displayed platform details use that allowed platform.

## 0.6.0 — 2026-09-25

### Added

- **The UI is translatable.** Every screen reads its text from
  `src/locales/en.json` (i18next); adding a language is one catalog file plus
  three lines in `src/i18n.ts`, and a parity test keeps catalogs complete (see
  "Localisation" in the README). English only ships for now.
- **Language choice:** `?lang=` on a link wins for that visit, then the
  account's language after sign-in, then the browser's, then English. The
  profile's language selector saves the account language and switches the UI
  (shown once more than one language ships). Registration sends the current
  language to the platform instead of always English.
- Dependencies: `i18next`, `react-i18next`, `i18next-browser-languagedetector`
  (no known vulnerabilities).

### Changed

- The English wording is unchanged; the brand words in copy come from
  `src/brand.tsx` through the catalog.

## 0.5.0 — 2026-09-25

### Added

- **Consent screens name the app from the operator's catalog.** `/auth` and
  `/oauth2-authorize` show the requesting app's name, icon and description from
  `settings.json` `appCatalogUrl` (schema in the README). An app not in the
  catalog shows its raw id, never a name it supplies about itself.
- **Extension points for forks and operators** (see "Extension points" in the
  README): `src/lib/pryvClient.ts` (the only module importing the Pryv client
  libraries, enforced by a test), `src/brand.tsx` / `src/brand.css` (product
  name, account noun, logo, fonts), `src/accountTabs.tsx` + `src/routes.json`
  (account tabs and extra pages, with a test that keeps the static-hosting
  fallback in step), `src/extensions/ProfileExtensions.tsx` (extra profile
  sections), `src/extensions/streamLabels.ts` (stream labels on consent rows),
  and `src/components/consent/ConsentPanel.tsx` (the consent screen layout).
- `SelectField` form component. The profile's language becomes selectable when
  more than one language is offered.

### Changed

- The access-request and OAuth2 consent screens render one shared
  `ConsentPanel`; markup and wording are unchanged, except that on
  `/oauth2-authorize` the `oauthClientIdText` id now sits on the app name
  itself (its text is the catalog's name when the catalog knows the app).
- The stream-label seam also labels the rows of `/cmc-accept` and
  `/cmc-scope-update`.

### Security

- **`/cmc-accept` names the requester by its account.** The approval page used
  to show the requester's self-chosen display name in place of the account the
  capability belongs to, so a request could present itself as anyone. It now
  shows the verified `username@host` and, when present, the display name only as
  "calls itself …". Without a verified account it says "An unidentified
  requester".
- Fonts load from `src/brand.css`; the Register and OAuth2 copy use the brand's
  account noun.

## 0.4.1 — 2026-09-24

### Security

- **A deployment can restrict which platforms it serves.** Until now any link
  could point the sign-in, registration, password-reset, third-party sign-in
  and `/auth` pages at any platform through `pryvServiceInfoUrl` (or an access
  request's poll URL), so a crafted link on a legitimate account domain could
  send a user's password to someone else's server. New `settings.json` key
  `allowedServiceInfoUrls`: when set, only those platforms and the default
  `serviceInfoUrl` are served, and any other is refused before a password can be
  typed. On `/auth` both the service-info in the link and the platform of the
  poll URL must be served, so a granted token cannot be posted to someone
  else's poll URL. An empty list means the default platform only. Opt-in (the
  key absent keeps today's behaviour); recommended for every deployment that
  serves a single platform.
- The README now states that the app must be served from its own origin (the
  session, stored in `localStorage`, holds the user's personal token and is
  readable by every page of that origin), and marks the copy published under
  `pryv.github.io` as a demo.

## 0.4.0 — 2026-09-24

### Added

- **Per-deployment `settings.json`.** A file served next to the app, read once
  at start-up (never more than 4 seconds; a missing or broken file changes
  nothing), configures a deployment without rebuilding it: the default
  platform, extra trusted core origins, Terms and Privacy links, and an app
  catalog URL. Only absolute http(s) URLs are accepted. The shipped file is
  `{}`, so existing deployments behave as before. See "Deploy: settings.json" in
  the README.
- **`pryvServiceInfoUrl` is optional when `settings.json` sets
  `serviceInfoUrl`.** Links from an app, mailed links and a cold sign-in work
  without it; the URL parameter still wins when present. A session opened
  without the parameter is stored against the deployment's platform, so it
  survives a reload.
- **Trusted core origins at deploy time.** `settings.json`
  `trustedApiOrigins` is added to the build-time
  `VITE_OAUTH_TRUSTED_API_ORIGINS` for the OAuth2 consent page and CMC result
  delivery. Entries are compared as exact origins (scheme, host, port), invalid
  ones are ignored (and plain `http` is kept for loopback only), and the list is
  never read from the URL; a production build
  with both lists empty still refuses every `pryvApi`.
- **Terms acceptance at registration.** When the deployment names its Terms or
  Privacy policy (`settings.json` `legal`, or the platform's service-info
  `terms`), registering requires ticking "I accept the Terms of use and have
  read the Privacy policy", with links in the user's language. With no document
  named, the form is unchanged.

### Changed

- With neither `pryvServiceInfoUrl` nor `settings.json`, the error now points
  the operator at `settings.json`.
- An entry of `VITE_OAUTH_TRUSTED_API_ORIGINS` with a path or a trailing slash
  now matches its origin (it never matched before); a value made only of invalid
  entries no longer blocks development builds (production still fails closed).
- `npm run build:pages` refuses to build when `node_modules` does not match
  `package-lock.json`.

## 0.3.0 — 2026-09-24

### Added

- **`username` sign-in hint.** `/signin?username=alice` pre-fills the username
  field, like OIDC's `login_hint`, for an app that already knows who the user
  is. It fills the field only while it is empty, never replaces typed input, and
  grants nothing (the password is still required). `/register` ignores it.

### Fixed

- **A signed-out deep link into the account section comes back to the page it
  asked for.** Opening `/account/security` (or any account page, or
  `/change-password`) while signed out used to land on the profile after sign-in,
  and `backUrl` / `backLabel` were lost on the way. The guard now sends the page
  along as `returnTo` (a same-origin account path, validated; never a URL) and
  keeps `username`, `backUrl` and `backLabel` across the sign-in. A third-party
  sign-in returns to the page wherever it lands, and keeps the back link when it
  comes back to the same browser tab. When no page was asked for, the profile
  keeps them too.
- The end-to-end smoke test for `/oauth2-authorize` expected the placeholder
  heading the page had before the consent flow shipped; it now checks the
  refusal shown when the page is opened without its parameters. New hermetic
  end-to-end specs cover delegation (banner, warning copy) and email
  verification.

### Changed

- **Re-approving an app whose access has changed now updates that access in
  place.** When an app asks for permissions that differ from the access it
  already holds, `/auth` used to delete that access and create a new one, which
  rotated its token and could leave other holders of the old token (another
  device, a cached session) with a dead credential. Approving now updates the
  existing access (`accesses.update`): same access, same token, new
  permissions. If the register then refuses the grant, the updated access is
  left in place (it predates the request) instead of being deleted. The
  consent screen says "Approving will update it." Apps that proposed their own
  token in the access request are unaffected: their prior access is still
  replaced (delete + create) so they get the token they asked for.
- Sign-in completion order is now: a pending access request, `returnURL`,
  `returnTo`, the approval hand-off `next`, then the profile.
- **The delegated-session reminder shows on every page, and follows the
  server.** It used to appear only inside the account section and only when
  this browser remembered starting the delegated session. It now sits under the
  header on every route (including `/auth`) and is driven first by the core's
  `access-info` `delegation` field, so a delegated session opened elsewhere, or
  whose local record was cleared, is still flagged; "Back to …" is offered when
  this browser can return to the delegate's own session.
- Tests are type-checked by their own `tsconfig.test.json` (with the Node
  types), so a test may import a Node built-in such as `node:fs` without breaking
  `npm run build`. The app config now excludes test files; `tsc -b` still checks
  them.

## 0.2.4 — 2026-09-24

### Security

- **The access-request return URL no longer carries the app's token.** After an
  access request, `/auth` redirected to the calling app's `returnURL` with every
  field of the request state appended as `prYv<field>`, which included the newly
  created app token, the `apiEndpoint` that embeds it, and the username. They
  ended up in the calling page's address bar, browser history and `Referer`. The
  return URL now carries only `prYvpoll`, `prYvkey` and `prYvstatus`. Apps using
  the `pryv` client library need no change: it reads just the poll URL (or key)
  and fetches the rest from it.
  **BREAKING for hand-rolled consumers:** an app that read `prYvtoken`,
  `prYvapiEndpoint`, `prYvusername` or any other `prYv*` field from its return
  URL (as the legacy auth pages documented) must now fetch the `prYvpoll` URL,
  whose answer carries the same state.

### Fixed

- **Creating an account or resetting a password from an app's access request no
  longer loses the request.** The "Create account" and "Forgot password?" links
  on the `/auth` sign-in screen now carry the pending request, and a sign-in or
  registration that has one returns to `/auth` to finish the grant, instead of
  landing on the profile while the app keeps waiting.
- **The consent screen shows the app's own message.** An app's
  `clientData["app-web-auth:description"]` was shown only when reviewing an access
  afterwards; `/auth` now displays it above the permission list (as text with
  light formatting, never as HTML).
- **The "Send verification link" button on the profile no longer breaks onto
  three lines** in a narrow column; the email actions move to their own row.

### Changed

- Registration now shares the sign-in completion decision (pending access
  request, then `returnURL`, then a hand-off `next`, then the profile) instead of
  a copy of it.
- `backloop.dev.json` (the local HTTPS certificate secret) is git-ignored.

## 0.2.3 — 2026-09-22

### Fixed

- **Third-party sign-in now finishes the flow you started.** Signing in with a
  provider used to land on the account profile and forget the calling app's
  `returnURL` and `state`; arriving from an approval link (`/cmc-accept`,
  `/cmc-scope-update`) forgot the link itself. The sign-in page now hands the core
  an opaque return context (never a credential, and never the service-info URL),
  which comes back on the landing page and is applied exactly as it is after a
  password sign-in; the approval link itself stays in this browser tab and is
  restored when the sign-in returns to it. With a core that does not echo the
  return context, the same-tab restore still works.
- **After a second factor, the profile fallback keeps `pryvServiceInfoUrl`.**
  Completing an MFA challenge without a `returnURL` or a hand-off sent the user to
  `/account`, dropping the platform the session belonged to; it now goes to the
  same `/account/profile?pryvServiceInfoUrl=…` every other sign-in path uses.

### Changed

- Password, second-factor and third-party sign-in now share one completion
  decision (`returnURL`, then a hand-off `next`, then the profile) instead of
  re-implementing it three times.

## 0.2.2 — 2026-09-18

### Fixed

- **`/cmc-accept` explains why an approval failed.** A link that cannot be read
  (invalid or expired) now says so when the page opens, instead of showing the raw
  API response. On approving, a link already used, a request the app withdrew, or
  a request you already approved shows a plain message instead of the raw
  `CMC accept failed: cmc-capability-…` error; when the platform is still
  processing the approval at the end of the wait, the page says so and asks not
  to approve again. Outcomes that are not errors for you show as information.
- **`/cmc-accept` and `/cmc-scope-update` no longer show the client library's
  wrapper message for an API refusal.** That message embedded the call's
  parameters (on `/cmc-accept`, the token-bearing approval link) and was also
  handed back to the calling app as the failure reason. The pages now show the
  platform's own error message and hand back its error id.

### Changed

- The failure `reason` that `/cmc-accept` hands back to the calling app is now the
  platform's error id (for example `cmc-capability-consumed`) whenever there is
  one; it was the English error message. This matches what the `@pryv/cmc`
  documentation describes for `requestAccept` (the caller receives it as the
  `CmcError` id) and what `/cmc-scope-update` already did.

## 0.2.1 — 2026-09-18

### Changed

- Built with the latest Pryv client libraries: `pryv`, `@pryv/delegation` and
  `@pryv/socket.io` 3.13.0, `@pryv/cmc` 3.16.1 (were 3.11.0, 3.11.0, 3.8.0 and
  3.14.0).

### Fixed

- **A CMC request answered while acting for a controlled account now says why it
  was refused.** open-pryv.io 2.0.0-rc.23 refuses approving a CMC request or
  answering a scope update with a token obtained through account delegation
  (`delegation-grant-requires-owner`): only the account owner can do it. The
  `/cmc-accept` and `/cmc-scope-update` pages now show that in plain words instead
  of the raw API error, and hand `delegation-grant-requires-owner` back to the
  calling app as the failure reason.

## 0.2.0 — 2026-09-18

Granting an app access for a controlled account needs a core that advertises
`features.delegation` in its service info, and the credential hand-off on `/auth`
needs a core that supports `credentialHandoff` (open-pryv.io 2.0.0-rc.23 or later).
On an older core the first is not offered and the second falls back to the inline
delivery.

### Added

- **Credential hand-off: the `/auth` page can deliver an app's token through a
  one-time shared secret instead of the authorization poll.** When a request asks
  for it (`credentialHandoff`), and it is not a consent-form or delegated grant, the
  page creates the one-time secret itself with the personal token and posts only the
  key, so the app's token never reaches the core that answered the request. Any
  failure to create the secret falls back to the inline delivery, which the server
  converts or delivers as before.
- **Grant an app access for an account you control.** On a platform that runs
  account delegation, after signing in the `/auth` page asks who the access is for:
  the signed-in account or one of the accounts it controls (active delegations
  only). For a controlled account the page obtains a delegate token for that
  account, keeps it in memory only (never stored, never made the session), creates
  the app access there and tells the app it was granted through the delegation. An
  app can preselect an account or turn the question off with its auth request's
  `actAs` (`"deny"`). Requires a core whose service info advertises
  `features.delegation` and that stamps the accesses granted through a delegation;
  on an older core the question is simply not asked.
- **"Back to <your account>" after opening a controlled account.** Opening an
  account from Delegation keeps your own session; a banner shows who you are acting
  as and returns you to your account. Signing out ends both.
- **Granular consent on the app authorization page.** When an app annotates
  the permissions it asks for, `/auth` now behaves like the OAuth2 consent
  screen instead of presenting one all-or-nothing list. Entries the app marked
  as required stay locked with a "(required by this app)" hint; optional
  entries can be unticked; entries the app marked as opt-in open **unticked**,
  so the user has to choose them deliberately. Only the ticked subset is
  granted, and the annotations never travel on the created access.

  Requests without those annotations are unchanged: the whole list renders
  locked, exactly as before.

  If the server refuses the grant, the page says why in the user's terms
  (required permissions missing, all-or-nothing, nothing granted) and removes
  the access it had just created, rather than leaving one the app will never
  receive. A server that could not verify the grant at all is treated
  differently: the page retries once, and only then gives up with a "could not
  be verified, try again" message, because an unverifiable grant says nothing
  about whether the access was good.

- **Email verification.** The profile page lists every address on the account
  with its verification status (verified, not verified, unconfirmed) and can
  request a verification link or add an address. A new `/verify-email` page
  consumes the mailed link or a pasted code. When the platform requires a
  verified email at sign-up (`features.emailVerification.atRegistration` on the
  service-info), the registration form adds a send-code / verify-code step
  before the account is created; platforms without that flag are unchanged.
  The `/verify-email` page drops the verification token from the address bar as
  soon as it has read it, so the token does not linger in browser history or in
  the Referer of anything opened from that page.

- **Third-party sign-in (SSO) — beta.** When the core exposes providers
  (`GET /auth/sso/providers`), the sign-in page shows "Sign in with <provider>"
  buttons. A new `/sso-signin` landing route receives the core's callback on the
  URL fragment, clears it before any network call, and redeems the one-time
  shared-secret hand-off for the session (the session token never appears in a
  URL); an MFA-active account is routed through the existing `/mfa-challenge`
  continuation, and refusals show a coarse message. Requires `pryvServiceInfoUrl`
  on the landing URL; inert unless the core has SSO configured.

### Fixed

- **"Continue as" in the auth popup no longer signs you out on a network or server
  error.** Any failure while continuing with the stored session (a dropped
  connection, a 5xx) dropped the session, signing the account pages out too. The
  session is now dropped only when the platform rejects its token (HTTP 401/403,
  `invalid-access-token`, `forbidden`); otherwise the popup says "Could not reach
  the server, please try again." and "Continue as" stays usable.
- **A direct link to an access's details (`/account/audit-access/<id>`) loads the
  page** on the local static server (it answered "Not Found": a route with an id
  cannot be listed in the static fallback, which now also writes `404.html`, as the
  GitHub Pages build already did). The "Details" links on Connected apps, the "Back
  to connected apps" and delegation links on the details page, and the page shown
  after revoking keep the current query (`pryvServiceInfoUrl`), so the platform
  choice survives the navigation.
- **Connected apps no longer offers to revoke the accesses that run an account
  delegation.** On an account in a delegation, `/account/apps` listed the control
  access and the delegate's session (and any invitation or notification access)
  among the apps, and revoking them failed (the platform refuses it). They are now
  listed apart under "Managed by account delegation" with a link to
  `/account/delegation`, where the delegation is ended, and their details page shows
  no Revoke. Apps granted through a delegation stay listed as ordinary, revocable
  apps.
- **The auth popup no longer grants as a controlled account the account pages are
  acting for.** It used to offer "Continue as <that account>", granting with the
  delegate's session, ignoring an app's `actAs: 'deny'` or named account, and
  posting no `delegation` hint (the app showed the account as the user's own). It
  now continues as the account acting and offers the "who is this for?" choice with
  the controlled account preselected (an account the app names comes first). An
  access carrying the platform's lineage marker is always described to the app as
  delegated, including a reused one.
- **The confirmation dialog no longer closes on a text-selection drag** that starts
  inside it and ends outside; only a click that starts and ends outside closes it.
- **`/auth` says why the account an app asked for is not preselected** when the
  signed-in user cannot act for it ("… is not an account you can act for; choose
  below"), instead of silently falling back to the signed-in account.
- **Reloading the auth popup after it finished** says the request is complete
  instead of reporting an unknown request, once the server has forgotten it.
- **Confirmations use an in-app dialog instead of the browser's `confirm()`**
  (revoking an access, disabling multi-factor authentication): it follows the app's
  look, closes on Escape or a click outside, and no longer blocks the page.
- **A direct link to `/account/delegation` loads the page** on static hosts (it
  answered "Not Found": the route was missing from the static fallback list).
- **`/cmc-scope-update` reports success only once the change is applied.** The
  page said "The new permission set has been granted" as soon as the answer was
  written, even when the platform changed nothing. It now waits for the
  platform's outcome (requires `@pryv/cmc` 3.14 and a core that applies approved
  scope requests), notes when the collector could not be told yet, hands the
  platform's error id (not English text) back to the calling app, and explains a
  request id that is not on the signed-in account. A request that was already
  answered is shown as such with nothing left to click, and a slow platform
  answer is reported as "still processing" instead of a failure.
- **Signing in from `/cmc-accept` or `/cmc-scope-update` returns to that page.** It
  used to land on the account profile, so the user had to open the link again.
  The page to return to is matched exactly against those two routes (never a
  URL), and an auth-flow `returnURL` keeps precedence. Also after an MFA step,
  and after creating an account from the sign-in page's "Create account" link.
- **Accepting an invitation no longer fails when the scope stream does not exist
  yet.** Fixed on the platform side (a core carrying the fix provisions the
  scope when the user accepts); no change to `/cmc-accept`. Fixes #2.

## 0.1.0 — 2026-07-17

### Security

- Legacy auth-completion flow no longer navigates to an unvalidated
  query-supplied `returnURL` scheme. `buildCompletionUrl` (sign-in / register /
  MFA completion) and `closeOrRedirect` (access-request flow, incl. the
  `REDIRECTED` multi-core handoff `redirectUrl`) now reject any non-`http(s)`
  target, closing an open-redirect and a `javascript:`/`data:`-scheme XSS that
  would run in the auth origin. Extends the `safeRedirect` guard that already
  covered the consent / OAuth2 / CMC surfaces to these legacy paths.

### Added

- `/oauth2-authorize` — the OAuth2 (RFC 6749) consent page, replacing the
  placeholder route. Reached via 302 from the core's `GET /oauth2/authorize`
  (`oauth:consentUrl` must point at this route). Signs the user in (username
  or email, MFA-aware), renders the consent offer's granular permission set
  (per-stream levels and feature permissions such as `selfRevoke`, plus the
  offer's title/description/consent texts) as individually untick-to-downgrade
  entries, and completes with the core's `/oauth2/authorize/accept`
  (`grantedPermissions` = the kept subset) / `/oauth2/authorize/refuse`
  round-trip. Ported from the reference implementation on the deprecated
  `app-web-auth3`, with two additions: MFA-gated sign-ins and email→username
  resolution.
