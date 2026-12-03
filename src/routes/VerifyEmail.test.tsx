// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/**
 * [VEML] The landing page of the verification mail: the link pre-fills the
 * code and waits for a click (link scanners open links), and the "verified"
 * page offers no sign-in to someone already signed in to that account.
 */

type VerifyValue = typeof import("../lib/emailVerification").verifyEmailValue;
const verify = vi.hoisted(() => ({
  value: vi.fn(),
  actual: null as unknown as VerifyValue,
}));
vi.mock("../lib/emailVerification", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/emailVerification")>();
  verify.actual = actual.verifyEmailValue;
  return { ...actual, verifyEmailValue: verify.value };
});

/** A link token as cores mint them (43 characters). */
const LINK_TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdE";
vi.mock("../lib/service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/service")>()),
  getService: () => ({ apiEndpointFor: async (u: string) => `https://${u}.core.test/` }),
}));

/** Tokens the core still accepts. */
const live = vi.hoisted(() => ({ tokens: new Set<string>() }));
vi.mock("pryv", () => ({
  default: {
    Service: class {},
    // A stored session: the token is the URL's user part.
    Connection: class {
      apiEndpoint: string;
      constructor(apiEndpoint: string) {
        this.apiEndpoint = apiEndpoint;
      }
      async accessInfo() {
        if (!live.tokens.has(new URL(this.apiEndpoint).username)) throw new Error("invalid-access-token");
        return { name: "session" };
      }
    },
  },
}));

import "../i18n";
import VerifyEmail from "./VerifyEmail";
import { SessionContext, type Session } from "../lib/useSession";
import { STORE_KEY_API, STORE_KEY_SERVICE, type PryvConnection } from "../lib/sessionStore";

/** A session held by this tab, for `apiEndpoint`, valid while its token is live. */
function held(apiEndpoint: string): PryvConnection {
  return {
    apiEndpoint,
    accessInfo: async () => {
      if (!live.tokens.has(new URL(apiEndpoint).username)) throw new Error("invalid-access-token");
      return {};
    },
  } as unknown as PryvConnection;
}

function page(connection: PryvConnection | null = null, entry = `/verify-email?username=alice&verifyToken=${LINK_TOKEN}`) {
  const session: Session = {
    connection,
    setConnection: () => {},
    actingAs: null,
    actAs: () => {},
    backToParent: () => {},
  };
  render(
    <SessionContext.Provider value={session}>
      <MemoryRouter initialEntries={[entry]}>
        <VerifyEmail />
      </MemoryRouter>
    </SessionContext.Provider>,
  );
}

async function verifyNow() {
  fireEvent.click(screen.getByRole("button", { name: "Verify email" }));
  await waitFor(() => expect(screen.getByText("Go to your account")).toBeTruthy());
  // Let the session check settle.
  await new Promise((r) => setTimeout(r, 20));
}

const signInShown = () => screen.queryByText("Sign in") != null;

describe("[VEML] VerifyEmail", () => {
  beforeEach(() => {
    verify.value.mockReset();
    verify.value.mockImplementation(async () => ({ email: "alice@example.com", primary: false }));
  });
  afterEach(() => {
    cleanup();
    live.tokens.clear();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("[VEM1] the mailed link pre-fills the code and verifies nothing before the click", async () => {
    page();
    expect((screen.getByLabelText(/code/i) as HTMLInputElement).value).toBe(LINK_TOKEN);
    await new Promise((r) => setTimeout(r, 20));
    expect(verify.value).not.toHaveBeenCalled();
    await verifyNow();
    expect(verify.value).toHaveBeenCalledTimes(1);
    expect(verify.value.mock.calls[0][2]).toBe(LINK_TOKEN);
  });

  /** The real call, with the core answering `reply` (status `status`). */
  function core(reply: unknown, status = 200) {
    verify.value.mockImplementation(verify.actual);
    const fetchMock = vi.fn(async (_url: string, _init: { body: string }) => ({
      ok: status < 300,
      status,
      json: async () => reply,
    }));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("[VEM4] a short value is sent as the code, a link token as the token", async () => {
    const fetchMock = core({ email: "alice@example.com" });
    page(null, "/verify-email?username=alice");
    fireEvent.change(screen.getByLabelText(/code/i), { target: { value: " k7qm 2xrd " } });
    await verifyNow();
    expect(fetchMock.mock.calls[0][0]).toBe("https://alice.core.test/account/verify-email");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ appId: "pryv-user-account", code: "K7QM-2XRD" });
    cleanup();
    page();
    await verifyNow();
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ appId: "pryv-user-account", token: LINK_TOKEN });
  });

  it("[VEM5] a short value is shown as the mail prints it once the field is left", async () => {
    page(null, "/verify-email?username=alice");
    const field = screen.getByLabelText(/code/i) as HTMLInputElement;
    fireEvent.change(field, { target: { value: "k7qm2xrd" } });
    fireEvent.blur(field);
    expect(field.value).toBe("K7QM-2XRD");
  });

  it("[VEM6] a wrong code: the invalid-code text; a code of the wrong length: no call, the length text", async () => {
    core({ error: { id: "invalid-access-token", message: "The verification code is invalid or expired." } }, 401);
    page(null, "/verify-email?username=alice");
    fireEvent.change(screen.getByLabelText(/code/i), { target: { value: "K7QM-2XRD" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify email" }));
    await screen.findByText(/This verification code is invalid or has expired/);
    cleanup();
    const fetchMock = core({ email: "alice@example.com" });
    page(null, "/verify-email?username=alice");
    fireEvent.change(screen.getByLabelText(/code/i), { target: { value: "K7QM-2XR" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify email" }));
    await screen.findByText("The code has 8 characters, as in XXXX-XXXX.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("[VEM7] a core without the code refuses its shape: the same invalid-code text", async () => {
    core({ error: { id: "invalid-parameters-format", message: "The parameters' format is invalid." } }, 400);
    page(null, "/verify-email?username=alice");
    fireEvent.change(screen.getByLabelText(/code/i), { target: { value: "K7QM-2XRD" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify email" }));
    await screen.findByText(/This verification code is invalid or has expired/);
  });

  it("[VEM2] not signed in: Sign in is offered", async () => {
    page();
    await verifyNow();
    expect(signInShown()).toBe(true);
  });

  it("[VEM3] signed in to this account, on this page or in another tab: no Sign in; another account or a dead session: Sign in", async () => {
    live.tokens.add("tok");
    live.tokens.add("bobtok");
    // This tab.
    page(held("https://tok@alice.core.test/"));
    await verifyNow();
    expect(signInShown()).toBe(false);
    cleanup();
    // Another tab stored it after this page loaded.
    localStorage.setItem(STORE_KEY_SERVICE, "https://reg.core.test/service/info");
    localStorage.setItem(STORE_KEY_API, "https://tok@alice.core.test/");
    page();
    await verifyNow();
    expect(signInShown()).toBe(false);
    cleanup();
    localStorage.clear();
    // Bob is signed in, the link verified Alice's address.
    page(held("https://bobtok@bob.core.test/"));
    await verifyNow();
    expect(signInShown()).toBe(true);
    cleanup();
    localStorage.setItem(STORE_KEY_SERVICE, "https://reg.core.test/service/info");
    localStorage.setItem(STORE_KEY_API, "https://bobtok@bob.core.test/");
    page();
    await verifyNow();
    expect(signInShown()).toBe(true);
    cleanup();
    // Alice's session, but its token no longer answers.
    live.tokens.delete("tok");
    page(held("https://tok@alice.core.test/"));
    await verifyNow();
    expect(signInShown()).toBe(true);
  });
});
