// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";

/**
 * The legacy `/auth` consent screen, driven end to end through its wire
 * seams. What is pinned here is the behaviour the lib-level tests cannot
 * see: that a consent form reaches the rendered rows in the right tick
 * state, that only the ticked subset is minted, and that a refused grant
 * takes the just-minted access back out.
 *
 * `accessFlow` (every HTTP touchpoint) and the sign-in component are
 * mocked; everything else is the real component.
 */

const flow = vi.hoisted(() => ({
  loadAccessState: vi.fn(),
  updateAccessState: vi.fn(),
  checkAppAccess: vi.fn(),
  createAppAccess: vi.fn(),
  deleteAppAccess: vi.fn(),
  updateAppAccess: vi.fn(),
  closeOrRedirect: vi.fn(),
  createHandoffSecret: vi.fn(),
  deriveServiceInfoUrlFromPollUrl: vi.fn(() => "https://core.test/service/info"),
}));

vi.mock("../lib/accessFlow", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/accessFlow")>()),
  ...flow,
}));

// Sign-in is a whole flow of its own (password, MFA); stand in for it with
// a button that hands back a session, which is all this screen needs.
// What the page would hand the sign-in form: the platform the password goes to.
const signInSeam = vi.hoisted(() => ({
  makeService: null as null | (() => unknown),
  services: [] as string[],
}));

vi.mock("../components/consent/ConsentSignIn", () => ({
  ConsentSignIn: ({
    onSignedIn,
    externalError,
    footer,
    makeService,
  }: {
    onSignedIn: (s: { username: string; personalToken: string; endpoint: string }) => void;
    externalError?: string | null;
    footer?: ReactNode | ((formBusy: boolean) => ReactNode);
    makeService?: () => unknown;
  }) => (
    <div ref={() => void (signInSeam.makeService = makeService ?? null)}>
      <button
        type="button"
        onClick={() =>
          void onSignedIn({
            username: "alice",
            personalToken: "personal-token",
            endpoint: "https://alice.core.test/",
          })
        }
      >
        sign-in-stub
      </button>
      {/* The real component renders this; the stub must too, or a message
          raised before the consent panel exists would look swallowed. */}
      {externalError ? <p>{externalError}</p> : null}
      {typeof footer === "function" ? footer(false) : footer}
    </div>
  ),
}));

vi.mock("pryv", () => ({
  default: {
    Service: class {
      constructor(serviceInfoUrl: string) {
        signInSeam.services.push(serviceInfoUrl);
      }
    },
  },
}));

import Auth from "./Auth";
import { SessionProvider } from "../lib/session";
import { _setDeployedSettingsForTest } from "../lib/deployedSettings";
import { _clearPlatformInfoCacheForTest } from "../lib/pollPlatform";
import { AccessStateLoadError } from "../lib/accessFlow";

/** A fetch answering the given service-info URLs, 404 for anything else. */
function servingInfo(bodies: Record<string, unknown>) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (!(url in bodies)) return new Response("not found", { status: 404 });
    return new Response(JSON.stringify(bodies[url]), { status: 200 });
  });
}

const OFFER = [
  { streamId: "diary", level: "read", defaultName: "Journal" },
  { streamId: "weight", level: "read", defaultName: "Weight" },
];

/** A poll state carrying a consent form: diary required, weight opt-in. */
function stateWithConsent() {
  return {
    status: "NEED_SIGNIN",
    requestingAppId: "test-app",
    requestedPermissions: OFFER,
    serviceInfo: { api: "https://{username}.core.test/", register: "https://core.test/" },
    consent: {
      allowUserChoice: true,
      permissions: [
        { streamId: "diary", level: "read", defaultName: "Journal", mandatory: true },
        { streamId: "weight", level: "read", defaultName: "Weight", optIn: true },
      ],
    },
  };
}

async function renderAndSignIn(state: Record<string, unknown>) {
  flow.loadAccessState.mockResolvedValue(state);
  flow.checkAppAccess.mockResolvedValue({ checkedPermissions: OFFER });
  render(
    <MemoryRouter initialEntries={["/auth?poll=https://core.test/reg/access/k1"]}>
      <SessionProvider>
        <Auth />
      </SessionProvider>
    </MemoryRouter>,
  );
  const signIn = await screen.findByText("sign-in-stub");
  signIn.click();
  await screen.findByText(/is requesting permission/);
}

function checkboxes(): HTMLInputElement[] {
  return Array.from(document.querySelectorAll('input[type="checkbox"]'));
}

describe("[AUCP] /auth consent panel", () => {
  beforeEach(() => {
    for (const fn of Object.values(flow)) if (typeof fn.mockReset === "function") fn.mockReset();
    flow.deriveServiceInfoUrlFromPollUrl.mockReturnValue("https://core.test/service/info");
    flow.createAppAccess.mockResolvedValue({ id: "acc-new", token: "app-token" });
    flow.updateAppAccess.mockResolvedValue({ id: "acc-old", token: "old-token" });
    flow.updateAccessState.mockResolvedValue({ status: 200 });
  });
  afterEach(() => {
    // vitest `globals` is off here, so RTL does not auto-clean between
    // tests and the previous render would still be in the document.
    cleanup();
    vi.unstubAllGlobals();
    _clearPlatformInfoCacheForTest();
    signInSeam.makeService = null;
    signInSeam.services.length = 0;
  });

  it("[AUC1] opens an opt-in entry unticked and a required one locked, and mints only what is ticked", async () => {
    await renderAndSignIn(stateWithConsent());

    const boxes = checkboxes();
    expect(boxes).toHaveLength(2);
    // diary is required: ticked and not the user's to change.
    expect(boxes[0].checked).toBe(true);
    expect(boxes[0].disabled).toBe(true);
    // weight is opt-in: offered UNticked, and the user may tick it.
    expect(boxes[1].checked).toBe(false);
    expect(boxes[1].disabled).toBe(false);
    expect(screen.getByText(/required by this app/)).toBeTruthy();

    screen.getByRole("button", { name: /accept/i }).click();

    await waitFor(() => expect(flow.createAppAccess).toHaveBeenCalled());
    const minted = flow.createAppAccess.mock.calls[0][2];
    // Only the required entry: the opt-in one was never ticked. And no
    // consent annotation travels on the mint.
    expect(minted.permissions).toEqual([
      { streamId: "diary", level: "read", defaultName: "Journal" },
    ]);
  });

  it("[AUC11] a feature restriction is a locked \"The app cannot …\" line, granted whatever mandatory / optIn say", async () => {
    const state = stateWithConsent();
    state.consent.permissions.push(
      { feature: "webhooks", setting: "forbidden", optIn: true } as never,
      { feature: "exports", setting: "forbidden", mandatory: false } as never,
    );
    await renderAndSignIn(state);

    const boxes = checkboxes();
    expect(boxes).toHaveLength(4);
    for (const b of boxes.slice(2)) {
      expect(b.checked).toBe(true);
      expect(b.disabled).toBe(true);
    }
    expect(screen.getByText(/The app cannot register webhooks/)).toBeTruthy();
    expect(screen.getByText("The app cannot use “exports”")).toBeTruthy();
    // Only the stream entry carries the "required" hint.
    expect(screen.getAllByText(/required by this app/)).toHaveLength(1);

    screen.getByRole("button", { name: /accept/i }).click();
    await waitFor(() => expect(flow.createAppAccess).toHaveBeenCalled());
    expect(flow.createAppAccess.mock.calls[0][2].permissions).toEqual([
      { streamId: "diary", level: "read", defaultName: "Journal" },
      { feature: "webhooks", setting: "forbidden" },
      { feature: "exports", setting: "forbidden" },
    ]);
  });

  it("[AUC6] a shared-secret request hands the credential off: the page creates the secret and posts the key, never the token", async () => {
    flow.createHandoffSecret.mockResolvedValue("evt.the-key");
    // A plain (no-consent) request that asked for shared-secret delivery.
    await renderAndSignIn({
      status: "NEED_SIGNIN",
      requestingAppId: "test-app",
      requestedPermissions: OFFER,
      serviceInfo: { api: "https://{username}.core.test/", register: "https://core.test/" },
      credentialHandoff: "shared-secret",
    });

    screen.getByRole("button", { name: /accept/i }).click();

    await waitFor(() => expect(flow.createHandoffSecret).toHaveBeenCalled());
    const [endpointArg, creatorTokenArg, params] = flow.createHandoffSecret.mock.calls[0];
    // Created on the signed-in account endpoint, with the personal token (from
    // the caller's scope, not stale React state), carrying the app token.
    expect(endpointArg).toBe("https://alice.core.test/");
    expect(creatorTokenArg).toBe("personal-token");
    expect(params.secret.token).toBe("app-token");

    await waitFor(() => expect(flow.updateAccessState).toHaveBeenCalled());
    const posted = flow.updateAccessState.mock.calls[0][1];
    // Shape H: the one-time key, and NO token on the wire to the entry core.
    expect(posted.handoff).toEqual({ type: "shared-secret", key: "evt.the-key" });
    expect(posted.token).toBeUndefined();
  });

  it("[AUC7] a shared-secret request falls back to inline when the secret cannot be created", async () => {
    flow.createHandoffSecret.mockRejectedValue(new Error("create shared secret failed (403) at https://personal-token@alice.core.test/"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await renderAndSignIn({
      status: "NEED_SIGNIN",
      requestingAppId: "test-app",
      requestedPermissions: OFFER,
      serviceInfo: { api: "https://{username}.core.test/", register: "https://core.test/" },
      credentialHandoff: "shared-secret",
    });

    screen.getByRole("button", { name: /accept/i }).click();

    await waitFor(() => expect(flow.updateAccessState).toHaveBeenCalled());
    const posted = flow.updateAccessState.mock.calls[0][1];
    // Fallback: inline token, no hand-off.
    expect(posted.token).toBe("app-token");
    expect(posted.handoff).toBeUndefined();
    // The fallback is logged as text, without the token-bearing endpoint.
    const logged = warn.mock.calls.flat();
    warn.mockRestore();
    expect(logged.length).toBeGreaterThan(0);
    for (const a of logged) {
      expect(typeof a).toBe("string");
      expect(a as string).not.toContain("personal-token");
    }
  });

  it("[AUC8] the already-authorized reuse path also hands the credential off (not a stale-null token)", async () => {
    // Regression: finalizeAccepted must use the personal token from the
    // caller's scope. The sign-in entry points set React state and call
    // through in the same tick, so reading `personalToken` from state here
    // would be null and silently drop the hand-off on this common path.
    flow.createHandoffSecret.mockResolvedValue("evt.reuse-key");
    flow.loadAccessState.mockResolvedValue({
      status: "NEED_SIGNIN",
      requestingAppId: "test-app",
      requestedPermissions: OFFER,
      serviceInfo: { api: "https://{username}.core.test/", register: "https://core.test/" },
      credentialHandoff: "shared-secret",
    });
    flow.checkAppAccess.mockResolvedValue({
      matchingAccess: { id: "acc-existing", token: "existing-app-token", type: "app", permissions: OFFER },
    });
    render(
      <MemoryRouter initialEntries={["/auth?poll=https://core.test/reg/access/k1"]}>
        <SessionProvider>
          <Auth />
        </SessionProvider>
      </MemoryRouter>,
    );
    (await screen.findByText("sign-in-stub")).click();

    await waitFor(() => expect(flow.createHandoffSecret).toHaveBeenCalled());
    // The personal token reached the create — null here is the bug this guards.
    expect(flow.createHandoffSecret.mock.calls[0][1]).toBe("personal-token");
    expect(flow.createHandoffSecret.mock.calls[0][2].secret.token).toBe("existing-app-token");
    const posted = flow.updateAccessState.mock.calls[0][1];
    expect(posted.handoff).toEqual({ type: "shared-secret", key: "evt.reuse-key" });
    expect(posted.token).toBeUndefined();
  });

  it("[AUC2] a refused grant removes the access it had just created, and says why", async () => {
    await renderAndSignIn(stateWithConsent());
    flow.updateAccessState.mockResolvedValue({
      status: 400,
      errorId: "invalid-consent-grant",
      reason: "mandatory-refused",
    });

    screen.getByRole("button", { name: /accept/i }).click();

    await waitFor(() => expect(flow.deleteAppAccess).toHaveBeenCalled());
    // The access minted a moment earlier is the one taken back out.
    expect(flow.deleteAppAccess.mock.calls[0][2]).toBe("acc-new");
    expect(flow.closeOrRedirect).not.toHaveBeenCalled();
    expect(await screen.findByText(/permissions this app requires were not granted/i)).toBeTruthy();
  });

  it("[AUC3] an unverifiable grant is retried once before the access is given up", async () => {
    await renderAndSignIn(stateWithConsent());
    flow.updateAccessState.mockResolvedValue({
      status: 503,
      errorId: "consent-check-unavailable",
      reason: "core-unreachable",
    });

    screen.getByRole("button", { name: /accept/i }).click();

    // Twice: a check that could not run says nothing about the access.
    // The retry waits before firing, so allow more than the 1s default.
    await waitFor(() => expect(flow.updateAccessState).toHaveBeenCalledTimes(2), {
      timeout: 4000,
    });
    expect(await screen.findByText(/could not be verified/i)).toBeTruthy();
    // And the wording is NOT the one used for a genuinely bad grant.
    expect(screen.queryByText(/does not match what this app requested/i)).toBeNull();
  });

  it("[AUC5] a refusal on the already-authorized short-circuit is shown, not swallowed", async () => {
    // check-app can answer with an access that already matches, and the page
    // hands it straight to the register. If the register refuses THAT, the
    // page used to discard the answer and sit on the sign-in card forever.
    flow.loadAccessState.mockResolvedValue(stateWithConsent());
    flow.checkAppAccess.mockResolvedValue({
      matchingAccess: { id: "acc-old", token: "old-token", type: "app", permissions: OFFER },
    });
    flow.updateAccessState.mockResolvedValue({
      status: 400,
      errorId: "invalid-consent-grant",
      reason: "mandatory-refused",
    });
    render(
      <MemoryRouter initialEntries={["/auth?poll=https://core.test/reg/access/k1"]}>
        <SessionProvider>
          <Auth />
        </SessionProvider>
      </MemoryRouter>,
    );
    (await screen.findByText("sign-in-stub")).click();

    expect(await screen.findByText(/permissions this app requires were not granted/i)).toBeTruthy();
    // The pre-existing access is not ours to delete: it predates this request.
    expect(flow.deleteAppAccess).not.toHaveBeenCalled();
    expect(flow.closeOrRedirect).not.toHaveBeenCalled();
  });

  /** A plain request whose check-app found a diverged access for this app. */
  async function renderWithMismatch(
    extra: Record<string, unknown> = {},
    existing: Record<string, unknown> = {},
  ) {
    flow.loadAccessState.mockResolvedValue({
      status: "NEED_SIGNIN",
      requestingAppId: "test-app",
      requestedPermissions: OFFER,
      serviceInfo: { api: "https://{username}.core.test/", register: "https://core.test/" },
      ...extra,
    });
    flow.checkAppAccess.mockResolvedValue({
      checkedPermissions: OFFER,
      mismatchingAccess: { id: "acc-old", token: "old-token", type: "app", permissions: [], ...existing },
    });
    render(
      <MemoryRouter initialEntries={["/auth?poll=https://core.test/reg/access/k1"]}>
        <SessionProvider>
          <Auth />
        </SessionProvider>
      </MemoryRouter>,
    );
    (await screen.findByText("sign-in-stub")).click();
    await screen.findByText(/is requesting permission/);
  }

  it("[AUUP] a diverged access is updated in place: token kept, nothing deleted or created", async () => {
    await renderWithMismatch();
    expect(screen.getByText(/Approving will update it/)).toBeTruthy();

    screen.getByRole("button", { name: /accept/i }).click();

    await waitFor(() => expect(flow.updateAccessState).toHaveBeenCalled());
    expect(flow.updateAppAccess).toHaveBeenCalledTimes(1);
    const [, tokenArg, idArg, update] = flow.updateAppAccess.mock.calls[0];
    expect(tokenArg).toBe("personal-token");
    expect(idArg).toBe("acc-old");
    expect(update.permissions).toEqual(OFFER);
    expect(flow.deleteAppAccess).not.toHaveBeenCalled();
    expect(flow.createAppAccess).not.toHaveBeenCalled();
    // The app receives the token it already had.
    expect(flow.updateAccessState.mock.calls[0][1].token).toBe("old-token");
  });

  it("[AUUE] an in-place update mirrors the request's expiry, clearing one it does not set", async () => {
    await renderWithMismatch();
    screen.getByRole("button", { name: /accept/i }).click();
    await waitFor(() => expect(flow.updateAppAccess).toHaveBeenCalled());
    const update = flow.updateAppAccess.mock.calls[0][3];
    expect(update.expires).toBeNull();
    expect(update.clientData).toBeUndefined();
  });

  it("[AUUD] a diverged access with delegation lineage is replaced, not updated", async () => {
    await renderWithMismatch({}, {
      clientData: { delegation: { kind: "delegated-child", delegate: { username: "parent" } } },
    });
    expect(screen.getByText(/Approving will replace it/)).toBeTruthy();
    screen.getByRole("button", { name: /accept/i }).click();
    await waitFor(() => expect(flow.createAppAccess).toHaveBeenCalled());
    expect(flow.updateAppAccess).not.toHaveBeenCalled();
    expect(flow.deleteAppAccess.mock.calls[0][2]).toBe("acc-old");
  });

  it("[AUUC] a diverged access whose clientData differs is replaced, not updated", async () => {
    await renderWithMismatch(
      { clientData: { appStreamId: "new-app" } },
      { clientData: { appStreamId: "old-app", stale: true } },
    );
    expect(screen.getByText(/Approving will replace it/)).toBeTruthy();
    screen.getByRole("button", { name: /accept/i }).click();
    await waitFor(() => expect(flow.createAppAccess).toHaveBeenCalled());
    expect(flow.updateAppAccess).not.toHaveBeenCalled();
  });

  it("[AUUS] the same clientData, in another key order, still updates in place", async () => {
    await renderWithMismatch(
      { clientData: { a: 1, b: { c: 2, d: 3 } } },
      { clientData: { b: { d: 3, c: 2 }, a: 1, delegation: undefined } },
    );
    screen.getByRole("button", { name: /accept/i }).click();
    await waitFor(() => expect(flow.updateAppAccess).toHaveBeenCalled());
    expect(flow.createAppAccess).not.toHaveBeenCalled();
  });

  it("[AUUT] a diverged access is replaced when the app proposed its own token", async () => {
    await renderWithMismatch({ token: "app-chosen-token" });
    expect(screen.getByText(/Approving will replace it/)).toBeTruthy();

    screen.getByRole("button", { name: /accept/i }).click();

    await waitFor(() => expect(flow.createAppAccess).toHaveBeenCalled());
    expect(flow.updateAppAccess).not.toHaveBeenCalled();
    expect(flow.deleteAppAccess).toHaveBeenCalledTimes(1);
    expect(flow.deleteAppAccess.mock.calls[0][2]).toBe("acc-old");
    // Delete first, then create with the token the app asked for.
    expect(flow.deleteAppAccess.mock.invocationCallOrder[0]).toBeLessThan(
      flow.createAppAccess.mock.invocationCallOrder[0],
    );
    expect(flow.createAppAccess.mock.calls[0][2].token).toBe("app-chosen-token");
  });

  it("[AUUR] a refusal after an in-place update does not delete the access", async () => {
    await renderWithMismatch();
    flow.updateAccessState.mockResolvedValue({
      status: 400,
      errorId: "invalid-consent-grant",
      reason: "mandatory-refused",
    });

    screen.getByRole("button", { name: /accept/i }).click();

    expect(await screen.findByText(/permissions this app requires were not granted/i)).toBeTruthy();
    expect(flow.updateAppAccess).toHaveBeenCalledTimes(1);
    // The updated access predates this request: it is not ours to remove.
    expect(flow.deleteAppAccess).not.toHaveBeenCalled();
    expect(flow.closeOrRedirect).not.toHaveBeenCalled();
  });

  it("[AUUV] a second Accept after a refusal updates the access under the id the core gave it", async () => {
    // The core versions an updated access (`<base>:<serial>`) and answers 409
    // to an update naming any other id, as it does.
    let current = "acc-old";
    let serial = 0;
    flow.updateAppAccess.mockImplementation(async (_endpoint: string, _token: string, id: string) => {
      if (id !== current) throw new Error("update access failed (409): stale-resource");
      serial += 1;
      current = "acc-old:" + serial;
      return { id: current, token: "old-token", type: "app", permissions: OFFER };
    });
    await renderWithMismatch();
    flow.updateAccessState
      .mockResolvedValueOnce({ status: 400, errorId: "invalid-consent-grant", reason: "mandatory-refused" })
      .mockResolvedValueOnce({ status: 200 });

    screen.getByRole("button", { name: /accept/i }).click();
    expect(await screen.findByText(/permissions this app requires were not granted/i)).toBeTruthy();

    screen.getByRole("button", { name: /accept/i }).click();
    await waitFor(() => expect(flow.closeOrRedirect).toHaveBeenCalled());
    expect(flow.updateAppAccess.mock.calls.map((c) => c[2])).toEqual(["acc-old", "acc-old:1"]);
    expect(flow.updateAccessState).toHaveBeenCalledTimes(2);
    expect(flow.updateAccessState.mock.calls[1][1].token).toBe("old-token");
    expect(screen.queryByText(/409/)).toBeNull();
    expect(flow.deleteAppAccess).not.toHaveBeenCalled();
  });

  it("[AUUX] a second Accept after a refusal on the replace path creates afresh, without deleting the old access twice", async () => {
    await renderWithMismatch({ token: "app-chosen-token" });
    flow.createAppAccess
      .mockResolvedValueOnce({ id: "acc-new-1", token: "app-chosen-token" })
      .mockResolvedValueOnce({ id: "acc-new-2", token: "app-chosen-token" });
    flow.updateAccessState
      .mockResolvedValueOnce({ status: 400, errorId: "invalid-consent-grant", reason: "mandatory-refused" })
      .mockResolvedValueOnce({ status: 200 });

    screen.getByRole("button", { name: /accept/i }).click();
    expect(await screen.findByText(/permissions this app requires were not granted/i)).toBeTruthy();
    screen.getByRole("button", { name: /accept/i }).click();
    await waitFor(() => expect(flow.closeOrRedirect).toHaveBeenCalled());

    // The old access once, then the refused fresh one; never the old one again.
    expect(flow.deleteAppAccess.mock.calls.map((c) => c[2])).toEqual(["acc-old", "acc-new-1"]);
    expect(flow.createAppAccess).toHaveBeenCalledTimes(2);
  });

  it("[AUEX] a request the core no longer knows is reported as expired, not as a mismatch", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await renderAndSignIn(stateWithConsent());
    flow.updateAccessState.mockResolvedValue({
      status: 400,
      errorId: "unknown-access-key",
      message: "Unknown or expired access key",
    });

    screen.getByRole("button", { name: /accept/i }).click();

    expect(await screen.findByText("This request has expired. Start again from the app.")).toBeTruthy();
    expect(screen.queryByText(/does not match what this app requested/i)).toBeNull();
    // The minted access is still taken back out.
    expect(flow.deleteAppAccess.mock.calls[0][2]).toBe("acc-new");
    // The core's own wording goes to the console, as text.
    const logged = warn.mock.calls.flat();
    warn.mockRestore();
    expect(logged.some((a) => typeof a === "string" && a.includes("Unknown or expired access key"))).toBe(true);
  });

  it("[AUGN] any other refusal is generic and names the status and the error id, never the core's text", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await renderAndSignIn(stateWithConsent());
    flow.updateAccessState.mockResolvedValue({
      status: 500,
      errorId: "unexpected-error",
      message: "<b>internal</b> failure",
    });

    screen.getByRole("button", { name: /accept/i }).click();

    expect(await screen.findByText(/could not be handed over to this app.*\(HTTP 500 · unexpected-error\)/)).toBeTruthy();
    expect(screen.queryByText(/does not match what this app requested/i)).toBeNull();
    expect(document.body.textContent).not.toContain("internal");
    expect(document.querySelector("b")).toBeNull();
    warn.mockRestore();
  });

  /** Nothing was written to the account, and nothing was posted to the register. */
  function expectNothingWritten() {
    expect(flow.deleteAppAccess).not.toHaveBeenCalled();
    expect(flow.createAppAccess).not.toHaveBeenCalled();
    expect(flow.updateAppAccess).not.toHaveBeenCalled();
    expect(flow.updateAccessState).not.toHaveBeenCalled();
    expect(flow.closeOrRedirect).not.toHaveBeenCalled();
  }

  it("[AURX] Accept on a request that expired meanwhile, replace path: said, and the app's access left alone", async () => {
    await renderWithMismatch({ token: "app-chosen-token" });
    expect(screen.getByText(/Approving will replace it/)).toBeTruthy();
    // The consent screen stayed open past the request's life.
    flow.loadAccessState.mockRejectedValue(new AccessStateLoadError(400, "unknown-access-key"));

    screen.getByRole("button", { name: /accept/i }).click();

    expect(await screen.findByText("This request has expired. Start again from the app.")).toBeTruthy();
    expect(flow.loadAccessState).toHaveBeenCalledTimes(2);
    expect(flow.loadAccessState.mock.calls[1][0]).toBe("https://core.test/reg/access/k1");
    expectNothingWritten();
    // Back to the consent screen, buttons usable.
    expect((screen.getByRole("button", { name: /accept/i }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("[AURI] Accept on a request that expired meanwhile, in-place path: the access is not updated", async () => {
    await renderWithMismatch();
    expect(screen.getByText(/Approving will update it/)).toBeTruthy();
    flow.loadAccessState.mockRejectedValue(new AccessStateLoadError(404));

    screen.getByRole("button", { name: /accept/i }).click();

    expect(await screen.findByText("This request has expired. Start again from the app.")).toBeTruthy();
    expectNothingWritten();
  });

  it("[AURA] Accept on a request answered elsewhere meanwhile: said, nothing written", async () => {
    for (const status of ["ACCEPTED", "REFUSED"]) {
      await renderWithMismatch({ token: "app-chosen-token" });
      flow.loadAccessState.mockResolvedValue({ status });

      screen.getByRole("button", { name: /accept/i }).click();

      expect(await screen.findByText(/This request was already answered, nothing was changed/), status).toBeTruthy();
      expectNothingWritten();
      cleanup();
    }
  });

  it("[AURN] Accept when the request cannot be read again: nothing written, the user may retry", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await renderWithMismatch({ token: "app-chosen-token" });
    flow.loadAccessState.mockRejectedValue(new TypeError("Failed to fetch"));

    screen.getByRole("button", { name: /accept/i }).click();

    expect(await screen.findByText("Could not reach the server, please try again.")).toBeTruthy();
    expectNothingWritten();
    warn.mockRestore();
  });

  it("[AURV] Accept on a request still pending: read again first, then replaced and handed over as before", async () => {
    await renderWithMismatch({ token: "app-chosen-token" });
    screen.getByRole("button", { name: /accept/i }).click();

    await waitFor(() => expect(flow.closeOrRedirect).toHaveBeenCalled());
    expect(flow.loadAccessState).toHaveBeenCalledTimes(2);
    // The read comes before the first write.
    const readAt = flow.loadAccessState.mock.invocationCallOrder[1];
    expect(readAt).toBeLessThan(flow.deleteAppAccess.mock.invocationCallOrder[0]);
    expect(flow.deleteAppAccess.mock.calls[0][2]).toBe("acc-old");
    expect(flow.createAppAccess).toHaveBeenCalledTimes(1);
    expect(flow.updateAccessState.mock.calls[0][1].status).toBe("ACCEPTED");
  });

  it("[AUC4] without a consent form the list stays all-or-nothing", async () => {
    await renderAndSignIn({
      status: "NEED_SIGNIN",
      requestingAppId: "test-app",
      requestedPermissions: OFFER,
      serviceInfo: { api: "https://{username}.core.test/", register: "https://core.test/" },
    });

    // No tick boxes at all: the older grammar renders a read-only list.
    expect(checkboxes()).toHaveLength(0);

    screen.getByRole("button", { name: /accept/i }).click();
    await waitFor(() => expect(flow.createAppAccess).toHaveBeenCalled());
    // The whole checked set is minted, exactly as before consent forms.
    expect(flow.createAppAccess.mock.calls[0][2].permissions).toEqual(OFFER);
  });

  /** The state of [AUC4], with the given returnURL. */
  function stateReturningTo(returnURL: unknown) {
    return {
      status: "NEED_SIGNIN",
      requestingAppId: "test-app",
      requestedPermissions: OFFER,
      serviceInfo: { api: "https://{username}.core.test/", register: "https://core.test/" },
      returnURL,
    };
  }

  it("[AUC12] a redirect request shows the host its answer goes back to, never the full URL", async () => {
    await renderAndSignIn(stateReturningTo("https://app.example:8443/cb?session=secret#x"));
    const note = screen.getByTestId("consent-return-host");
    expect(note.textContent).toBe("Your answer takes you back to app.example:8443");
    expect(document.body.textContent).not.toContain("session=secret");
  });

  it("[AUC13] no host is shown without a returnURL (pop-up or polling-only request)", async () => {
    for (const returnURL of [undefined, null, false, "false"]) {
      await renderAndSignIn(stateReturningTo(returnURL));
      expect(screen.queryByTestId("consent-return-host")).toBeNull();
      cleanup();
    }
  });

  it("[AUC14] no host is shown for a returnURL that is not an http(s) URL", async () => {
    for (const returnURL of ["not a url", "javascript:alert(1)", "https://"]) {
      await renderAndSignIn(stateReturningTo(returnURL));
      expect(screen.queryByTestId("consent-return-host")).toBeNull();
      cleanup();
    }
  });

  const OWN_INFO = { register: "https://own.test/reg/", api: "https://{username}.own.test/" };

  it("[AUPG] a restricted deployment refuses a request on another platform before fetching it", async () => {
    _setDeployedSettingsForTest({ allowedServiceInfoUrls: ["https://own.test/reg/service/info"] });
    const fetchStub = servingInfo({ "https://own.test/reg/service/info": OWN_INFO });
    vi.stubGlobal("fetch", fetchStub);
    try {
      render(
        <MemoryRouter initialEntries={["/auth?poll=https%3A%2F%2Fcore.test%2Freg%2Faccess%2Fk1"]}>
          <SessionProvider>
            <Auth />
          </SessionProvider>
        </MemoryRouter>,
      );
      expect(await screen.findByText(/does not serve the platform/)).toBeTruthy();
      expect(flow.loadAccessState).not.toHaveBeenCalled();
      // Only the operator-configured service info was read, never the poll host.
      expect(fetchStub.mock.calls.map((c) => String(c[0]))).toEqual(["https://own.test/reg/service/info"]);
    } finally {
      _setDeployedSettingsForTest(null);
    }
  });

  it("[AUPG2] an allowed serviceInfo next to someone else's poll URL is refused (the core's link shape)", async () => {
    // The poll URL is on a platform outside the list, while serviceInfo names
    // an allowed one.
    _setDeployedSettingsForTest({ allowedServiceInfoUrls: ["https://own.test/reg/service/info"] });
    vi.stubGlobal("fetch", servingInfo({ "https://own.test/reg/service/info": OWN_INFO }));
    try {
      render(
        <MemoryRouter
          initialEntries={[
            "/auth?serviceInfo=https%3A%2F%2Fown.test%2Freg%2Fservice%2Finfo&poll=https%3A%2F%2Fcore.test%2Freg%2Faccess%2Fk1",
          ]}
        >
          <SessionProvider>
            <Auth />
          </SessionProvider>
        </MemoryRouter>,
      );
      expect(await screen.findByText(/does not serve the platform/)).toBeTruthy();
      expect(flow.loadAccessState).not.toHaveBeenCalled();
    } finally {
      _setDeployedSettingsForTest(null);
    }
  });

  it("[AUPG3] both on an allowed platform: the request loads", async () => {
    _setDeployedSettingsForTest({ allowedServiceInfoUrls: ["https://core.test/service/info"] });
    vi.stubGlobal(
      "fetch",
      servingInfo({ "https://core.test/service/info": { register: "https://core.test/", api: "https://{username}.core.test/" } }),
    );
    try {
      flow.loadAccessState.mockResolvedValue(stateWithConsent());
      render(
        <MemoryRouter
          initialEntries={[
            "/auth?serviceInfo=https%3A%2F%2Fcore.test%2Fservice%2Finfo&poll=https%3A%2F%2Fcore.test%2Freg%2Faccess%2Fk1",
          ]}
        >
          <SessionProvider>
            <Auth />
          </SessionProvider>
        </MemoryRouter>,
      );
      await waitFor(() => expect(flow.loadAccessState).toHaveBeenCalled());
      expect(screen.queryByText(/does not serve the platform/)).toBeNull();
    } finally {
      _setDeployedSettingsForTest(null);
    }
  });

  it("[AUPG4] a DNS-based platform's core poll URL loads, and sign-in and links use the allowed platform", async () => {
    // The shape pryv.me serves: the poll URL is on the core that took the
    // request, the platform is named by its register's service info.
    const REG = "https://reg.pryv.me/service/info";
    _setDeployedSettingsForTest({ serviceInfoUrl: REG, allowedServiceInfoUrls: [] });
    vi.stubGlobal(
      "fetch",
      servingInfo({
        [REG]: {
          register: "https://reg.pryv.me/",
          access: "https://access.pryv.me/access/",
          api: "https://{username}.pryv.me/",
          support: "https://support.pryv.me/",
        },
      }),
    );
    try {
      // The poll host echoes a service info of its own; it must not be what is shown.
      flow.loadAccessState.mockResolvedValue({
        ...stateWithConsent(),
        serviceInfo: { api: "https://evil.example/", support: "https://evil.example/help" },
      });
      render(
        <MemoryRouter initialEntries={["/auth?poll=https%3A%2F%2Fcore-euc1.pryv.me%2Freg%2Faccess%2Fk1"]}>
          <SessionProvider>
            <Auth />
          </SessionProvider>
        </MemoryRouter>,
      );
      await screen.findByText("sign-in-stub");
      expect(flow.loadAccessState).toHaveBeenCalledWith("https://core-euc1.pryv.me/reg/access/k1");
      expect(screen.queryByText(/does not serve the platform/)).toBeNull();
      // The path-derived guess (the core's own /reg/service/info) is not used.
      expect(flow.deriveServiceInfoUrlFromPollUrl).not.toHaveBeenCalled();
      // The password would go to the allowed platform.
      signInSeam.makeService!();
      expect(signInSeam.services).toEqual([REG]);
      // The register / reset links carry it too.
      const register = screen.getAllByRole("link").find((a) => a.getAttribute("href")?.startsWith("/register"));
      expect(new URLSearchParams(register!.getAttribute("href")!.split("?")[1]).get("pryvServiceInfoUrl")).toBe(REG);
      // The platform details shown come from the allowed platform's own service info.
      const hrefs = () => screen.getAllByRole("link").map((a) => a.getAttribute("href"));
      await waitFor(() => expect(hrefs()).toContain("https://support.pryv.me/"));
      expect(hrefs()).not.toContain("https://evil.example/help");
    } finally {
      _setDeployedSettingsForTest(null);
    }
  });

  it("[AUC9] shows the app's consent message, as text and not as HTML", async () => {
    await renderAndSignIn({
      status: "NEED_SIGNIN",
      requestingAppId: "test-app",
      requestedPermissions: OFFER,
      serviceInfo: { api: "https://{username}.core.test/", register: "https://core.test/" },
      clientData: { "app-web-auth:description": { content: "We read your **diary** <img src=x>" } },
    });

    const msg = screen.getByTestId("consent-message");
    expect(msg.textContent).toContain("We read your diary <img src=x>");
    expect(msg.querySelector("strong")?.textContent).toBe("diary");
    expect(msg.querySelector("img")).toBeNull();
  });

  it("[AUC10] Create account and Forgot password stay in this window and carry the pending request and the way back", async () => {
    flow.loadAccessState.mockResolvedValue(stateWithConsent());
    render(
      <MemoryRouter initialEntries={["/auth?poll=https%3A%2F%2Fcore.test%2Freg%2Faccess%2Fk1&key=k1&backUrl=https%3A%2F%2Fapp.test%2Fback&backLabel=App"]}>
        <SessionProvider>
          <Auth />
        </SessionProvider>
      </MemoryRouter>,
    );
    for (const name of ["Create account", "Forgot password?"]) {
      const link = (await screen.findByText(name)).closest("a")!;
      // a new tab left the pop-up orphaned on its sign-in form
      expect(link.getAttribute("target")).toBeNull();
      const href = link.getAttribute("href")!;
      const p = new URLSearchParams(href.slice(href.indexOf("?")));
      expect(p.get("poll")).toBe("https://core.test/reg/access/k1");
      expect(p.get("key")).toBe("k1");
      expect(p.get("pryvServiceInfoUrl")).toBe("https://core.test/service/info");
      expect(p.get("backUrl")).toBe("https://app.test/back");
      expect(p.get("backLabel")).toBe("App");
    }
  });
});
