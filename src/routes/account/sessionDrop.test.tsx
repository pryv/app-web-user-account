// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, act, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import { useEffect } from "react";

/**
 * [SDRP] The account pages that end the session (sign out from the suspended
 * screen, revoking the session's own access, deleting the account) send the
 * visitor to /signin with the platform kept, and never leave an account page
 * shown without a session on the way: the router applies a navigation as a
 * transition, so a session dropped outside it rendered first and the account
 * guard bounced to /signin with the platform already forgotten.
 */

const API = "https://tok@alice.core.test/";
const SERVICE_INFO = "https://core.test/reg/service/info";
const BACK = "backLabel=App&backUrl=https%3A%2F%2Fapp.test";
const ERASE_AT = 1_900_000_000;

const server = vi.hoisted(() => ({ calls: [] as string[] }));

vi.mock("pryv", () => ({
  default: {
    Service: class {},
    Connection: class {
      apiEndpoint: string;
      endpoint: string;
      token = "tok";
      service = { info: async () => ({ register: "https://reg.test/" }) };
      constructor(apiEndpoint: string) {
        this.apiEndpoint = apiEndpoint;
        this.endpoint = apiEndpoint;
      }
      async username() {
        return "alice";
      }
      async accessInfo() {
        return { id: "self-1", type: "personal" };
      }
      async get(path: string): Promise<unknown> {
        server.calls.push("GET " + path);
        if (path === "account/auto-deletion") {
          return {
            autoDeletion: {
              effective: { source: "user", mode: "inactivity", action: "delete" },
              setting: null,
              suspended: true,
              suspendedAt: ERASE_AT - 30 * 86_400,
              eraseAt: ERASE_AT,
            },
          };
        }
        return {};
      }
      async post() {
        return {};
      }
      async api(calls: Array<{ method: string }>) {
        return calls.map((c) => {
          server.calls.push(c.method);
          if (c.method === "accesses.get") return { accesses: [{ id: "self-1", name: "personal", type: "personal" }] };
          if (c.method === "accesses.delete") return { accessDeletion: { id: "self-1" } };
          if (c.method === "events.get") return { events: [] };
          if (c.method === "audit.getSummary") return { error: { id: "invalid-method", message: "Invalid method id" } };
          if (c.method === "account.get") return { account: {} };
          return { streams: [] };
        });
      }
    },
  },
}));

import AccountLayout from "./AccountLayout";
import AuditAccess from "./AuditAccess";
import DataRights from "./DataRights";
import { SessionProvider } from "../../lib/session";
import { useSession } from "../../lib/useSession";
import { SuspensionGate } from "../../components/AccountSuspended";
import { noteSuspended, resetSuspensions, suspensionFor } from "../../lib/accountSuspension";
import { STORE_KEY_API, STORE_KEY_SERVICE } from "../../lib/sessionStore";

/** Every committed (path, signed in) pair, to catch an account page shown without a session. */
let committed: Array<{ pathname: string; signedIn: boolean }> = [];
function Recorder() {
  const { pathname } = useLocation();
  const { connection } = useSession();
  useEffect(() => {
    committed.push({ pathname, signedIn: connection != null });
  }, [pathname, connection]);
  return null;
}

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}

function renderApp(entry: string) {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <SessionProvider>
        <Recorder />
        <SuspensionGate>
          <Routes>
            <Route path="/account" element={<AccountLayout />}>
              <Route path="profile" element={<p>profile page</p>} />
              <Route path="audit-access/:accessId" element={<AuditAccess />} />
              <Route path="data" element={<DataRights />} />
            </Route>
            <Route path="/signin" element={<Where />} />
          </Routes>
        </SuspensionGate>
      </SessionProvider>
    </MemoryRouter>,
  );
}

async function signInTarget(): Promise<{ where: string; q: URLSearchParams }> {
  const where = (await screen.findByTestId("where")).textContent!;
  expect(where.startsWith("/signin?")).toBe(true);
  return { where, q: new URLSearchParams(where.slice(where.indexOf("?"))) };
}

function expectNoAccountPageWithoutSession() {
  expect(committed.filter((c) => c.pathname.startsWith("/account") && !c.signedIn)).toEqual([]);
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

describe("[SDRP] account pages that end the session keep the platform", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    committed = [];
    server.calls = [];
    localStorage.setItem(STORE_KEY_API, API);
    localStorage.setItem(STORE_KEY_SERVICE, SERVICE_INFO);
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "https://reg.test/alice/server" && init?.method === "POST") {
        return new Response(JSON.stringify({ server: "https://core-a.test/" }), { status: 200 });
      }
      if (init?.method === "DELETE") {
        return new Response(JSON.stringify({ userDeletion: { username: "alice" } }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    resetSuspensions();
    vi.unstubAllGlobals();
  });

  it("[SDR1] Sign out from the suspended screen: /signin with the platform and the back link", async () => {
    noteSuspended(API, { eraseAt: ERASE_AT });
    renderApp("/account/profile?" + BACK);
    await screen.findByTestId("account-suspended");
    await flush();
    server.calls = [];
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    const { q } = await signInTarget();
    // The account pages did not open on the way out (they would load the account).
    expect(server.calls).not.toContain("account.get");
    expect(q.get("pryvServiceInfoUrl")).toBe(SERVICE_INFO);
    expect(q.get("backUrl")).toBe("https://app.test");
    expect(q.get("backLabel")).toBe("App");
    expect(q.get("returnTo")).toBeNull();
    expect(localStorage.getItem(STORE_KEY_API)).toBeNull();
    expectNoAccountPageWithoutSession();
    // Forgotten once the sign-in page shows.
    expect(suspensionFor(API)).toBeNull();
  });

  it("[SDR2] revoking the session's own access: /signin with the platform and the back link", async () => {
    renderApp("/account/audit-access/self-1?" + BACK);
    fireEvent.click(await screen.findByRole("button", { name: /Revoke/ }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /Revoke/ }));
    const { q } = await signInTarget();
    expect(server.calls).toContain("accesses.delete");
    expect(q.get("pryvServiceInfoUrl")).toBe(SERVICE_INFO);
    expect(q.get("backUrl")).toBe("https://app.test");
    expect(q.get("returnTo")).toBeNull();
    expect(localStorage.getItem(STORE_KEY_API)).toBeNull();
    expectNoAccountPageWithoutSession();
  });

  it("[SDR3] deleting the account: /signin on the account's platform, nothing to return to", async () => {
    renderApp("/account/data?" + BACK);
    const field = await screen.findByLabelText(/username/i);
    await waitFor(() => expect(screen.getByText("alice")).toBeTruthy());
    fireEvent.change(field, { target: { value: "alice" } });
    const button = screen.getByRole("button", { name: /delete/i });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    const { where } = await signInTarget();
    // The deleted account's page is not returned to; the platform it was on is kept.
    expect(where).toBe("/signin?pryvServiceInfoUrl=" + encodeURIComponent(SERVICE_INFO));
    expect(localStorage.getItem(STORE_KEY_API)).toBeNull();
    expectNoAccountPageWithoutSession();
  });
});
