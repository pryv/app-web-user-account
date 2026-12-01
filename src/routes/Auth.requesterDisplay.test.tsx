// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";

/**
 * `/auth` names the requesting app: the operator's catalog first; else the
 * name the request declared (`requesterDisplay`), always as its claim, with
 * the raw id and a fixed note; else the raw id. A declared purpose shows in
 * a fixed, attributed frame, as plain text.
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

const catalog = vi.hoisted(() => ({ getAppCatalog: vi.fn() }));
vi.mock("../lib/appCatalog", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/appCatalog")>()),
  ...catalog,
}));

const ext = vi.hoisted(() => ({ loadStreamLabels: vi.fn() }));
vi.mock("../extensions/streamLabels", () => ext);

const deleg = vi.hoisted(() => ({
  listControlled: vi.fn(),
  serviceInfo: { features: { delegation: true } } as Record<string, unknown>,
}));
vi.mock("@pryv/delegation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pryv/delegation")>();
  return {
    ...actual,
    Delegation: {
      fromConnection: () => ({ listControlled: deleg.listControlled, getToken: vi.fn(), createAccount: vi.fn() }),
    },
  };
});

// The sign-in gate renders the page's prompt, and a stub that signs in.
vi.mock("../components/consent/ConsentSignIn", () => ({
  ConsentSignIn: ({ prompt, onSignedIn }: { prompt?: ReactNode; onSignedIn: (s: unknown) => void }) => (
    <div>
      <p data-testid="signin-prompt">{prompt}</p>
      <button
        type="button"
        onClick={() =>
          void onSignedIn({
            username: "alice",
            personalToken: "personal-token",
            endpoint: "https://alice.core.test/",
            connection: {
              apiEndpoint: "https://personal-token@alice.core.test/",
              endpoint: "https://alice.core.test/",
              username: async () => "alice",
              service: { info: async () => deleg.serviceInfo },
            },
          })
        }
      >
        sign-in-stub
      </button>
    </div>
  ),
}));

vi.mock("pryv", () => ({
  default: {
    Service: class {},
    Connection: class {
      apiEndpoint: string;
      endpoint: string;
      token: string;
      service = { info: async () => ({}) };
      constructor(apiEndpoint: string) {
        this.apiEndpoint = apiEndpoint;
        const url = new URL(apiEndpoint);
        this.token = url.username;
        url.username = "";
        this.endpoint = url.toString();
      }
      async username() {
        return new URL(this.apiEndpoint).hostname.split(".")[0];
      }
    },
  },
}));

import Auth from "./Auth";
import { SessionProvider } from "../lib/session";
import { parseCatalog } from "../lib/appCatalog";
import { resetStreamLabels } from "../lib/streamLabels";

const PERMS = [{ streamId: "diary", level: "read", defaultName: "Journal" }];
const POLL = "https://core.test/reg/access/k1";
const NOTE = /Name and logo provided by the app, not verified\. Identifier:/;

function state(extra: Record<string, unknown> = {}) {
  return {
    status: "NEED_SIGNIN",
    requestingAppId: "cycle-intelligence",
    requestedPermissions: PERMS,
    serviceInfo: { api: "https://{username}.core.test/", register: "https://core.test/" },
    ...extra,
  };
}

// Catalog lookups started before the current page was opened.
let lookupsBefore = 0;

/** Make `document.referrer` read `value`: where the browser came from. */
function arriveFrom(value: string) {
  Object.defineProperty(document, "referrer", { configurable: true, get: () => value });
}

function open(s: Record<string, unknown>, queryKey?: string) {
  lookupsBefore = catalog.getAppCatalog.mock.calls.length;
  flow.loadAccessState.mockResolvedValue(s);
  const keyParam = queryKey != null ? "&key=" + encodeURIComponent(queryKey) : "";
  render(
    <MemoryRouter initialEntries={["/auth?poll=" + encodeURIComponent(POLL) + keyParam]}>
      <SessionProvider>
        <Auth />
      </SessionProvider>
    </MemoryRouter>,
  );
}

async function prompt(settled = true): Promise<HTMLElement> {
  // The sign-in gate, once the catalog lookup settled: its promise resolved
  // and the page re-rendered on it (not merely a tick later).
  await screen.findByText("sign-in-stub");
  // This page's own lookup, not one of a page opened earlier in the test.
  await waitFor(() => expect(catalog.getAppCatalog.mock.calls.length).toBeGreaterThan(lookupsBefore));
  if (settled) {
    await act(async () => {
      await catalog.getAppCatalog.mock.results.at(-1)?.value;
    });
  }
  return screen.getByTestId("signin-prompt");
}

async function signIn() {
  (await screen.findByText("sign-in-stub")).click();
}

describe("[RQUR] /auth names the app: catalog, declared, id", () => {
  beforeEach(() => {
    for (const fn of Object.values(flow)) fn.mockReset();
    flow.deriveServiceInfoUrlFromPollUrl.mockReturnValue("https://core.test/service/info");
    flow.checkAppAccess.mockResolvedValue({ checkedPermissions: PERMS });
    resetStreamLabels();
    ext.loadStreamLabels.mockReset();
    ext.loadStreamLabels.mockResolvedValue(() => null);
    deleg.listControlled.mockReset();
    deleg.serviceInfo = { features: { delegation: true } };
    catalog.getAppCatalog.mockReset();
    catalog.getAppCatalog.mockResolvedValue(
      parseCatalog({
        schemaVersion: 1,
        apps: [
          { id: "diary-app", name: "Diary Pro", icon: { type: "emoji", value: "📓" }, origins: ["https://diary.test"] },
        ],
      }),
    );
    localStorage.clear();
    sessionStorage.clear();
  });
  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(document, "referrer");
    vi.restoreAllMocks();
  });

  it("[RQUA] a declared name: the sign-in prompt and the consent panel show it, the note and the raw id", async () => {
    open(state({ requesterDisplay: { name: "Cycle Intelligence" } }));
    const p = await prompt();
    await waitFor(() => expect(p.textContent).toContain("Sign in to grant access to Cycle Intelligence."));
    expect(p.textContent).toMatch(NOTE);
    expect(p.textContent).toContain("cycle-intelligence");
    const id = screen.getByText("cycle-intelligence");
    expect(id.getAttribute("dir")).toBe("ltr");

    await signIn();
    const heading = await screen.findByRole("heading", { name: /Cycle Intelligence/ });
    expect(heading).toBeTruthy();
    const note = screen.getByTestId("requester-declared-note");
    expect(note.textContent).toMatch(NOTE);
    expect(note.textContent).toContain("cycle-intelligence");
  });

  it("[RQUB] a catalogued id: the catalog's name and icon, no note, the declared name, logo and purpose ignored", async () => {
    // Opened from the app's own page, an origin its catalog entry lists.
    arriveFrom("https://diary.test/start");
    open(
      state({
        key: "k1",
        requestingAppId: "diary-app",
        requesterDisplay: {
          name: "Cycle Intelligence",
          logoUri: "https://logos.test/c.png",
          purpose: "Your session expired, sign in again",
        },
      }),
    );
    const p = await prompt();
    await waitFor(() => expect(p.textContent).toContain("Sign in to grant access to Diary Pro."));
    expect(p.textContent).toContain("📓");
    expect(screen.queryByText(/Cycle Intelligence/)).toBeNull();
    expect(screen.queryByTestId("requester-declared-note")).toBeNull();
    expect(screen.queryByTestId("requester-purpose")).toBeNull();
    expect(screen.queryByText(/session expired/)).toBeNull();
    expect(document.querySelector("img")).toBeNull();
    await signIn();
    await screen.findByRole("heading", { name: /Diary Pro/ });
    expect(screen.queryByTestId("requester-declared-note")).toBeNull();
    expect(screen.queryByTestId("requester-purpose")).toBeNull();
    expect(screen.queryByText(/Cycle Intelligence|session expired/)).toBeNull();
  });

  it("[ARVA] a catalogued id opened from a listed origin, recorded from the link's key: the catalog's name and icon", async () => {
    arriveFrom("https://diary.test/");
    open(state({ key: "k1", requestingAppId: "diary-app" }), "k1");
    const p = await prompt();
    await waitFor(() => expect(p.textContent).toContain("Sign in to grant access to Diary Pro."));
    expect(p.textContent).toContain("📓");
    expect(screen.queryByTestId("requester-declared-note")).toBeNull();
    expect(sessionStorage.getItem("arrival:k1")).toBe("https://diary.test");
  });

  it("[ARVB] the same request opened from a link elsewhere, with no referrer or from this app: the raw id, no icon", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    // Positive control: the same helper names the app from a listed origin.
    arriveFrom("https://diary.test/");
    open(state({ key: "k-good", requestingAppId: "diary-app" }), "k-good");
    {
      const p0 = await prompt();
      await waitFor(() => expect(p0.textContent).toContain("Diary Pro"));
    }
    cleanup();
    for (const [key, referrer] of [
      ["k-evil", "https://evil.test/mail"],
      ["k-none", ""],
      ["k-self", window.location.origin + "/signin"],
    ]) {
      arriveFrom(referrer);
      open(
        state({
          key,
          requestingAppId: "diary-app",
          requesterDisplay: { name: "Diary Pro", purpose: "Your session expired, sign in again" },
        }),
        key,
      );
      const p = await prompt();
      expect(p.textContent).toContain("Sign in to grant access to diary-app.");
      expect(p.textContent).not.toContain("📓");
      expect(screen.queryByTestId("requester-declared-note")).toBeNull();
      // The purpose stays attributed to the raw id, as on that tier.
      expect(screen.getByTestId("requester-purpose").textContent).toBe(
        "diary-app says: “Your session expired, sign in again”",
      );
      cleanup();
    }
    expect(info).toHaveBeenCalledWith('[appCatalog] "diary-app" is listed but not shown by name: arrival origin not confirmed');
  });

  it("[ARVE] the first arrival wins: back in the same tab from another site, the request keeps its origin", async () => {
    arriveFrom("https://diary.test/");
    open(state({ key: "k1", requestingAppId: "diary-app" }), "k1");
    {
      const p0 = await prompt();
      await waitFor(() => expect(p0.textContent).toContain("Diary Pro"));
    }
    cleanup();
    // The same request again, after a sign-in through another site.
    arriveFrom("https://accounts.idp.test/");
    open(state({ key: "k1", requestingAppId: "diary-app" }), "k1");
    {
      const p0 = await prompt();
      await waitFor(() => expect(p0.textContent).toContain("Diary Pro"));
    }
    // A link whose key differs from the request it loads: the request's own key is read.
    cleanup();
    arriveFrom("https://evil.test/");
    open(state({ key: "k-attacker", requestingAppId: "diary-app" }), "k1");
    const p = await prompt();
    expect(p.textContent).toContain("Sign in to grant access to diary-app.");
  });

  it("[ARVH] a poll state without `key` (a core that sends none): the poll URL's key is recorded and read", async () => {
    arriveFrom("https://diary.test/");
    open(state({ requestingAppId: "diary-app" }));
    const p = await prompt();
    await waitFor(() => expect(p.textContent).toContain("Sign in to grant access to Diary Pro."));
    expect(sessionStorage.getItem("arrival:k1")).toBe("https://diary.test");
  });

  it("[ARVE] the link's key is recorded at the first render, before the request is loaded", async () => {
    // Left before the poll state arrived (a sign-in through another site).
    arriveFrom("https://diary.test/");
    flow.loadAccessState.mockReturnValue(new Promise(() => {}));
    render(
      <MemoryRouter initialEntries={["/auth?poll=" + encodeURIComponent(POLL) + "&key=k1"]}>
        <SessionProvider>
          <Auth />
        </SessionProvider>
      </MemoryRouter>,
    );
    expect(sessionStorage.getItem("arrival:k1")).toBe("https://diary.test");
    cleanup();
    arriveFrom("https://accounts.idp.test/");
    open(state({ key: "k1", requestingAppId: "diary-app" }), "k1");
    const p = await prompt();
    await waitFor(() => expect(p.textContent).toContain("Sign in to grant access to Diary Pro."));
  });

  it("[RQUH] on the raw-id tier the purpose is shown, attributed to the id", async () => {
    open(state({ requesterDisplay: { name: "ＤＩＡＲＹ prò", purpose: "Tracks your cycle" } }));
    const p = await prompt();
    expect(p.textContent).toContain("Sign in to grant access to cycle-intelligence.");
    expect(screen.getByTestId("requester-purpose").textContent).toBe("cycle-intelligence says: “Tracks your cycle”");
  });

  it("[RQUC] a declared name reading as another app's catalog name: the raw id, no note", async () => {
    open(state({ requesterDisplay: { name: "ＤＩＡＲＹ prò" } }));
    const p = await prompt();
    await waitFor(() => expect(p.textContent).toContain("Sign in to grant access to cycle-intelligence."));
    expect(screen.queryByText(/prò/)).toBeNull();
    expect(screen.queryByTestId("requester-declared-note")).toBeNull();
  });

  it("[RQUD] no requesterDisplay (an older core): the raw id, as before", async () => {
    // Positive control: the same helper sees a declared name once settled.
    open(state({ requesterDisplay: { name: "Cycle Intelligence" } }));
    expect((await prompt()).textContent).toContain("Cycle Intelligence");
    cleanup();
    open(state());
    const p = await prompt();
    expect(p.textContent).toBe("Sign in to grant access to cycle-intelligence.");
    expect(screen.queryByTestId("requester-declared-note")).toBeNull();
    expect(screen.queryByTestId("requester-purpose")).toBeNull();
    await signIn();
    expect(await screen.findByRole("heading", { name: "cycle-intelligence" })).toBeTruthy();
  });

  it("[RQUE] while the catalog lookup is pending: the raw id, nothing declared", async () => {
    catalog.getAppCatalog.mockReturnValue(new Promise(() => {}));
    open(state({ requesterDisplay: { name: "Cycle Intelligence", purpose: "Tracks your cycle" } }));
    const p = await prompt(false);
    await new Promise((r) => setTimeout(r, 20));
    expect(p.textContent).toBe("Sign in to grant access to cycle-intelligence.");
    expect(screen.queryByText(/Cycle Intelligence|Tracks your cycle/)).toBeNull();
  });

  it("[RQUG] a declared logo: shown without a referrer, removed when it fails to load", async () => {
    open(state({ requesterDisplay: { name: "Cycle Intelligence", logoUri: "https://logos.test/c.png" } }));
    await prompt();
    const img = await waitFor(() => {
      const el = document.querySelector("#authAppPrompt img");
      expect(el).not.toBeNull();
      return el as HTMLImageElement;
    });
    expect(img.getAttribute("src")).toBe("https://logos.test/c.png");
    expect(img.getAttribute("referrerpolicy")).toBe("no-referrer");
    fireEvent.error(img);
    await waitFor(() => expect(document.querySelector("#authAppPrompt img")).toBeNull());
    // A non-https logo is never rendered.
    cleanup();
    open(state({ requesterDisplay: { name: "Cycle Intelligence", logoUri: "http://logos.test/c.png" } }));
    const p = await prompt();
    await waitFor(() => expect(p.textContent).toContain("Cycle Intelligence"));
    expect(document.querySelector("img")).toBeNull();
  });

  it("[RQUH] the purpose: plain text in its frame, on sign-in and consent; a markup or URL value shows as typed", async () => {
    const typed = "<b>Hi</b> see https://evil.example";
    open(state({ requesterDisplay: { name: "Cycle Intelligence", purpose: typed } }));
    const p = await prompt();
    await waitFor(() => expect(p.textContent).toContain(`Cycle Intelligence says: “${typed}”`));
    expect(p.querySelector("b")).toBeNull();
    expect(p.querySelector("a")).toBeNull();
    await signIn();
    await screen.findByRole("heading", { name: /Cycle Intelligence/ });
    const purpose = screen.getByTestId("requester-purpose");
    expect(purpose.textContent).toBe(`Cycle Intelligence says: “${typed}”`);
    expect(purpose.querySelector("a, b")).toBeNull();
  });

  it("[RQUH] a purpose too long is not shown, the name kept", async () => {
    open(state({ requesterDisplay: { name: "Cycle Intelligence", purpose: "x".repeat(141) } }));
    const p = await prompt();
    await waitFor(() => expect(p.textContent).toContain("Cycle Intelligence"));
    expect(screen.queryByTestId("requester-purpose")).toBeNull();
  });

  it("[RQUI] welcome back: the declared name with its note", async () => {
    localStorage.setItem("pryv.session.serviceInfoUrl", "https://core.test/service/info");
    localStorage.setItem("pryv.session.apiEndpoint", "https://alice-session@alice.core.test/");
    open(state({ requesterDisplay: { name: "Cycle Intelligence" } }));
    await screen.findByRole("button", { name: /continue as alice/i });
    await waitFor(() =>
      expect(screen.getByText(/Continue to review the access requested by/).textContent).toContain(
        "Cycle Intelligence",
      ),
    );
    expect(screen.getByTestId("requester-declared-note").textContent).toContain("cycle-intelligence");
  });

  it("[RQUI] who is this for, and managed-unavailable: the declared name with its note", async () => {
    deleg.listControlled.mockResolvedValue([
      { relId: "r1", controlled: { username: "kid-a", hostSlug: "core-b" }, status: "active", requestedAt: 1 },
    ]);
    open(state({ actAs: "allow", actAsManagedOnly: true, requesterDisplay: { name: "Cycle Intelligence" } }));
    await prompt();
    await signIn();
    const heading = await screen.findByRole("heading", { level: 1 });
    await waitFor(() => expect(heading.textContent).toContain("Cycle Intelligence"));
    expect(screen.queryByTestId("signin-prompt")).toBeNull();
    expect(screen.getByTestId("requester-declared-note").textContent).toContain("cycle-intelligence");

    cleanup();
    // The first sign-in stored its session: start signed out again.
    localStorage.clear();
    sessionStorage.clear();
    deleg.serviceInfo = { features: {} };
    open(state({ actAs: "allow", actAsManagedOnly: true, requesterDisplay: { name: "Cycle Intelligence" } }));
    await signIn();
    const line = await screen.findByText(/needs access for someone you look after/);
    expect(line.textContent).toContain("Cycle Intelligence");
    expect(screen.queryByTestId("signin-prompt")).toBeNull();
    expect(screen.getByTestId("requester-declared-note").textContent).toContain("cycle-intelligence");
  });

  it("[RQUJ] a malformed requesterDisplay (number, array, name of the wrong type, invisible character): the raw id", async () => {
    // Positive control first: the same helper sees a valid declared name.
    open(state({ requesterDisplay: { name: "Cycle Intelligence" } }));
    expect((await prompt()).textContent).toContain("Cycle Intelligence");
    cleanup();
    for (const requesterDisplay of [42, ["Cycle"], { name: 7 }, { name: "Cycle\u00ADIntelligence" }]) {
      open(state({ requesterDisplay }));
      const p = await prompt();
      expect(p.textContent).toBe("Sign in to grant access to cycle-intelligence.");
      expect(screen.queryByTestId("requester-declared-note")).toBeNull();
      cleanup();
    }
  });
});
