// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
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

function open(s: Record<string, unknown>) {
  flow.loadAccessState.mockResolvedValue(s);
  render(
    <MemoryRouter initialEntries={["/auth?poll=" + encodeURIComponent(POLL)]}>
      <SessionProvider>
        <Auth />
      </SessionProvider>
    </MemoryRouter>,
  );
}

async function prompt(): Promise<HTMLElement> {
  // The sign-in gate, once the catalog lookup settled.
  await screen.findByText("sign-in-stub");
  await waitFor(() => expect(catalog.getAppCatalog).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 0));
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
        apps: [{ id: "diary-app", name: "Diary Pro", icon: { type: "emoji", value: "📓" } }],
      }),
    );
    localStorage.clear();
    sessionStorage.clear();
  });
  afterEach(() => cleanup());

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

  it("[RQUB] a catalogued id: the catalog's name and icon, no note, the declared name and logo ignored", async () => {
    open(
      state({
        requestingAppId: "diary-app",
        requesterDisplay: { name: "Cycle Intelligence", logoUri: "https://logos.test/c.png" },
      }),
    );
    const p = await prompt();
    await waitFor(() => expect(p.textContent).toContain("Sign in to grant access to Diary Pro."));
    expect(p.textContent).toContain("📓");
    expect(screen.queryByText(/Cycle Intelligence/)).toBeNull();
    expect(screen.queryByTestId("requester-declared-note")).toBeNull();
    expect(document.querySelector("img")).toBeNull();
    await signIn();
    await screen.findByRole("heading", { name: /Diary Pro/ });
    expect(screen.queryByTestId("requester-declared-note")).toBeNull();
    expect(screen.queryByText(/Cycle Intelligence/)).toBeNull();
  });

  it("[RQUC] a declared name reading as another app's catalog name: the raw id, no note", async () => {
    open(state({ requesterDisplay: { name: "ＤＩＡＲＹ prò" } }));
    const p = await prompt();
    await waitFor(() => expect(p.textContent).toContain("Sign in to grant access to cycle-intelligence."));
    expect(screen.queryByText(/DIARY|Diary/i)).toBeNull();
    expect(screen.queryByTestId("requester-declared-note")).toBeNull();
  });

  it("[RQUD] no requesterDisplay (an older core): the raw id, as before", async () => {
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
    const p = await prompt();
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

  it("[RQUI] who is this for, and managed-unavailable: the declared name", async () => {
    deleg.listControlled.mockResolvedValue([
      { relId: "r1", controlled: { username: "kid-a", hostSlug: "core-b" }, status: "active", requestedAt: 1 },
    ]);
    open(state({ actAs: "allow", actAsManagedOnly: true, requesterDisplay: { name: "Cycle Intelligence" } }));
    await waitFor(() => expect(catalog.getAppCatalog).toHaveBeenCalled());
    await signIn();
    const heading = await screen.findByRole("heading", { level: 1 });
    await waitFor(() => expect(heading.textContent).toContain("Cycle Intelligence"));

    cleanup();
    // The first sign-in stored its session: start signed out again.
    localStorage.clear();
    sessionStorage.clear();
    deleg.serviceInfo = { features: {} };
    open(state({ actAs: "allow", actAsManagedOnly: true, requesterDisplay: { name: "Cycle Intelligence" } }));
    await signIn();
    const line = await screen.findByText(/needs access for someone you look after/);
    expect(line.textContent).toContain("Cycle Intelligence");
  });

  it("[RQUJ] a malformed requesterDisplay (number, array, name of the wrong type): the raw id", async () => {
    for (const requesterDisplay of [42, ["Cycle"], { name: 7 }]) {
      open(state({ requesterDisplay }));
      const p = await prompt();
      expect(p.textContent).toBe("Sign in to grant access to cycle-intelligence.");
      expect(screen.queryByTestId("requester-declared-note")).toBeNull();
      cleanup();
    }
  });
});
