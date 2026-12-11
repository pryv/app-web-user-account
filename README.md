# app-web-user-account

Web app for Pryv **authentication** and **self-service account management**.

It covers the user-facing flows around a Pryv account:

- **Authentication** — sign-in / authorize, registration, password reset & change.
- **MFA challenge** — a multi-factor challenge screen, usable both inside the app
  and launched standalone (e.g. from a CLI that needs the user to complete MFA).
- **Account management** (signed-in subject) — profile (username change, emails),
  security (MFA, active sessions), connected apps (review scopes, revoke access,
  see which apps know the account by an alias), and data rights (export, account
  deletion).
- **Cross-account approval** — a page to review and approve a request coming from
  an app that does not hold a personal token.

This is a **reference implementation**: it is themeable and intended to be
forked, re-branded, and self-hosted by operators.

> **Host it on its own origin.** A signed-in session is kept in the browser's
> `localStorage`, which every page of the same origin (scheme + host + port)
> can read, and it contains the user's personal token. Serve the app from a
> dedicated origin (for example `https://account.example.com/`), never from a
> path on a host that also serves other pages or apps. The reference copy is
> served on its own origin at `https://account.pryv.me/`; the copy at
> `https://pryv.github.io/app-web-user-account/` shares its origin with other
> project pages and is kept as a fallback demo only.

## Tech stack

- [React](https://react.dev) + [TypeScript](https://www.typescriptlang.org)
- [Vite](https://vite.dev) build/dev server
- [Tailwind CSS](https://tailwindcss.com) for styling
- [React Router](https://reactrouter.com)

## Theming

Brand tokens (palette, typography, radii) are defined as theme variables in
[`src/index.css`](src/index.css). Re-brand by overriding the `--color-*` and
`--font-*` values — no component changes required.

**Layout:** three width tokens sit next to the colours in
[`src/index.css`](src/index.css) (on `:root`, mirrored in `@theme`):
`--layout-narrow-max` (28rem, the sign-in, register and consent pages),
`--layout-account-max` (64rem, the account section, `/account/...`) and
`--layout-nav-width` (15rem, the account nav column). The account section has
one breakpoint, Tailwind's `lg` (1024 px): below it the tabs are one row that
scrolls sideways; from it the nav is a vertical list in a left column, the page
beside it, and the Profile and Security cards pair in two columns. Override the
tokens to re-size without editing components.

**Branding:** replace [`src/brand.tsx`](src/brand.tsx) and
[`src/brand.css`](src/brand.css). `brand.tsx` sets the product name, the account
noun used in copy ("Register a new … account") and the header `Logo`;
`brand.css` loads the fonts and is imported before the theme tokens, so the
`--font-*` overrides can refer to them. The page title stays in `index.html`.

**Light and dark:** the palette follows the `data-theme` attribute on `<html>`.
`light` and `dark` pin it; with no attribute it follows the OS
(`prefers-color-scheme`). The app sets the attribute at start from the
operator's default (`settings.json` `theme.default`: `system`, `light` or
`dark`; `system` when unset) and, unless the operator sets `theme.userChoice`
to `false`, from the user's pick in the header toggle (follow the system,
light, dark). The pick is kept in `localStorage` under `pryv.theme`; on a
shared origin such as `pryv.github.io` that storage is shared with the other
apps served there, hence the `pryv.` prefix. When storage is unavailable the
pick lasts for the page only. To change the dark palette, override the
`--color-*` surface tokens under both `:root[data-theme="dark"]` and the
`prefers-color-scheme: dark` block in [`src/index.css`](src/index.css). There is
no URL parameter for the theme.

**Fonts shipped:** Roboto 400 (body), 500 (labels, buttons) and 700 (`<strong>`),
and Roboto Condensed 500 (headings) and 700 (`<strong>` inside a heading), in the
latin and latin-ext subsets only (Western and Central European languages,
including French, Polish, Czech, Turkish and Romanian). `brand.css` imports the
per-subset fontsource files (`@fontsource/roboto/latin-400.css`, ...);
`src/brand.test.ts` fails if a full `<weight>.css` import, which ships every
script, comes back. If your rebrand uses another weight, import its latin and
latin-ext files the same way.

**Icons:** `lucide-react` icons, `aria-hidden` and always beside a text label,
mark secondary and destructive actions and alert tones, while the primary CTAs of
the auth and consent screens (the consent Accept/Refuse pair included) and tab
navigation stay text-only; the full rule is in
the header of [`src/components/ui.tsx`](src/components/ui.tsx).

## Localisation

The UI text lives in `src/locales/en.json` (i18next). The language is chosen,
in order: `?lang=` on the link, the account's language (after sign-in), the
browser's, then English. Brand words are interpolated (`{{product}}`,
`{{account}}`, from `src/brand.tsx`), so a catalog stays brand-neutral.

To add a language:

1. Copy `src/locales/en.json` to `src/locales/<code>.json` and translate the
   values (keep the keys and the `{{...}}` placeholders).
2. In `src/i18n.ts`, import it, add it to `resources`, and add `"<code>"` to
   `SUPPORTED_LOCALES`.
3. Run the tests: a parity test refuses a catalog with missing or extra keys.
   The profile's language selector appears once more than one language ships.
4. If the language uses a script outside latin and latin-ext (Cyrillic, Greek,
   Vietnamese, ...), add its font subset for every face in `src/brand.css`, for
   example `@import "@fontsource/roboto/cyrillic-400.css";` above the
   `latin-ext-400.css` line (the latin files stay last, so Latin text keeps
   using them), for each weight of both families, and allow that subset
   in the `SUBSET_ENTRY` pattern of `src/brand.test.ts`. Without it the text
   renders in the fallback system font.

## Extension points

A fork adapts the app by replacing a few files rather than editing many. Each
of them keeps a stable interface; everything else can be merged from upstream.

| File | What to replace it with | Keep stable |
|---|---|---|
| `src/lib/pryvClient.ts` | Your own wrapper of the Pryv client libraries. Every other module imports the client from here, and a test refuses a direct import elsewhere. | The exported names (`Pryv`, `attachSocketIO`, `cmc`, `Delegation`, ...). |
| `src/brand.tsx`, `src/brand.css` | Your product name, account noun, logo and fonts. | `brand`, `Logo`. |
| `src/accountTabs.tsx` + `src/routes.json` | Extra account tabs (`ACCOUNT_TABS`, path relative to `/account`) or top-level pages (`EXTRA_ROUTES`); add each path to `routes.json` (`account` / `static`) for static hosting. A test fails when the two disagree. To hide tabs at run time (by role, by feature flag), replace the body of the `useAccountTabs()` hook in the same file: the nav and the routes read the tabs through it. It must return a subset of `ACCOUNT_TABS` (in any order), so every tab stays declared in one place and the drift test keeps guarding it. | The `AccountTab` shape, `useAccountTabs()`. |
| `src/extensions/accessNaming.ts` | How the access cards (Security sessions, Connected apps) and the Audit trail's Access column name an access, for example from your own app catalogue: `useAccessNaming(connection, { access, sessions })` is a React hook called once per card and once per Audit trail row, unconditionally (cache an asynchronous result by `access.id`, or it fetches once per row); return `{ label, host?, icon? }`, or `null` for the default naming (the OAuth client stamp, the client id, else the access name). `sessions` holds the OAuth sessions folded under a grant (empty for a single access), so a grant can be named from a stamped session. It may resolve asynchronously (read a manifest pointer in `access.clientData`, read an event through `connection`, fetch a catalogue): return `null` while loading. `entry` is a new object on every render: depend on `entry.access.id` in your effects. Never throw (catch and return `null`). `icon` is a `CatalogIcon` (`src/lib/appCatalog.ts`: emoji, http(s) URL or raster data URL), shown in a 20 px slot. Names nothing by default. | The signature, `AccessNaming` (`src/lib/oauthClient.ts`). |
| `src/extensions/clientDataLabels.ts` | Labels for the client data rows of an access (shown as a list of dotted paths such as `oauth.client.host`, on the access cards and the access page): `clientDataLabel(path)` returns a catalog key (`src/locales/*.json`) or literal text, or `null` to fall back to the built-in labels (`src/lib/clientDataLabels.ts`), then to the path itself. Synchronous. Labels nothing by default. | The signature. |
| `src/extensions/ProfileExtensions.tsx` | Extra profile sections, rendered between the account and email cards; receives `{ connection, username }`. Renders nothing by default. | The props. |
| `src/extensions/AccessExtras.tsx` | Extra content on the access details page (`/account/audit-access/:accessId`), rendered between the access details card and the Activity card once the access is loaded; receives `{ connection, access, isSelf }` (`access` is the loaded `AccessDetails`, a removed access included, with `access.deleted` set to its deletion time; `isSelf` is true for the session's own access; it is resolved by a separate request, so it can turn from `false` to `true` after the first render). It only adds content: the details card, the revoke button and the Activity card stay as they are. Renders nothing by default. After the user opened the page as a managed account (`?as=`, or Open on the Delegation page), `connection` is that account's delegated session. `access` is raw: its `clientData` can carry token-bearing URLs (a consent grant's `cmc.counterparty.apiEndpoint` and `cmc.backChannelApiEndpoint`, a delegation invite's `delegation.capabilityUrl`); print any of it through `maskCredentials` (`src/lib/maskCredentials.ts`). | The props and the `AccessDetails` type (`src/lib/audit.ts`). |
| `src/extensions/AddressAliasHelp.tsx` | Extra content on the OAuth2 consent page, under the refusal shown when the address the app was given is one of the account's own address aliases, already used by another app (core `reason: "address-alias-held"`, from open-pryv.io 2.0.0-rc.79), for example a link to where your deployment lists the account's addresses. Takes no props. It only adds content: the refusal message and "Back to the app" stay as they are. Renders nothing by default. | Nothing (no props). |
| `src/extensions/registerActs.tsx` | Acts your users must give at account creation on top of the Terms (an explicit consent, a residence declaration, ...): `useRegisterActs({ hosting })` returns `{ element, ready, onRegistered? }`; `hosting` is the hosting the user chose (`FlatHosting` from `src/lib/service.ts`), or `null` while none is (with several hostings none is pre-selected), so you can describe where the data will be stored and record it with the acts. Your replacement must accept that argument (it may ignore it; a hook with no parameter fails the type check), and should depend on `input.hosting`, not on `input` (a new object every render). The register page renders `element` above Create and keeps Create disabled until `ready`; once the account is created and signed in, it awaits `onRegistered(connection)` (a personal-token connection to the new account) so you can write the acts into it, then moves on. A failure there is logged and does not fail the registration (the account exists; the sign-in gate below can ask again); when the automatic sign-in after registration fails, it is not called. Collects nothing by default. | `RegisterActs`, `RegisterActsInput`. |
| `src/extensions/registerEmail.ts` | The email a new account is created with, for deployments that invite people to register and already know their address: `registerEmailPolicy(search)` receives the register page's query string (for example to read an invitation parameter your links carry) and returns `{ prefill, required }`. `prefill` is the email field's initial value (the user can still edit it; it comes from a link anyone can build, so it is a suggestion, not a verified address); `required: true` marks the field required, so a blank email is refused and no random `@pryv.io` placeholder is generated. Called once, when the page opens; a throw is logged and read as the default, a `prefill` that is not a string as empty, and only `required: true` requires the email. The email is sent trimmed. With the platform's email verification on, the email is required whatever this returns. Default: `{ prefill: null, required: false }` (the email is optional and a blank one becomes a random placeholder). | `RegisterEmailPolicy`, the signature. |
| `src/extensions/signInGate.ts` | A page to show after every completed sign-in (password, second factor, third-party provider, fresh registration, and on `/auth` the inline sign-in and "Continue as" a stored session) before the user goes on, for example to ask again for an act after a legal text changed: `pendingAccountActs(connection)` returns that page's path on this app (a route you add with `EXTRA_ROUTES`), or `null`. Where the sign-in was going is kept in the tab's sessionStorage, never in the URL; your page finishes with `resumeAfterAccountActs(navigate)` (`src/lib/accountActsGate.ts`) to continue there (the profile when nothing was kept). A check that throws is logged and the user goes on: catch and return your path to block instead. A sign-in that continues to `/auth` is checked once, by `/auth`, which comes back to the request afterwards without asking "Continue as" again; the pending access request is not extended while the user is on your page, so keep it short. On `/auth` the inline sign-in is gated when it stores a session (a second-factor answer returning a bare token has none). Never gates by default. | The signature. |
| `src/extensions/streamLabels.ts` | `loadStreamLabels(serviceInfoUrl)` returning a `(streamId) => label \| null` resolver, to show your data model's names on consent rows. Default: no labels. | The resolver type. |
| `src/components/consent/ConsentPanel.tsx` | Your consent screen layout; the access-request and OAuth2 pages pass it the app, the rows, the choice state and the actions. | `ConsentPanelProps`. |

### How a requesting app is named on the access-request page (`/auth`)

An access request is not authenticated: nothing proves which app sent it, and
whoever creates a request reads its outcome by polling its key, whatever
`returnURL` it names. The page therefore names the app in this order of trust:

1. **The operator's catalog** (`settings.json` `appCatalogUrl`, see Deploy)
   knows the request's `requestingAppId`, its entry lists `origins`, and the
   user's browser arrived on `/auth` from one of them (the app's page opened
   the pop-up or navigated to `authUrl`): its curated name, icon and
   description. Nothing the request says about itself is used.

   The arrival origin is the origin of the page's referrer, recorded once per
   request key in the tab (a later load of the same request, back from a
   sign-in through another site, keeps the first). A request opened any other
   way (a link in a mail or a chat, a server redirect from another site, a
   page that sends no referrer, the account app itself) is shown as an
   uncatalogued one: the tiers below, and the declared name may then not be
   the app's own catalog name either. An entry without `origins` is never
   named on `/auth` (it still is on `/oauth2-authorize`). For a name on
   flows a server starts (links sent by mail), use OAuth2.
2. **The name the request declared** (`requesterDisplay`, sent by an
   open-pryv.io core that supports it and has not switched it off with
   `access:requesterDisplay: off`): shown in bold with, right under it, fixed
   small print: "Name and logo provided by the app, not verified. Identifier:
   `<requestingAppId>`" (`consent.declaredNote`). It is never shown alone, never
   while the catalog lookup is still running (at most its 4 s timeout), and
   never when it reads as the catalog name of another app: the raw id is shown
   instead. A name holding invisible or format characters (variation selectors
   included; zero-width joiner and non-joiner too, at the cost of some Persian
   and Indic spellings and of emoji ZWJ sequences), or no letter or digit, is
   not shown either. Names are capped at 64 UTF-16 code units of their NFC,
   trimmed form (most characters count for one, emoji for two), as the core
   counts them.
3. **The raw `requestingAppId`**, as on an older core.

The comparison with catalog names ignores case, width, accents, spacing,
punctuation and symbols ("Diary-Pro", "DIARY PRO." and "Diary Pro" are the
same name). It does not catch look-alike letters of another script (a Cyrillic
"a" in a Latin name): there, the "not verified" note and the raw id are the
control. When the catalog cannot be read (unreachable, timed out), the
comparison cannot run and every declared name is shown, always as not
verified.

A declared **purpose** (one line, at most 140 UTF-16 code units) is shown as plain
text, never as a link, in a fixed frame naming who says it: "{{app}} says:
“...”" (`consent.declaredPurpose`), under the sign-in prompt and on the
consent panel. It is never shown under a catalog name: the sender's words
must not read as the curated app's (the catalog's description is shown
instead). A catalogued id the page does not name (see above) shows its purpose
attributed to the raw id, as any other request. Headings, buttons, the permission
list and every other sentence stay the platform's.

A declared **logo** is shown only when the core serves it: the core keeps a
logo only on a host listed in its `access:logoHosts` (empty by default, so no
declared logo is shown), and this page shows it only over https, fetched by
the user's browser without a referrer and hidden if it fails to load. The
user's browser contacts that host, so list only hosts you trust with that. If
you send a `Content-Security-Policy` with `img-src`, list the same hosts there,
or the logos stay blank.

The OAuth2 page (`/oauth2-authorize`) names a client from the catalog first,
then from the core's client registry (see the core's `oauth:logoHosts`).

## Develop

```bash
npm install
npm run dev      # start the dev server
npm run build    # type-check + production build
npm run preview  # preview the production build
```

## Integrating from your app (third-party hooks)

Any app can hand its users over to this account app and get them back. A
runnable sample lives in [`examples/third-party-app/`](examples/third-party-app/)
— a single static HTML page you can copy from.

Every route accepts these query parameters:

| Param | Meaning |
|---|---|
| `pryvServiceInfoUrl` | Which Pryv platform to talk to. Optional when the deployment's `settings.json` names the platform (see [Deploy](#deploy-settingsjson)); when present it wins. |
| `backLabel` | Your app's display name — renders a "← Back to {name}" link in the header. |
| `backUrl` | Where that back link navigates (http/https only; the link always displays the target host). The link is not shown in a window your app opened by script (`window.opener` set) nor in a frame, where following it would load your app inside that window: open the account pages with a plain link, or `window.open(url, "_blank", "noopener")`, to keep it. On `/auth` in a tab (not a pop-up, not a frame), the page also goes there by itself after the user accepts or cancels, since it cannot close the tab, unless the operator's `returnPolicy` (see [Deploy](#deploy-settingsjson)) does not follow its origin: the page then shows "This request is complete" and the header link stays. |
| `lang` | UI language for this visit (e.g. `fr`, `fr-CH`), when the build ships it. It wins over the account's language and the browser's, and is not remembered after the visit. |
| `username` (on `/cmc-accept` and `/cmc-scope-update`) | The account you expect to answer the offer or the scope update. The page always names the signed-in account above Approve / Decline ("You are approving as {username}", with "Not you? Switch account"); when that account is not the one you named (compared without case), it offers neither and asks to switch account instead: the user is signed out, signs in (the form pre-filled with your `username`) and comes back to the same request. Pass it whenever you know who should answer, above all for an open-link invite, which anyone holding the link can accept. Only a value that can be a username is compared; anything else (an email, say) only pre-fills the sign-in form. Without it, any signed-in account may answer, named on the page. |
| `mode`, `returnUrl` (on `/cmc-accept` and `/cmc-scope-update`) | How the page hands the outcome back (no credential in it). `mode=popup` (the default without `returnUrl`): posted to the window that opened the page, then the pop-up closes. `mode=redirect` (the default with `returnUrl`): the browser goes to `returnUrl` with `cmcAcceptResult` / `cmcScopeUpdateResult` (JSON) added to its query. The operator may restrict this with `returnPolicy` (see [Deploy](#deploy-settingsjson)): for an origin it does not follow, the page shows a "Return to {host}" link carrying the same result (`confirm`), or only the outcome (`stay`). Without a policy, every http(s) `returnUrl` is followed; one that is not an absolute http(s) URL never is, and the page says so. |
| `username` (on `/signin` and `/auth`) | A sign-in hint (like OIDC `login_hint`) that pre-fills the username field when you already know who the user is. The user can edit it and still enters the password; it grants nothing. On `/auth` (carried on your `authUrl`), when the browser holds a session for another account, the pre-filled form comes first and that session is offered as "Continue as {username} instead"; the hint never signs that session out (when that session's name cannot be looked up, only the form is shown). An email hint is accepted and resolved when the user submits. The hint names the account that signs in: an app that hints a managed account gets its user asked for that account's password, so hint the person who is signing in. |

**Hand-off targets:**

- `/signin?pryvServiceInfoUrl=…&returnURL=<your-url>&state=<csrf>` — sign the
  user in, then redirect to `returnURL` with `state` (reflected unchanged) and
  `pryvApiEndpoint` (the user's API base **without** any token) appended. Use
  this to learn who/where the user is; to obtain a token, run an
  access request (below). The redirect follows the operator's `returnPolicy`
  (see [Deploy](#deploy-settingsjson)), whatever the way of signing in
  (password, second factor, third-party provider, fresh registration, and after
  the sign-in gate's page): for an origin it does not follow, the user lands on
  the account profile with a "Return to {host}" link (`confirm`) or a notice
  (`stay`).
- `/account/profile`, `/account/security` (second factor, change password,
  active sessions), `/account/apps`, `/account/data`,
  `/change-password`, `/reset-password` — self-service pages; combine with
  `backUrl`/`backLabel` so users find their way back to you. You can link any
  of them directly: a signed-out user is sent to sign in and then back to the
  page you linked, with `backUrl`, `backLabel` and `username` kept (after a
  third-party sign-in, the back link is kept when it returns to the same
  browser tab). (The page
  rides along as `returnTo`, a same-origin account path the app validates; you
  do not need to set it yourself.)
- `/account/delegation?create=1`: account delegation, opened on the
  create-a-managed-account form (scrolled into view, cursor in the username
  field). Link it from an app that sends a carer to create an account for
  someone they look after. It is a self-service page like the ones above:
  a signed-out user signs in first and comes back with `create=1` kept (a
  `#create` fragment also works for a signed-in user, but does not survive
  the sign-in). With `backUrl`/`backLabel`, a successful creation adds
  "Continue to {backLabel}" (with the host shown) under the success notice,
  a link to `backUrl` as given. Removing a delegate who accepted
  cross-account consents for this account first lists those consents (who
  asked, what is shared, when, which delegate approved) with a Keep /
  Withdraw choice for each, nothing chosen in advance: a kept consent becomes
  the owner's own, a withdrawn one ends and its requester is told. A consent
  whose requester never received it (a delivery that failed and awaits its
  retry) is listed as not delivered and is withdrawn; it cannot be kept. Needs a
  core that supports the review (open-pryv.io 2.0.0-rc.31 or later): an older
  core withdraws every consent whatever the choice, and the page says so
  after the removal.
- `/account/memberships?capabilityUrl=<membership request link>`: group
  memberships (the "Group members" tab), opened on a member's request. An app
  that lets a person ask to join a group (`@pryv/cmc` `requestMembership`) can
  show this link as the QR code or link to hand to an administrator, rather
  than the bare capability URL: the administrator opens it, signs in to the
  group account if needed, sees who asks and for which teams, and approves or
  declines. A pasted bare capability URL works too. The request is read once
  and `capabilityUrl` leaves the address at once, so it does not ride on the
  other tabs' links. The membership is created on the signed-in account, which
  the page names: a delegate who administers the group opens the group's
  account first (Delegation, Open) and then the link, or pastes the link
  there. Where the membership is recorded on the group account is derived
  from the request (the app its teams belong to); the link cannot choose it.
  The page also lists the group's members (with Revoke) and the offboarding
  sweeps run when a membership ends. Needs a core that supports group
  memberships.
- `/account/audit-access/<accessId>`: one access of the signed-in account (its
  details, Revoke, and an Activity summary: lifetime call counts when the core
  returns them, the last error, a 7-day read/write chart counted by the core's
  `audit.getSummary` in the browser's time zone (open-pryv.io with that method;
  older cores fall back to counting the last 1000 entries in the browser, and
  the chart is left out when the platform's audit trail is off), and a "Raw
  data" link to its entries in the Audit trail), the page the cards of `/account/apps` and
  `/account/security` open. Link
  it when your app shows the user a consent or an app access and wants to send
  them to its page. For an access of an account the user MANAGES (account
  delegation), add `as=<username>`: when the user actively manages that
  account, the page first asks "Open as {username}?" and, on Open, acts for that
  account exactly as Open on the Delegation page does (banner on every page,
  "Back to {user}" to return), then shows the access. The user must click:
  a link never changes which account the pages act for on its own. When the user
  does not actively manage the account named (or it does not exist: the page
  does not tell the two apart), or the managed accounts cannot be listed, the
  page says so and shows the user's own account; naming the account the session
  already is does nothing. `as` is read once and dropped from the address. A
  signed-out user signs in first and comes back with `as` kept, like `create=1`.
- `/account/audit`: the Audit trail tab, every audited call on the account,
  newest first, with the access that made it, under an Activity chart (reads
  and writes over the last 24 hours, 7 or 30 days, or 52 weeks, picked on the
  page; counted by `audit.getSummary` for the accesses the view is filtered to,
  shown only on a core with that method). Link it when your app wants to
  show its user what was done with their data. The URL is the single source of
  truth for its filters, all optional, on top of the parameters every route
  takes (`pryvServiceInfoUrl`, `backUrl`, `backLabel`, `username`, `lang`):

  | Param | Meaning |
  |---|---|
  | `app=<clientId \| access name>` | The accesses of one app, resolved by the page from the account's accesses: for an OAuth client, its consent grant (`oauth-grant:<clientId>`) and its sessions (`oauth:<clientId>`, those a resource server derived included); plus every access named `<app>` (a personal session is named after the `appId` it signed in with). An app knows its client id or app id, not its access ids, which is what this is for. Wins over `access`. When no access matches, the page says so and lists nothing (never the whole log). |
  | `access=<accessId>` | One access (`:<serial>` tolerated). A revoked access still lists its rows, named from its deletion record. Ignored when it is not an id (letters, digits, `_`, `-`); an id no access of the account has is listed as "the requested access", never echoed. |
  | `from=`, `to=` | The period: Unix seconds, or an ISO 8601 date or date-time. A date alone is local time; a date-only `to` covers that whole day. An unreadable value is ignored. |
  | `kind=read \| write \| session \| error` | `error`: failed calls only. `read`, `write`, `session`: calls of that class (read: `*.get*`, `*.list*`, `*.check*`, ...; write: `*.create*`, `*.update*`, `*.delete*`, ...; session: `auth.*`, `mfa.*`, `oauth.*`, `sso.*`; the rules are in `src/lib/methodClasses.ts`, shared with the core). Batch envelopes (`callBatch`) are in no class: their inner calls are listed one by one. Other values are ignored. |
  | `action=<methodId>` | One API method (`events.get`). With a class `kind`, `action` wins (it is the narrower filter); with `kind=error`, both apply. |

  Example: `/account/audit?app=<clientId>&from=2026-10-01&kind=write&backUrl=…&backLabel=…`.
  The user can change the filters on the page: Apply writes them back into the
  address (replacing the history entry, every other parameter kept), so a view
  can be bookmarked or shared. `as=<username>` works as on the access page:
  read once, then dropped.
- `/verify-email` — the landing page for a verification email. Don't link it
  directly: point the core's `auth:emailVerificationPageURL` at it and the
  mailed link arrives with `verifyToken` and `username` already set. Its one
  field also takes the short code the mail prints next to the link
  (`XXXX-XXXX`, open-pryv.io 2.0.0-rc.99 and later; any case, with or without
  the dash): a value of 16 characters or less is sent as `code`, a longer one
  as the link's `token`. The consent screens (`/auth`, `/cmc-accept`) that wait
  for a verified address take the same code in place.
- `/transfer-claim`, `/transfer-decline`: the landing pages of an account
  transfer's mailed links (`?username=<owner>&token=<token>`), built by the
  core from the platform's `service.account` URL. Don't link them directly.
  The claim needs the beneficiary's own account on the platform: the page
  keeps the link in the tab's sessionStorage while they sign in or register,
  and comes back. The decline needs no sign-in. Both pages drop the token
  from the address bar as soon as they load, and `index.html` sets
  `<meta name="referrer" content="same-origin">`, so the full address never
  reaches another origin. The first request still reaches the server that
  hosts this app with the token in its query, as `/verify-email` does: keep
  query strings out of that server's access log, or keep the log private
  and short-lived.
- `/auth` — the access-request consent flow. Don't link it directly: create an
  access request (lib-js `Pryv.Browser.setupAuth(...)` or
  `POST {register}/access`, optionally passing `authUrl` pointing at this
  app's `/auth` if the platform's `access:trustedAuthUrls` allows it) and open
  the `authUrl` the server returns. Your `authUrl` may carry `backUrl`,
  `backLabel` and `username` in its query (the trusted-URL match ignores the
  query). After the
  user accepts or cancels, a pop-up your app opened closes. A tab it did not
  open (typically a phone, where the sign-in redirects) cannot be closed by the
  page: it goes back to `backUrl` when you gave one (and the operator's
  `returnPolicy` follows its origin), otherwise it shows "This request is
  complete". A pop-up is never sent to `backUrl`. "Create account"
  and "Forgot password?" on `/auth` open in the same window and keep the
  request and the way back, so the user returns to the consent screen after
  creating an account, signed in as that account and without the "Welcome
  back" card (which stays for a session stored before the request).

  **Continue to a consent offer in the same window (`next`).** When your app
  also needs the user's decision on a consent offer (a `@pryv/cmc` invite), put
  the `/cmc-accept` link in `next` on your `authUrl`, URL-encoded as one
  parameter, with the offer page's own query inside it:

  ```
  https://<this-app>/auth?next=%2Fcmc-accept%3FcapabilityUrl%3D…%26scopeStreamId%3D…%26mode%3Dpopup%26returnUrl%3Dhttps%253A%252F%252Fyour-app.example
  ```

  After the user accepts the access request and the outcome is posted, the
  window continues to that page (`/cmc-accept?capabilityUrl=…&scopeStreamId=…&mode=popup&returnUrl=…`,
  without `next`) instead of closing; it reuses the session the user just
  signed in with, shows the offer with its own Approve and Decline, and reports
  its outcome as `/cmc-accept` always does. Two decisions: declining the offer
  leaves the app access in place. The rules:
  - `next` must be exactly `/cmc-accept` or `/cmc-scope-update` (or
    `/transfer-claim`, the other hand-off route), followed only
    by its query; any other path, a URL or `//host` is ignored and the window
    closes as usual. It is page-only: the access request knows nothing of it.
  - Accept only: Cancel and Reject end the flow and never follow `next`; a
    `returnURL` on the request (or a multi-core redirection) keeps precedence;
    in CLI mode `next` is ignored.
  - It survives "Create account", "Forgot password?" and the sign-in, like
    `backUrl`.
  - In a pop-up, pass `mode=popup&returnUrl=<your origin>` inside `next`: after
    the in-window hop the referrer is this app, not yours, so `/cmc-accept`
    pins the result it posts to your opener page to `returnUrl`'s origin (a
    referrer from another origin still comes first). The pop-up keeps its
    `window.opener` across the hop.
  - The offer is decided by the session this app holds: the account that
    signed in, even when the access was granted on an account the user manages
    (`actAs` below), or, when the account pages were acting for a managed
    account, that account's delegated session (which the core refuses until a
    delegate may accept a consent for the account it manages).
  - The core keeps the `/auth` query of your `authUrl` with the pending access
    request and returns it on every poll while the request waits for the
    user, so the capability URL
    in `next` is readable by whoever holds the poll URL for as long as the
    request lives (up to an hour). Harmless for an invite published as an open
    link; for a single-use invite it is a bearer link until the request
    expires.

  **Consent invites inside the access request (`cmcInvites`).** Instead of a
  second page, your app can put the consent invites it needs answered in the
  access request body itself (`POST {register}/access`, needs a core that
  echoes `cmcInvites` on its `201` answer):
  `cmcInvites: [{ capabilityUrl, mandatory?, for?, accessName? }]`, 1 to 8
  entries, `mandatory` `false` by default, `for` `"self"` (default) or
  `"target"` (the account the access is granted for, see `actAs` below),
  `accessName` the name of the grant the accept creates on the accepting
  account (1 to 256 characters; without it, the default name; needs an
  open-pryv.io release newer than 2.0.0-rc.35, an older core refuses an entry
  carrying it). After the user signs
  in, the consent screen shows the app access first, then one block per invite
  (their consent text, in the interface language when the requester provides
  it, then who asks and what they ask for, marked Required or Optional) with
  its own Approve and Decline; the app access's Accept becomes "Continue", enabled once every
  invite has a decision (Reject still refuses the whole request). Approving or
  declining an invite only records the choice; on Continue the page, in this
  order:
  - answers every declined invite with a refusal (`@pryv/cmc` `refuseInvite`,
    with the same session its accept would use), as `/cmc-accept`'s Decline
    does, so the requester is told; best-effort: a refusal that cannot be sent
    does not block, and an invite that could not be read or names no scope has
    nothing to answer with;
  - refuses the request when a **mandatory** invite was declined: `REFUSED`
    with `reasonId: "REFUSED_MANDATORY_CONSENT"`, before anything else is
    written (no invite accepted, no access created);
  - accepts every approved invite (mandatory ones first, and in each group
    those whose offer requires a verified email first) with `@pryv/cmc`
    `acceptInvite`, on the scope the requester stamped on its offer
    (`originStreamId`, else `:_cmc:apps:<its app id>`), with the entry's
    `accessName` when it has one: `for: "self"` with
    the signed-in person's own session, `for: "target"` with the delegate token
    on the managed account the access is granted for (with no such account,
    with the person's own session, and the outcome says `acceptedFor: "self"`);
  - refuses the request when a mandatory invite cannot be accepted: `REFUSED`
    with `reasonId: "MANDATORY_CONSENT_FAILED"` and the platform's error id in
    `message`, no access created (mandatory invites accepted before it stay
    accepted); a wait that ends before the platform records the outcome
    (`cmc-capability-timeout`) is reported, not refused, since the accept
    usually completes moments later; an optional invite that fails is reported
    and the grant goes on;
  - creates (or keeps) the app access, then posts `ACCEPTED` with `cmcInvites`:
    one outcome per invite, in the request's order,
    `{ acceptEventId, dataGrantAccessId?, acceptedFor? }`, `{ declined: true }`
    or `{ reason }`.

  A declined invite's outcome is `{ declined: true }` whether or not its
  refusal could be sent. The outcomes are a hint, like
  `delegation`: your app (or the requester) learns the truth from the
  requester's inbox (`@pryv/cmc` `waitForAccept`); `mandatory` is enforced by
  this page, not re-checked by the core. An invite whose offer cannot be read,
  or that names no scope, can only be declined. An access the app already holds
  is not handed over before the invites are answered: it is shown, kept as it
  is (its streams named as the request names them), and handed over with the
  outcomes.

  When the request went through "who is this for?", the blocks are grouped by
  whose consent they are, by the same rule their accept follows: "Consents for
  you (username)" for the signed-in account first, then "Consents for username,
  the account you look after" for the managed account chosen there. The
  grouping is display only: the outcomes keep the request's order. An invite whose offer the account it applies to
  already accepted (a live grant on that account carrying the offer's event id
  in `clientData.cmc.offerEventId`) shows as "Already given on {date}", with no
  Approve or Decline: it counts as accepted (it satisfies `mandatory`), nothing
  is written, and its outcome is `{ acceptEventId, dataGrantAccessId }` from
  that grant. A withdrawn grant does not count; if the account's accesses
  cannot be listed, the invite is shown as usual. The capability URLs stay in the
  request, readable by whoever holds the poll URL while it lives, as for
  `next` above.

  **A record to link to the account (`externalId`).** The access request may
  carry `externalId: { namespace, blindedValue, mode? }` (needs a core that
  supports external ids; `mode` is `"hint"` or, on a core that accepts it,
  `"forced"`, see below). The waiting poll gives it back with the namespace's
  display name, `externalId: { namespace, label, blindedValue, mode }`, and in
  hint mode this page:
  - looks it up once the request is loaded (`POST {register}ext-id/cores`,
    no auth): held by an account, held by none, or unknown (the lookup failed);
  - when an account holds it, says so on the sign-in step ("{label}: a Pryv
    account is already linked to this record. Sign in with that account."),
    never which account;
  - when none does, asks after sign-in, before posting `ACCEPTED`, in its own
    dialog: "Link this record to your account?", naming the label and the
    account about to be linked, and what linking means (the service that
    invited the user will be able to find this account for that record).
    "Link" claims it for that account (`POST {apiEndpoint}account/external-ids`
    with the personal token), then accepts. A claim refused because the record
    is linked to another account, or because this account already holds
    another record of that namespace, is said, and the accept goes on without
    linking; a claim refused for too many attempts, or not answered, can be
    retried or skipped. "Not now" (or Escape) accepts with
    `externalIdDeclined: true`, so your app learns the user chose not to link;
  - asks nothing when an account holds it, or when the access is granted on
    an account the user manages (the claim needs that account's own personal
    token); a lookup that could not tell (no answer, rate-limited) still asks,
    and the claim decides. The answer is kept for the request: a
    retried accept does not ask again;
  - when an account holds it and a session is stored, reads that account's
    own list of ids (`GET {apiEndpoint}account/external-ids`, personal token,
    namespaces and dates only, no value sent): an account holding none in the
    namespace gets the sign-in form first, with "Continue as X instead" kept
    below it; one holding an id there gets the "Welcome back" card with "If X
    is not the account linked to {label}, sign in with the other account."
    (the list cannot say which id it holds).

  **Forced mode (`mode: "forced"`): only the account linked to the id may
  accept.** The core checks it when the page posts `ACCEPTED`, whatever the
  way the credential is delivered; the page makes that check cheap and says
  what is happening:
  - nothing is looked up on the register and nothing is ever claimed: no
    link dialog, no `externalIdDeclined`;
  - the account's own list of ids is read first (as above, no value sent),
    for the stored session and again after a fresh sign-in. An account
    holding no id in the namespace is a known non-holder: the sign-in form
    comes first with "This invitation is for the account linked to {label}.
    Sign in with that account.", no "Continue as X instead" for this request,
    and nothing is checked, accepted or minted (no consent invite either). The
    stored session is left as it is, for other requests. An account holding
    an id in the namespace (or one whose list cannot be read) gets the
    "Welcome back" card with the switch hint above, and goes on: the core
    decides;
  - the core answers `400 external-id-mismatch` for an account that is not
    the holder (`data.reason` `not-holder`, or `token-invalid` when the
    credential does not belong to the account named): the access the page has
    just created is deleted (an access the app already held, or one updated in
    place, is left as it is), the in-page sign-in is dropped (never the stored
    session) and the sign-in form comes back saying the account is not the one
    linked (`token-invalid`: the generic refusal);
  - the core answers `503 external-id-check-unavailable` when it cannot run
    the check: the page retries once after 1.2 s, then says the access could
    not be verified (the access just created is deleted), and the user may
    accept again; `429 too-many-attempts` is said as such;
  - the credential is always delivered inline (never the page-made `handoff`
    shape): the core needs the token for its check and converts it to the
    shared-secret hand-off afterwards when the app asked for one;
  - on an account the user manages (`actAs`), the list is not read (the page
    holds no personal token for it): the core decides.
  A registration from `/auth` sends the id as in hint mode; the core refuses
  it (`409 external-id-already-claimed`) when another account already holds it.

  "Create account" from this page carries the same id into the new account:
  the register page reads it again from the poll (its query carries only the
  poll URL) and sends it in the create-account body (`POST {register}users`),
  so the account is linked at creation without a question.

  The blinded value is never rendered, never put in a URL, and never written
  to `localStorage` or `sessionStorage`: it lives only in the page's memory,
  read from the poll, and travels only in POST bodies. The texts are under
  `externalId.*` in the catalog (`claimedNotice`, `linkTitle`, `linkBody`,
  `linkConsequence`, `link`, `linking`, `notNow`, `retry`, `continue`,
  `continueWithoutLinking`, `errorValueTaken`, `errorNamespaceTaken`,
  `errorRateLimited`, `errorFailed`, and for the account switch and forced
  mode `switchNotice`, `otherAccountNotice`, `otherAccountNoticeUnnamed`,
  `notHolder`, `refusalTooManyAttempts`). The dialog uses the same theme tokens as
  the other built-in dialogs (`bg-card`, `border-divider`, `text-muted`, the
  `primary` button, the `danger` alert for a refused claim); the sign-in
  notice and the switch notices are `info` alerts, the "not the one linked"
  message is the form's error alert.

  **Accounts the user manages (`actAs`).** On a platform running account
  delegation (`features.delegation` in its service info), a signed-in user who
  actively manages other accounts is asked which account the access is for:
  their own, or one they manage. The app steers that choice with `actAs` in
  the access request body (`POST {register}/access`): `"allow"` (the default:
  the user may pick), `"deny"` (the signed-in account only, no choice offered),
  or a username to preselect. When the user does not actively manage the
  account named, the choice (when one is offered) says so and preselects as if
  no account had been named (the account the account pages were acting for,
  else the user's own). A user who manages no other account is offered no
  choice and grants on their own account, unless your request sends `actAs`
  (`"allow"` or a username): the step is then shown even with the user's own
  account as the only choice, with "Create an account for someone you look
  after" below it (the creation form and full-control warning of
  `/account/delegation`, submitted with the user's own session; not offered to
  a session acting for another account). The account created joins the
  choices, selected, and the user presses "Continue for {account}" (nothing
  continues on its own). When `actAs` names an account the user does not
  manage yet, the form opens pre-filled with that username. A request that
  does not send `actAs` keeps the step only for users who manage accounts, so
  apps that never serve managed accounts gain no step. Your app receives an
  ordinary app access on the chosen account; when that is a managed account, the
  `ACCEPTED` answer also carries `delegation` (`isDelegatedAccess`,
  `controlledUsername`, `delegate.username`) for display (the authoritative
  answer is `delegation` in the token's `access-info`). A `username` hint
  names who signs in, not the account the access is for: use `actAs` for that.

  **Only an account the user manages (`actAsManagedOnly`).** For a request
  that only makes sense for someone the user looks after (registering a child,
  say), send `actAsManagedOnly: true` next to `actAs` (`"allow"` or a
  username; the core refuses it without `actAs` or with `"deny"`). The step
  then never offers the signed-in account: it lists the active managed
  accounts only, preselects the account `actAs` names (else the one the
  account pages were acting for), otherwise none, and Continue waits until
  one is chosen. With no managed account yet, "Create an account for someone
  you look after" opens directly (pre-filled with the `actAs` username when
  it names one); the account created is selected. A session acting for a
  managed account keeps it preselected, with no creation offer. When no
  managed account can be used (the platform does not run delegation, its
  info could not be read, the managed accounts could not be listed and none
  can be created, or a session
  acting for another account manages none), the page says why and offers
  Cancel only, which answers `REFUSED` with
  `reasonId: "MANAGED_ACCOUNT_UNAVAILABLE"` and a `message` naming the cause.
  `for: "target"` invites are then always answered on the managed account
  chosen, never with `acceptedFor: "self"`. The page reads the field from the
  core's echo on the poll state: it needs an open-pryv.io release newer than
  2.0.0-rc.35. An older core drops the field and does not echo it, so the
  page behaves per `actAs` (the user's own account included with `"allow"`);
  so does an older version of this page on a newer core. Check the field on
  the core's `201` answer to know whether it was understood.

  **Permissions on the account's email.** When your request or consent offer
  reads the account's email (`:system:email`, or `:_system:account`), the
  consent screen tells the user when their account has no address (accounts
  created without one hold a placeholder) and lets them add one before
  approving. Approving without one is still possible; read the address you
  get as "none" when it is not one you can reach. `/cmc-accept` does the same
  for the offer it shows. Where the platform asks for a verified address at
  registration, the address is added and mailed a verification link, and
  becomes the account's once verified.

  **Consent offers requiring a verified email.** When an offer carries
  `requireVerifiedEmail: true` (a `consent/request-cmc` request, needs
  open-pryv.io 2.0.0-rc.88 or later to be enforced by the platform),
  `/auth` (for each invite of `cmcInvites`) and `/cmc-accept` offer Approve only
  once the primary address of the account that answers is proved: the
  signed-in person's own for `for: "self"`, the managed account's own for
  `for: "target"` on a managed account. Decline stays available, and declining
  a mandatory invite refuses the request as always. The page helps on the spot:
  it mails the verification link of the account's address, or takes a new
  address, mails it, makes it the primary one once verified and removes the
  placeholder it replaces; it updates by itself when the link is opened on
  another device. The proof is the account's: a person who comes back to a new
  request later finds it. On a platform that does not mail verification links
  (`features.emailVerification.onAccount`), an address that is not proved yet
  cannot be, and the page says so. `/auth` reads the account again right before
  it writes anything. If the platform still refuses an accept
  (`cmc-verified-email-required`), `/cmc-accept` sends the app no outcome and
  stays open, the link being still usable; `/auth` does so for a mandatory
  invite while nothing was accepted yet (declined invites were answered
  already, and stay declined), and otherwise reports or refuses as above. The
  page reads the field with a `@pryv/cmc` newer than 3.23.0.
- `/oauth2-authorize` — the OAuth2 (RFC 6749) consent page. Don't link it
  directly either: your app starts at the core's `GET /oauth2/authorize`
  (with `client_id`, `redirect_uri`, PKCE challenge, `scope`, `state`), and
  the core 302-redirects the browser here with `state` (an HMAC-signed
  payload the page decodes for display only — the server re-verifies it on
  accept/refuse) and `pryvApi` (the API endpoint the page calls back). The
  user signs in (username or email, MFA-aware), reviews the requested scopes
  (unticking a scope grants only the remaining subset), and Accept/Reject
  sends the browser to your `redirect_uri` with the authorization code or
  `error=access_denied`. The core must be configured with `oauth:consentUrl`
  pointing at this route (e.g. `https://<your-deploy>/oauth2-authorize`).
  On a multi-core platform, an account served by another core than the one
  that issued the authorization (your app used another region's address) is
  told so; its only way on is "Back to the app", which returns
  `error=access_denied`. Start the authorization again on the account's own
  core.

  **Security — trusted `pryvApi`:** the page sends the user's password (sign-in)
  and personal token (Accept) to the `pryvApi` origin, so it must be a core you
  trust, not an attacker-supplied one. Set the allowlist of your core origin(s)
  at build time with `VITE_OAUTH_TRUSTED_API_ORIGINS` (comma-separated, e.g.
  `https://core.example.com`), at deploy time in `settings.json` as
  `"trustedApiOrigins": ["https://core.example.com"]`, or both: the page trusts
  the union of the two lists and rejects any other `pryvApi`. Entries are exact
  origins, or a one-label wildcard `https://*.example.com[:port]` for a platform
  whose accounts have their own host (`https://{username}.example.com/`, e.g. a
  core with `oauth.perUserIssuer` on): it matches every host exactly one label
  under `example.com` on that scheme and port, never `example.com` itself nor
  two labels down; https only, at least two labels after `*.`. List only a
  domain you control: there is no public-suffix list, so `*.co.uk`,
  `*.github.io` or any other public suffix passes and would trust every site
  under it with the user's password. Invalid entries
  are ignored (in `settings.json`, plain `http` is accepted for loopback only),
  and the list is never read from the URL. A production build with both lists empty refuses every
  `pryvApi`. In development, with no list, the page falls back to accepting only a `pryvApi` on the same
  registrable domain as this deploy (so `https://attacker.com` is refused, but a
  multi-label public suffix such as `*.co.uk` or a cross-domain core needs the
  explicit allowlist). Non-https `pryvApi` is always refused (loopback aside).

**Data export (Art. 15/20):** the Data-rights tab's **Start export** hands off
to [`pryv-account-backup-webapp`](https://github.com/pryv/pryv-account-backup-webapp)
— the subject signs in there and downloads a portable ZIP series. No token is
passed in the URL (the backup app authenticates the subject itself). The
hand-off target defaults to
`https://pryv.github.io/pryv-account-backup-webapp/`; operators hosting their
own rebranded backup app point at it with the `VITE_BACKUP_WEBAPP_URL`
build-time env var.

**Suspended account (before an automatic deletion):** on a platform that
suspends an account at the deadline of its automatic deletion instead of
erasing it at once (open-pryv.io `account.autoDeletion.suspension.graceDays`,
advertised as `features.autoDeletion.suspensionGraceDays`), the core refuses
every call of the account with `403 account-suspended`. Whichever call meets
it, and right after a sign-in (before any `returnURL` is followed), the app
shows a suspended screen in place of its pages: the account's name (when
the schedule carries `username`), the erasure date, a
**Reactivate my account** button (`POST account/auto-deletion/reactivate`, no
password; afterwards everything works again, and a deletion date the holder
chose, which has passed, is removed), the line that the data can be
downloaded only once the account is reactivated, and Sign out (Back to the
delegate's own account for a session acting for it). A delegate may
reactivate a schedule by inactivity, not a date the holder chose: the screen
says only the holder can. The schedule is read on its own route
(`GET account/auto-deletion`), the only reads a suspended account answers.
The Automatic deletion card says, when the platform has a grace period, that
the account is suspended at the date and erased that many days later. The
texts are under `suspended.*` and `data.autoDeletion.graceNote` /
`statusSuspended` in the catalog.

**Sessions:** a successful sign-in is persisted in the browser
(`localStorage`), so a returning user gets a "Continue as {username}" step
instead of retyping credentials — with a "Not me — use another account"
escape so a shared browser can't silently act (or grant access) under the
wrong account. While a session acts for another account (delegation), a
banner under the header says so on every page, based on what the core reports
for the session.

> Note: `backUrl` is a *cancel / go-back* affordance. It is separate from the
> authentication-completion redirect (`returnURL` / OAuth2 `redirect_uri`),
> which the auth flow handles on its own, and it never carries tokens. The
> user follows it by clicking the back link, except on `/auth` in a tab that
> cannot be closed, where the page follows it after the decision (nothing is
> appended to it; the app polls its request as usual).

## Deploy: `settings.json`

The build ships a `settings.json` next to `index.html`. The app reads it once
when it starts (it never waits more than 4 seconds, and a missing or broken file
just leaves everything unset). Replace it on your deployment to configure the
app without rebuilding. Every key is optional; the shipped file is `{}`.

```json
{
  "serviceInfoUrl": "https://reg.example.com/service/info",
  "trustedApiOrigins": ["https://core.example.com"],
  "returnPolicy": { "trustedOrigins": ["https://app.example.com"], "otherOrigins": "confirm" },
  "legal": {
    "terms": { "en": "https://example.com/terms", "fr": "https://example.com/fr/terms" },
    "privacy": "https://example.com/privacy"
  },
  "appCatalogUrl": "https://assets.example.com/apps/list.json",
  "theme": { "default": "system", "userChoice": true }
}
```

| Key | Effect |
|---|---|
| `serviceInfoUrl` | The platform this deployment serves, used when a link carries no `pryvServiceInfoUrl`. Sessions opened this way are stored against it. |
| `allowedServiceInfoUrls` | Restrict the deployment to these platforms (plus `serviceInfoUrl`). A link naming any other platform, through `pryvServiceInfoUrl` / `serviceInfo`, or an access request whose poll URL is on another platform, is refused before the user can type a password, so a crafted link on your account domain can neither collect passwords nor receive a granted token for someone else's server. `[]` (or a list with no valid entry) means `serviceInfoUrl` only; the key absent means any platform (needed only to serve several platforms from one deployment). An access request's poll URL belongs to a platform when it is served from an origin that platform's service info declares: its `register` or `access` host, its `api` host, or, for an `https://{username}.example.com/` api, any host one label under `example.com` (so the cores of a DNS-based platform need no listing). Cores that service info cannot name (several cores behind a path-style api) go in `trustedApiOrigins`. **Recommended for every single-platform deployment.** |
| `trustedApiOrigins` | Core origins the OAuth2 consent page may talk to, added to `VITE_OAUTH_TRUSTED_API_ORIGINS`: exact origins, or a one-label wildcard `https://*.example.com` (per-user hosts; one label down only, never the apex; list only a domain you control, never a public suffix such as `*.co.uk` or `*.github.io`). With `allowedServiceInfoUrls`, access-request poll URLs on these origins (from either list) are accepted too; on a deployment serving several platforms, links to such a core must name their platform with `pryvServiceInfoUrl` / `serviceInfo`, or sign-in goes to the first allowed platform. |
| `returnPolicy.trustedOrigins`, `returnPolicy.otherOrigins` | Your rule for the addresses a link asks the pages to send the browser to by themselves once the user has answered: `returnUrl` on `/cmc-accept` and `/cmc-scope-update` (redirect mode), `backUrl` on `/auth` in a tab, and `returnURL` after a completed sign-in (`/signin`, the second factor, a third-party provider, `/register`). Anyone can build such a link, so you may want to restrict where it leads. `trustedOrigins` (exact origins, `https://`, or `http://` on loopback only) and this app's own origin are always followed; any other origin gets `otherOrigins`: `"follow"` (the default), `"confirm"` (the hand-off pages show a "Return to {host}" link the user clicks; `/auth` shows "This request is complete" with the header's back link; a sign-in lands on the account profile with that link) or `"stay"` (not followed; the page shows the outcome; a sign-in lands on the account profile with a notice). Key absent: every http(s) address is followed. Not covered: an access request's own `returnURL` on `/auth` (the requesting app's redirect, answered on the consent screen, which shows its host), which is always followed when it is an http(s) address; to restrict it, register each app's origins on the core (`access.returnOrigins`), which then refuses a request whose `returnURL` is on another origin before anyone signs in. A separate list from `trustedApiOrigins`, which names cores. |
| `legal.terms`, `legal.privacy` | Links shown at registration, each a URL or a `{ "<lang>": url }` map. When at least one resolves, registering requires ticking "I accept". The Terms fall back to the platform's service-info `terms`. |
| `appCatalogUrl` | The operator's app list, used to name apps on the consent screens (`/auth`, `/oauth2-authorize`) by their id; on `/auth` only for a request opened from one of the entry's `origins`. Apps not listed (or not vouched for on `/auth`) show their raw id, or on `/auth` a name the request declared, marked as not verified (see [How a requesting app is named](#how-a-requesting-app-is-named-on-the-access-request-page-auth)). See the format below. The catalog only names apps: the origins an app's access requests may return to are set on the core (`access.returnOrigins`), which restricts where a request may send the user back and does not prove who created it. |
| `theme.default`, `theme.userChoice` | The light / dark default: `"system"` (follow the OS, the default), `"light"` or `"dark"`. `userChoice` (default `true`) shows the theme toggle in the header and lets a user's stored pick override the default; `false` hides the toggle and always applies the default. Invalid values are ignored. See [Theming](#theming). |

Only absolute `http(s)` URLs are accepted. For the same concern the order is:
URL parameter, then `settings.json`, then the build-time setting. The trust list
is the exception: it is never read from the URL.

**App catalog format** (`appCatalogUrl`, schema version 1):

```json
{
  "schemaVersion": 1,
  "apps": [
    {
      "id": "my-app",
      "name": "My App",
      "description": { "en": "Tracks your sleep.", "fr": "Suit votre sommeil." },
      "icon": { "type": "emoji", "value": "🌙" },
      "provider": "Example Ltd",
      "origins": ["https://my-app.example.com", "https://*.bridges.example.com"]
    }
  ],
  "partnerApps": [
    { "id": "partner-app", "name": "Partner App", "origins": ["https://partner.example.org"] }
  ]
}
```

`origins` (optional, at most 32; any more are ignored) lists where the app's
pages are served. `/auth` names the app only for a request the user's browser
opened from one of them; without `origins` the entry still names the app on
`/oauth2-authorize`, but `/auth` shows the raw id. Each item is one of:
- an exact origin, `https://host[:port]`, or `http://host[:port]` on a
  loopback host only (`localhost`, `*.localhost`, `127.0.0.1`, `[::1]`, for
  local development; a plain-http origin elsewhere is refused): no path,
  query, fragment or user information;
- `https://*.example.com[:port]`: every host under `example.com`, at any
  depth, https only; never `example.com` itself, never a single-label base
  such as `https://*.com`.

An invalid item is dropped on its own; a value that is not an array counts as
no origins. List only origins the app fully controls: a page there that
forwards to any URL it is given (an open redirect), or shows links users post,
lets anyone open `/auth` from that origin. Never list an origin several apps
share, such as an organisation's `https://<org>.github.io`: an origin cannot
tell paths apart. A native app that opens `/auth` in a system browser sheet
sends no referrer, so it is shown by its declared name or its id; to have such
an app named, use OAuth2 (`/oauth2-authorize` names a catalogued client).

`partnerApps` (optional, same entry shape) names requesting apps too, on
`/oauth2-authorize` and on `/auth` under the same `origins` rule; the first
entry of an id wins, so an id listed in both keeps its `apps` entry.

`icon.type` is `emoji`, `url` (absolute http(s)) or `base64` (a PNG, JPEG, GIF
or WebP data URL; no SVG); an invalid icon is ignored and the entry kept. A
newer `schemaVersion` is ignored. The file is fetched once, with no
credentials, within 4 seconds; when unset or unreachable, screens show the raw
app id.

`npm run build:pages` first checks that `node_modules` matches the lockfile and
refuses to build otherwise (run `npm ci`).

Two production builds exist:

- `npm run build:root` builds for the root path of a dedicated origin (for
  example `https://account.example.com/`), with one page per route
  (`auth.html`, `register.html`, ...) so entry points answer 200 on servers with
  GitHub Pages semantics, and `404.html` as the fallback for dynamic routes.
  This is what an open-pryv.io platform serves as a hosted site
  (`hostedSites: { account: { static: <folder> } }`), and what a release ships
  as `app-web-user-account-<version>-root.tar.gz`, created with
  `tar -czf app-web-user-account-<version>-root.tar.gz -C dist .` and attached
  with `gh release upload v<version> app-web-user-account-<version>-root.tar.gz`.
  On macOS, bsdtar can store extended attributes as `LIBARCHIVE.xattr.*` pax
  headers and, depending on its version and settings, `._<name>` AppleDouble
  entries, which a Linux tar extracts as files; build there with
  `COPYFILE_DISABLE=1 tar --no-xattrs --no-mac-metadata -czf ...` instead (on
  Linux the plain `tar -czf`: GNU tar has no `--no-mac-metadata`). Check on
  Linux: `tar -tvzf <file>` lists no `._` entry and prints no "unknown extended
  header" warning.
- `npm run build:pages` builds the GitHub Pages copy served under
  `/app-web-user-account/` (adds `404.html` and `.nojekyll`).

## Replacing `app-web-auth3` on an operator platform

This app is the planned successor to the legacy `app-web-auth3`. The two
**do not share URLs** — every operator that switches updates their platform
configuration to point at the new canonical paths. There is no `.html`-suffix
compatibility layer and no `/access/` base-path requirement; deploy where you
like, configure your platform to point there.

| What | Legacy `app-web-auth3` path | New `app-web-user-account` path |
|---|---|---|
| Sign-in | `/access/signinhub.html`, `/access/signin` | `/signin` |
| Register | `/access/register.html`, `/access/register` | `/register` |
| Password reset (request + token modes) | `/access/reset-password.html`, `/access/reset` | `/reset-password` (request) and `/reset-password?resetToken=…` (set new) |
| Change password (signed-in) | `/access/change-password.html`, `/access/change-password` | `/change-password` |
| MFA challenge | (handled inline; CLI flow is new) | `/mfa-challenge` |
| Access-request authorization | `/access/access.html`, `/access/auth` | `/auth` |
| OAuth2 authorize | `/access/oauth2-authorize.html`, `/access/oauth2-authorize` | `/oauth2-authorize` — set the core's `oauth:consentUrl` to this URL |
| CMC accept hand-off | `/access/cmc-accept` | `/cmc-accept` (and `/cmc/approve` alias) |
| CMC scope-update hand-off | `/access/cmc-scope-update` | `/cmc-scope-update` |
| Self-service account management | (not in app-web-auth3) | `/account/{profile,security,apps,data}` |
| Email verification landing | (not in app-web-auth3) | `/verify-email?verifyToken=…&username=…` — set the core's `auth:emailVerificationPageURL` to this URL |

### Migration steps (operator-side)

1. **Deploy `app-web-user-account`** at a URL of your choice (Vite produces a
   static bundle; serve any way you like — gh-pages, S3+CloudFront, nginx).
   **Refuse framing on every page:** send `Content-Security-Policy:
   frame-ancestors 'none'` and `X-Frame-Options: DENY` (nginx:
   `add_header Content-Security-Policy "frame-ancestors 'none'" always;` and
   `add_header X-Frame-Options "DENY" always;`; an `add_header` in a
   `location` drops the server-level ones such as HSTS, so repeat those
   there). The consent pages (`/auth`, `/oauth2-authorize`, `/cmc-accept`,
   `/cmc-scope-update`) must not be framable by another site,
   or it can hide them under a decoy and trick a click on Accept
   (clickjacking); a `<meta>` tag cannot set `frame-ancestors`. open-pryv.io's
   hosted sites (2.0.0-rc.29 and later) send both headers for you. A host that
   cannot send headers (GitHub Pages) should not be listed in your platform's
   `access:trustedAuthUrls`.
2. **Point your platform config** at the new paths:
   - `auth.authUrl` → `<your-deploy>/auth`
   - `oauth.consentUrl` → `<your-deploy>/oauth2-authorize` (if OAuth2 is
     enabled on your platform)
   - `service.access.url` / equivalent → `<your-deploy>/signin`
   - any custom email templates that link into the legacy `.html` paths →
     update the links to the new canonical paths
3. **Rebrand** by overriding `--color-*` and `--font-*` in
   [`src/index.css`](src/index.css) or by injecting your own CSS that overrides
   the same variables. The brand-token contract is documented under
   [Theming](#theming).
4. **Sanity-check** with the bundled E2E tests against your deploy:
   `npm install && npm run e2e`.
5. **Decide proof (optional, recommended).** `/auth` claims each access
   request on its first read (`Pryv-Decide-Challenge`, the SHA-256 of a
   verifier it keeps in `localStorage` under `decide-proof:<poll URL>` for at
   most an hour) and sends the verifier with its decision
   (`Pryv-Decide-Verifier`, to that poll URL only; a core that did not bind
   the request ignores it). On a core that supports it, a request this page
   opened can then be accepted or refused only by this page session, not by
   whoever else holds the link; a second browser or device opening the same
   link is told so and sent back to the app. A core without the feature
   ignores the header and the page decides as before. Once every auth page
   of your platform sends the challenge (this app from 0.45.0, for
   open-pryv.io 2.0.0-rc.106 or later; never `app-web-auth3`; check each page
   in `access.trustedAuthUrls`), you may set the core's
   `access.requireDecideProof: true` so that requests
   no page claimed cannot be decided at all.

### What still needs the legacy `app-web-auth3`

Nothing — every flow `app-web-auth3` served has a counterpart here, including
the access-request authorization flow (`/auth`) and the OAuth2 consent page
(`/oauth2-authorize`). Operators can retire their `app-web-auth3` deployment
once their platform configuration points at this app.

## License

[BSD-3-Clause](LICENSE)
