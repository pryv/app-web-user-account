import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useTranslation, Trans } from "react-i18next";
import { Pryv, cmc, cmcErrorIds } from "../lib/pryvClient";
import { Card, Button, Alert } from "../components/ui";
import { ConsentSignIn } from "../components/consent/ConsentSignIn";
import { ConsentPanel } from "../components/consent/ConsentPanel";
import { CmcOfferBlock, type CmcOfferView } from "../components/consent/CmcOfferBlock";
import { acceptOptsWithReach, offerAsksReach, withReachOnAccept } from "../lib/relationshipReach";
import { tNodes } from "../components/consent/tNodes";
import { RequesterNote, RequesterPurpose } from "../components/consent/RequesterNote";
import { AppIcon } from "../components/AppIcon";
import {
  invitesOf,
  allDecided,
  declinedMandatory,
  acceptOrder,
  acceptedOutcome,
  boundedReason,
  readOfferRef,
  listGrants,
  givenConsentOf,
  settledDecisions,
  givenOutcome,
  REFUSED_MANDATORY_CONSENT,
  MANDATORY_CONSENT_FAILED,
  type CmcInviteOutcome,
  type GivenConsent,
  type GrantLike,
  type InviteDecision,
} from "../lib/cmcInvites";
import { inviteFailure, OFFER_UNREADABLE_KEY, VERIFIED_EMAIL_REQUIRED } from "../lib/cmcAccept";
import { isValidUsername } from "../lib/username";
import {
  consentEntries,
  grantedPermissions,
  initialFlags,
  permissionKey,
  withRequestedNames,
  type OfferPermission,
} from "../lib/consent";
import { type PryvConnection } from "../lib/session";
import { ACCOUNT_APP_ID } from "../lib/accountApp";
import { accountActsGate } from "../lib/accountActsGate";
import { useSession } from "../lib/useSession";
import { storedServiceInfoUrl, storedParentConnection } from "../lib/sessionStore";
import { accessRequestSearch, parseAuthParams } from "../lib/authParams";
import { parseBackTo } from "../lib/backTo";
import { chainedHandoffPath } from "../lib/handoffReturn";
import { registeredAs, registeredExternalIdNotLinked, resumeAs, resumeState } from "../lib/signInCompletion";
import { getAllowedPlatforms, platformNotAllowedMessage, PlatformNotAllowedError } from "../lib/deployedSettings";
import { resolvePollPlatform } from "../lib/pollPlatform";
import { consentMessage } from "../lib/consentMessage";
import { MarkdownLite } from "../lib/markdownLite";
import { useRequesterIdentity, useStreamLabels } from "../lib/useConsentDisplay";
import { recordArrival, requestKeyOf } from "../lib/arrivalOrigin";
import { Delegation } from "../lib/pryvClient";
import { runFlow, delegationErrorMessage, formatSince, isDelegateSession } from "../lib/delegation";
import { isSessionRejected } from "../lib/sessionErrors";
import { loggableError } from "../lib/apiError";
import { readsAccountEmail } from "../lib/accountEmail";
import type { ServiceInfoFeatures } from "../lib/emailVerification";
import { useVerifiedEmail, type EmailRequest } from "../lib/useVerifiedEmail";
import { httpUrlOrNull } from "../lib/safeRedirect";
import {
  claimExternalId,
  externalIdOf,
  lookupExternalId,
  namespaceHolding,
  type ExternalIdStatus,
  type NamespaceHolding,
} from "../lib/externalId";
import {
  useExternalIdLinkDialog,
  type ExternalIdLinkAnswer,
  type ExternalIdLinkQuestion,
} from "../components/consent/ExternalIdLinkDialog";
import { VerifiedEmailNotice } from "../components/consent/VerifiedEmailNotice";
import { CreateManagedAccount, type CreatedAccount } from "../components/delegation/CreateManagedAccount";
import {
  offersTargets,
  grantStep,
  managedOnlyOf,
  offersCreation as offersCreationFor,
  creationPrefill,
  MANAGED_ACCOUNT_UNAVAILABLE,
  unavailableActAs,
  delegationHint,
  isDelegatedChild,
  childDelegateUsername,
  hintForAccess,
  openDelegatedWorkspace,
  markRequestDone,
  wasRequestDone,
  type GrantTarget,
  type DelegationHint,
  type ManagedUnavailableCause,
} from "../lib/grantFor";
import {
  loadAccessState,
  updateAccessState,
  checkAppAccess,
  createAppAccess,
  deleteAppAccess,
  updateAppAccess,
  sameClientData,
  closeOrRedirect,
  deriveServiceInfoUrlFromPollUrl,
  buildAcceptedState,
  createHandoffSecret,
  isClaimedElsewhere,
  AccessStateLoadError,
  type AccessState,
  type AccessStateUpdateResult,
  type Permission,
  type AppAccess,
  type AppCheck,
} from "../lib/accessFlow";
import {
  consentRefusalText,
  refusalLogLine,
  CONSENT_CHECK_UNAVAILABLE,
  EXTERNAL_ID_CHECK_UNAVAILABLE,
} from "../lib/consentRefusal";
import { DECIDE_PROOF_REQUIRED, INVALID_DECIDE_VERIFIER } from "../lib/decideProof";

const APP_ID = ACCOUNT_APP_ID;

/** The register's answer to ACCEPTED on a forced external-id request held by another account. */
const EXTERNAL_ID_MISMATCH = "external-id-mismatch";

/**
 * Whether a diverged access is updated in place (keeping its id, its token
 * and the accesses the app created with it) rather than replaced by
 * delete + create. Replaced when an update could not make it match:
 * - the app proposed its own token, and asked for THAT token;
 * - check-app did not hand over its token: the update would answer without
 *   it too (a delegate token is shown only the accesses it created), so the
 *   app would receive nothing;
 * - the delegation lineage would change: the core stamps it only when an
 *   access is created, and keeps it as it is across updates. So an access
 *   granted through a delegation is updated only by a grant through the
 *   same delegate (`delegate`, the delegate of the current grant), and an
 *   unmarked one only by a grant that is not through a delegation (the
 *   account's own token, a session acting for a controlled account granting
 *   on its own account included). Replaced: an unmarked access granted for
 *   through a delegation, a marked one the owner or another delegate
 *   re-grants;
 * - its clientData differs: the core merges clientData on update, so stale
 *   keys would stay and the access would never match again.
 */
function updatesInPlace(
  mismatching: AppAccess | null | undefined,
  state: AccessState,
  delegate: string | null,
): boolean {
  if (mismatching == null || state.token != null || mismatching.token == null) return false;
  const lineageKept =
    delegate != null
      ? childDelegateUsername(mismatching)?.toLowerCase() === delegate.toLowerCase()
      : !isDelegatedChild(mismatching);
  return lineageKept && sameClientData(mismatching.clientData, state.clientData);
}

/**
 * The host the browser is sent to once the request is answered, for the
 * consent screen to show; null when `closeOrRedirect` does not leave for the
 * request's `returnURL` (CLI mode, a pop-up or polling-only request without
 * one, or one that is not an http(s) URL). The host only, never the URL.
 */
function returnUrlHost(state: AccessState, cli: boolean): string | null {
  const returnURL = state.returnURL;
  if (cli || !returnURL || returnURL === "false") return null;
  return httpUrlOrNull(returnURL)?.host || null;
}

interface AuthQuery {
  pollUrl: string | null;
  serviceInfoUrl: string | null;
  lang: string;
  cli: boolean;
  oauthState: string | null;
  /** Sign-in hint (`username`), as `/signin` reads it. */
  username: string | null;
  /** The access-request key the core's `authUrl` carries, or null. */
  key: string | null;
}

/**
 * What a check-app run ended with, for the caller: "refused" when the register
 * refused the access the app holds; "not-holder" when, on a forced external-id
 * request, the account is not the one linked to the id (known before anything
 * is granted, or answered by the register): the caller drops its sign-in.
 */
type CheckOutcome = "refused" | "not-holder" | null;

/** Longest wait for the stored session's name before a hinted page shows the form. */
const KNOWN_USERNAME_WAIT_MS = 4000;

/** One consent invite block: its offer as read, and where its accept belongs. */
interface InviteView {
  offer: CmcOfferView | null;
  loading: boolean;
  /** Why the invite cannot be approved here (unreadable link, no scope); Decline stays available. */
  error: string | null;
  scope: string | null;
  /** The live grant this account already holds for the offer: shown as given, nothing to decide. */
  given: GivenConsent | null;
}

/** An access the app already holds, kept as it is when the request carries consent invites. */
interface ReusedAccess {
  access: AppAccess;
  endpoint: string;
  /** The signed-in token, to create the hand-off secret with (see finalizeAccepted). */
  creatorToken: string;
  asUser?: string;
  hint?: DelegationHint;
  /** Granted on a controlled account: drop the delegate token once handed over. */
  delegated: boolean;
}

function parseAuthQuery(search: string): AuthQuery {
  const p = new URLSearchParams(search);
  // Service-info URL: callers historically send `serviceInfo=` (the name
  // open-pryv.io's `/access` route appends to the authUrl it returns) —
  // accept that alongside our own `pryvServiceInfoUrl` so the page works
  // unchanged when reached via `Service.setupAuth(...)`.
  return {
    pollUrl: p.get("poll") ?? p.get("pollUrl"),
    serviceInfoUrl: p.get("pryvServiceInfoUrl") ?? p.get("serviceInfo"),
    lang: p.get("lang") || "en",
    cli: p.get("cli") === "1",
    oauthState: p.get("oauthState"),
    username: parseAuthParams(search).username,
    key: p.get("key") || null,
  };
}

/**
 * Access-request authorization flow (the legacy popup-and-poll consent
 * UI). Reached from `Service.setupAuth` callers via `Service.access` /
 * `register.access`. The query carries `poll=<pollUrl>` — the GET of that
 * URL returns the access state (status, requested permissions, returnURL,
 * etc). After the user signs in + accepts, we POST a new app access
 * (or update a mismatching prior one in place) and POST the result back
 * to `pollUrl`; finally we either close the popup or redirect to
 * `returnURL` with the legacy `prYv*` params the lib-js consumer reads.
 * A request carrying a page-only `next` (a hand-off page such as
 * `/cmc-accept?…`, see `chainedHandoffPath`) continues to it in this window
 * after an accept, when there is no `returnURL` and not in CLI mode.
 *
 * Sign-in, permission render and Accept/Reject come from the shared
 * consent kit (`components/consent/`); this container keeps only the
 * legacy wire protocol (poll state, check-app, access creation).
 *
 * An access request may carry a consent form (the `consent` field of the
 * poll state, present when the app annotated its request and this server
 * understood it). With one, the list behaves exactly as the OAuth2 consent
 * screen does: required entries locked, opt-in entries opening unticked,
 * and only the ticked subset minted. Without one, the older grammar
 * applies and the whole list renders all-or-nothing.
 *
 * An access request may also carry consent invites (`cmcInvites`, see
 * `lib/cmcInvites`): after check-app, each invite is shown as its own offer
 * block with its own Approve / Decline, under the app access, and the page's
 * Accept becomes "Continue", enabled once every invite is decided. Continue
 * then decides, accepts, grants, in that order: every declined invite that can
 * be answered gets a refusal (best-effort); a declined mandatory invite then
 * refuses the request before anything else is written; the approved invites are
 * accepted (with the person's own token, or the delegate token for `target`);
 * a failed mandatory accept refuses the request (a completion timeout is
 * reported, not refused); only then is the app access
 * created, and ACCEPTED carries one outcome per invite.
 *
 * An access request may also carry an external id (`externalId`, see
 * `lib/externalId`): a record of the inviting service to link to the account.
 * It is looked up once loaded; when an account already holds it, the sign-in
 * step says so (never which account). When none does, the page asks, before
 * the ACCEPTED post, whether to link it to the account signed in ("Link" or
 * "Not now"); "Not now" posts `externalIdDeclined: true`. In forced mode only
 * the account linked to the id may accept: nothing is asked, the page reads
 * the account's own list of ids first (an account holding none in the
 * namespace is sent to the sign-in form before anything is granted), and the
 * register checks the rest at ACCEPTED (`external-id-mismatch`: the access
 * just minted is removed and the form comes back). The blinded value
 * stays in memory: never rendered, never in a URL, never in browser storage.
 *
 * Mirrors app-web-auth3's `Authorization.vue` + `bits/Permissions.vue` +
 * `ops/{login,check_access,accept_access,refuse_access,close_or_redirect,
 * mfa_verify}` — same wire shape, same outcomes.
 */
export default function Auth() {
  // The external-id dialog sits beside the flow, so it shows over whichever
  // step the accept started from.
  const [askExternalIdLink, externalIdDialog] = useExternalIdLinkDialog();
  return (
    <>
      <AuthFlow askExternalIdLink={askExternalIdLink} />
      {externalIdDialog}
    </>
  );
}

function AuthFlow({
  askExternalIdLink,
}: {
  askExternalIdLink: (q: ExternalIdLinkQuestion) => Promise<ExternalIdLinkAnswer>;
}) {
  const { t } = useTranslation();
  const location = useLocation();
  const { search } = location;
  const navigate = useNavigate();
  const query = useMemo(() => parseAuthQuery(search), [search]);
  // Reached right after creating (and signing in) an account in this window:
  // the stored session is that account, so the request continues with it
  // without the "Welcome back" card meant for a returning visitor. Read once,
  // then cleared from the history entry, so a reload shows the card again.
  const [justRegistered] = useState(() => registeredAs(location.state));
  // That registration sent the request's external id and the server did not
  // link it: said on the consent panel.
  const [registeredNotLinked] = useState(() => registeredExternalIdNotLinked(location.state));
  // Back from the operator's sign-in gate page, after signing in (or "Continue
  // as") here: continue the same way, without saying an account was created.
  const [resumingAs] = useState(() => resumeAs(location.state));
  const continueWith = justRegistered ?? resumingAs;
  // "waiting" until the request and the stored session are known, "running"
  // while it continues, "off" otherwise (the card then shows as usual).
  const [autoContinue, setAutoContinue] = useState<"waiting" | "running" | "off">(
    continueWith != null ? "waiting" : "off",
  );
  useEffect(() => {
    if (registeredAs(location.state) != null || resumeAs(location.state) != null) {
      navigate({ pathname: location.pathname, search: location.search, hash: location.hash }, { replace: true, state: null });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { connection: sessionConnection, setConnection, actingAs } = useSession();
  // While the account pages act for a controlled account, grant from the
  // session of the account acting: the selector then offers the controlled
  // account (preselected), and the app's actAs is honoured. The acting
  // session is never offered as if it were the user's own: without the
  // session to return to, the user signs in.
  const parentConnection = useMemo(
    () => (actingAs != null ? storedParentConnection() : null),
    [actingAs],
  );
  const storedConnection = actingAs != null ? parentConnection : sessionConnection;
  const actingPreselect = parentConnection != null ? actingAs?.username ?? null : null;

  const [accessState, setAccessState] = useState<AccessState | null>(null);
  const [serviceInfo, setServiceInfo] = useState<{ register?: string; support?: string; api?: string } | null>(null);
  const [initError, setInitError] = useState<string | null>(null);

  // The request's external id (null without one), in memory only. The lookup
  // starts once the platform's register is known; the accept waits for it.
  const externalId = useMemo(
    () => (accessState?.status === "NEED_SIGNIN" ? externalIdOf(accessState) : null),
    [accessState],
  );
  const [externalIdStatus, setExternalIdStatus] = useState<ExternalIdStatus | null>(null);
  const externalIdLookup = useRef<Promise<ExternalIdStatus> | null>(null);
  // The answer given in the dialog and the account it was given for, kept so a
  // retried accept as that account does not ask again.
  const externalIdAnswer = useRef<{ username: string; answer: ExternalIdLinkAnswer } | null>(null);
  // Forced mode: only the account linked to the id may accept. Nothing is
  // asked; the register checks at ACCEPTED.
  const forced = externalId?.mode === "forced";
  // Whether an account holds an id in the request's namespace, read once per
  // personal token from its own list (namespaces and dates, no value).
  const holdings = useRef(new Map<string, Promise<NamespaceHolding>>());
  function holdingOf(endpoint: string, token: string): Promise<NamespaceHolding> {
    if (externalId == null) return Promise.resolve("unknown");
    const key = token + " " + endpoint;
    let holding = holdings.current.get(key);
    if (holding == null) {
      holding = namespaceHolding(endpoint, token, externalId.namespace);
      holdings.current.set(key, holding);
    }
    return holding;
  }
  // Forced mode: the account the page or the register found not to be the
  // one linked to the id. The sign-in form then comes first, with why.
  const [refusedHolder, setRefusedHolder] = useState<string | null>(null);

  // A deployment restricted to some platforms handles a request only when BOTH
  // the poll URL and the link's service-info param belong to an allowed one.
  // The poll URL matters on its own: the page loads the request from it and
  // posts the granted token back to it, so an allowed service-info next to
  // someone else's poll URL would hand them the token. `platform` is the
  // allowed platform it resolved to (see lib/pollPlatform), null until then;
  // nothing is loaded from the link, and no password sent, before it is set.
  const restricted = getAllowedPlatforms() != null;
  const [platform, setPlatform] = useState<{ serviceInfoUrl: string } | null>(null);
  // The platform's service-info URL, for sign-in, links and display.
  const svcInfoUrlForFlow = restricted
    ? platform?.serviceInfoUrl ?? null
    : query.serviceInfoUrl ?? (query.pollUrl ? deriveServiceInfoUrlFromPollUrl(query.pollUrl) : null);

  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Personal-token + apiEndpoint captured after successful login (+ MFA).
  const [personalToken, setPersonalToken] = useState<string | null>(null);
  const [apiEndpoint, setApiEndpoint] = useState<string | null>(null);

  const [check, setCheck] = useState<AppCheck | null>(null);
  const [finishing, setFinishing] = useState<"accept" | "refuse" | null>(null);

  // Consent invites of the request (null without any): one offer block each,
  // read once the consent step is reached, decided before anything is written.
  const invites = useMemo(() => invitesOf(accessState), [accessState]);
  const [inviteViews, setInviteViews] = useState<InviteView[]>([]);
  const [inviteDecisions, setInviteDecisions] = useState<Array<InviteDecision | null>>([]);
  // Invites whose relationship reach the person unticked (it is on by default when the offer asks for it).
  const [reachOff, setReachOff] = useState<ReadonlySet<number>>(() => new Set());
  // With invites, an access the app already holds does not end the flow on
  // its own (the invites still need an answer): it is kept and handed over
  // after them.
  const [reuse, setReuse] = useState<ReusedAccess | null>(null);
  // Invites the platform refused because their offer requires a verified email
  // (known from the refusal when the offer, as read here, does not say so).
  const [refusedUnverified, setRefusedUnverified] = useState<ReadonlySet<number>>(new Set());
  // Declined invites whose refusal was sent already, on a run that then stayed
  // on the page: not sent again, and no longer open to a change of mind.
  const [refusalsSent, setRefusalsSent] = useState<ReadonlySet<number>>(new Set());
  // The platform's information, read with the session signed in (null: not read yet).
  const [platformInfo, setPlatformInfo] = useState<ServiceInfoFeatures | null>(null);

  // "Who is this for?": offered after sign-in when the platform runs account
  // delegation, the app allows it, and the user controls other accounts (or,
  // when the app named `actAs`, even without one: the step then offers to
  // create an account for someone the user looks after).
  // `owner` keeps the signed-in account's own credentials while it is open:
  // its connection and delegation client are the user's OWN session, never a
  // delegate token.
  const [targets, setTargets] = useState<GrantTarget[] | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [selectedTarget, setSelectedTarget] = useState<string | null>(null);
  const [owner, setOwner] = useState<{
    username: string;
    endpoint: string;
    token: string;
    connection: PryvConnection;
    client: Delegation;
  } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createdNotice, setCreatedNotice] = useState<string | null>(null);
  // The app asked for an account the user manages (`actAsManagedOnly`): the
  // signed-in account is never offered, and when no managed account can be
  // used the page says why and offers Cancel only.
  const managedOnly = managedOnlyOf(accessState);
  const [managedUnavailable, setManagedUnavailable] = useState<ManagedUnavailableCause | null>(null);
  // Set when granting on a controlled account. `personalToken` then holds a
  // delegate token for that account: in memory only, never stored and never
  // made the session.
  const [grantFor, setGrantFor] = useState<DelegationHint | null>(null);
  // The request was decided in this tab and the server has since forgotten it,
  // or it was decided and the window could not be closed.
  const [requestDone, setRequestDone] = useState(false);
  // The request cannot be decided from this page (lib/decideProof): "claimed",
  // another browser or device opened it first (or this page lost its proof);
  // "proof-required", the core takes decisions only from a page that claimed
  // the request, which this one could not.
  const [decideBlocked, setDecideBlocked] = useState<"claimed" | "proof-required" | null>(null);
  // After the decision: a tab the page cannot close goes back to the app when
  // it gave a way back (`backUrl`), else shows the complete card.
  const closeFallback = { backUrl: parseBackTo(search).url, onStillOpen: () => setRequestDone(true), next: null };
  // Once the access is granted, a request with a hand-off page (`next`, a
  // consent offer) continues to it in this window instead of closing. Accept
  // only: Cancel and Reject end the flow, and a decided request re-opened does
  // not start the next step again.
  const acceptFallback = { ...closeFallback, next: inAppHref(chainedHandoffPath(search)) };

  // The consent form, present only when the app sent a `consent` sidecar
  // AND this server understood it. Without one the legacy contract applies:
  // one locked list, accept or deny.
  const consentForm = accessState?.consent;
  const allowsChoice = consentForm?.allowUserChoice === true;

  const flowSvcInfoUrl = svcInfoUrlForFlow;
  // Where this tab arrived from, recorded once per request key before the
  // identity below first reads it: the link's key and the poll URL's from the
  // first render, the poll state's (the one read, see requestKeyOf) once
  // loaded. Write-once, so a later load of the same request (back from a
  // sign-in elsewhere) keeps the first.
  recordArrival(query.key);
  recordArrival(requestKeyOf(accessState, query.pollUrl));
  // Who the app is: the operator's catalog, for a request opened from one of
  // the app's listed origins; else the name the request
  // declared, always shown as its claim (with the raw id and a note); else
  // the raw id (see useRequesterIdentity).
  const requester = useRequesterIdentity(accessState, flowSvcInfoUrl, query.pollUrl);
  const declared = requester.source === "declared" && requester.appId != null;
  const labelFor = useStreamLabels(flowSvcInfoUrl);

  // The rows to render. The annotations come from the consent form; the
  // display names come from check-app, which resolved them against the
  // account's real stream names. They are matched on what an entry GRANTS,
  // never on its name, which is the server's identity rule.
  const rowPermissions = useMemo(() => {
    const checked = (check?.checkedPermissions ?? []) as OfferPermission[];
    if (consentForm == null) return checked;
    const byKey = new Map(checked.map((p) => [permissionKey(p), p]));
    return (consentForm.permissions as OfferPermission[]).map((p) => {
      const resolved = byKey.get(permissionKey(p));
      return resolved == null ? p : { ...resolved, mandatory: p.mandatory, optIn: p.optIn };
    });
  }, [check, consentForm]);
  // What each row grants and whether it is locked: the identity of the rows.
  const rows = useMemo(
    () => consentEntries(rowPermissions, { allowUserChoice: consentForm != null && allowsChoice }),
    [rowPermissions, consentForm, allowsChoice],
  );
  // The same rows, in the same order, with display labels (which may arrive
  // later from the deployment's stream-label loader).
  const entries = useMemo(
    () => consentEntries(rowPermissions, { allowUserChoice: consentForm != null && allowsChoice, labelFor }),
    [rowPermissions, consentForm, allowsChoice, labelFor],
  );

  // Re-seeded whenever the ROWS change, because they arrive asynchronously
  // (check-app runs after sign-in), so a one-shot initializer would capture
  // an empty list and leave every optional entry unticked. Keyed on `rows`,
  // not `entries`: a label arriving late must never reset the user's choices.
  // Re-seeded during render, not in an effect: an effect leaves one frame
  // where the boxes show ticked while the flags are still empty, and a click
  // in that frame is lost (the effect then ticks the row back).
  const [flagState, setFlagState] = useState(() => ({ rows, flags: initialFlags(rows) }));
  let grantedFlags = flagState.flags;
  if (flagState.rows !== rows) {
    grantedFlags = initialFlags(rows);
    setFlagState({ rows, flags: grantedFlags });
  }
  const setGrantedFlags = (flags: boolean[]) => setFlagState({ rows, flags });

  // The invites' offers, read once the consent step is reached (after the
  // platform check and the sign-in), through each capability, as
  // `/cmc-accept` reads its one offer. An offer this account already accepted
  // (a live grant minted from it, on the account the invite applies to) is
  // shown as given, with nothing to decide; when that cannot be checked, the
  // invite is shown as usual.
  const consentStepReached = check?.checkedPermissions != null;
  useEffect(() => {
    if (invites == null || !consentStepReached) return;
    let cancelled = false;
    setInviteDecisions(invites.map(() => null));
    setReachOff(new Set());
    setRefusedUnverified(new Set());
    setRefusalsSent(new Set());
    setInviteViews(
      invites.map((inv) =>
        inv.capabilityUrl === ""
          ? { offer: null, loading: false, error: t(OFFER_UNREADABLE_KEY), scope: null, given: null }
          : { offer: null, loading: true, error: null, scope: null, given: null },
      ),
    );
    const settle = (i: number, view: InviteView) => {
      if (cancelled) return;
      setInviteViews((prev) => prev.map((v, j) => (j === i ? view : v)));
    };
    // One listing per account (token-bearing endpoint), shared by its invites;
    // null when it failed (said once, here), and its invites show as usual.
    const listings = new Map<string, Promise<GrantLike[] | null>>();
    const givenFor = async (i: number, offerEventId: string | null): Promise<GivenConsent | null> => {
      const { credentials } = inviteCredentials(i);
      if (offerEventId == null || credentials == null) return null;
      const api = buildApiEndpointWithToken(credentials.endpoint, credentials.token);
      let listing = listings.get(api);
      if (listing == null) {
        listing = listGrants(api).catch((err: unknown) => {
          console.warn("auth: could not check whether a consent invite was already given:", loggableError(err));
          return null;
        });
        listings.set(api, listing);
      }
      const accesses = await listing;
      return accesses == null ? null : givenConsentOf(accesses, offerEventId);
    };
    invites.forEach((inv, i) => {
      if (inv.capabilityUrl === "") return;
      Promise.all([cmc.readOffer(inv.capabilityUrl), readOfferRef(inv.capabilityUrl)])
        .then(async ([offer, ref]) => {
          const given = await givenFor(i, ref.offerEventId);
          if (given != null && !cancelled) {
            setInviteDecisions((prev) => prev.map((d, j) => (j === i ? "given" : d)));
          }
          settle(i, {
            offer: offer as CmcOfferView,
            loading: false,
            error: given == null && ref.scope == null ? t("cmc.inviteNoScope") : null,
            scope: ref.scope,
            given,
          });
        })
        .catch((err: unknown) => {
          console.warn("auth: could not read a consent invite's offer:", loggableError(err));
          settle(i, { offer: null, loading: false, error: t(OFFER_UNREADABLE_KEY), scope: null, given: null });
        });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invites, consentStepReached]);

  // The address of the accounts whose consents read it, or require a verified
  // one (see lib/useVerifiedEmail). Keyed by the token-bearing endpoint of the
  // account each consent applies to (the app's rows: the account granted on;
  // an invite: the one it is answered with), so blocks on the same account
  // share one read, one add and one proof.
  /** Whether invite `i`'s offer requires a verified address: it says so, or the platform refused its accept for it. */
  function inviteRequiresProof(i: number): boolean {
    const view = inviteViews[i];
    if (view?.offer == null || view.given != null) return false;
    return view.offer.requireVerifiedEmail === true || refusedUnverified.has(i);
  }
  /** The endpoint whose email the app's own rows concern, when they read it (nothing for an access already held). */
  const rowsEmailEndpoint =
    consentStepReached && reuse == null && apiEndpoint && personalToken && readsAccountEmail(rowPermissions as OfferPermission[])
      ? buildApiEndpointWithToken(apiEndpoint, personalToken)
      : null;
  /** The endpoint invite `i` is answered with (token-bearing). */
  function inviteEndpoint(i: number): string | null {
    const { credentials } = inviteCredentials(i);
    return credentials == null ? null : buildApiEndpointWithToken(credentials.endpoint, credentials.token);
  }
  /** The endpoint whose email invite `i` concerns, when its offer reads or requires it (nothing for a consent already given). */
  function inviteEmailEndpoint(i: number): string | null {
    const view = inviteViews[i];
    if (view?.offer == null || view.given != null) return null;
    return inviteRequiresProof(i) || readsAccountEmail(view.offer.requestedPermissions) ? inviteEndpoint(i) : null;
  }
  const emailRequests: EmailRequest[] = [];
  if (rowsEmailEndpoint != null) emailRequests.push({ endpoint: rowsEmailEndpoint, required: false });
  (invites ?? []).forEach((_, i) => {
    const endpoint = inviteEmailEndpoint(i);
    if (endpoint != null) emailRequests.push({ endpoint, required: inviteRequiresProof(i) });
  });
  // Signed in without a session of the client library (no endpoint in the
  // answer): the platform's information was not read on the way here.
  const needsPlatformInfo = emailRequests.length > 0 && platformInfo == null;
  useEffect(() => {
    if (!needsPlatformInfo) return;
    let cancelled = false;
    void (async () => {
      let info: ServiceInfoFeatures = {};
      try {
        info = (await makeService().info()) as ServiceInfoFeatures;
      } catch (err: unknown) {
        console.warn("auth: could not read the platform's information:", loggableError(err));
      }
      if (!cancelled) setPlatformInfo(info);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsPlatformInfo]);
  const email = useVerifiedEmail(emailRequests, platformInfo, "auth", APP_ID);
  /** Whether invite `i` waits for its account's address to be verified: it cannot be approved until then. */
  function inviteGated(i: number): boolean {
    return inviteRequiresProof(i) && !email.proved(inviteEmailEndpoint(i));
  }
  // The decisions as they stand (see `settledDecisions`): what Continue and the
  // flow go by. An approval whose account is not (or no longer) proved does not count.
  const decisions = settledDecisions(inviteDecisions, inviteViews).map((d, i) =>
    d === "approve" && inviteGated(i) ? null : d,
  );

  /** The notice for the account behind `endpoint`, when there is something to say. */
  function emailNotice(
    endpoint: string | null,
    accountName: string | null,
    appName: string,
    required = false,
    mandatory = false,
  ) {
    if (endpoint == null) return undefined;
    return (
      <VerifiedEmailNotice
        username={accountName}
        appName={appName}
        state={email.stateOf(endpoint, required)}
        required={required}
        mandatory={mandatory}
        onAdd={(value) => void email.add(endpoint, value)}
        onSend={() => void email.send(endpoint)}
        onChange={() => email.change(endpoint)}
        onCancel={() => void email.cancel(endpoint)}
        onRetry={() => void email.recheck(endpoint)}
        onVerifyCode={(value) => email.verifyCode(endpoint, value)}
        disabled={finishing !== null}
      />
    );
  }

  // Persisted session (localStorage) — usable for this consent when it
  // belongs to the same platform. The user can always pick "Not me".
  const storedUsable =
    storedConnection !== null &&
    flowSvcInfoUrl !== null &&
    storedServiceInfoUrl() === flowSvcInfoUrl;
  const [knownUsername, setKnownUsername] = useState<string | null>(null);
  // Whether `knownUsername` has been looked up (resolved or failed).
  const [knownResolved, setKnownResolved] = useState(false);
  useEffect(() => {
    if (!storedUsable || !storedConnection) {
      setKnownUsername(null);
      setKnownResolved(true);
      return;
    }
    let cancelled = false;
    setKnownResolved(false);
    // The lookup is a network call: do not hold a hinted page on the loading
    // card for longer than this (the form comes first meanwhile; the
    // secondary "Continue as" appears if the name arrives later).
    const giveUp = setTimeout(() => {
      if (!cancelled) setKnownResolved(true);
    }, KNOWN_USERNAME_WAIT_MS);
    storedConnection
      .username()
      .then((u) => {
        if (!cancelled) setKnownUsername(u);
      })
      .catch(() => {
        if (!cancelled) setKnownUsername(null);
      })
      .finally(() => {
        clearTimeout(giveUp);
        if (!cancelled) setKnownResolved(true);
      });
    return () => {
      cancelled = true;
      clearTimeout(giveUp);
    };
  }, [storedUsable, storedConnection]);
  // Whether the stored session's account holds an id in the request's
  // namespace (null while read): in forced mode, and in hint mode once the
  // lookup says an account holds the id. One holding none is a known
  // non-holder: the sign-in form comes first. Read from the account's own
  // list; the value is never sent.
  const readsStoredHolding = externalId != null && (forced || externalIdStatus === "claimed");
  const [storedHolding, setStoredHolding] = useState<NamespaceHolding | null>(null);
  useEffect(() => {
    const conn = storedConnection as unknown as { token?: string; endpoint?: string } | null;
    if (!readsStoredHolding || !storedUsable || conn == null) {
      setStoredHolding(null);
      return;
    }
    if (!conn.token || !conn.endpoint) {
      setStoredHolding("unknown");
      return;
    }
    let cancelled = false;
    setStoredHolding(null);
    // A network call: the card does not wait for it longer than this.
    const giveUp = setTimeout(() => {
      if (!cancelled) setStoredHolding((h) => h ?? "unknown");
    }, KNOWN_USERNAME_WAIT_MS);
    void holdingOf(conn.endpoint, conn.token).then((h) => {
      clearTimeout(giveUp);
      if (!cancelled) setStoredHolding(h);
    });
    return () => {
      cancelled = true;
      clearTimeout(giveUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readsStoredHolding, storedUsable, storedConnection]);
  // After a registration in this window: continue as the card's button would,
  // once the request is loaded (and, on a restricted deployment, its platform
  // resolved, which happens first). Without a usable session (or for a request
  // already decided) there is nothing to continue: the page shows as usual.
  useEffect(() => {
    if (autoContinue !== "waiting" || accessState == null || continueWith == null) return;
    if (!storedUsable || requestDone || accessState.status === "ACCEPTED" || accessState.status === "REFUSED" || accessState.status === "ERROR") {
      setAutoContinue("off");
      return;
    }
    setAutoContinue("running");
    void continueAsStored(continueWith).finally(() => setAutoContinue("off"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoContinue, accessState, storedUsable, requestDone]);

  // The app named who should sign in (`username` hint). When a stored session
  // belongs to someone else, the sign-in form (pre-filled with the hint) comes
  // first and that session becomes a secondary "Continue as X instead". An
  // email hint never matches a username: it lands in the form and is resolved
  // on submit. The hint never clears the stored session. When the stored
  // session's name cannot be looked up (offline, revoked token), the form comes
  // first and no secondary action is offered: there is no name to show.
  const usernameHint = query.username;
  const hintDiffers =
    usernameHint != null &&
    storedUsable &&
    knownResolved &&
    usernameHint.toLowerCase() !== (knownUsername ?? "").toLowerCase();

  /**
   * The operator's sign-in gate (src/extensions/signInGate.ts): when it names
   * a page, go there first and come back to this request afterwards, which
   * then continues as `asUser` (no "Welcome back" card again). True when the
   * page left for the gate.
   */
  async function gateAccountActs(conn: PryvConnection, asUser: string): Promise<boolean> {
    const gate = await accountActsGate(conn, {
      target: { kind: "internal", path: location.pathname + location.search },
      replace: true,
      state: resumeState(asUser),
    });
    if (gate == null) return false;
    navigate(gate);
    return true;
  }

  /**
   * Continue with the stored session. With `expected` (the account just
   * created in this window, or the one coming back from the sign-in gate),
   * only when the session is that account: otherwise nothing happens and the
   * card is shown.
   */
  async function continueAsStored(expected?: string) {
    if (!storedConnection) return;
    const conn = storedConnection as unknown as { token?: string; endpoint: string };
    if (!conn.token) {
      setConnection(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // The consent-completion payload needs the username; the form was
      // skipped, so resolve it from the stored session.
      const asUser = knownUsername ?? (await storedConnection.username());
      if (expected != null && asUser.toLowerCase() !== expected.toLowerCase()) {
        console.warn("auth: the stored session is not the account just created; showing the sign-in card");
        return;
      }
      if (await gateAccountActs(storedConnection, asUser)) return;
      setUsername(asUser);
      setPersonalToken(conn.token);
      setApiEndpoint(conn.endpoint);
      const outcome = await afterSignIn(conn.endpoint, conn.token, asUser, storedConnection);
      if (outcome === "refused") {
        // Back on the card the person came from, with the reason (set by
        // runCheckApp), rather than on a sign-in form they never asked for.
        setPersonalToken(null);
        setApiEndpoint(null);
      } else if (outcome === "not-holder") {
        // Not the account linked to the forced id: the sign-in form, with why.
        dropSignIn();
      }
    } catch (err: unknown) {
      setPersonalToken(null);
      setApiEndpoint(null);
      if (isSessionRejected(err)) {
        // Stored token no longer valid (revoked/expired): drop it and let the
        // user sign in normally.
        setConnection(null);
        setError(t("consent.errorSessionInvalid"));
      } else {
        // Network error or server failure: says nothing about the token.
        // Keep the session (and the account pages' state) so the user can retry.
        setError(t("consent.errorUnreachable"));
      }
    } finally {
      setBusy(false);
    }
  }

  // Initial load: pull access state + service-info.
  useEffect(() => {
    if (!query.pollUrl) {
      setInitError(t("consent.errorMissingPoll"));
      return;
    }
    let cancelled = false;
    // Hands the platform's register URL to the external-id lookup (null: none known).
    let registerForLookup: (registerUrl: string | null) => void = () => {};
    void (async () => {
      try {
        // Checked before anything is fetched from the link.
        let trustedInfo: { register?: string; support?: string; api?: string } | null = null;
        if (restricted) {
          const resolved = await resolvePollPlatform(query.pollUrl!, query.serviceInfoUrl);
          if (cancelled) return;
          if (!resolved) {
            setInitError(platformNotAllowedMessage());
            return;
          }
          setPlatform({ serviceInfoUrl: resolved.serviceInfoUrl });
          trustedInfo = resolved.serviceInfo;
        }
        const state = await loadAccessState(query.pollUrl!);
        if (cancelled) return;
        setAccessState(state);
        const requestExternalId = state.status === "NEED_SIGNIN" ? externalIdOf(state) : null;
        // Hint mode only: in forced mode no link is offered, so whether some
        // account holds the id changes nothing on this page.
        if (requestExternalId != null && requestExternalId.mode !== "forced") {
          externalIdLookup.current = new Promise<string | null>((resolve) => {
            registerForLookup = resolve;
          })
            .then((registerUrl) => (registerUrl ? lookupExternalId(registerUrl, requestExternalId) : "unknown" as const))
            .then((status) => {
              if (!cancelled) setExternalIdStatus(status);
              return status;
            });
        }
        // Service-info comes from (in order) the allowed platform's own (restricted
        // deployments), the access-state, the pryvServiceInfoUrl query param, or a
        // same-core derivation from the poll URL.
        let svcInfoUrl = query.serviceInfoUrl;
        if (!svcInfoUrl && !state.serviceInfo) {
          svcInfoUrl = deriveServiceInfoUrlFromPollUrl(query.pollUrl!);
        }
        let info: { register?: string; support?: string; api?: string } | null = null;
        if (trustedInfo) {
          info = trustedInfo;
          setServiceInfo(trustedInfo);
        } else if (state.serviceInfo) {
          info = state.serviceInfo as { register?: string; support?: string; api?: string };
          setServiceInfo(info);
        } else if (svcInfoUrl) {
          const r = await fetch(svcInfoUrl, { headers: { Accept: "application/json" } });
          if (cancelled) return;
          info = await r.json();
          setServiceInfo(info);
        }
        registerForLookup(typeof info?.register === "string" ? info.register : null);
        // If the state is already decided (re-open), short-circuit through close_or_redirect.
        if (state.status === "ACCEPTED" || state.status === "REFUSED" || state.status === "ERROR") {
          closeOrRedirect(query.pollUrl!, state, query.cli, closeFallback);
          // Show the complete card at once rather than the sign-in form
          // while the window closes or goes back.
          setRequestDone(true);
        }
      } catch (err: unknown) {
        registerForLookup(null);
        if (cancelled) return;
        // Another browser or device opened this request first: no sign-in
        // form for a request this page could not decide.
        if (isClaimedElsewhere(err)) {
          setDecideBlocked("claimed");
          return;
        }
        // Reloaded after this tab decided the request and the server has
        // since forgotten it: that is completion, not an error.
        if ((err as { status?: number })?.status === 400 && wasRequestDone(query.pollUrl!)) {
          setRequestDone(true);
          return;
        }
        setInitError(err instanceof Error ? err.message : t("consent.errorLoadState"));
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function makeService() {
    // The password goes to this platform: refuse one this deployment does not serve.
    if (restricted && platform == null) throw new PlatformNotAllowedError();
    return new Pryv.Service(svcInfoUrlForFlow ?? "");
  }

  /**
   * After sign-in: offer "who is this for?" when it applies, else go straight
   * to the consent step for the signed-in account. Returns `runCheckApp`'s
   * outcome when it ran ("refused": the register refused the access the app
   * already holds, the error is set), else null.
   */
  async function afterSignIn(
    endpoint: string,
    token: string,
    asUser: string,
    connection: PryvConnection | null,
  ): Promise<CheckOutcome> {
    if (!accessState) return null;
    // Whether the step applies (null: the platform's info could not be read),
    // and the accounts the user controls (null: not listed, or the listing failed).
    let offers: boolean | null = null;
    let listed: Awaited<ReturnType<Delegation["listControlled"]>> | null = null;
    let client: Delegation | null = null;
    // A delegate token cannot open or create the accounts the account it acts
    // for manages (cores from 2.0.0-rc.98: `delegation-chain-not-allowed`).
    let delegateSession = false;
    if (connection) {
      let info: unknown = null;
      try {
        info = await connection.service.info();
      } catch {
        info = null;
      }
      setPlatformInfo(info as ServiceInfoFeatures | null);
      offers = info == null ? null : offersTargets(info as { features?: { delegation?: unknown } }, accessState.actAs);
      if (offers) {
        try {
          delegateSession = isDelegateSession(false, await connection.accessInfo());
        } catch {
          delegateSession = false;
        }
      }
      if (offers && !delegateSession) {
        client = Delegation.fromConnection(connection, { pryv: Pryv });
        const result = await runFlow(() => client!.listControlled());
        listed = result.ok ? result.value : null;
      }
    }
    // See `grantStep`: a failed listing still offers the creation when the app
    // named `actAs` and says why the managed accounts are missing; a single
    // choice (the user's own account) is still shown for that offer; with
    // `managedOnly` the signed-in account is never the answer.
    const step = grantStep({
      offers,
      listed,
      selfUsername: asUser,
      actAs: accessState.actAs,
      managedOnly,
      acting: actingAs != null,
      preferred: actingPreselect,
      delegateSession,
    });
    if (step.kind === "unavailable") {
      setManagedUnavailable(step.cause);
      return null;
    }
    if (step.kind === "choose" && connection && client) {
      setOwner({ username: asUser, endpoint, token, connection, client });
      setListFailed(step.listFailed);
      setTargets(step.targets);
      setSelectedTarget(step.selected);
      // The app named an account the user does not manage yet (or, for a
      // managed account, there is none): the creation form opens at once.
      setCreateOpen(step.createOpen);
      setCreatedNotice(null);
      return null;
    }
    // Never the signed-in account when the app asked for a managed one, whatever
    // the step above concluded.
    if (managedOnly) {
      setManagedUnavailable("list-failed");
      return null;
    }
    return await runCheckApp(endpoint, token, asUser);
  }

  /**
   * An account created from the step (with the user's own session): it is
   * active at birth, so it joins the choices, selected. Nothing continues on
   * its own: the user sees what was created, then presses "Continue for …".
   */
  function onManagedCreated(created: CreatedAccount) {
    setTargets((prev) => {
      if (prev == null) return prev;
      if (prev.some((c) => c.username === created.username)) return prev;
      const added: GrantTarget = { username: created.username, self: false };
      if (created.hostSlug) added.hostSlug = created.hostSlug;
      return [...prev, added];
    });
    setSelectedTarget(created.username);
    setCreateOpen(false);
    setCreatedNotice(t("consent.createManagedCreated", { username: created.username }));
  }

  /** Continue with the account picked in the selector. */
  async function continueWithTarget() {
    if (!owner || !targets) return;
    // With `managedOnly` nothing is granted until a managed account is chosen.
    const target = targets.find((c) => c.username === selectedTarget) ?? (managedOnly ? null : targets[0]);
    if (target == null || (managedOnly && target.self)) return;
    // A failure (or a refusal) once the choice is left brings the person back
    // to it, with the reason: the signed-in account's own credentials again,
    // the delegate token dropped.
    const choices = targets;
    const backToChoice = () => {
      setUsername(owner.username);
      setPersonalToken(owner.token);
      setApiEndpoint(owner.endpoint);
      setGrantFor(null);
      setTargets(choices);
    };
    setBusy(true);
    setError(null);
    try {
      if (target.self) {
        setTargets(null);
        const outcome = await runCheckApp(owner.endpoint, owner.token, owner.username);
        if (outcome === "refused") backToChoice();
        else if (outcome === "not-holder") dropSignIn();
        return;
      }
      const workspace = await openDelegatedWorkspace(owner.client, target.username);
      const hint = delegationHint(target.username, { username: owner.username });
      setUsername(workspace.username);
      setPersonalToken(workspace.token);
      setApiEndpoint(workspace.apiEndpoint);
      setGrantFor(hint);
      setTargets(null);
      const outcome = await runCheckApp(workspace.apiEndpoint, workspace.token, workspace.username, hint);
      if (outcome === "refused") backToChoice();
      else if (outcome === "not-holder") dropSignIn();
    } catch (err: unknown) {
      setError(delegationErrorMessage(err));
      backToChoice();
    } finally {
      setBusy(false);
    }
  }

  /**
   * Check the app's access on the account and go on to the consent step, or
   * hand over an access the app already holds. "refused" when the register
   * refused that access (the error is set): the caller brings the person back
   * to where they came from.
   */
  async function runCheckApp(endpoint: string, token: string, asUser?: string, hint?: DelegationHint): Promise<CheckOutcome> {
    if (!accessState) return null;
    // Forced mode, on the account signed in (its own personal token): one
    // holding no id in the namespace is not the one linked to this id. Said
    // before any invite is accepted or any access minted. One holding an id
    // there goes on, and the register decides (the list cannot say which id).
    // A controlled account is not read here (no personal token for it): the
    // register decides.
    if (forced && externalId != null && hint == null && (await holdingOf(endpoint, token)) === "none") {
      notHolder(asUser ?? username);
      return "not-holder";
    }
    // != null (not !== undefined): the poll state carries explicit `null`s
    // for absent fields, and the check-app schema rejects e.g. clientData:null.
    const checkData = {
      requestingAppId: accessState.requestingAppId || APP_ID,
      requestedPermissions: accessState.requestedPermissions || [],
      ...(accessState.deviceName != null ? { deviceName: accessState.deviceName } : {}),
      ...(accessState.token != null ? { token: accessState.token } : {}),
      ...(accessState.expireAfter != null ? { expireAfter: accessState.expireAfter } : {}),
      ...(accessState.clientData != null ? { clientData: accessState.clientData } : {}),
    };
    const result = await checkAppAccess(endpoint, token, checkData);
    if (result.matchingAccess) {
      // Already authorized: short-circuit through close_or_redirect with the
      // existing access token. On a controlled account, the access is only
      // described as delegated when it was granted through the delegation.
      const reuseHint = hint != null
        ? (isDelegatedChild(result.matchingAccess) ? hint : undefined)
        : hintForAccess(result.matchingAccess, asUser ?? username);
      if (invitesOf(accessState) != null) {
        // The invites still need an answer: show them next to the access the
        // app already holds, and hand that access over after them.
        setReuse({
          access: result.matchingAccess,
          endpoint,
          creatorToken: token,
          asUser,
          hint: reuseHint,
          delegated: hint != null,
        });
        setCheck({ ...result, checkedPermissions: result.matchingAccess.permissions ?? [] });
        return null;
      }
      // `token` here is the signed-in personal token (runCheckApp's own param),
      // used to create the hand-off secret; finalizeAccepted skips shape H when
      // a delegation hint is posted, so a delegated reuse stays inline.
      const refusal = await finalizeAccepted(result.matchingAccess.token, endpoint, asUser, reuseHint, token);
      // Working on a controlled account: drop its delegate token once handed over.
      if (refusal == null && hint != null) setPersonalToken(null);
      if (refusal != null && refusal.errorId === EXTERNAL_ID_MISMATCH) {
        // Not deleted either: the access predates this request.
        noteMismatch(refusal, asUser ?? username);
        return "not-holder";
      }
      if (refusal != null) {
        // The register refused this existing access, or could not verify it.
        // Say so rather than leaving the user on a page that looks stuck.
        // The access is NOT deleted here: it predates this request, so it is
        // not ours to remove.
        setError(consentRefusalMessage(refusal));
        return "refused";
      }
      return null;
    }
    setCheck(result);
    return null;
  }

  /**
   * Post the ACCEPTED state and hand over. Returns the register's answer
   * when it refused, so the caller can undo what it minted; on success it
   * closes the flow and returns null.
   */
  async function finalizeAccepted(
    token: string,
    endpoint: string,
    asUser?: string,
    hint?: DelegationHint,
    creatorToken?: string | null,
    inviteOutcomes?: CmcInviteOutcome[] | null,
  ): Promise<AccessStateUpdateResult | null> {
    if (!accessState || !query.pollUrl) return null;
    const apiEp = buildApiEndpointWithToken(endpoint, token);
    const acceptedUsername = asUser ?? username;
    const externalIdDeclined = await settleExternalId(endpoint, acceptedUsername, hint, creatorToken ?? null);

    // Shape H: when the request asked for shared-secret delivery, is not a
    // consent-form request (the server needs the token to verify the grant),
    // and is not a delegated grant (a delegation-derived token may not create
    // the hand-off secret), this page creates the one-time secret itself with
    // the personal token and posts only the key, so the token never reaches
    // the core that answered the request. Any create failure falls back to
    // inline delivery (shape L), which the server converts or delivers as-is.
    //
    // `creatorToken` is the personal token to create the secret with, passed
    // by the caller from its own scope — NOT read from React state, which the
    // sign-in entry points set in the same tick (a stale null there would
    // silently disable the hand-off on the already-authorized reuse path).
    let handoffKey: string | null = null;
    const wantsHandoff = accessState.credentialHandoff === "shared-secret";
    // Never on a forced external-id request either: the register checks the
    // token against the id's holder before converting it to a hand-off.
    const canShapeH =
      wantsHandoff && accessState.consent == null && !forced && hint == null && creatorToken != null;
    if (canShapeH) {
      try {
        handoffKey = await createHandoffSecret(endpoint, creatorToken as string, {
          requestingAppId: accessState.requestingAppId ?? "app",
          secret: { username: acceptedUsername, token, apiEndpoint: apiEp },
        });
      } catch (e) {
        // Fall back to inline delivery, but leave a trace: a create that keeps
        // failing (e.g. shared secrets disabled) is worth seeing in the console.
        console.warn("credential hand-off secret creation failed; delivering inline:", loggableError(e));
        handoffKey = null;
      }
    }

    const accepted = buildAcceptedState({
      username: acceptedUsername,
      endpoint,
      token,
      apiEndpointWithToken: apiEp,
      handoffKey,
      delegation: hint ?? null,
    });
    // One outcome per consent invite, only when the request carried some.
    if (inviteOutcomes != null) accepted.cmcInvites = inviteOutcomes;
    // Only on a request with an external id, and only when the user said "Not now".
    if (externalIdDeclined) accepted.externalIdDeclined = true;
    let result = await updateAccessState(query.pollUrl, accepted);
    const unavailable = result.errorId;
    if (unavailable === CONSENT_CHECK_UNAVAILABLE || unavailable === EXTERNAL_ID_CHECK_UNAVAILABLE) {
      // The server could not verify the grant (or, in forced mode, who holds
      // the external id), which says nothing about the access. Give it one
      // more chance before treating this as a failure.
      await new Promise((resolve) => setTimeout(resolve, 1200));
      try {
        result = await updateAccessState(query.pollUrl, accepted);
      } catch {
        // A retry that cannot even reach the register is still a refusal to
        // hand over: report it like one, so the caller cleans up the access
        // it minted rather than letting the throw skip that.
        result = { status: 503, errorId: unavailable, reason: "retry-failed" };
      }
    }
    if (result.status >= 400) {
      // The caller still cleans up and logs; the card replaces the page.
      blockedDecision(result);
      return result;
    }
    markRequestDone(query.pollUrl);
    // The delegate token has done its job: drop it before handing over.
    if (grantFor != null || hint != null) setPersonalToken(null);
    closeOrRedirect(query.pollUrl, { ...accessState, ...accepted }, query.cli, acceptFallback);
    return null;
  }

  /**
   * Before the ACCEPTED post: when the request carries an external id that no
   * account holds, ask whether to link it to the account signed in, and claim
   * it on "Link". True when the user declined ("Not now"), for
   * `externalIdDeclined`. Nothing is asked when an account already holds the
   * id, or when the access is granted on another account than the one signed
   * in (the claim takes that account's own personal token). A lookup that
   * could not tell (no register URL, network error, rate limit) still asks:
   * the claim decides, and a refusal is explained in the dialog. Asked once
   * per account: a retried accept as the same account reuses the answer.
   */
  async function settleExternalId(
    endpoint: string,
    asUser: string,
    hint: DelegationHint | undefined,
    personal: string | null,
  ): Promise<boolean> {
    // Forced mode has no confirmation step: the id is never claimed here.
    if (externalId == null || externalId.mode === "forced" || externalIdLookup.current == null) return false;
    const remembered = externalIdAnswer.current;
    if (remembered != null && remembered.username.toLowerCase() === asUser.toLowerCase()) {
      return remembered.answer === "declined";
    }
    const onAnotherAccount =
      hint != null ||
      grantFor != null ||
      (owner != null && owner.username.toLowerCase() !== asUser.toLowerCase());
    if (onAnotherAccount || personal == null) return false;
    if ((await externalIdLookup.current) === "claimed") return false;
    const id = externalId;
    const answer = await askExternalIdLink({
      label: id.label,
      username: asUser,
      claim: () => claimExternalId(endpoint, personal, id),
    });
    externalIdAnswer.current = { username: asUser, answer };
    return answer === "declined";
  }

  /**
   * Forced mode: `who` is not the account linked to the request's id. The
   * sign-in form comes first from now on, saying so; the stored session is
   * kept as it is (other requests may use it).
   */
  function notHolder(who: string) {
    setRefusedHolder(who);
    setError(externalId != null ? t("externalId.notHolder", { username: who, label: externalId.label }) : null);
  }

  /**
   * The register answered `external-id-mismatch`: `not-holder` is said as the
   * page's own finding; `token-invalid` (the credential does not belong to the
   * account named) gets the generic refusal.
   */
  function noteMismatch(refusal: AccessStateUpdateResult, who: string) {
    if (refusal.reason === "token-invalid") {
      setRefusedHolder(who);
      setError(t("consent.refusalMismatch"));
      return;
    }
    notHolder(who);
  }

  /**
   * Forget the in-page sign-in (tokens, check, choices; never the stored
   * session), so the page shows the sign-in form again.
   */
  function dropSignIn() {
    setPersonalToken(null);
    setApiEndpoint(null);
    setCheck(null);
    setReuse(null);
    setTargets(null);
    setOwner(null);
    setGrantFor(null);
    setSelectedTarget(null);
    setCreateOpen(false);
    setInviteViews([]);
    setInviteDecisions([]);
  }

  /**
   * What to tell the user when the register refused the grant (see
   * `consentRefusalText`). The core's own message goes to the console, as
   * text, never to the page.
   */
  function consentRefusalMessage(result: AccessStateUpdateResult): string {
    console.warn(refusalLogLine(result));
    const text = consentRefusalText(result);
    return t(text.key, text.values);
  }

  /**
   * A decision the core refused for want of the decide proof
   * (lib/decideProof): the request is still pending, and this page cannot
   * decide it. `invalid-decide-verifier`: it is bound to another page session,
   * or this one lost its verifier. `decide-proof-required`: the core takes
   * decisions only from a page that claimed the request. Shows the matching
   * card in place of the flow; true when it did.
   */
  function blockedDecision(result: AccessStateUpdateResult): boolean {
    if (result.errorId === INVALID_DECIDE_VERIFIER) {
      setDecideBlocked("claimed");
      return true;
    }
    if (result.errorId === DECIDE_PROOF_REQUIRED) {
      setDecideBlocked("proof-required");
      return true;
    }
    return false;
  }

  /**
   * The credentials an invite is answered with: `for: 'target'` with the
   * delegate token on the account the access is granted for, when there is
   * one; otherwise the person's own (the owner's while granting for a
   * controlled account, since `personalToken` then holds the delegate token).
   * `asTarget` says whether the target account was used.
   */
  function inviteCredentials(i: number): { credentials: { endpoint: string; token: string } | null; asTarget: boolean } {
    if (invites == null || !apiEndpoint || !personalToken) return { credentials: null, asTarget: false };
    const own = grantFor != null
      ? (owner != null ? { endpoint: owner.endpoint, token: owner.token } : null)
      : { endpoint: apiEndpoint, token: personalToken };
    const asTarget = invitesAsTarget(i);
    return { credentials: asTarget ? { endpoint: apiEndpoint, token: personalToken } : own, asTarget };
  }

  /** Whether invite `i` applies to the account the access is granted for (a controlled one), see `inviteCredentials`. */
  function invitesAsTarget(i: number): boolean {
    return invites != null && invites[i].for === "target" && grantFor != null;
  }

  /**
   * Answer every declined invite that can be answered (offer read, scope
   * known) with a refusal, as `/cmc-accept`'s Decline does, so the requester
   * is told rather than left waiting. Best-effort: a refusal that cannot be
   * sent is logged, and the outcome stays `{ declined: true }`.
   */
  async function refuseDeclinedInvites(): Promise<void> {
    if (invites == null) return;
    for (let i = 0; i < invites.length; i++) {
      if (decisions[i] !== "decline" || refusalsSent.has(i)) continue;
      const scope = inviteViews[i]?.scope;
      const { credentials } = inviteCredentials(i);
      // Unreadable or without a scope: nothing to answer with.
      if (scope == null || credentials == null) continue;
      try {
        const conn = new Pryv.Connection(buildApiEndpointWithToken(credentials.endpoint, credentials.token));
        await cmc.refuseInvite(conn, invites[i].capabilityUrl, { scopeStreamId: scope });
        setRefusalsSent((prev) => new Set(prev).add(i));
      } catch (err: unknown) {
        console.warn("auth: could not send a consent invite's refusal:", loggableError(err));
      }
    }
  }

  /**
   * The approved invites whose offer requires a verified email, when the
   * account they are answered with has none any more: read again right before
   * anything is written, since the proof may be older than this page.
   */
  async function approvedWithoutProof(): Promise<number[]> {
    const approved = (invites ?? []).map((_, i) => i).filter((i) => decisions[i] === "approve" && inviteRequiresProof(i));
    const reads = new Map<string | null, Promise<boolean>>();
    const proved = await Promise.all(
      approved.map((i) => {
        const endpoint = inviteEmailEndpoint(i);
        const read = reads.get(endpoint) ?? email.recheck(endpoint);
        reads.set(endpoint, read);
        return read;
      }),
    );
    return approved.filter((_, n) => !proved[n]);
  }

  /** Back to the person: invites that need a verified email first are to be decided again. */
  function undecide(indices: readonly number[]) {
    setInviteDecisions((prev) => prev.map((d, j) => (indices.includes(j) ? null : d)));
  }

  /**
   * Accept the approved consent invites and return one outcome per invite in
   * the request's order: mandatory ones first, and among them those whose offer
   * requires a verified email (see `acceptOrder`). A mandatory invite that
   * cannot be accepted refuses the request instead: "refused", nothing
   * granted. One refused for want of a verified email, with nothing accepted
   * yet, leaves the person on the page to verify it: "stay".
   * `for: 'target'` invites are accepted on the account the access is granted
   * for, with the delegate token; without such an account, with the person's
   * own token, and the outcome says so.
   */
  async function acceptInvites(): Promise<CmcInviteOutcome[] | "refused" | "stay"> {
    // Unreachable (accept() checks the same), but an empty list would be
    // refused by the core: take the refusal path rather than post it.
    if (invites == null || !apiEndpoint || !personalToken) return "refused";
    // A consent already given is reported from the grant in place; nothing is written.
    const outcomes: Array<CmcInviteOutcome | null> = invites.map((invite, i) => {
      if (decisions[i] === "decline") return { declined: true };
      const given = decisions[i] === "given" ? inviteViews[i]?.given : null;
      return given != null ? givenOutcome(given, invite.for === "target" && !invitesAsTarget(i)) : null;
    });
    const order = acceptOrder(invites, decisions, inviteRequiresProof);
    // Set once an accept went through (or may have: the wait for it ended).
    let acceptedAny = false;
    // Every invite must end with an outcome: one that is neither declined,
    // given nor to be accepted stops the flow before anything is written.
    if (outcomes.some((o, i) => o == null && !order.includes(i))) throw new Error(t("consent.errorCouldNotAccept"));
    // Declined invites are answered first, before any accept or grant.
    await refuseDeclinedInvites();
    for (const i of order) {
      const invite = invites[i];
      const { credentials, asTarget } = inviteCredentials(i);
      try {
        const scope = inviteViews[i]?.scope;
        if (credentials == null || scope == null) throw new Error("cmc-invite-not-acceptable");
        const conn = new Pryv.Connection(buildApiEndpointWithToken(credentials.endpoint, credentials.token));
        // Reach is asked by the offer and left on by the person, or not sent at all.
        const withReach = !reachOff.has(i) && offerAsksReach(inviteViews[i]?.offer);
        // The grant's name on the accepting account, when the request gave one (as `/cmc-accept` does).
        const res = await cmc.acceptInvite(
          withReachOnAccept(conn, withReach),
          invite.capabilityUrl,
          acceptOptsWithReach(
            { scopeStreamId: scope, ...(invite.accessName != null ? { accessName: invite.accessName } : {}) },
            withReach,
          ),
        );
        acceptedAny = true;
        outcomes[i] = acceptedOutcome(res, invite.for === "target" && !asTarget);
      } catch (err: unknown) {
        // Named after the account that answered (see `inviteCredentials`). No
        // "Switch account" here: a refused mandatory invite ends the request.
        // A name outside the current username rule (a legacy account) is left
        // out on purpose: the sentence then reads without it.
        const answering = asTarget || owner == null ? username : owner.username;
        const failure = inviteFailure(err, t("cmc.errorCouldNotApprove"), {
          username: isValidUsername(answering) ? answering : null,
        });
        if (failure.reason === VERIFIED_EMAIL_REQUIRED && invite.mandatory && !acceptedAny) {
          // Nothing was accepted: the person can verify the address here, then
          // approve again (the link stays usable).
          setError(failure.message);
          setRefusedUnverified((prev) => new Set(prev).add(i));
          undecide([i]);
          await email.recheck(inviteEndpoint(i));
          return "stay";
        }
        if (failure.reason === cmcErrorIds.CAPABILITY_TIMEOUT) acceptedAny = true;
        // A wait that ended before the platform recorded the outcome is not a
        // failure: the accept usually completes moments later. Reported, and
        // the requester learns the truth from its inbox.
        if (invite.mandatory && failure.reason !== cmcErrorIds.CAPABILITY_TIMEOUT) {
          setError(t("consent.inviteMandatoryFailed", { reason: failure.message }));
          await refuseWith(
            MANDATORY_CONSENT_FAILED,
            "A consent invite the app marked as mandatory could not be accepted (invite " +
              (i + 1) + ": " + boundedReason(failure.reason) + ")",
          );
          return "refused";
        }
        outcomes[i] = { reason: boundedReason(failure.reason) };
      }
    }
    const answered = outcomes.filter((o): o is CmcInviteOutcome => o != null);
    if (answered.length !== invites.length) throw new Error(t("consent.errorCouldNotAccept"));
    return answered;
  }

  /**
   * Read the request again right before Accept writes anything (an access
   * deleted, created or updated, a consent invite answered, an external id
   * claimed). The consent screen may have stayed open past the request's life,
   * or another page may have answered it; writing first and learning it from
   * the ACCEPTED post would leave the app without the access it held. A
   * request that is gone (4xx: expired, unknown key) or no longer pending is
   * said, and nothing is written; one another page session claimed shows that
   * card. A read that fails (network, 5xx) writes nothing either: the user can
   * try again. True when the request is still pending.
   *
   * It is the read the page loaded with, so it sends the challenge this page's
   * claim is bound to: the core echoes it again (the same claim, never a 409),
   * and the decision that follows still carries the verifier.
   */
  async function stillPending(pollUrl: string): Promise<boolean> {
    let current: AccessState;
    try {
      current = await loadAccessState(pollUrl);
    } catch (err: unknown) {
      if (isClaimedElsewhere(err)) {
        setDecideBlocked("claimed");
      } else if (err instanceof AccessStateLoadError && err.status >= 400 && err.status < 500) {
        setError(t("consent.refusalExpired"));
      } else {
        console.warn("auth: could not read the request again before accepting:", loggableError(err));
        setError(t("consent.errorUnreachable"));
      }
      return false;
    }
    if (current?.status !== "NEED_SIGNIN") {
      setError(t("consent.alreadyAnswered"));
      return false;
    }
    return true;
  }

  async function accept() {
    if (!accessState || !apiEndpoint || !personalToken || !check || !query.pollUrl) return;
    if (invites != null && !allDecided(decisions, invites.length)) return;
    setFinishing("accept");
    setError(null);
    // Once the outcome is handed over, the buttons stay disabled: the window
    // is closing, going back to the app, or about to show the complete card.
    let handedOver = false;
    try {
      // Before anything is written: is the request still there to accept?
      if (!(await stillPending(query.pollUrl))) return;
      // Decide: a declined mandatory invite refuses the whole request before
      // anything is written (no invite accepted, no access created).
      if (invites != null && declinedMandatory(invites, decisions) >= 0) {
        // Every declined requester is told no; nothing is accepted or granted.
        await refuseDeclinedInvites();
        await refuseWith(
          REFUSED_MANDATORY_CONSENT,
          "The user declined a consent invite the app marked as mandatory",
        );
        handedOver = true;
        return;
      }
      // With a consent form the user's ticks decide what is minted; locked
      // rows are always in. Without one, the whole checked set is minted,
      // exactly as before.
      const permissions = (
        consentForm != null
          ? grantedPermissions(entries, grantedFlags)
          : check.checkedPermissions || []
      ) as Permission[];
      if (reuse == null && consentForm != null && permissions.length === 0) {
        // Granting nothing is a refusal; the server would say so anyway.
        setError(t("consent.errorTickOne"));
        setFinishing(null);
        return;
      }
      // Accept: every approved invite, before the app access is written.
      let inviteOutcomes: CmcInviteOutcome[] | null = null;
      if (invites != null) {
        const unproved = await approvedWithoutProof();
        if (unproved.length > 0) {
          setError(t("cmc.acceptVerifiedEmailRequired"));
          undecide(unproved);
          return;
        }
        const answered = await acceptInvites();
        if (answered === "stay") return;
        if (answered === "refused") {
          handedOver = true;
          return;
        }
        inviteOutcomes = answered;
      }
      // Grant: the access the app already holds is handed over as it is.
      if (reuse != null) {
        const refusal = await finalizeAccepted(
          reuse.access.token, reuse.endpoint, reuse.asUser, reuse.hint, reuse.creatorToken, inviteOutcomes,
        );
        handedOver = refusal == null;
        if (refusal == null && reuse.delegated) setPersonalToken(null);
        // Not deleted on a refusal: it predates this request.
        if (refusal != null && refusal.errorId === EXTERNAL_ID_MISMATCH) {
          noteMismatch(refusal, reuse.asUser ?? username);
          dropSignIn();
        } else if (refusal != null) {
          setError(consentRefusalMessage(refusal));
        }
        return;
      }
      const mismatching = check.mismatchingAccess;
      const updateInPlace = updatesInPlace(mismatching, accessState, grantFor?.delegate.username ?? null);
      let access: AppAccess;
      if (mismatching != null && updateInPlace) {
        access = await updateAppAccess(apiEndpoint, personalToken, mismatching.id, {
          permissions,
          ...(accessState.deviceName != null ? { deviceName: accessState.deviceName } : {}),
          // Mirror the request: no expireAfter means no expiry.
          ...(accessState.expireAfter != null ? { expireAfter: accessState.expireAfter } : { expires: null }),
        });
        // The core versions an updated access: its id is now `<base>:<serial>`
        // and the previous one is stale (409 on another update). A second
        // Accept after a refusal must update the access as it now is. Fields
        // the answer leaves out (a token not shown) are kept from before.
        const updated: AppAccess = { ...mismatching, ...access };
        access = updated;
        setCheck((prev) => (prev != null ? { ...prev, mismatchingAccess: updated } : prev));
      } else {
        if (mismatching != null) {
          await deleteAppAccess(apiEndpoint, personalToken, mismatching.id);
          // Gone: a second Accept after a refusal creates afresh instead of
          // deleting it again.
          setCheck((prev) => (prev != null ? { ...prev, mismatchingAccess: null } : prev));
        }
        access = await createAppAccess(apiEndpoint, personalToken, {
          permissions,
          name: accessState.requestingAppId || APP_ID,
          type: "app",
          ...(accessState.deviceName != null ? { deviceName: accessState.deviceName } : {}),
          ...(accessState.token != null ? { token: accessState.token } : {}),
          ...(accessState.expireAfter != null ? { expireAfter: accessState.expireAfter } : {}),
          ...(accessState.clientData != null ? { clientData: accessState.clientData } : {}),
        });
      }
      // An access written with the delegate token carries the lineage
      // marker, so the hint is read from the access the server returned.
      // `personalToken` (guarded above) creates the hand-off secret on the
      // signed-in account; skipped for a delegated grant by the hint gate.
      const refusal = await finalizeAccepted(
        access.token, apiEndpoint, undefined, grantFor ?? hintForAccess(access, username), personalToken, inviteOutcomes,
      );
      handedOver = refusal == null;
      if (refusal != null) {
        // A freshly created access was minted before the register was told,
        // so a refusal leaves one the app will never receive: remove it
        // rather than leave an orphan in the account's connected apps. An
        // updated access predates this request and is not ours to remove.
        if (!updateInPlace) {
          try {
            await deleteAppAccess(apiEndpoint, personalToken, access.id);
          } catch {
            /* the account can still revoke it from Connected apps */
          }
        }
        if (refusal.errorId === EXTERNAL_ID_MISMATCH) {
          // Forced mode: not the account linked to the id. Back to the
          // sign-in form, the stored session kept as it is.
          // On a managed grant `username` is already the controlled account
          // (set when the target was chosen), so the notice names it.
          noteMismatch(refusal, username);
          dropSignIn();
        } else {
          setError(consentRefusalMessage(refusal));
        }
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t("consent.errorCouldNotAccept"));
    } finally {
      if (!handedOver) setFinishing(null);
    }
  }

  async function refuse() {
    if (!accessState || !query.pollUrl) return;
    setFinishing("refuse");
    setError(null);
    await refuseWith("REFUSED_BY_USER", "The user refused to give access to the requested permissions");
  }

  /** Cancel when the app needs a managed account and none can be used: REFUSED, naming the cause. */
  async function refuseManagedUnavailable(cause: ManagedUnavailableCause) {
    if (!accessState || !query.pollUrl) return;
    setFinishing("refuse");
    setError(null);
    const why: Record<ManagedUnavailableCause, string> = {
      "delegation-off": "acting for another account is not available on this platform",
      "info-unreadable": "the platform's information could not be read",
      "list-failed": "the accounts the user manages could not be listed",
      none: "the user manages no active account, and none can be created from this session",
      "delegate-session": "the session acts for an account through a delegation and cannot act for the accounts that account manages",
    };
    await refuseWith(MANAGED_ACCOUNT_UNAVAILABLE, "The app asked for an account the user manages, and none can be used: " + why[cause]);
  }

  /** Post REFUSED with this reason and hand over (close, go back, or the complete card). */
  async function refuseWith(reasonId: string, message: string) {
    if (!accessState || !query.pollUrl) return;
    const refused: Partial<AccessState> = {
      status: "REFUSED",
      reasonId,
      message,
    };
    try {
      const result = await updateAccessState(query.pollUrl, refused);
      if (blockedDecision(result)) {
        // Not decided: nothing to hand over, the card says what to do.
        console.warn(refusalLogLine(result));
        return;
      }
      markRequestDone(query.pollUrl);
    } catch {
      /* close anyway per legacy contract */
    }
    // Handed over: the buttons stay disabled (`finishing` is not cleared)
    // while the window closes, goes back to the app or shows the complete card.
    closeOrRedirect(query.pollUrl, { ...accessState, ...refused }, query.cli, closeFallback);
  }

  if (initError) {
    return (
      <Card>
        <h1 className="mb-2 text-2xl">{t("consent.title")}</h1>
        <Alert>{initError}</Alert>
      </Card>
    );
  }

  // The way back to the app stays in the header (Layout's back link).
  if (decideBlocked != null) {
    return (
      <Card>
        <h1 className="mb-2 text-2xl">{t("consent.title")}</h1>
        <Alert tone="warning">
          <span data-testid="decide-blocked">
            {t(decideBlocked === "claimed" ? "consent.claimedElsewhere" : "consent.decideProofRequired")}
          </span>
        </Alert>
      </Card>
    );
  }

  if (requestDone) {
    return (
      <Card>
        <h1 className="mb-2 text-2xl">{t("consent.title")}</h1>
        {/* Why the request ended refused, when the page ended it (a required consent invite failed). */}
        {error && <Alert>{error}</Alert>}
        <p className="text-sm">{t("consent.requestComplete")}</p>
      </Card>
    );
  }

  if (!accessState) {
    return (
      <Card>
        <h1 className="mb-2 text-2xl">{t("consent.title")}</h1>
        <p className="text-sm text-muted">{t("consent.loading")}</p>
      </Card>
    );
  }

  // The app needs an account the user manages and none can be used here:
  // say why; the user can only cancel (nothing is granted on their own account).
  if (managedUnavailable != null) {
    const appName = <bdi>{requester.name}</bdi>;
    const causeKey: Record<ManagedUnavailableCause, string> = {
      "delegation-off": "consent.managedUnavailableDelegationOff",
      "info-unreadable": "consent.managedUnavailableInfoUnreadable",
      "list-failed": "consent.managedUnavailableListFailed",
      none: "consent.managedUnavailableNone",
      "delegate-session": "consent.managedUnavailableDelegateSession",
    };
    return (
      <Card>
        <h1 className="mb-2 text-2xl">{t("consent.title")}</h1>
        <p className="mb-2 text-sm">{tNodes("consent.managedUnavailable", { app: <strong>{appName}</strong> })}</p>
        {/* Can be the first screen of this page load: a declared name carries its note. */}
        {declared && <RequesterNote appId={requester.appId as string} className="mb-2" />}
        <Alert tone="info">{t(causeKey[managedUnavailable])}</Alert>
        <Button
          variant="ghost"
          type="button"
          onClick={() => void refuseManagedUnavailable(managedUnavailable)}
          disabled={finishing !== null}
          className="mt-3"
        >
          {t("common.cancel")}
        </Button>
      </Card>
    );
  }

  // "Who is this for?": the signed-in account, or an account it controls.
  if (targets != null && owner != null) {
    const appName = <bdi>{requester.name}</bdi>;
    // The account the app named, when not a choice; not said of the signed-in
    // account itself (left out with `managedOnly`, not "an account you can act for").
    const named = unavailableActAs(targets, accessState.actAs);
    const unavailable = named !== owner.username ? named : null;
    // Creation is offered when the app named `actAs` or asked for a managed
    // account, and never from a session acting for another account: the new
    // account's delegate is the user.
    const offersCreation = offersCreationFor(accessState.actAs, managedOnly, actingAs != null);
    // Just registered in this window (and still signed in as that account):
    // say so and what comes next, until an account is created here (its own
    // notice then takes over).
    const registeredNotice =
      justRegistered != null &&
      createdNotice == null &&
      owner.username.toLowerCase() === justRegistered.toLowerCase();
    // The "create" variant already says to create their account below.
    const registeredCreate = registeredNotice && offersCreation && targets.length === 0;
    return (
      <Card>
        <h1 className="mb-2 text-2xl">
          {tNodes("consent.grantHeading", { app: <strong>{appName}</strong> })}
        </h1>
        {/* Can be the first screen of this page load (auto-continue after a
            registration or the sign-in gate): a declared name carries its note. */}
        {declared && <RequesterNote appId={requester.appId as string} className="mb-2" />}
        {managedOnly && (
          <p className="mb-3 text-sm" data-testid="grant-managed-only">
            {tNodes("consent.grantManagedOnly", { app: <strong>{appName}</strong> })}
          </p>
        )}
        {registeredNotice && (
          <Alert tone="success">
            <span data-testid="grant-registered">
              {tNodes(
                registeredCreate ? "consent.registeredNextCreate" : "consent.registeredNextChoose",
                { username: <strong>{justRegistered}</strong>, app: <strong>{appName}</strong> },
              )}
            </span>
          </Alert>
        )}
        {listFailed ? (
          <Alert tone="info">{t(managedOnly ? "consent.grantListFailedManaged" : "consent.grantListFailed")}</Alert>
        ) : unavailable != null && (
          <Alert tone="info">
            {tNodes("consent.grantUnavailable", { username: <strong>{unavailable}</strong> })}
          </Alert>
        )}
        {targets.length === 0 && !listFailed && !registeredCreate && (
          <p className="mb-3 text-sm text-muted">{t("consent.grantManagedNone")}</p>
        )}
        {targets.length > 0 && <fieldset className="mb-4 space-y-2">
          <legend className="sr-only">{t("consent.grantLegend")}</legend>
          {targets.map((choice) => (
            <label key={choice.username} className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="grant-target"
                value={choice.username}
                checked={selectedTarget === choice.username}
                onChange={() => setSelectedTarget(choice.username)}
              />
              <strong>{choice.username}</strong>
              <span className="text-muted">{choice.self ? t("consent.grantTargetSelf") : t("consent.grantTargetVia", { username: owner.username })}</span>
            </label>
          ))}
        </fieldset>}
        {createdNotice && <Alert tone="success">{createdNotice}</Alert>}
        {offersCreation && (
          <div className="mb-4">
            <button
              type="button"
              aria-expanded={createOpen}
              aria-controls="grant-create-managed"
              onClick={() => setCreateOpen(!createOpen)}
              className="inline-flex items-center gap-1 text-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {createOpen ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
              {t("consent.createManagedToggle")}
            </button>
            {createOpen && (
              <div id="grant-create-managed" className="mt-3">
                <CreateManagedAccount
                  connection={owner.connection}
                  client={owner.client}
                  reload={async () => {}}
                  onNotice={setCreatedNotice}
                  onCreated={(_msg, created) => onManagedCreated(created)}
                  initialUsername={creationPrefill(targets, accessState.actAs, owner.username) ?? undefined}
                  embedded
                />
              </div>
            )}
          </div>
        )}
        {error && <Alert>{error}</Alert>}
        {selectedTarget == null && targets.length > 0 && (
          <p id="grant-choose-hint" className="mb-3 text-sm text-muted">{t("consent.grantChooseManaged")}</p>
        )}
        <Button
          type="button"
          onClick={() => void continueWithTarget()}
          disabled={busy || selectedTarget == null}
          aria-describedby={selectedTarget == null && targets.length > 0 ? "grant-choose-hint" : undefined}
        >
          {busy
            ? t("consent.checking")
            : selectedTarget != null
              ? t("consent.continueFor", { username: selectedTarget })
              : t("consent.continue")}
        </Button>
        <Button variant="ghost" type="button" onClick={() => void refuse()} disabled={busy || finishing !== null} className="mt-3">
          {t("common.cancel")}
        </Button>
      </Card>
    );
  }

  // Permissions panel — visible after sign-in (+ MFA) when check-app returns
  // checkedPermissions and no matchingAccess short-circuited the flow.
  //
  // Two shapes meet here. Without a consent form the legacy grammar applies
  // and every entry renders locked (accept or deny the lot). With one, the
  // rows carry the app's annotations and behave exactly as on the OAuth2
  // screen: mandatory rows locked, opt-in rows open unticked.
  if (check && check.checkedPermissions) {
    const consentMsg = consentMessage(accessState.clientData);
    const returnHost = returnUrlHost(accessState, query.cli);
    // An access the app already holds is shown as it is, all rows locked.
    const panelEntries = reuse != null
      ? consentEntries(
          withRequestedNames(reuse.access.permissions as OfferPermission[], accessState.requestedPermissions),
          { labelFor },
        )
      : entries;
    const panelChoice = allowsChoice && reuse == null;
    const invitesPending = invites != null && !allDecided(decisions, invites.length);
    const decide = (i: number, d: InviteDecision | null) =>
      setInviteDecisions((prev) => prev.map((v, j) => (j === i ? d : v)));

    /**
     * The invite blocks by account: when the request went through "who is
     * this for?", the signed-in account's consents, then those of the account
     * the access is granted for, each under one heading. Display only: every
     * decision and outcome stays indexed by the invite's position in the
     * request.
     */
    const inviteGroups = (): Array<{ key: "self" | "target"; title: string | null; indices: number[] }> => {
      if (invites == null) return [];
      const all = invites.map((_, i) => i);
      if (owner == null) return [{ key: "self", title: null, indices: all }];
      return [
        {
          key: "self" as const,
          title: t("cmc.groupForSelf", { username: owner.username }),
          indices: all.filter((i) => !invitesAsTarget(i)),
        },
        {
          key: "target" as const,
          title: t("cmc.groupForManaged", { username }),
          indices: all.filter((i) => invitesAsTarget(i)),
        },
      ].filter((g) => g.indices.length > 0);
    };

    const renderInvite = (i: number, inGroup: boolean) => {
      if (invites == null) return null;
      const invite = invites[i];
      const view = inviteViews[i];
      const decision = decisions[i];
      const Heading = inGroup ? "h3" : "h2";
      return (
        <section
          key={i}
          data-testid="cmc-invite"
          aria-labelledby={`cmc-invite-${i}-heading`}
          className={inGroup ? "mt-3 border-t border-divider pt-3" : "mt-4 border-t border-divider pt-4"}
        >
          <CmcOfferBlock
            heading={
              <Heading id={`cmc-invite-${i}-heading`} className="mb-2 text-base font-semibold">
                {t("cmc.inviteTitle")}
                <span
                  data-testid="cmc-invite-badge"
                  className="ml-2 rounded border border-divider px-1.5 py-0.5 align-middle text-xs font-normal text-muted"
                >
                  {invite.mandatory ? t("cmc.badgeRequired") : t("cmc.badgeOptional")}
                </span>
              </Heading>
            }
            mandatory={invite.mandatory === true}
            offer={view?.offer ?? null}
            loading={view?.loading ?? true}
            error={view?.error != null ? { message: view.error, tone: "danger" } : null}
            labelFor={labelFor}
            busy={null}
            disabled={finishing !== null || view == null || view.loading}
            approveDisabled={view?.offer == null || view.scope == null || inviteGated(i)}
            onApprove={() => decide(i, "approve")}
            onDecline={() => decide(i, "decline")}
            decided={decision === "approve" || decision === "decline" ? decision : null}
            onChange={refusalsSent.has(i) ? undefined : () => decide(i, null)}
            reach={!reachOff.has(i)}
            onReachChange={(on) =>
              setReachOff((prev) => {
                const next = new Set(prev);
                if (on) next.delete(i);
                else next.add(i);
                return next;
              })
            }
            given={
              view?.given != null
                ? view.given.created != null
                  ? t("cmc.inviteAlreadyGivenOn", { date: formatSince(view.given.created) })
                  : t("cmc.inviteAlreadyGiven")
                : null
            }
            notice={emailNotice(
              inviteEmailEndpoint(i),
              invitesAsTarget(i) ? username : null,
              view?.offer?.requester.username
                ? `${view.offer.requester.username}@${view.offer.requester.host}`
                : t("cmc.unidentifiedRequester"),
              inviteRequiresProof(i),
              invite.mandatory,
            )}
          />
        </section>
      );
    };

    return (
      <Card>
        {registeredNotLinked && externalId != null && (
          <Alert tone="info">
            <span data-testid="external-id-not-linked">
              {t("externalId.registeredNotLinked", { label: externalId.label })}
            </span>
          </Alert>
        )}
        <ConsentPanel
          app={{
            name: requester.name,
            icon: requester.icon,
            description: requester.description,
          }}
          appNote={
            <>
              {/* A declared name: the app's claim, with its raw id. */}
              {declared && <RequesterNote appId={requester.appId as string} className="mb-2" />}
              {/* Where the answer sends the browser: the request's own returnURL,
                  which is followed whatever the operator's return policy says. */}
              {returnHost != null && (
                <p data-testid="consent-return-host" className="mb-2 text-xs text-muted break-all">
                  {tNodes("consent.returnsTo", { host: <strong>{returnHost}</strong> })}
                </p>
              )}
            </>
          }
          consentText={
            <>
              {requester.purpose != null && (
                <RequesterPurpose app={requester.name} purpose={requester.purpose} className="mb-2" />
              )}
              {consentMsg != null && (
                // The app's own explanation comes before the technical breakdown.
                // Untrusted text: MarkdownLite builds React elements, never innerHTML.
                // Framed and captioned so the app's words never read as the platform's.
                // Shown in full at body size: it is read before Continue.
                <div className="mb-3">
                  <div className="mb-1 text-sm text-muted">{t("consent.appMessageCaption")}</div>
                  <div
                    data-testid="consent-message"
                    className="rounded border border-divider p-3 text-base"
                  >
                    <MarkdownLite text={consentMsg} />
                  </div>
                </div>
              )}
            </>
          }
          entries={panelEntries}
          flags={panelChoice ? grantedFlags : undefined}
          onToggle={
            panelChoice
              ? (i, checked) => setGrantedFlags(grantedFlags.map((f, j) => (j === i ? checked : f)))
              : undefined
          }
          choiceHint={
            panelChoice && (
              <p className="mb-2 text-sm text-muted">
                {t("consent.choiceHint")}
              </p>
            )
          }
          expireAfterSeconds={reuse != null ? null : accessState.expireAfter ?? null}
          mismatchWarning={
            reuse != null ? t("consent.alreadyGranted") : check.mismatchingAccess ? (
              updatesInPlace(check.mismatchingAccess, accessState, grantFor?.delegate.username ?? null)
                ? t("consent.mismatchWillUpdate")
                : t("consent.mismatchWillReplace")
            ) : undefined
          }
          afterList={emailNotice(
            rowsEmailEndpoint,
            grantFor != null ? username : null,
            requester.name,
          )}
          busy={finishing}
          acceptDisabled={invitesPending || email.adding}
          labels={invites != null ? { accept: t("consent.continue") } : undefined}
          onAccept={() => void accept()}
          onRefuse={() => void refuse()}
        >
          {invites != null && (
            <div className="mb-4">
              {inviteGroups().map((group) => {
                const blocks = group.indices.map((i) => renderInvite(i, group.title != null));
                if (group.title == null) return blocks;
                return (
                  <section
                    key={group.key}
                    data-testid="cmc-invite-group"
                    data-for={group.key}
                    aria-labelledby={`cmc-group-${group.key}`}
                    className="mt-4 border-t border-divider pt-4"
                  >
                    <h2 id={`cmc-group-${group.key}`} className="mb-1 text-base font-semibold">
                      {group.title}
                    </h2>
                    {blocks}
                  </section>
                );
              })}
              {invitesPending && (
                <p className="mt-4 text-sm text-muted" data-testid="cmc-invites-pending">
                  {t("consent.invitesPending")}
                </p>
              )}
            </div>
          )}
          {error && <Alert>{error}</Alert>}
        </ConsentPanel>
      </Card>
    );
  }

  // On the sign-in steps below: an account already holds the request's
  // external id. Said, never which one.
  const claimedNotice = externalId != null && externalIdStatus === "claimed" ? (
    <Alert tone="info">
      <span data-testid="external-id-claimed">{t("externalId.claimedNotice", { label: externalId.label })}</span>
    </Alert>
  ) : null;

  // The stored session's account, as the page knows it, and the external id:
  // - a known non-holder (its own list has no id in the namespace; in hint
  //   mode only when an account holds the id) gets the sign-in form first;
  // - in forced mode, so does an account the page or the register refused.
  const storedIsRefused =
    refusedHolder != null && knownUsername != null && refusedHolder.toLowerCase() === knownUsername.toLowerCase();
  const knownNonHolder = storedUsable && readsStoredHolding && storedHolding === "none";
  const formFirst = knownNonHolder || (forced && refusedHolder != null);
  // "Continue as X instead" under the form: never, in forced mode, for an
  // account known not to be the one linked (the register would refuse it).
  const continueInsteadBlocked = forced && (storedHolding === "none" || storedIsRefused);
  // Forced mode, on the sign-in form: who this request is for.
  const forcedNotice = forced && externalId != null ? (
    <Alert tone="info">
      <span data-testid="external-id-switch">{t("externalId.switchNotice", { label: externalId.label })}</span>
    </Alert>
  ) : null;
  // On the "Welcome back" card, when the account may be the one linked (it
  // holds an id in the namespace, or could not be read in forced mode): the
  // page cannot tell which id it holds, so it says how to switch.
  const otherAccountNotice =
    externalId != null && (forced || (externalIdStatus === "claimed" && storedHolding === "holds")) ? (
      <Alert tone="info">
        <span data-testid="external-id-other-account">
          {knownUsername
            ? t("externalId.otherAccountNotice", { username: knownUsername, label: externalId.label })
            : t("externalId.otherAccountNoticeUnnamed", { label: externalId.label })}
        </span>
      </Alert>
    ) : claimedNotice;

  // Continuing with the account just created in this window: no card. And
  // while a signed-in continue runs ("Continue as", "Continue for"), the
  // request is being checked: not the sign-in form, which the page would
  // otherwise fall back to until check-app answers.
  const continuing = busy && personalToken != null;
  if (autoContinue !== "off" || continuing) {
    return (
      <Card>
        <h1 className="mb-2 text-2xl">{t("consent.title")}</h1>
        <p className="text-sm text-muted">{t(continuing ? "consent.checking" : "consent.loading")}</p>
      </Card>
    );
  }

  // With a hint, wait until the stored session's username is known before
  // choosing between its card and the sign-in form (no flash of the wrong one).
  // In forced mode, likewise until the session's own list of ids is read.
  if (
    storedUsable &&
    !personalToken &&
    ((usernameHint != null && !knownResolved) || (forced && storedHolding == null && refusedHolder == null))
  ) {
    return (
      <Card>
        <h1 className="mb-2 text-2xl">{t("consent.title")}</h1>
        <p className="text-sm text-muted">{t("consent.loading")}</p>
      </Card>
    );
  }

  // Already signed in on this platform (persisted session): offer to
  // continue to the consent step directly, with an explicit way out so a
  // shared browser doesn't grant access under the wrong account.
  if (storedUsable && !personalToken && !hintDiffers && !formFirst) {
    return (
      <Card>
        <h1 className="mb-1 text-2xl">{t("consent.welcomeBack")}</h1>
        <p className="mb-6 text-sm text-muted">
          {tNodes(knownUsername ? "consent.signedInAsReview" : "consent.signedInReview", {
            username: <strong>{knownUsername}</strong>,
            app: (
              <strong>
                <bdi>{requester.name}</bdi>
              </strong>
            ),
          })}
          {/* A first screen: a declared name carries its note here too. */}
          {declared && <RequesterNote appId={requester.appId as string} className="mt-1" />}
        </p>
        {otherAccountNotice}
        {error && <Alert>{error}</Alert>}
        <Button type="button" onClick={() => void continueAsStored()} disabled={busy}>
          {busy
            ? t("consent.checking")
            : knownUsername
              ? t("consent.continueAs", { username: knownUsername })
              : t("consent.continue")}
        </Button>
        <button
          type="button"
          onClick={() => setConnection(null)}
          disabled={busy}
          className="mt-3 w-full rounded border border-divider px-4 py-2 text-sm hover:bg-body focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
        >
          {t("consent.notMe")}
        </button>
        <Button variant="ghost" type="button" onClick={() => void refuse()} disabled={busy || finishing !== null} className="mt-3">
          {t("common.cancel")}
        </Button>
      </Card>
    );
  }

  // Shared sign-in gate (initial state).
  // Register / password-reset links need the platform's service-info URL;
  // same resolution order as makeService. They open in this window: the links
  // carry the pending access request (and the app's way back, `backUrl` /
  // `backLabel`), so a user who creates an account or resets a password comes
  // back to this consent screen instead of landing on the profile while the
  // app keeps waiting, and a pop-up keeps its opener, so completion still
  // closes it. (A new tab left the pop-up orphaned on its sign-in form.)
  const linksSvcInfoUrl = svcInfoUrlForFlow;
  const linksParams = new URLSearchParams(accessRequestSearch(search));
  if (linksSvcInfoUrl && !linksParams.has("pryvServiceInfoUrl")) {
    linksParams.set("pryvServiceInfoUrl", linksSvcInfoUrl);
  }
  // toString(), not .size: URLSearchParams.size is missing on Safari 16.
  const linksQs = linksParams.toString();
  const linksSearch = linksQs ? "?" + linksQs : "";
  return (
    <ConsentSignIn
      makeService={makeService}
      appId={APP_ID}
      usernameHint={usernameHint ?? ""}
      // A refusal raised on the already-authorized short-circuit lands here,
      // after check-app has answered but before any consent panel exists.
      // Without this the message would be set and never rendered.
      externalError={error}
      notice={forcedNotice ?? claimedNotice}
      prompt={
        // Icon, name and small print, in the shape of the OAuth2 sign-in
        // gate. A declared name always comes with its note and raw id; a
        // declared purpose sits in its fixed, attributed frame.
        <span id="authAppPrompt" className="flex items-center gap-2">
          <AppIcon icon={requester.icon} />
          <span className="min-w-0">
            {tNodes("consent.signinPromptApp", {
              app: (
                <strong className="break-words">
                  <bdi>{requester.name}</bdi>
                </strong>
              ),
            })}
            {declared && <RequesterNote appId={requester.appId as string} className="mt-1" />}
            {requester.purpose != null && (
              <RequesterPurpose app={requester.name} purpose={requester.purpose} className="mt-1" />
            )}
          </span>
        </span>
      }
      onSignedIn={async (s) => {
        // The MFA verify path may return a bare token without an endpoint —
        // fall back to the service-info api template.
        const endpoint =
          s.endpoint ??
          (serviceInfo?.api ? serviceInfo.api.replace("{username}", s.username) : "");
        setUsername(s.username);
        setPersonalToken(s.personalToken);
        setApiEndpoint(endpoint);
        // Persist the session so the next auth request (or /account visit)
        // skips the credentials — the pre-consent card offers "Not me" to
        // switch accounts instead.
        if (s.endpoint) {
          setConnection(s.connection as PryvConnection, flowSvcInfoUrl);
          // Only with a stored session: the gate page and the way back need one.
          if (s.connection && (await gateAccountActs(s.connection as PryvConnection, s.username))) return;
        }
        const outcome = await afterSignIn(endpoint, s.personalToken, s.username, (s.connection as PryvConnection) ?? null);
        if (outcome === "refused") {
          // As after "Continue as": the person stays signed in (they just gave
          // their password, the session is kept), and the reason shows on the
          // Welcome back card that session now opens on. Without a stored
          // session (no endpoint), this form shows it instead.
          setPersonalToken(null);
          setApiEndpoint(null);
        } else if (outcome === "not-holder") {
          // Not the account linked to the forced id: this form again, with
          // why. The session just stored stays (other requests may use it).
          dropSignIn();
        }
      }}
      onCancel={() => void refuse()}
      cancelDisabled={finishing !== null || busy}
      disabled={busy}
      footer={(formBusy) => (
        <>
          {(hintDiffers || formFirst) && !continueInsteadBlocked && storedUsable && knownUsername && (
            <Button variant="ghost" type="button" onClick={() => void continueAsStored()} disabled={busy || formBusy} className="mt-3">
              {busy ? t("consent.checking") : t("consent.continueAsInstead", { username: knownUsername })}
            </Button>
          )}
          <div className="mt-4 flex justify-between text-sm">
            <Link
              to={`/reset-password${linksSearch}`}
              className="text-primary hover:underline"
            >
              {t("consent.forgotPassword")}
            </Link>
            <Link
              to={`/register${linksSearch}`}
              className="text-primary hover:underline"
            >
              {t("consent.createAccount")}
            </Link>
          </div>
          {serviceInfo?.support && (
            <p className="mt-6 text-sm text-muted">
              {/* Markup comes from the catalog; the link target is the platform's
                  service info, passed as a prop, never parsed from the text. */}
              <Trans
                i18nKey="consent.helpdesk"
                components={{
                  helpdeskLink: (
                    <a href={serviceInfo.support} target="_blank" rel="noreferrer" className="text-primary hover:underline" />
                  ),
                }}
              />
            </p>
          )}
        </>
      )}
    />
  );
}

/** An in-app path (`/cmc-accept?…`) as a URL path under the app's base (`build:pages` serves it under a sub-path). */
function inAppHref(path: string | null): string | null {
  if (path == null) return null;
  return import.meta.env.BASE_URL.replace(/\/$/, "") + path;
}

/**
 * Build the token-embedded apiEndpoint string from a bare endpoint + token.
 * Legacy uses `https://{token}@host/{user}/` for subdomain platforms and
 * `https://{token}@host/{user}/` for dnsLess too (the token always prefixes
 * the host part as `Authorization`).
 */
function buildApiEndpointWithToken(endpoint: string, token: string): string {
  try {
    const u = new URL(endpoint);
    u.username = token;
    return u.toString();
  } catch {
    return endpoint;
  }
}
