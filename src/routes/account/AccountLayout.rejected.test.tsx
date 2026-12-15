// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, act, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";

/**
 * [ALRJ] The account shell checks a stored session with the platform on
 * mount. A token the platform rejects (replaced by a sign-in with the same app
 * id elsewhere, or revoked) drops the session and goes to sign-in, coming back
 * to the page asked for with the entry link's params. A network error keeps the
 * session and the page; a suspended account keeps the session and shows its
 * own screen. Signing out, which drops the session the same way, keeps the
 * platform on the way to sign-in.
 */

const API = "https://tok@alice.core.test/";
const SERVICE_INFO = "https://core.test/reg/service/info";
const ENTRY = "/account/security?backLabel=App&backUrl=https%3A%2F%2Fapp.test";
const ERASE_AT = 1_900_000_000;

const server = vi.hoisted(() => ({
  // What `GET access-info` answers: a body, or an error to throw (network).
  accessInfo: null as unknown,
  gets: [] as string[],
}));

vi.mock("pryv", () => ({
  default: {
    Service: class {},
    Connection: class {
      apiEndpoint: string;
      endpoint: string;
      constructor(apiEndpoint: string) {
        this.apiEndpoint = apiEndpoint;
        this.endpoint = apiEndpoint;
      }
      // As the Pryv client does: a body carrying an error rejects with the
      // API error on `innerObject`.
      async accessInfo() {
        const body = (await this.get("access-info")) as { error?: { id: string; message: string } };
        if (body.error) throw Object.assign(new Error(body.error.message), { innerObject: body.error });
        return body;
      }
      async get(path: string): Promise<unknown> {
        server.gets.push(path);
        if (path === "access-info") {
          if (server.accessInfo instanceof Error) throw server.accessInfo;
          return server.accessInfo;
        }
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
      async api() {
        return [{ account: {} }];
      }
    },
  },
}));

import AccountLayout from "./AccountLayout";
import { SessionProvider } from "../../lib/session";
import { SuspensionGate } from "../../components/AccountSuspended";
import { resetSuspensions } from "../../lib/accountSuspension";
import { STORE_KEY_API, STORE_KEY_SERVICE } from "../../lib/sessionStore";

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}

function renderApp() {
  render(
    <MemoryRouter initialEntries={[ENTRY]}>
      <SessionProvider>
        <SuspensionGate>
          <Routes>
            <Route path="/account" element={<AccountLayout />}>
              <Route path="security" element={<p>security page</p>} />
            </Route>
            <Route path="/signin" element={<Where />} />
          </Routes>
        </SuspensionGate>
      </SessionProvider>
    </MemoryRouter>,
  );
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

describe("[ALRJ] account shell on a rejected session", () => {
  beforeEach(() => {
    localStorage.setItem(STORE_KEY_API, API);
    localStorage.setItem(STORE_KEY_SERVICE, SERVICE_INFO);
    server.accessInfo = { type: "personal", user: { username: "alice" } };
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    resetSuspensions();
    server.gets = [];
  });

  it("[ALRJ1] a session the platform accepts stays on the page", async () => {
    renderApp();
    await flush();
    expect(screen.getByText("security page")).toBeTruthy();
    expect(server.gets).toContain("access-info");
    expect(localStorage.getItem(STORE_KEY_API)).toBe(API);
  });

  it("[ALRJ2] a rejected session goes to /signin keeping returnTo and backUrl, and is dropped", async () => {
    server.accessInfo = { error: { id: "invalid-access-token", message: "Cannot find access from token." } };
    renderApp();
    const where = (await screen.findByTestId("where")).textContent!;
    const q = new URLSearchParams(where.slice(where.indexOf("?")));
    expect(where.startsWith("/signin?")).toBe(true);
    expect(q.get("returnTo")).toBe(ENTRY);
    expect(q.get("backUrl")).toBe("https://app.test");
    expect(q.get("backLabel")).toBe("App");
    // The platform the session was on is kept on the way to sign-in.
    expect(q.get("pryvServiceInfoUrl")).toBe(SERVICE_INFO);
    expect(localStorage.getItem(STORE_KEY_API)).toBeNull();
  });

  it("[ALRJ3] a network error keeps the session and the page", async () => {
    server.accessInfo = new TypeError("Failed to fetch");
    renderApp();
    await flush();
    expect(screen.getByText("security page")).toBeTruthy();
    expect(screen.queryByTestId("where")).toBeNull();
    expect(localStorage.getItem(STORE_KEY_API)).toBe(API);
  });

  it("[ALRJ5] Sign out keeps the platform and the back link on the way to /signin", async () => {
    renderApp();
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    const where = (await screen.findByTestId("where")).textContent!;
    const q = new URLSearchParams(where.slice(where.indexOf("?")));
    expect(q.get("pryvServiceInfoUrl")).toBe(SERVICE_INFO);
    expect(q.get("backUrl")).toBe("https://app.test");
    expect(q.get("returnTo")).toBeNull();
    expect(localStorage.getItem(STORE_KEY_API)).toBeNull();
  });

  it("[ALRJ4] a suspended account keeps the session and shows its screen", async () => {
    server.accessInfo = { error: { id: "account-suspended", message: "suspended", data: { eraseAt: ERASE_AT } } };
    renderApp();
    expect(await screen.findByTestId("account-suspended")).toBeTruthy();
    await flush();
    expect(screen.queryByTestId("where")).toBeNull();
    expect(localStorage.getItem(STORE_KEY_API)).toBe(API);
  });
});
