// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

/**
 * [RCHP] The page of a consent grant this account gave: relationship reach.
 * The reach children ("Read by <client> for <practice>", until when), "Stop
 * connected systems of this practice reading" behind a confirmation, the
 * scope update it writes, and what the page says afterwards (off, or being
 * removed while accesses are left).
 */

const conn = vi.hoisted(() => {
  const c = {
    accesses: [] as Array<Record<string, unknown>>,
    /** What `accesses.get` answers once reach was turned off (null: the same list). */
    accessesAfter: null as Array<Record<string, unknown>> | null,
    /** The trigger contents `events.getOne` answers, in turn. */
    trigger: [] as Array<Record<string, unknown>>,
    createError: null as Record<string, unknown> | null,
    created: [] as Array<Record<string, unknown>>,
    api: vi.fn(),
    accessInfo: vi.fn(),
    connection: {} as { api: unknown; accessInfo: unknown },
  };
  c.connection = { api: c.api, accessInfo: c.accessInfo };
  return c;
});
vi.mock("../../lib/useSession", () => ({
  useSession: () => ({ connection: conn.connection, setConnection: vi.fn() }),
}));
vi.mock("../../extensions/AccessExtras", () => ({ default: () => null }));

import AuditAccess from "./AuditAccess";

const COLLECTORS = ":_cmc:apps:clinic:collectors:drclinic--example-test";
const FUTURE = Date.UTC(2099, 0, 2, 12) / 1000;

function grant(features: Record<string, unknown> = { chat: true, reach: true }, extra: Record<string, unknown> = {}) {
  return {
    id: "g1",
    name: "Dr Clinic",
    type: "app",
    permissions: [
      { streamId: "diary", level: "read" },
      { streamId: COLLECTORS, level: "contribute" },
    ],
    clientData: { cmc: { role: "counterparty", acceptEventId: "acc-1", features, counterparty: { username: "drclinic", host: "example.test" } } },
    ...extra,
  };
}

function child(id: string, actor: Record<string, unknown>, via = "g1", expires: number = FUTURE) {
  return {
    id,
    name: "reach " + id,
    type: "shared",
    expires,
    permissions: [{ streamId: "diary", level: "read" }],
    clientData: { cmc: { role: "reach-child", actor, group: { username: "drclinic", host: "example.test" }, viaAccessId: via } },
  };
}

type Call = { method: string; params?: Record<string, unknown> };

beforeEach(() => {
  conn.accesses = [];
  conn.accessesAfter = null;
  conn.trigger = [{ status: "completed", applied: true }];
  conn.createError = null;
  conn.created = [];
  let turnedOff = false;
  let polled = 0;
  conn.api.mockReset();
  conn.api.mockImplementation(async (calls: Call[]) =>
    calls.map((c) => {
      if (c.method === "accesses.get") {
        const list = turnedOff && conn.accessesAfter != null ? conn.accessesAfter : conn.accesses;
        return c.params?.includeDeletions ? { accesses: list, accessDeletions: [] } : { accesses: list };
      }
      if (c.method === "events.create") {
        if (conn.createError) return { error: conn.createError };
        conn.created.push(c.params ?? {});
        turnedOff = true;
        return { event: { id: "su-1", content: { status: "pending" } } };
      }
      if (c.method === "events.getOne") {
        return { event: { id: "su-1", content: conn.trigger[Math.min(polled++, conn.trigger.length - 1)] } };
      }
      if (c.method === "events.get") return { events: [] };
      if (c.method === "audit.getSummary") return { error: { id: "invalid-method", message: "Invalid method id" } };
      return { streams: [] };
    }),
  );
  conn.accessInfo.mockReset();
  conn.accessInfo.mockImplementation(async () => ({ id: "self-1" }));
});
afterEach(() => cleanup());

function renderPage(accessId: string) {
  return render(
    <MemoryRouter initialEntries={[`/account/audit-access/${accessId}?pryvServiceInfoUrl=x`]}>
      <Routes>
        <Route path="/account/audit-access/:accessId" element={<AuditAccess />} />
      </Routes>
    </MemoryRouter>,
  );
}

async function stopAndConfirm() {
  fireEvent.click(await screen.findByRole("button", { name: "Stop connected systems of this practice reading" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(dialog.textContent).toContain("Only a new invitation from the practice can turn this back on.");
  fireEvent.click(within(dialog).getByRole("button", { name: "Stop reading" }));
}

describe("[RCHP] relationship reach on the grant's page", () => {
  it("[RCP1] lists the live reach children of this relationship as \"Read by <client> for <practice>\"", async () => {
    conn.accesses = [
      grant(),
      child("c1", { name: "Clinic dashboard", clientId: "dash" }),
      child("c2", { clientId: "ehr-sync" }),
      child("c-other", { name: "Other" }, "g2"),
      child("c-old", { name: "Old" }, "g1", 1000),
    ];
    renderPage("g1");
    const card = await screen.findByTestId("reach-card");
    expect(card.getAttribute("data-phase")).toBe("on");
    expect(within(card).getByTestId("reach-state").textContent).toContain("may read the data you share with it");
    const rows = within(card).getAllByTestId("reach-child");
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("Read by Clinic dashboard for drclinic@example.test");
    expect(rows[0].textContent).toContain("(dash)");
    expect(rows[0].textContent).toMatch(/until Jan 2, 2099/);
    expect(rows[1].textContent).toContain("Read by ehr-sync for drclinic@example.test");
    expect(within(rows[0]).getByRole("link").getAttribute("href")).toBe("/account/audit-access/c1?pryvServiceInfoUrl=x");
  });

  it("[RCP2] stop: confirmation, then the scope update with features.reach false on the collectors stream; reads off", async () => {
    conn.accesses = [grant(), child("c1", { name: "Clinic dashboard" })];
    conn.accessesAfter = [grant({ chat: true, reach: false }, { id: "g1:2" })];
    renderPage("g1");
    await stopAndConfirm();
    await waitFor(() => expect(screen.getByTestId("reach-card").getAttribute("data-phase")).toBe("off"));
    expect(conn.created).toEqual([
      { streamIds: [COLLECTORS], type: "consent/scope-update-cmc", content: { accessId: "g1", features: { reach: false } } },
    ]);
    expect(screen.getByTestId("reach-state").textContent).toContain("Only a new invitation from the practice");
    expect(screen.queryByTestId("reach-child")).toBeNull();
    expect(screen.queryByRole("button", { name: "Stop connected systems of this practice reading" })).toBeNull();
  });

  it("[RCP3] cancelling the confirmation writes nothing", async () => {
    conn.accesses = [grant()];
    renderPage("g1");
    fireEvent.click(await screen.findByRole("button", { name: "Stop connected systems of this practice reading" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(conn.created).toEqual([]);
    expect(screen.getByTestId("reach-card").getAttribute("data-phase")).toBe("on");
  });

  it("[RCP4] accesses left: shown as being removed, not as an error", async () => {
    conn.accesses = [grant(), child("c1", { name: "Clinic dashboard" })];
    conn.trigger = [{ status: "failed", failure: { reason: "cmc-scope-update-reach-children-left", detail: { accessIds: ["c1"] } } }];
    conn.accessesAfter = [grant({ chat: true, reach: false }), child("c1", { name: "Clinic dashboard" })];
    renderPage("g1");
    await stopAndConfirm();
    await waitFor(() => expect(screen.getByTestId("reach-card").getAttribute("data-phase")).toBe("removing"));
    const card = screen.getByTestId("reach-card");
    expect(within(card).getByTestId("reach-state").textContent).toContain("Being removed");
    expect(within(card).getAllByRole("alert").every((a) => a.className.includes("bg-info"))).toBe(true);
    expect(within(card).getAllByTestId("reach-child")).toHaveLength(1);
  });

  it("[RCP5] a page opened while accesses are still left: being removed", async () => {
    conn.accesses = [grant({ reach: false }), child("c1", { name: "Clinic dashboard" })];
    renderPage("g1");
    const card = await screen.findByTestId("reach-card");
    expect(card.getAttribute("data-phase")).toBe("removing");
    expect(within(card).queryByRole("button")).toBeNull();
  });

  it("[RCP6] a refusal is shown as an error and reach stays on", async () => {
    conn.accesses = [grant()];
    conn.createError = { id: "invalid-operation", message: "Only the account owner can do this.", data: { id: "delegation-grant-requires-owner" } };
    renderPage("g1");
    await stopAndConfirm();
    const card = screen.getByTestId("reach-card");
    await waitFor(() => expect(within(card).getByRole("alert").className).toContain("danger"));
    expect(card.getAttribute("data-phase")).toBe("on");
  });

  it("[RCP7] no card for a relationship without reach, a removed grant, or the requesting side's copy", async () => {
    conn.accesses = [grant({ chat: true })];
    renderPage("g1");
    await screen.findByText("Access details");
    await screen.findAllByText("Dr Clinic");
    expect(screen.queryByTestId("reach-card")).toBeNull();
    cleanup();
    conn.accesses = [grant(undefined, { clientData: { cmc: { role: "counterparty", capabilityId: "cap", features: { reach: true } } } })];
    renderPage("g1");
    await screen.findAllByText("Dr Clinic");
    expect(screen.queryByTestId("reach-card")).toBeNull();
  });

  it("[RCP8] reach already off with nothing left: says so, no action", async () => {
    conn.accesses = [grant({ reach: false })];
    renderPage("g1");
    const card = await screen.findByTestId("reach-card");
    expect(card.getAttribute("data-phase")).toBe("off");
    expect(within(card).queryByRole("button")).toBeNull();
  });
});
