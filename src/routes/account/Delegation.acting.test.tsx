// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/**
 * [DACT] Delegation page while acting for an account through a delegation: a
 * delegate token does not act as a delegate (cores from 2.0.0-rc.98 refuse it
 * accepting an invite, creating a managed account and opening a managed
 * account), so those actions are not offered and a line says why. Refuse,
 * dismiss and inviting a delegate stay. Signed in directly, the page is
 * unchanged.
 */

const state = vi.hoisted(() => ({
  actingAs: null as null | { username: string; parentUsername: string },
  accessInfo: {} as Record<string, unknown>,
  client: {
    listDelegates: async () => [],
    listControlled: async () => [
      {
        relId: "r1",
        controlled: { username: "kid-invite", hostSlug: "core-a" },
        status: "invite",
        requestedAt: 1789000000,
      },
      {
        relId: "r2",
        controlled: { username: "kid-active", hostSlug: "core-a" },
        status: "active",
        requestedAt: 1789000000,
        activatedAt: 1789000100,
      },
      {
        relId: "r3",
        controlled: { username: "kid-stale", hostSlug: "core-a" },
        status: "stale",
        requestedAt: 1789000000,
      },
    ],
  },
}));

const connection = {
  apiEndpoint: "https://tok@core.example.com/alice/",
  accessInfo: async () => state.accessInfo,
  username: async () => "alice",
  service: { info: async () => ({}) },
};

vi.mock("../../lib/useSession", () => ({
  useSession: () => ({ connection, actingAs: state.actingAs, actAs: vi.fn(), setConnection: vi.fn() }),
}));
vi.mock("../../lib/pryvClient", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/pryvClient")>();
  return { ...actual, Delegation: { fromConnection: () => state.client } };
});

import DelegationPage from "./Delegation";

function renderPage() {
  render(
    <MemoryRouter initialEntries={["/account/delegation"]}>
      <DelegationPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  state.actingAs = null;
  state.accessInfo = { type: "personal" };
});
afterEach(() => cleanup());

describe("[DACT] delegation page while acting for an account", () => {
  it("[DACT1] signed in directly: create form, Accept and Open offered as before", async () => {
    renderPage();
    await screen.findByText("kid-active");
    expect(document.getElementById("managed-username")).not.toBeNull();
    expect(screen.getByRole("button", { name: /accept/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /open/i })).toBeTruthy();
    expect(screen.queryByTestId("delegation-acting-no-create")).toBeNull();
    expect(screen.queryByTestId("delegation-acting-no-manage")).toBeNull();
  });

  it("[DACT2] acting (local act-as record): no create form, no Accept, no Open; Refuse, Dismiss and the invite form stay", async () => {
    state.actingAs = { username: "alice", parentUsername: "parent" };
    renderPage();
    await screen.findByText("kid-active");
    expect(document.getElementById("managed-username")).toBeNull();
    expect(screen.getByTestId("delegation-acting-no-create").textContent).toMatch(/cannot create a managed account/i);
    expect(screen.getByTestId("delegation-acting-no-manage").textContent).toMatch(/cannot accept its invitations or open/i);
    expect(screen.queryByRole("button", { name: /^accept$/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /open/i })).toBeNull();
    expect(screen.getByRole("button", { name: /refuse/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /dismiss/i })).toBeTruthy();
    expect(document.getElementById("delegate-username")).not.toBeNull();
  });

  it("[DACT3] acting (the core reports a delegate token, no local record): the same", async () => {
    state.accessInfo = { type: "personal", delegation: { isDelegatedAccess: true, controlledUsername: "alice" } };
    renderPage();
    await waitFor(() => expect(screen.getByTestId("delegation-acting-no-create")).toBeTruthy());
    await screen.findByText("kid-active");
    expect(document.getElementById("managed-username")).toBeNull();
    expect(screen.queryByRole("button", { name: /^accept$/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /open/i })).toBeNull();
    expect(screen.getByRole("button", { name: /refuse/i })).toBeTruthy();
  });
});
