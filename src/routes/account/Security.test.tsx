// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";

/**
 * [SECP] Security page: turning MFA off, and enrolling over an active
 * enrolment, ask the account password in the in-app dialog and send it as the
 * step-up; a wrong one shows a translated message.
 */

const ENDPOINT = "https://core.example.com/alice/";
const state = vi.hoisted(() => ({
  connection: {
    endpoint: "https://core.example.com/alice/",
    token: "personal-token",
    api: async (): Promise<unknown[]> => [{ accesses: [] }],
    accessInfo: async () => ({ id: "self" }),
    service: { info: async () => ({ features: { mfa: { methods: ["totp"] } } }) },
  },
  setConnection: vi.fn(),
}));
vi.mock("../../lib/useSession", () => ({
  useSession: () => ({ connection: state.connection, setConnection: state.setConnection }),
}));

import Security from "./Security";

type Reply = { status: number; body: unknown };
let replies: Reply[] = [];
const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => {
  const reply = replies.shift();
  if (reply == null) throw new Error("unexpected fetch");
  return { status: reply.status, ok: reply.status < 300, text: async () => JSON.stringify(reply.body) };
});

beforeEach(() => {
  replies = [];
  fetchMock.mockClear();
  state.setConnection.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderSecurity() {
  return render(
    <MemoryRouter>
      <Security />
    </MemoryRouter>,
  );
}
function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}
function sent(call: number): { url: string; body: unknown } {
  const [url, init] = fetchMock.mock.calls[call];
  return { url, body: JSON.parse(String(init?.body)) };
}
async function typePasswordAndSubmit(password: string, submitLabel: string) {
  await screen.findByRole("dialog");
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: submitLabel }));
}

/**
 * [SECS] Sessions are shown as access cards whose Details link keeps the
 * query (pryvServiceInfoUrl, backUrl, backLabel); the Password card lives here.
 */
describe("[SECS] security page sessions and password", () => {
  const Q = "?pryvServiceInfoUrl=" + encodeURIComponent("https://core.test/service/info") + "&backLabel=App";
  const noAccesses = state.connection.api;
  afterEach(() => {
    state.connection.api = noAccesses;
  });

  function renderAt(entry: string) {
    return render(
      <MemoryRouter initialEntries={[entry]}>
        <Security />
      </MemoryRouter>,
    );
  }

  it("[SECS1] personal sessions render as access cards, Details keeps the query", async () => {
    state.connection.api = async () => [
      {
        accesses: [
          { id: "self", name: "account-app", type: "personal", lastUsed: 1789000000 },
          { id: "p2", name: "my-cli", type: "personal" },
          { id: "app-1", name: "diary", type: "app", permissions: [] },
        ],
      },
    ];
    renderAt("/account/security" + Q);
    await screen.findByText("my-cli", { selector: ".accessName" });
    const cards = screen.getAllByTestId("access-card");
    expect(cards).toHaveLength(2);
    expect(screen.queryByText("diary")).toBeNull();
    const hrefs = screen.getAllByRole("link", { name: /details/i }).map((l) => l.getAttribute("href"));
    expect(hrefs).toEqual(["/account/audit-access/self" + Q, "/account/audit-access/p2" + Q]);
    expect(await screen.findByText("this session")).toBeTruthy();
    expect(screen.getAllByTestId("access-card-dates")[1].textContent).toContain("Never expires");
  });

  it("[SECS2] the Password card links to change-password with the query", async () => {
    renderAt("/account/security" + Q);
    const link = await screen.findByRole("link", { name: "Change your password" });
    expect(link.getAttribute("href")).toBe("/change-password" + Q);
  });
});

describe("[SECP] security page step-up", () => {
  it("[SEC1] Disable MFA sends the password typed in the dialog", async () => {
    replies = [{ status: 200, body: { message: "MFA deactivated." } }];
    renderSecurity();
    fireEvent.click(await screen.findByText("Disable MFA"));
    await typePasswordAndSubmit("s3cret", "Disable");
    expect(await screen.findByText("Multi-factor authentication is now off.")).toBeTruthy();
    expect(sent(0)).toEqual({ url: ENDPOINT + "mfa/deactivate", body: { password: "s3cret" } });
  });

  it("[SEC2] a wrong password shows the translated message", async () => {
    replies = [{ status: 403, body: { error: { id: "invalid-step-up", message: "x" } } }];
    renderSecurity();
    fireEvent.click(await screen.findByText("Disable MFA"));
    await typePasswordAndSubmit("wrong", "Disable");
    expect(await screen.findByText("Wrong password. Nothing was changed.")).toBeTruthy();
  });

  it("[SEC3] cancelling the dialog sends nothing", async () => {
    renderSecurity();
    fireEvent.click(await screen.findByText("Disable MFA"));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("[SEC4] enrolling over an active enrolment asks the password and retries with it", async () => {
    replies = [
      { status: 400, body: { error: { id: "invalid-parameters-format", data: { id: "step-up-required" } } } },
      { status: 302, body: { mfaToken: "mt", method: "totp", otpauthUri: "otpauth://totp/x?secret=ABC", secret: "ABC" } },
    ];
    renderSecurity();
    fireEvent.click(await screen.findByText("Authenticator app"));
    await typePasswordAndSubmit("s3cret", "Continue");
    expect(await screen.findByText("ABC")).toBeTruthy();
    expect(sent(0).body).toEqual({ method: "totp" });
    expect(sent(1).body).toEqual({ method: "totp", password: "s3cret" });
  });

  it("[SEC5] a first enrolment asks for nothing", async () => {
    replies = [{ status: 302, body: { mfaToken: "mt", method: "totp", otpauthUri: "otpauth://totp/x?secret=ABC", secret: "ABC" } }];
    renderSecurity();
    fireEvent.click(await screen.findByText("Authenticator app"));
    expect(await screen.findByText("ABC")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

/**
 * [SECR] A token the platform rejects (replaced by a sign-in elsewhere, or
 * revoked) on MFA activate or deactivate drops the session and goes to sign-in,
 * coming back to this page with the entry link's params; a network error, a
 * wrong password or a suspended account keeps the session and says so.
 */
describe("[SECR] security page on a rejected session", () => {
  const ENTRY = "/account/security?backLabel=App&backUrl=https%3A%2F%2Fapp.test";
  const REJECTED = { status: 403, body: { error: { id: "invalid-access-token", message: "Cannot find access from token." } } };

  function renderRouted() {
    return render(
      <MemoryRouter initialEntries={[ENTRY]}>
        <Routes>
          <Route path="/account/security" element={<Security />} />
          <Route path="/signin" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    );
  }
  async function expectSignIn() {
    const where = (await screen.findByTestId("where")).textContent!;
    const q = new URLSearchParams(where.slice(where.indexOf("?")));
    expect(where.startsWith("/signin?")).toBe(true);
    expect(q.get("returnTo")).toBe(ENTRY);
    expect(q.get("backUrl")).toBe("https://app.test");
    expect(q.get("backLabel")).toBe("App");
    expect(state.setConnection).toHaveBeenCalledWith(null);
  }

  it("[SECR1] activate answered invalid-access-token goes to sign-in and drops the session", async () => {
    replies = [REJECTED];
    renderRouted();
    fireEvent.click(await screen.findByText("Authenticator app"));
    await expectSignIn();
  });

  it("[SECR2] deactivate answered invalid-access-token goes to sign-in and drops the session", async () => {
    replies = [REJECTED];
    renderRouted();
    fireEvent.click(await screen.findByText("Disable MFA"));
    await typePasswordAndSubmit("s3cret", "Disable");
    await expectSignIn();
  });

  it("[SECR3] a network error keeps the session and shows the failure", async () => {
    fetchMock.mockImplementationOnce(async () => {
      throw new TypeError("Failed to fetch");
    });
    renderRouted();
    fireEvent.click(await screen.findByText("Disable MFA"));
    await typePasswordAndSubmit("s3cret", "Disable");
    expect(await screen.findByText("Failed to fetch")).toBeTruthy();
    expect(screen.queryByTestId("where")).toBeNull();
    expect(state.setConnection).not.toHaveBeenCalled();
  });

  it("[SECR4] a suspended account keeps the session", async () => {
    replies = [{ status: 403, body: { error: { id: "account-suspended", message: "suspended" } } }];
    renderRouted();
    fireEvent.click(await screen.findByText("Authenticator app"));
    expect(await screen.findByText(/account-suspended/)).toBeTruthy();
    expect(screen.queryByTestId("where")).toBeNull();
    expect(state.setConnection).not.toHaveBeenCalled();
  });

  it("[SECR5] a wrong step-up password keeps the session", async () => {
    replies = [{ status: 403, body: { error: { id: "invalid-step-up", message: "x" } } }];
    renderRouted();
    fireEvent.click(await screen.findByText("Disable MFA"));
    await typePasswordAndSubmit("wrong", "Disable");
    expect(await screen.findByText("Wrong password. Nothing was changed.")).toBeTruthy();
    expect(state.setConnection).not.toHaveBeenCalled();
  });
});
