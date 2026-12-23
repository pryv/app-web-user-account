import { test, expect, type BrowserContext, type Route } from "@playwright/test";

/**
 * Relationship reach on the page of a consent grant this account gave,
 * hermetic, over the wire: the connected systems reading through it, and
 * "Stop connected systems of this practice reading", which writes the scope
 * update on the relationship's collectors stream. Connected apps names each
 * reach access as "Read by <client> for <practice>".
 */

const META = { apiVersion: "2.0.0-pre.4", serverTime: 1789560000, serial: "1" };
const SERVICE_INFO = {
  register: "https://reg.example.test/",
  api: "https://{username}.example.test/",
  access: "https://reg.example.test/access/",
  name: "Test platform",
  serial: "1",
};
const COLLECTORS = ":_cmc:apps:clinic:collectors:drclinic--example-test";
const FUTURE = 4102444800;

function grant(reach: boolean) {
  return {
    id: reach ? "g1" : "g1:2",
    name: "Dr Clinic",
    type: "app",
    created: 1789000000,
    permissions: [
      { streamId: "diary", level: "read" },
      { streamId: COLLECTORS, level: "contribute" },
    ],
    clientData: { cmc: { role: "counterparty", acceptEventId: "acc-1", features: { chat: true, reach } } },
  };
}

const CHILD = {
  id: "c1",
  name: "reach access",
  type: "shared",
  created: 1789500000,
  expires: FUTURE,
  permissions: [{ streamId: "diary", level: "read" }],
  clientData: {
    cmc: {
      role: "reach-child",
      actor: { name: "Clinic dashboard", clientId: "dash" },
      group: { username: "drclinic", host: "example.test" },
      viaAccessId: "g1",
      scopeStreamId: ":_cmc:apps:clinic",
      appCode: "clinic",
    },
  },
};

interface CoreCall {
  method: string;
  params: Record<string, unknown>;
}

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

async function mockPlatform(context: BrowserContext, triggerOutcome: Record<string, unknown>) {
  const state = { off: false, created: [] as Array<Record<string, unknown>> };
  await context.route(/^https?:\/\/(?!localhost[:/])/, (route) => route.abort());
  await context.route("**/settings.json", (route) => route.fulfill({ status: 404, body: "" }));
  await context.route("**/service/info", (route) => json(route, SERVICE_INFO));
  await context.route("https://alice.example.test/access-info", (route) =>
    json(route, { meta: META, id: "self-1", type: "personal", user: { username: "alice" } }),
  );
  await context.route("https://alice.example.test/", (route) => {
    const calls = (route.request().postDataJSON() ?? []) as CoreCall[];
    const results = calls.map((c) => {
      switch (c.method) {
        case "account.get":
          return { account: { username: "alice", email: "alice@example.test", language: "en" } };
        case "accesses.get": {
          const leftover = triggerOutcome.status === "failed";
          const list = state.off ? [grant(false), ...(leftover ? [CHILD] : [])] : [grant(true), CHILD];
          return { accesses: list, accessDeletions: [] };
        }
        case "events.create":
          state.created.push(c.params);
          state.off = true;
          return { event: { id: "su-1", type: "consent/scope-update-cmc", streamIds: [COLLECTORS], content: { status: "pending" } } };
        case "events.getOne":
          return { event: { id: "su-1", type: "consent/scope-update-cmc", streamIds: [COLLECTORS], content: triggerOutcome } };
        case "events.get":
          return { events: [] };
        case "streams.get":
          return { streams: [] };
        default:
          return { error: { id: "unknown-resource", message: `unmocked ${c.method}` } };
      }
    });
    return json(route, { meta: META, results });
  });
  await context.addInitScript(() => {
    window.localStorage.setItem("pryv.session.apiEndpoint", "https://tok@alice.example.test/");
    window.localStorage.setItem("pryv.session.serviceInfoUrl", "https://reg.example.test/service/info");
  });
  return state;
}

test.describe("[RCW] relationship reach on the grant's page", () => {
  test("[RCW1] lists who reads, stops it after confirmation, then reads off", async ({ page, context }) => {
    const state = await mockPlatform(context, { status: "completed", applied: true });
    await page.goto("/account/audit-access/g1");
    const card = page.getByTestId("reach-card");
    await expect(card).toHaveAttribute("data-phase", "on");
    await expect(card.getByTestId("reach-child")).toContainText("Read by Clinic dashboard for drclinic@example.test");

    await card.getByRole("button", { name: "Stop connected systems of this practice reading" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Only a new invitation from the practice can turn this back on.");
    expect(state.created).toEqual([]);
    await dialog.getByRole("button", { name: "Stop reading" }).click();

    await expect(card).toHaveAttribute("data-phase", "off");
    await expect(card.getByTestId("reach-state")).toContainText("Only a new invitation from the practice");
    await expect(card.getByTestId("reach-child")).toHaveCount(0);
    expect(state.created).toEqual([
      { streamIds: [COLLECTORS], type: "consent/scope-update-cmc", content: { accessId: "g1", features: { reach: false } } },
    ]);
  });

  test("[RCW2] accesses left after stopping: being removed, not an error", async ({ page, context }) => {
    await mockPlatform(context, { status: "failed", failure: { reason: "cmc-scope-update-reach-children-left", detail: { accessIds: ["c1"] } } });
    await page.goto("/account/audit-access/g1");
    const card = page.getByTestId("reach-card");
    await card.getByRole("button", { name: "Stop connected systems of this practice reading" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Stop reading" }).click();
    await expect(card).toHaveAttribute("data-phase", "removing");
    await expect(card.getByRole("alert")).toHaveClass(/bg-info/);
    await expect(card.getByTestId("reach-state")).toContainText("Being removed");
  });

  test("[RCW3] Connected apps names the reach access", async ({ page, context }) => {
    await mockPlatform(context, { status: "completed", applied: true });
    await page.goto("/account/apps");
    await expect(page.getByTestId("access-card-reach")).toHaveText("Read by Clinic dashboard for drclinic@example.test");
  });
});
