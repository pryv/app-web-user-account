/**
 * Helpers for the legacy access-request flow served at `/auth`.
 *
 * Mirrors the contract implemented in app-web-auth3's `Authorization.vue` +
 * its `ops/*` files. The flow has three external API touchpoints:
 *
 *   1. GET  pollUrl                                 — load access state (status,
 *                                                     requested permissions,
 *                                                     returnURL, …)
 *   2. POST {apiEndpoint}/accesses/check-app        — server-side check whether
 *                                                     a matching access exists +
 *                                                     fold defaultName/clientData
 *   3. POST {apiEndpoint}/accesses                  — create the app access
 *      (PUT {apiEndpoint}/accesses/{id} updates a
 *      `mismatchingAccess` in place instead; when the
 *      app proposed its own token it is replaced with
 *      DELETE {apiEndpoint}/accesses/{id} + create)
 *   4. POST pollUrl                                 — notify register of the
 *                                                     final state (ACCEPTED /
 *                                                     REFUSED)
 *
 * All four use the user's personal token (obtained via `Service.login`).
 */

import { httpUrlOrNull } from "./safeRedirect";
import { inPopupOrFrame } from "./backTo";
import { returnDecision } from "./returnTarget";
import { apiErrorIds } from "./apiError";
import type { CmcInvite, CmcInviteOutcome } from "./cmcInvites";
import {
  ACCESS_REQUEST_CLAIMED,
  DECIDE_CHALLENGE_HEADER,
  DECIDE_CHALLENGE_METHOD,
  DECIDE_VERIFIER_HEADER,
  decisionVerifierFor,
  forget as forgetDecideProof,
  markBound,
  proofFor,
} from "./decideProof";

export interface Permission {
  streamId?: string;
  level?: "read" | "contribute" | "manage";
  defaultName?: string;
  name?: string;
}

export interface AppAccess {
  id: string;
  token: string;
  type: "app";
  permissions: Permission[];
  clientData?: Record<string, unknown> | null;
}

export interface AppCheck {
  checkedPermissions?: Permission[];
  matchingAccess?: AppAccess | null;
  mismatchingAccess?: AppAccess | null;
}

export interface AccessState {
  status?: "NEED_SIGNIN" | "ACCEPTED" | "REFUSED" | "ERROR";
  requestingAppId?: string;
  requestedPermissions?: Permission[];
  deviceName?: string;
  token?: string;
  expireAfter?: number;
  clientData?: Record<string, unknown>;
  returnURL?: string | null;
  oauthState?: string;
  key?: string;
  serviceInfo?: Record<string, unknown>;
  reasonId?: string;
  message?: string;
  apiEndpoint?: string;
  username?: string;
  lang?: string;
  /**
   * The consent form, present only when the app created its request with a
   * `consent` sidecar AND the server understood it. Absent means the older
   * contract: the whole permission set, all or nothing.
   *
   * `permissions` here are the SAME entries as `requestedPermissions`, with
   * the consent-layer annotations added, so the screen can open each row in
   * the right state and the accept can send a subset.
   */
  consent?: {
    allowUserChoice?: boolean;
    permissions: Permission[];
  };
  /**
   * Who the app wants the access for: "allow" (the user may pick an account
   * they control), "deny" (the signed-in account only) or a username to
   * preselect. Absent: as "allow".
   */
  actAs?: string;
  /**
   * The app asked that the access be granted for an account the user manages,
   * never the signed-in one. Echoed on the NEED_SIGNIN poll only when `true`,
   * by a core that knows it; read with `managedOnlyOf` (lib/grantFor).
   */
  actAsManagedOnly?: boolean;
  /** Display hint posted with ACCEPTED when granted on a controlled account. */
  delegation?: {
    isDelegatedAccess: true;
    controlledUsername: string;
    delegate: { username: string; hostSlug?: string };
  };
  /**
   * Delivery mode the request asked for, echoed on the NEED_SIGNIN poll. When
   * "shared-secret" this page may hand the credential off through a one-time
   * secret (shape H) instead of posting the token inline (shape L), so the
   * token never reaches the core that answered the request.
   */
  credentialHandoff?: "shared-secret";
  /**
   * One-time hand-off descriptor posted with ACCEPTED (shape H), in place of
   * the token. Never posted together with a token.
   */
  handoff?: { type: "shared-secret"; key: string };
  /**
   * Consent invites (see `lib/cmcInvites`). On the NEED_SIGNIN poll: the
   * request's invites, as the core normalised them. Posted with ACCEPTED: one
   * outcome per invite, in the request's order (a hint for the requester).
   */
  cmcInvites?: CmcInvite[] | CmcInviteOutcome[];
  /**
   * The external id the app asks to link (see `lib/externalId`), on the
   * NEED_SIGNIN poll only, with the namespace's display label. Read through
   * `externalIdOf`; the blinded value is never rendered or stored.
   */
  externalId?: { namespace: string; label?: string; blindedValue: string; mode?: string };
  /** Posted with ACCEPTED when the user chose not to link the request's external id. */
  externalIdDeclined?: true;
  /**
   * What the request declares about itself (name, logo, purpose), on the
   * NEED_SIGNIN poll of a core that knows it. Untrusted: read only through
   * `parseRequesterDisplay` (lib/requesterDisplay), never posted back.
   */
  requesterDisplay?: unknown;
  /**
   * On the NEED_SIGNIN poll of a core that bound the request to the
   * `Pryv-Decide-Challenge` this page sent (see lib/decideProof): decisions
   * must then carry `Pryv-Decide-Verifier`.
   */
  decideChallengeMethod?: string;
}

/**
 * A failed poll-URL read; `status` is the HTTP status, `errorId` the API
 * error id when the body gave one.
 */
export class AccessStateLoadError extends Error {
  status: number;
  errorId?: string;
  constructor(status: number, errorId?: string) {
    super("Invalid data from Access server (" + status + ")");
    this.status = status;
    this.errorId = errorId;
  }
}

/**
 * The read was refused because another auth page session already opened
 * (claimed) the request: this page cannot complete it.
 */
export function isClaimedElsewhere(err: unknown): boolean {
  return err instanceof AccessStateLoadError && err.status === 409 && err.errorId === ACCESS_REQUEST_CLAIMED;
}

async function errorIdOf(res: Response): Promise<string | undefined> {
  try {
    const id = ((await res.json()) as { error?: { id?: unknown } } | null)?.error?.id;
    return typeof id === "string" ? id : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The poll URL as this page reads it: with `authPage=1`, which tells the core
 * that the auth page (not the app polling for the outcome) has opened the
 * request. A core with `access.openedOnlyByAuthPage` on gives the request its
 * full lifetime only on such a read; other cores ignore the parameter.
 */
export function authPagePollUrl(pollUrl: string): string {
  try {
    const url = new URL(pollUrl);
    url.searchParams.set("authPage", "1");
    return url.toString();
  } catch {
    return pollUrl;
  }
}

/**
 * Fetch the access-state JSON from the registration server's poll URL.
 *
 * The read claims the request for this page (lib/decideProof): it carries
 * `Pryv-Decide-Challenge`, and a body that echoes `decideChallengeMethod`
 * binds the request, so decisions then carry the verifier. If the fetch itself
 * fails (network, or a preflight refused by something in front of the core
 * that does not allow the header), it is made once more without the header
 * and the page goes on unclaimed. A 409 `access-request-claimed` (another page
 * session opened the request) is an `AccessStateLoadError` with that id, see
 * `isClaimedElsewhere`. A decided REFUSED / ERROR request, which the core
 * serves with 403 and its state, is returned as that state.
 */
export async function loadAccessState(pollUrl: string): Promise<AccessState> {
  const url = authPagePollUrl(pollUrl);
  const proof = await proofFor(pollUrl);
  let res: Response;
  let challenged = false;
  if (proof != null) {
    try {
      res = await fetch(url, {
        headers: { Accept: "application/json", [DECIDE_CHALLENGE_HEADER]: proof.challenge },
      });
      challenged = true;
    } catch {
      res = await fetch(url, { headers: { Accept: "application/json" } });
    }
  } else {
    res = await fetch(url, { headers: { Accept: "application/json" } });
  }
  if (res.status === 403) {
    // A decided REFUSED / ERROR request is served with 403 and its state
    // (`{ status, reasonId, message }`): that is the outcome, not a failure.
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    const decided = body as AccessState | null;
    if (decided?.status === "REFUSED" || decided?.status === "ERROR") return decided;
    const id = (body as { error?: { id?: unknown } } | null)?.error?.id;
    throw new AccessStateLoadError(403, typeof id === "string" ? id : undefined);
  }
  if (!res.ok) throw new AccessStateLoadError(res.status, await errorIdOf(res));
  const state = (await res.json()) as AccessState;
  if (challenged && proof != null && state?.decideChallengeMethod === DECIDE_CHALLENGE_METHOD) {
    markBound(pollUrl, proof.verifier);
  }
  return state;
}

/** What the register answered to an ACCEPTED / REFUSED post. The body
 * matters when the server checked the grant and refused it: it carries the
 * reason, and which of `invalid-consent-grant` (the grant is wrong) or
 * `consent-check-unavailable` (the server could not check) it was; an
 * `unknown-access-key` means the request expired or the core lost it.
 *
 * `message` (the core's own wording) and `offending` (the permissions an
 * `invalid-consent-grant` objected to) are kept for diagnostics only: logged,
 * never rendered as markup. */
export interface AccessStateUpdateResult {
  status: number;
  errorId?: string;
  reason?: string;
  message?: string;
  offending?: Permission[];
}

/**
 * Notify register of the final access state (ACCEPTED / REFUSED). Errors are
 * surfaced but `closeOrRedirect` runs in `finally` either way per the legacy
 * contract.
 *
 * When the page holds a verifier for this poll URL (see `loadAccessState`),
 * the post carries `Pryv-Decide-Verifier`, to this same poll URL only: the
 * one a read of this page load was echoed for, else the stored one, so a claim
 * whose answer was lost still decides (a core that did not bind the request
 * ignores the header). A decided request no longer needs it, so it is
 * forgotten: on a 2xx, and on the 403 the core answers a REFUSED / ERROR
 * decision with (its body is the decided state). `invalid-decide-verifier` (401) and `decide-proof-required`
 * (400) come back in `errorId`.
 */
export async function updateAccessState(
  pollUrl: string,
  state: Partial<AccessState>,
): Promise<AccessStateUpdateResult> {
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
  const verifier = decisionVerifierFor(pollUrl);
  if (verifier != null) headers[DECIDE_VERIFIER_HEADER] = verifier;
  const res = await fetch(pollUrl, {
    method: "POST",
    headers,
    body: JSON.stringify(state),
  });
  if (res.ok) {
    if (state.status === "ACCEPTED" || state.status === "REFUSED" || state.status === "ERROR") {
      forgetDecideProof(pollUrl);
    }
    return { status: res.status };
  }
  try {
    const body = (await res.json()) as {
      status?: unknown;
      error?: { id?: unknown; message?: unknown; data?: { reason?: unknown; offending?: unknown } };
    };
    // The core answers a REFUSED / ERROR decision with 403 and the decided
    // state (`{ status, reasonId, message }`): decided, so the proof goes too.
    // The result stays a 403 with no error id, as before.
    if (res.status === 403 && (state.status === "REFUSED" || state.status === "ERROR") && body?.status === state.status) {
      forgetDecideProof(pollUrl);
    }
    const error = body?.error;
    const result: AccessStateUpdateResult = { status: res.status };
    if (typeof error?.id === "string") result.errorId = error.id;
    if (typeof error?.data?.reason === "string") result.reason = error.data.reason;
    if (typeof error?.message === "string") result.message = error.message;
    if (Array.isArray(error?.data?.offending)) result.offending = error.data.offending as Permission[];
    return result;
  } catch {
    // A non-JSON error body tells us nothing more than the status did.
    return { status: res.status };
  }
}

/**
 * Server-side check-app: returns matching/mismatching access info and
 * folded `checkedPermissions` (with defaultName resolved).
 */
export async function checkAppAccess(
  apiEndpoint: string,
  personalToken: string,
  checkData: {
    requestingAppId: string;
    requestedPermissions: Permission[];
    deviceName?: string;
    token?: string;
    expireAfter?: number;
    clientData?: Record<string, unknown>;
  },
): Promise<AppCheck> {
  const res = await fetch(apiEndpoint.replace(/\/$/, "") + "/accesses/check-app", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: personalToken,
    },
    body: JSON.stringify(checkData),
  });
  if (!res.ok) {
    let id: string | undefined;
    try {
      id = ((await res.json()) as { error?: { id?: string } })?.error?.id;
    } catch {
      // A non-JSON error body tells us nothing more than the status did.
    }
    throw new CheckAppError(res.status, id);
  }
  return (await res.json()) as AppCheck;
}

/** A failed check-app call; `status` is the HTTP status, `id` the API error id when given. */
export class CheckAppError extends Error {
  status: number;
  id?: string;
  constructor(status: number, id?: string) {
    super("check-app failed (" + status + ")");
    this.status = status;
    this.id = id;
  }
}

export async function createAppAccess(
  apiEndpoint: string,
  personalToken: string,
  request: {
    name: string;
    type: "app";
    permissions: Permission[];
    deviceName?: string;
    token?: string;
    expireAfter?: number;
    clientData?: Record<string, unknown>;
  },
): Promise<AppAccess> {
  const res = await fetch(apiEndpoint.replace(/\/$/, "") + "/accesses", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: personalToken,
    },
    body: JSON.stringify(request),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error("create access failed (" + res.status + "): " + body.slice(0, 200));
  }
  const body = (await res.json()) as { access?: AppAccess };
  if (!body.access) throw new Error("create access: server returned no access");
  return body.access;
}

export async function deleteAppAccess(
  apiEndpoint: string,
  personalToken: string,
  accessId: string,
): Promise<void> {
  const res = await fetch(
    apiEndpoint.replace(/\/$/, "") + "/accesses/" + encodeURIComponent(accessId),
    {
      method: "DELETE",
      headers: { Accept: "application/json", Authorization: personalToken },
    },
  );
  if (!res.ok) {
    throw new Error("delete access failed (" + res.status + ")");
  }
}

/** JSON with object keys sorted, so equal data compares equal whatever the key order. */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  if (value != null && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return "{" + Object.keys(obj).sort().map((k) => JSON.stringify(k) + ":" + stableJson(obj[k])).join(",") + "}";
  }
  return JSON.stringify(value ?? null);
}

/**
 * Whether an existing access already carries the clientData a request asks
 * for, ignoring the `delegation` lineage marker (written by the core, never
 * by the app). Absent and empty count as the same. An update cannot make a
 * differing clientData match: the core merges it one level deep.
 */
export function sameClientData(
  current: Record<string, unknown> | null | undefined,
  requested: Record<string, unknown> | null | undefined,
): boolean {
  const strip = (cd: Record<string, unknown> | null | undefined): Record<string, unknown> => {
    if (cd == null) return {};
    const { delegation: _delegation, ...rest } = cd;
    return rest;
  };
  return stableJson(strip(current)) === stableJson(strip(requested));
}

/**
 * Update an existing app access in place (`accesses.update`). Unlike a
 * delete + create, the access keeps its id and its token, so whoever
 * already holds that token keeps a working credential.
 *
 * The permissions are sent as check-app folded them, `name` / `defaultName`
 * included: check-app leaves a `defaultName` only on a permission whose stream
 * does not exist yet, and the core creates that stream from it on update, as
 * it does on create (an app whose scope grew gets its new streams). The core
 * strips both extras before saving the access.
 *
 * A core that refuses them on update (400 `invalid-parameters-format`) gets
 * one retry with both stripped, so the access is still updated there; the
 * new streams are then left for the app to create. The retry does not try to
 * tell why the parameters were refused (error messages differ between
 * cores): any `invalid-parameters-format` while extras were sent costs one
 * stripped retry, and the retry's error is the one thrown.
 */
export async function updateAppAccess(
  apiEndpoint: string,
  personalToken: string,
  accessId: string,
  update: {
    permissions: Permission[];
    clientData?: Record<string, unknown>;
    deviceName?: string;
    expireAfter?: number;
    /** `null` clears an expiry the access had when the request sets none. */
    expires?: null;
  },
): Promise<AppAccess> {
  const put = (permissions: Permission[]) =>
    fetch(apiEndpoint.replace(/\/$/, "") + "/accesses/" + encodeURIComponent(accessId), {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: personalToken,
      },
      body: JSON.stringify({ ...update, permissions }),
    });
  let res = await put(update.permissions);
  if (!res.ok) {
    let body = await res.text();
    const hasExtras = update.permissions.some((p) => p.name != null || p.defaultName != null);
    if (res.status === 400 && hasExtras && apiErrorIds(body).includes("invalid-parameters-format")) {
      res = await put(
        update.permissions.map((p) => {
          const { name: _name, defaultName: _defaultName, ...rest } = p;
          return rest;
        }),
      );
      if (!res.ok) body = await res.text();
    }
    if (!res.ok) throw new Error("update access failed (" + res.status + "): " + body.slice(0, 200));
  }
  const body = (await res.json()) as { access?: AppAccess };
  if (!body.access) throw new Error("update access: server returned no access");
  return body.access;
}

/**
 * The ONLY access-state fields echoed back to the calling app as `prYv<field>`
 * params. An allow-list on purpose: enumerating every scalar field put the
 * freshly minted `token` (and `apiEndpoint`, which embeds it, and `username`)
 * in the caller's address bar, browser history and Referer.
 *
 * The contract needs no more: lib-js `Browser.LoginButton.retrievePollUrl`
 * reads `pryvPoll`/`prYvpoll` or `pryvKey`/`prYvkey`, then FETCHES the poll
 * URL to obtain the endpoint.
 *
 * Never add a credential-bearing field here.
 */
const RETURN_URL_PARAMS = ["key", "status"] as const;

/** How long after `window.close()` a window still open is taken as not closable. */
export const CLOSE_CHECK_MS = 300;

/** What to do when `window.close()` leaves the window open. */
export interface CloseFallback {
  /** Way back to the calling app (`backUrl`, http(s) only), or null. */
  backUrl: string | null;
  /** Called when the window stays open and is not sent back to the app. */
  onStillOpen?: () => void;
  /**
   * In-app hand-off page to continue to instead of closing (`/auth`'s `next`,
   * a consent offer), already resolved against the hand-off routes; null when
   * the request has none. Only the accept path sets it: a refusal ends the flow.
   */
  next?: string | null;
}

/** Whether `path` is a path on this origin (`/x`), never a URL or `//host`. */
function isSameOriginPath(path: string): boolean {
  return /^\/(?![/\\])/.test(path);
}

/**
 * Completion without a usable `returnURL`: continue to the hand-off page when
 * there is one, in the same window (`replace`, so Back never returns to a
 * decided request; a pop-up keeps its opener across the navigation); else close
 * (`closeOrFallback`).
 */
function completeInPlace(fallback?: CloseFallback): void {
  const next = fallback?.next;
  if (next != null && isSameOriginPath(next)) {
    window.location.replace(next);
    return;
  }
  closeOrFallback(fallback);
}

/**
 * Close the window. A pop-up opened by the app closes; a tab the page did not
 * open cannot be closed by script (a phone tab reached by redirection), so a
 * short moment later, if the window is still open: a tab with a way back the
 * operator's return policy follows (returnTarget.ts) goes back to the app
 * (`replace`, so Back does not return to a decided request),
 * anything else calls `onStillOpen` (the "request complete" card). A pop-up
 * (`window.opener` set) is never navigated to the app: that would load the app
 * inside the pop-up. Nor is a page shown in a frame (it would load the app in
 * the frame). `window.closed` does not flip synchronously in every browser,
 * hence the deferred check.
 */
export function closeOrFallback(fallback?: CloseFallback): void {
  window.close();
  if (fallback == null) return;
  setTimeout(() => {
    if (window.closed) return;
    // `backUrl` is caller-built: followed by itself only as the operator's
    // return policy says (returnTarget.ts); otherwise the card, whose header
    // back link shows the host and is the user's to click.
    const back = returnDecision(fallback.backUrl);
    if (back?.action === "follow" && !inPopupOrFrame()) {
      window.location.replace(back.target.href);
      return;
    }
    fallback.onStillOpen?.();
  }, CLOSE_CHECK_MS);
}

/**
 * After accept/refuse, either close the popup or redirect to returnURL.
 * Mirrors app-web-auth3's `ops/close_or_redirect.js`, except for the params
 * appended to returnURL (see RETURN_URL_PARAMS):
 *
 *   - CLI mode → the terminal message, nothing else (`next` included).
 *   - no returnURL, and a `next` hand-off page (accept only) → continue to it
 *     in the same window.
 *   - no returnURL otherwise → close the window; a tab that cannot be closed
 *     goes back to `backUrl` when there is one, else shows the complete card
 *     (`closeOrFallback`).
 *   - oauthState present → appendparams: state=<oauthState>&code=<key>&poll=<pollUrl>.
 *   - else → append `prYvpoll=<pollUrl>` plus the RETURN_URL_PARAMS allow-list
 *           (legacy convention; lib-js's consumer reads both prYvpoll and
 *           the modern pryvPoll since the dual-form back-compat shipped in
 *           lib-js bcf56ea — produces the legacy form for compatibility).
 */
export function closeOrRedirect(
  pollUrl: string,
  state: AccessState,
  cli: boolean,
  fallback?: CloseFallback,
): void {
  if (cli) {
    renderCliTerminalMessage();
    return;
  }
  const returnURL = state.returnURL;
  if (!returnURL || returnURL === "false") {
    completeInPlace(fallback);
    return;
  }
  // `returnURL` is query-supplied; reject a non-http(s) scheme (open-redirect /
  // javascript:-scheme XSS) before building + assigning the completion URL.
  if (!httpUrlOrNull(returnURL)) {
    completeInPlace(fallback);
    return;
  }
  let url = returnURL;
  if (!url.endsWith("?")) url += "?";
  if (state.oauthState) {
    const code = state.key ? "&code=" + encodeURIComponent(state.key) : "";
    url +=
      "state=" + encodeURIComponent(state.oauthState) + code + "&poll=" + encodeURIComponent(pollUrl);
  } else {
    url += "prYvpoll=" + encodeURIComponent(pollUrl);
    for (const k of RETURN_URL_PARAMS) {
      const v = state[k];
      if (typeof v === "string") {
        url += "&prYv" + k + "=" + encodeURIComponent(String(v));
      }
    }
  }
  window.location.href = url;
}

function renderCliTerminalMessage(): void {
  document.title = "Logged in";
  const root = document.getElementById("root") || document.body;
  root.innerHTML =
    '<div style="font-family: system-ui, -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 2em; text-align: center; font-size: 1.25em; color: #333;">' +
    "You're successfully signed in. You can close this window." +
    "</div>";
}

/** Default life of a hand-off secret, seconds. The account's core caps it at
 * its `sharedSecrets.maxTtl` (30 days by default), well above this. */
export const HANDOFF_TTL_SECONDS = 600;

/**
 * Build the ACCEPTED payload, in exactly one of two shapes and NEVER both:
 *
 *   - shape L (inline): `{ token, apiEndpoint (token-bearing) }`, today's contract.
 *   - shape H (hand-off): `{ apiEndpoint (token-less), handoff: { type, key } }`,
 *     no token — the credential rests in the one-time secret named by `key`.
 *
 * `handoffKey` present selects shape H. The two branches are exclusive by
 * construction, so a token can never ride alongside a hand-off.
 */
export function buildAcceptedState(opts: {
  username: string;
  /** Token-less account endpoint (what shape H publishes). */
  endpoint: string;
  /** App access token (shape L) / carried inside the secret (shape H). */
  token: string;
  /** Token-bearing endpoint (what shape L publishes). */
  apiEndpointWithToken: string;
  /** Present → shape H; absent/null → shape L. */
  handoffKey?: string | null;
  delegation?: AccessState["delegation"] | null;
}): Partial<AccessState> {
  const accepted: Partial<AccessState> = { status: "ACCEPTED", username: opts.username };
  if (opts.handoffKey != null) {
    accepted.apiEndpoint = opts.endpoint;
    accepted.handoff = { type: "shared-secret", key: opts.handoffKey };
  } else {
    accepted.apiEndpoint = opts.apiEndpointWithToken;
    accepted.token = opts.token;
  }
  if (opts.delegation != null) accepted.delegation = opts.delegation;
  return accepted;
}

/**
 * Create a one-time hand-off secret on the signed-in account (with the
 * personal token), carrying the app credential the requesting app will
 * retrieve once. Returns the secret key. Throws on any failure so the caller
 * can fall back to inline delivery.
 */
export async function createHandoffSecret(
  endpoint: string,
  personalToken: string,
  params: {
    requestingAppId: string;
    secret: { username: string; token: string; apiEndpoint: string };
    ttl?: number;
  },
): Promise<string> {
  const res = await fetch(endpoint.replace(/\/$/, "") + "/shared-secrets", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: personalToken,
    },
    body: JSON.stringify({
      title: "access-handoff:" + params.requestingAppId,
      ttl: params.ttl ?? HANDOFF_TTL_SECONDS,
      onConsumed: { message: "The credential for this access request was already retrieved." },
      secret: params.secret,
    }),
  });
  if (!res.ok) throw new Error("create shared secret failed (" + res.status + ")");
  const body = (await res.json()) as { sharedSecret?: { key?: string } };
  if (!body.sharedSecret?.key) throw new Error("create shared secret: server returned no key");
  return body.sharedSecret.key;
}

/**
 * The poll URL is always shaped `{coreUrl}/reg/access/{key}` (open-pryv.io
 * `routes/reg/access.ts`). Derive a same-core service-info URL by replacing
 * the trailing `access/{key}` with `service/info`. Returns null on shape
 * mismatch.
 */
export function deriveServiceInfoUrlFromPollUrl(pollUrl: string): string | null {
  const m = /^(.*\/reg\/)access\/[^/]+\/?$/.exec(pollUrl);
  return m ? m[1] + "service/info" : null;
}
