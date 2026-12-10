// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";

/**
 * [ASUA] The suspended screen: shown in place of the pages while the session's
 * account is suspended (whichever call met the lock), with the erasure date,
 * Reactivate (no password), the "reactivate before downloading your data"
 * line and Sign out; back to the pages after a reactivation, saying when the
 * holder's passed date was removed; a delegate on a date schedule is told only
 * the holder can reactivate.
 */

const API = "https://tok@alice.core.test/";
const ERASE_AT = 1_900_000_000;

const server = vi.hoisted(() => ({
  view: null as unknown,
  reactivate: null as unknown,
  posts: [] as Array<{ path: string; data: unknown }>,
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
      async accessInfo() {
        return {};
      }
      async get(path: string) {
        server.gets.push(path);
        return server.view;
      }
      async post(path: string, data: unknown) {
        server.posts.push({ path, data });
        return server.reactivate;
      }
    },
  },
}));

import { SuspensionGate } from "./AccountSuspended";
import { SessionProvider } from "../lib/session";
import { noteSuspended, resetSuspensions, suspensionFor } from "../lib/accountSuspension";

function Where() {
  const { pathname } = useLocation();
  return <p data-testid="where">{pathname}</p>;
}

function view(mode: "date" | "inactivity", suspended = true) {
  return {
    autoDeletion: {
      effective: { source: "user", mode, action: "delete" },
      setting: null,
      suspended,
      suspendedAt: suspended ? ERASE_AT - 30 * 86_400 : null,
      eraseAt: suspended ? ERASE_AT : null,
    },
  };
}

function renderApp(path = "/account/profile") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <SessionProvider>
        <SuspensionGate>
          <p>page</p>
        </SuspensionGate>
        <Where />
      </SessionProvider>
    </MemoryRouter>,
  );
}

const flush = () => act(async () => {
  await new Promise((r) => setTimeout(r, 0));
});

describe("[ASUA] suspended screen", () => {
  beforeEach(() => {
    localStorage.setItem("pryv.session.apiEndpoint", API);
    localStorage.setItem("pryv.session.serviceInfoUrl", "https://core.test/reg/service/info");
    server.view = view("inactivity");
    server.reactivate = { autoDeletion: view("inactivity", false).autoDeletion, reactivated: { dateCleared: false } };
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    resetSuspensions();
    server.posts = [];
    server.gets = [];
  });

  it("[ASA1] the pages show while nothing met the lock, or when another session is suspended", async () => {
    noteSuspended("https://tok2@bob.core.test/", { eraseAt: ERASE_AT });
    renderApp();
    await flush();
    expect(screen.getByText("page")).toBeTruthy();
    expect(screen.queryByTestId("account-suspended")).toBeNull();
  });

  it("[ASA2] a call meeting the lock replaces the pages: date, reactivate, export line, sign out", async () => {
    renderApp();
    expect(screen.getByText("page")).toBeTruthy();
    act(() => noteSuspended(API, { eraseAt: ERASE_AT }));
    const panel = await screen.findByTestId("account-suspended");
    await flush();
    expect(screen.queryByText("page")).toBeNull();
    // No username in the view (an older platform): the account is not named.
    expect(panel.textContent).toContain("This account is suspended");
    expect(panel.textContent).toMatch(/will be erased on .*2030/);
    expect(panel.textContent).toContain("It was not used for the period set");
    expect(screen.getByTestId("account-suspended-export").textContent).toContain("reactivate the account first");
    expect(screen.getByRole("button", { name: "Reactivate my account" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
    // The schedule is read on its own HTTP route.
    expect(server.gets).toEqual(["account/auto-deletion"]);
  });

  it("[ASA3] Reactivate (inactivity): one POST, no password, then back to the pages", async () => {
    noteSuspended(API, { eraseAt: ERASE_AT });
    renderApp();
    fireEvent.click(await screen.findByRole("button", { name: "Reactivate my account" }));
    const done = await screen.findByTestId("account-reactivated");
    expect(server.posts).toEqual([{ path: "account/auto-deletion/reactivate", data: {} }]);
    expect(done.textContent).toContain("Your account is active again");
    expect(done.textContent).toContain("starts again from today");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("page")).toBeTruthy();
    expect(suspensionFor(API)).toBeNull();
    expect(screen.getByTestId("where").textContent).toBe("/account/profile");
  });

  it("[ASA4] Reactivate (date): the screen says the passed date was removed", async () => {
    server.view = view("date");
    server.reactivate = { autoDeletion: view("date", false).autoDeletion, reactivated: { dateCleared: true } };
    noteSuspended(API, { eraseAt: ERASE_AT });
    renderApp();
    const panel = await screen.findByTestId("account-suspended");
    await flush();
    expect(panel.textContent).toContain("The deletion date chosen for it has passed.");
    fireEvent.click(screen.getByRole("button", { name: "Reactivate my account" }));
    const done = await screen.findByTestId("account-reactivated");
    expect(done.textContent).toContain("The deletion date that had passed is removed");
  });

  it("[ASA5] a delegate on a date the holder chose: refused, told only the holder can reactivate", async () => {
    server.reactivate = { error: { id: "auto-deletion-delegate-refused", message: "no" } };
    noteSuspended(API, { eraseAt: ERASE_AT });
    renderApp();
    fireEvent.click(await screen.findByRole("button", { name: "Reactivate my account" }));
    expect((await screen.findByTestId("account-suspended-delegate")).textContent).toContain("only the holder can reactivate");
    expect(screen.queryByRole("button", { name: "Reactivate my account" })).toBeNull();
  });

  it("[ASA6] a session acting for the account on a date schedule offers no Reactivate, and the way back", async () => {
    localStorage.setItem("pryv.session.parent.apiEndpoint", "https://tok2@parent.core.test/");
    localStorage.setItem("pryv.session.actingAs", JSON.stringify({ username: "alice", parentUsername: "parent" }));
    server.view = view("date");
    noteSuspended(API, { eraseAt: ERASE_AT });
    renderApp();
    expect(await screen.findByTestId("account-suspended-delegate")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reactivate my account" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to parent" }));
    expect(await screen.findByText("page")).toBeTruthy();
    expect(screen.getByTestId("where").textContent).toBe("/account/delegation");
  });

  it("[ASA7] an erasure already started, or another refusal, is said", async () => {
    server.reactivate = { error: { id: "invalid-operation", message: "started", data: { reason: "erasure-in-progress" } } };
    noteSuspended(API, { eraseAt: ERASE_AT });
    renderApp();
    fireEvent.click(await screen.findByRole("button", { name: "Reactivate my account" }));
    expect(await screen.findByText(/has already started; it can no longer be reactivated/)).toBeTruthy();
    cleanup();

    server.reactivate = { error: { id: "unexpected-error", message: "boom" } };
    renderApp();
    fireEvent.click(await screen.findByRole("button", { name: "Reactivate my account" }));
    expect(await screen.findByText("The account could not be reactivated: boom")).toBeTruthy();
  });

  it("[ASA8] not suspended any more (lifted meanwhile): Continue brings the pages back", async () => {
    server.view = view("inactivity", false);
    noteSuspended(API, { eraseAt: null });
    renderApp();
    expect((await screen.findByTestId("account-reactivated")).textContent).toContain("not suspended any more");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("page")).toBeTruthy();
  });

  it("[ASA9] Sign out ends the session and goes to the sign-in page", async () => {
    noteSuspended(API, { eraseAt: ERASE_AT });
    renderApp();
    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(await screen.findByText("page")).toBeTruthy();
    expect(screen.getByTestId("where").textContent).toBe("/signin");
    expect(localStorage.getItem("pryv.session.apiEndpoint")).toBeNull();
    expect(suspensionFor(API)).toBeNull();
  });

  it("[ASA11] the account is named when the platform gives its username, as plain text", async () => {
    const v = view("inactivity") as { autoDeletion: Record<string, unknown> };
    server.view = { autoDeletion: { ...v.autoDeletion, username: "<b>alice</b>" } };
    noteSuspended(API, { eraseAt: ERASE_AT });
    renderApp();
    const heading = await screen.findByRole("heading", { name: "The account <b>alice</b> is suspended" });
    expect(heading.querySelector("b")).toBeNull();
  });

  it("[ASA10] without a date from the platform the screen still explains", async () => {
    server.view = { error: { id: "unexpected-error", message: "down" } };
    noteSuspended(API, { eraseAt: null });
    renderApp();
    expect((await screen.findByTestId("account-suspended")).textContent).toContain("will be erased soon");
  });
});
