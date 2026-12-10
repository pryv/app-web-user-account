import { test, expect, type Page } from "@playwright/test";

/**
 * A suspended account (before its automatic deletion erases it), hermetic.
 *
 * The core refuses every call of the account with `403 account-suspended`
 * (the erasure date in `error.data.eraseAt`) except the schedule
 * (`GET account/auto-deletion`) and the reactivation
 * (`POST account/auto-deletion/reactivate`). The app shows its suspended
 * screen in place of the pages, whichever call met the lock, also right after
 * a sign-in that was returning to an app; Reactivate lifts it.
 */

const META = { apiVersion: "2.0.0-rc.104", serverTime: 1789560000, serial: "1" };
const SVC = "https://reg.example.test/service/info";
const CORE = "https://alice.example.test/";
const ERASE_AT = 1_900_000_000;
const REFUSAL = {
  error: { id: "account-suspended", message: "This account is suspended and will be erased.", data: { eraseAt: ERASE_AT } },
  meta: META,
};

const NONE = {
  effective: { source: "none", mode: "never", action: "delete" },
  setting: null,
  lastActivity: null,
  deadline: null,
  deleteAt: null,
  deadlineReason: null,
  nextReminderAt: null,
  remindersSent: [],
  blocked: null,
  mail: "available",
  bounds: null,
  userOverride: true,
  allowUserOptOut: true,
  actions: ["delete"],
};

async function suspendedCore(page: Page, opts: { dateCleared?: boolean; named?: boolean } = {}) {
  const core = { suspended: true, reactivations: 0 };
  const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/reg.example.test/service/info", (route) =>
    route.fulfill(
      json({
        meta: META,
        register: "https://reg.example.test/",
        api: "https://{username}.example.test/",
        access: "https://reg.example.test/access/",
        name: "Test platform",
        serial: "1",
        features: {
          autoDeletion: { triggers: ["date", "inactivity"], actions: ["delete"], reminderLeadDays: [30, 1], suspensionGraceDays: 30 },
        },
      }),
    ),
  );
  await page.route(`${CORE}auth/login`, (route) => route.fulfill(json({ token: "tok", apiEndpoint: CORE, meta: META })));
  await page.route(`${CORE}access-info**`, (route) =>
    route.fulfill(
      core.suspended ? json(REFUSAL, 403) : json({ meta: META, id: "self", type: "personal", name: "app", user: { username: "alice" } }),
    ),
  );
  await page.route(CORE, (route) => {
    if (core.suspended) return route.fulfill(json(REFUSAL, 403));
    const body = route.request().postDataJSON() as Array<{ method: string }> | null;
    const results = (Array.isArray(body) ? body : []).map((call) => {
      if (call.method === "account.get") return { account: { username: "alice", email: "a@example.test", language: "en" } };
      if (call.method === "account.getAutoDeletion") return { autoDeletion: NONE };
      return {};
    });
    return route.fulfill(json({ meta: META, results }));
  });
  await page.route(`${CORE}account/auto-deletion`, (route) =>
    route.fulfill(
      json({
        meta: META,
        autoDeletion: core.suspended
          ? {
              ...NONE,
              ...(opts.named ? { username: "alice" } : {}),
              effective: { source: "user", mode: "date", action: "delete" },
              suspended: true,
              suspendedAt: ERASE_AT - 30 * 86400,
              eraseAt: ERASE_AT,
            }
          : { ...NONE, suspended: false },
      }),
    ),
  );
  await page.route(`${CORE}account/auto-deletion/reactivate`, (route) => {
    core.reactivations++;
    core.suspended = false;
    return route.fulfill(json({ meta: META, autoDeletion: { ...NONE, suspended: false }, reactivated: { dateCleared: opts.dateCleared === true } }));
  });
  return core;
}

test("a suspended account sees the suspended screen and reactivates it", async ({ page }) => {
  const core = await suspendedCore(page, { dateCleared: true, named: true });
  await page.addInitScript(
    ([endpoint, svc]) => {
      window.localStorage.setItem("pryv.session.apiEndpoint", endpoint);
      window.localStorage.setItem("pryv.session.serviceInfoUrl", svc);
    },
    ["https://tok@alice.example.test/", SVC],
  );
  await page.goto("/account/data");

  const panel = page.getByTestId("account-suspended");
  await expect(panel.getByRole("heading", { name: "The account alice is suspended" })).toBeVisible();
  await expect(panel).toContainText("will be erased on Mar 17, 2030");
  await expect(panel).toContainText("The deletion date chosen for it has passed.");
  await expect(panel).toContainText("To download your data, reactivate the account first");
  await expect(page.getByTestId("account-content")).toHaveCount(0);

  await panel.getByRole("button", { name: "Reactivate my account" }).click();
  const done = page.getByTestId("account-reactivated");
  await expect(done).toContainText("The deletion date that had passed is removed");
  expect(core.reactivations).toBe(1);
  await done.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByTestId("auto-deletion-card")).toContainText("No automatic deletion is scheduled for your account.");
});

test("a sign-in returning to an app stays on the suspended screen; sign out leaves it", async ({ page }) => {
  await suspendedCore(page);
  await page.goto(`/signin?pryvServiceInfoUrl=${encodeURIComponent(SVC)}&returnURL=${encodeURIComponent("https://app.example.test/back")}`);
  await page.getByLabel("Username or email").fill("alice");
  await page.getByLabel("Password").fill("hunter2");
  await page.getByRole("button", { name: "Sign in" }).click();

  const panel = page.getByTestId("account-suspended");
  // An older platform names no account: the generic title.
  await expect(panel.getByRole("heading", { name: "This account is suspended" })).toBeVisible();
  await expect(panel).toContainText("will be erased on Mar 17, 2030");
  expect(new URL(page.url()).host).not.toBe("app.example.test");

  await panel.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByTestId("account-suspended")).toHaveCount(0);
});
