// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { webcrypto } from "node:crypto";
import type { ReactNode } from "react";

/**
 * `/auth` and the decide proof (lib/decideProof): a request another browser
 * or device opened first, or a decision the core refuses for want of the
 * proof, ends on a card that says so, never on a sign-in form or a consent
 * screen the page could not complete. With a stand-in core applying the
 * contract, a reload and the register route's read keep the same proof, so
 * the user still decides.
 *
 * `accessFlow`'s HTTP touchpoints are mocked; the reload cases hand the two
 * access-state calls back to the real ones, talking to the stand-in core.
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

vi.mock("../components/consent/ConsentSignIn", () => ({
  ConsentSignIn: ({
    onSignedIn,
    footer,
  }: {
    onSignedIn: (s: { username: string; personalToken: string; endpoint: string }) => void;
    footer?: ReactNode | ((formBusy: boolean) => ReactNode);
  }) => (
    <div>
      <button
        type="button"
        onClick={() =>
          void onSignedIn({ username: "alice", personalToken: "personal-token", endpoint: "https://alice.core.test/" })
        }
      >
        sign-in-stub
      </button>
      {typeof footer === "function" ? footer(false) : footer}
    </div>
  ),
}));

vi.mock("pryv", () => ({ default: { Service: class {} } }));

import Auth from "./Auth";
import { SessionProvider } from "../lib/session";
import { AccessStateLoadError } from "../lib/accessFlow";
import { _resetDecideProofMemoryForTest, challengeOf } from "../lib/decideProof";
import { requestExternalIdFromSearch } from "../lib/externalId";
import { mockDecideCore } from "../test/decideCore";

const POLL = "https://core.test/reg/access/k1";
const OFFER = [{ streamId: "diary", level: "read", defaultName: "Journal" }];
const PENDING = {
  requestingAppId: "test-app",
  requestedPermissions: OFFER,
  serviceInfo: { api: "https://{username}.core.test/", register: "https://core.test/" },
};
const CLAIMED_TEXT = /already opened in another browser or device/;
const PROOF_TEXT = /cannot be completed here/;

function renderAuth() {
  render(
    <MemoryRouter initialEntries={["/auth?poll=" + POLL]}>
      <SessionProvider>
        <Auth />
      </SessionProvider>
    </MemoryRouter>,
  );
}

async function signIn() {
  (await screen.findByText("sign-in-stub")).click();
  await screen.findByText(/is requesting permission/);
}

describe("[AUDP] /auth decide proof", () => {
  beforeEach(() => {
    for (const fn of Object.values(flow)) if (typeof fn.mockReset === "function") fn.mockReset();
    flow.deriveServiceInfoUrlFromPollUrl.mockReturnValue("https://core.test/service/info");
    flow.checkAppAccess.mockResolvedValue({ checkedPermissions: OFFER });
    flow.createAppAccess.mockResolvedValue({ id: "acc-new", token: "app-token" });
    flow.loadAccessState.mockResolvedValue({ status: "NEED_SIGNIN", ...PENDING });
    vi.stubGlobal("crypto", webcrypto);
    localStorage.clear();
    _resetDecideProofMemoryForTest();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
    _resetDecideProofMemoryForTest();
  });

  it("[AUD1] a request claimed by another page session at load: the card, no sign-in form", async () => {
    flow.loadAccessState.mockRejectedValue(new AccessStateLoadError(409, "access-request-claimed"));
    renderAuth();
    expect((await screen.findByTestId("decide-blocked")).textContent).toMatch(CLAIMED_TEXT);
    expect(screen.queryByText("sign-in-stub")).toBe(null);
    expect(screen.queryByText(/Invalid data from Access server/)).toBe(null);
  });

  it("[AUD2] 401 invalid-decide-verifier on accept: the card, the minted access removed, nothing handed over", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    flow.updateAccessState.mockResolvedValue({ status: 401, errorId: "invalid-decide-verifier" });
    renderAuth();
    await signIn();
    screen.getByRole("button", { name: /accept/i }).click();
    expect((await screen.findByTestId("decide-blocked")).textContent).toMatch(CLAIMED_TEXT);
    await waitFor(() => expect(flow.deleteAppAccess).toHaveBeenCalledWith("https://alice.core.test/", "personal-token", "acc-new"));
    expect(flow.closeOrRedirect).not.toHaveBeenCalled();
  });

  it("[AUD3] 401 invalid-decide-verifier on refuse: the card, the window neither closed nor sent back", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    flow.updateAccessState.mockResolvedValue({ status: 401, errorId: "invalid-decide-verifier" });
    renderAuth();
    await signIn();
    screen.getByRole("button", { name: /reject/i }).click();
    expect((await screen.findByTestId("decide-blocked")).textContent).toMatch(CLAIMED_TEXT);
    expect(flow.updateAccessState.mock.calls[0][1].status).toBe("REFUSED");
    expect(flow.closeOrRedirect).not.toHaveBeenCalled();
    expect(warn.mock.calls.flat().join(" ")).toContain("invalid-decide-verifier");
  });

  it("[AUD4] 400 decide-proof-required, on accept and on refuse: the generic card, the id logged", async () => {
    for (const button of [/accept/i, /reject/i]) {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      flow.updateAccessState.mockResolvedValue({ status: 400, errorId: "decide-proof-required" });
      renderAuth();
      await signIn();
      screen.getByRole("button", { name: button }).click();
      expect((await screen.findByTestId("decide-blocked")).textContent, String(button)).toMatch(PROOF_TEXT);
      expect(flow.closeOrRedirect, String(button)).not.toHaveBeenCalled();
      expect(warn.mock.calls.flat().join(" "), String(button)).toContain("decide-proof-required");
      cleanup();
      warn.mockRestore();
      flow.updateAccessState.mockReset();
    }
  });

  async function withRealAccessState() {
    const real = await vi.importActual<typeof import("../lib/accessFlow")>("../lib/accessFlow");
    flow.loadAccessState.mockImplementation(real.loadAccessState);
    flow.updateAccessState.mockImplementation(real.updateAccessState);
    const core = mockDecideCore({ pollUrl: POLL, pending: PENDING });
    vi.stubGlobal("fetch", vi.fn(core.fetch));
    return core;
  }

  it("[AUD5] a reload keeps deciding: the stored verifier proves the claim made before it", async () => {
    const core = await withRealAccessState();
    renderAuth();
    await screen.findByText("sign-in-stub");
    expect(core.claimed()).not.toBe(null);
    // Reload: the page's memory is gone, its storage is not.
    cleanup();
    _resetDecideProofMemoryForTest();
    renderAuth();
    await signIn();
    expect(core.reads).toHaveLength(2);
    expect(core.reads[1].challenge).toBe(core.reads[0].challenge);
    screen.getByRole("button", { name: /accept/i }).click();
    await waitFor(() => expect(flow.closeOrRedirect).toHaveBeenCalled());
    expect(core.posts).toHaveLength(1);
    expect(core.posts[0]).toMatchObject({ status: "ACCEPTED", answer: 200 });
    expect(core.posts[0].verifier).not.toBe(null);
    expect(core.status()).toBe("ACCEPTED");
    expect(screen.queryByTestId("decide-blocked")).toBe(null);
  });

  it("[AUD6] the register route's read reuses the verifier: no 409, and the page decides after it", async () => {
    const core = await withRealAccessState();
    renderAuth();
    await screen.findByText("sign-in-stub");
    cleanup();
    // The register page reads the request again on its way.
    expect(await requestExternalIdFromSearch("?poll=" + encodeURIComponent(POLL))).toBe(null);
    expect(core.reads[1].challenge).toBe(core.reads[0].challenge);
    // Back on /auth (a new page load).
    _resetDecideProofMemoryForTest();
    renderAuth();
    await signIn();
    screen.getByRole("button", { name: /reject/i }).click();
    await waitFor(() => expect(flow.closeOrRedirect).toHaveBeenCalled());
    expect(core.reads.map((r) => r.challenge)).toEqual(Array(3).fill(core.reads[0].challenge));
    expect(core.status()).toBe("REFUSED");
    expect(core.posts[0].verifier).not.toBe(null);
  });

  it("[AUD8] reopened after a refusal (the core's 403 with the state): the decided outcome, not a load error", async () => {
    const core = await withRealAccessState();
    renderAuth();
    await signIn();
    screen.getByRole("button", { name: /reject/i }).click();
    await waitFor(() => expect(core.status()).toBe("REFUSED"));
    cleanup();
    flow.closeOrRedirect.mockClear();
    _resetDecideProofMemoryForTest();
    sessionStorage.clear(); // not this tab's own decision
    renderAuth();
    await waitFor(() => expect(flow.closeOrRedirect).toHaveBeenCalled());
    expect(flow.closeOrRedirect.mock.calls[0][1]).toMatchObject({ status: "REFUSED" });
    expect(await screen.findByText(/This request is complete/)).toBeTruthy();
    expect(screen.queryByText(/Invalid data from Access server/)).toBe(null);
    expect(screen.queryByText("sign-in-stub")).toBe(null);
  });

  it("[AUD9] Accept reads the request again with the same challenge: echoed, no 409, and the decision carries the verifier", async () => {
    const core = await withRealAccessState();
    renderAuth();
    await signIn();
    screen.getByRole("button", { name: /accept/i }).click();
    await waitFor(() => expect(flow.closeOrRedirect).toHaveBeenCalled());
    // The load, then the read before anything is written, both as the auth page.
    expect(core.reads).toHaveLength(2);
    expect(core.reads[1].challenge).toBe(core.reads[0].challenge);
    for (const read of core.reads) expect(new URL(read.url).searchParams.get("authPage")).toBe("1");
    expect(core.posts).toHaveLength(1);
    expect(core.posts[0]).toMatchObject({ status: "ACCEPTED", answer: 200 });
    expect(await challengeOf(core.posts[0].verifier as string)).toBe(core.claimed());
    expect(screen.queryByTestId("decide-blocked")).toBe(null);
  });

  it("[AUDA] another tab stored its own verifier after the claim: the read before Accept still uses this page's claim", async () => {
    const core = await withRealAccessState();
    renderAuth();
    await signIn();
    // A second tab of the same browser raced the first read and stored its own
    // verifier for the same poll URL after this page's claim was bound.
    const key = Object.keys(localStorage).find((k) => k.startsWith("decide-proof:")) as string;
    localStorage.setItem(key, JSON.stringify({ verifier: "x".repeat(43), expiresAt: Date.now() + 60_000 }));
    screen.getByRole("button", { name: /accept/i }).click();
    await waitFor(() => expect(flow.closeOrRedirect).toHaveBeenCalled());
    expect(core.reads[1].challenge).toBe(core.reads[0].challenge);
    expect(core.status()).toBe("ACCEPTED");
    expect(screen.queryByTestId("decide-blocked")).toBe(null);
  });

  it("[AUD7] a second browser opening the link after the first: the card, and the first still decides", async () => {
    const core = await withRealAccessState();
    renderAuth();
    await screen.findByText("sign-in-stub");
    const firstStorage: Record<string, string> = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) as string;
      firstStorage[k] = localStorage.getItem(k) as string;
    }
    cleanup();
    // The second browser: its own storage and memory.
    localStorage.clear();
    _resetDecideProofMemoryForTest();
    renderAuth();
    expect((await screen.findByTestId("decide-blocked")).textContent).toMatch(CLAIMED_TEXT);
    expect(screen.queryByText("sign-in-stub")).toBe(null);
    cleanup();
    // Back to the first browser.
    localStorage.clear();
    for (const [k, v] of Object.entries(firstStorage)) localStorage.setItem(k, v);
    _resetDecideProofMemoryForTest();
    renderAuth();
    await signIn();
    screen.getByRole("button", { name: /accept/i }).click();
    await waitFor(() => expect(flow.closeOrRedirect).toHaveBeenCalled());
    expect(core.status()).toBe("ACCEPTED");
  });
});
