import { test, expect } from "@playwright/test";

const SVC = "https://reg.example.test/service/info";

/**
 * Public-route render — no auth, no network. Each page should mount, show
 * its heading, and (when applicable) render an inline alert for missing
 * required-context params instead of crashing.
 */
test.describe("smoke — public routes render", () => {
  test("/signin shows the sign-in form", async ({ page }) => {
    await page.goto("/signin");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(page.getByLabel("Username or email")).toBeVisible();
    await expect(page.getByLabel("Password")).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  });

  test("/register shows the create-account form", async ({ page }) => {
    await page.goto("/register");
    await expect(page.getByRole("heading", { name: "Create account" })).toBeVisible();
    await expect(page.getByLabel("Username")).toBeVisible();
  });

  test("/reset-password shows the request form", async ({ page }) => {
    await page.goto("/reset-password");
    await expect(page.getByRole("heading", { name: "Reset password" })).toBeVisible();
  });

  test("/verify-email shows the verification form", async ({ page }) => {
    await page.goto("/verify-email");
    await expect(page.getByRole("heading", { name: "Verify your email address" })).toBeVisible();
    await expect(page.getByLabel("Verification code")).toBeVisible();
  });

  test("/mfa-challenge without userId/mfaToken shows an explanatory alert", async ({ page }) => {
    await page.goto("/mfa-challenge");
    await expect(page.getByRole("alert")).toContainText("missing or expired");
    await expect(page.getByRole("button", { name: "Verify" })).toBeDisabled();
  });

  test("/cmc-accept without capabilityUrl shows an explanatory alert", async ({ page }) => {
    await page.goto("/cmc-accept");
    await expect(page.getByRole("alert")).toContainText("missing its request reference");
  });
});

test.describe("smoke — new routes (consent-track placeholders + scope-update + reset-token mode)", () => {
  test("/auth without `poll` shows an explanatory init error", async ({ page }) => {
    await page.goto("/auth");
    await expect(page.getByRole("heading", { name: "Authorize access" })).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("Missing the `poll` query parameter");
  });

  test("/auth with `poll` shows the sign-in form after loading the access state", async ({ page }) => {
    // Mock the poll URL response so we don't need a live server.
    await page.route((url) => url.origin + url.pathname === "https://reg.example.test/access/abc", (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          status: "NEED_SIGNIN",
          requestingAppId: "test-caller",
          requestedPermissions: [{ streamId: "diary", defaultName: "Diary", level: "manage" }],
        }),
      }),
    );
    // Service-info (used to build a Service for login probing).
    await page.route("**/reg.example.test/service/info", (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          access: "https://access.example.test/access/",
          register: "https://reg.example.test/",
          api: "https://{username}.example.test/",
          name: "Example",
          serial: 1,
          version: "test",
          eventTypes: "https://example.test/etypes.json",
        }),
      }),
    );
    await page.goto(
      "/auth?poll=" +
        encodeURIComponent("https://reg.example.test/access/abc") +
        "&pryvServiceInfoUrl=" +
        encodeURIComponent("https://reg.example.test/service/info"),
    );
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(page.getByText("test-caller", { exact: false })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign In" })).toBeVisible();
  });

  test("/oauth2-authorize without its parameters refuses the request", async ({ page }) => {
    await page.goto("/oauth2-authorize");
    await expect(page.getByRole("heading", { name: "Invalid authorization request" })).toBeVisible();
    await expect(page.getByText("Missing required `state` query parameter.")).toBeVisible();
  });

  test("/reset-password?resetToken=… switches into set-new-password mode", async ({ page }) => {
    await page.goto("/reset-password?resetToken=test-token-123");
    await expect(page.getByRole("heading", { name: "Set a new password" })).toBeVisible();
    await expect(page.getByLabel("New password", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Confirm new password")).toBeVisible();
  });

  test("/cmc-scope-update without scopeRequestEventId shows an explanatory alert", async ({ page }) => {
    await page.goto("/cmc-scope-update");
    await expect(page.getByRole("alert")).toContainText("missing its scope-request reference");
  });
});

test.describe("smoke — account guards bounce to /signin (with preserved pryvServiceInfoUrl)", () => {
  test("/account/profile without session → /signin (carries pryvServiceInfoUrl)", async ({ page }) => {
    await page.goto(`/account/profile?pryvServiceInfoUrl=${encodeURIComponent(SVC)}`);
    await expect(page).toHaveURL(new RegExp(`/signin\\?pryvServiceInfoUrl=${encodeURIComponent(SVC).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  });

  test("/change-password without session → /signin (carries pryvServiceInfoUrl)", async ({ page }) => {
    await page.goto(`/change-password?pryvServiceInfoUrl=${encodeURIComponent(SVC)}`);
    await expect(page).toHaveURL(new RegExp(`/signin\\?pryvServiceInfoUrl=${encodeURIComponent(SVC).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  });

  test("/account/audit-access/:id without session → /signin (carries pryvServiceInfoUrl)", async ({ page }) => {
    await page.goto(`/account/audit-access/ck123?pryvServiceInfoUrl=${encodeURIComponent(SVC)}`);
    await expect(page).toHaveURL(new RegExp(`/signin\\?pryvServiceInfoUrl=${encodeURIComponent(SVC).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  });
});

test.describe("smoke — sign-in mocked happy path + sign-out URL preservation regression", () => {
  /** Mock service-info and the per-user auth/login + access-info endpoints. */
  async function mockPlatform(page: import("@playwright/test").Page) {
    await page.route("**/reg.example.test/service/info", (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          access: "https://access.example.test/access/",
          name: "Example",
          api: "https://{username}.example.test/",
          register: "https://reg.example.test/",
          serial: 1,
          version: "test",
          eventTypes: "https://example.test/etypes.json",
        }),
      }),
    );
    await page.route("**/alice.example.test/auth/login", (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ token: "tok-alice", apiEndpoint: "https://alice.example.test/" }),
      }),
    );
    await page.route("**/alice.example.test/access-info", (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          id: "self-access",
          name: "pryv-user-account",
          type: "personal",
          user: { username: "alice" },
          meta: { apiVersion: "test", serverTime: 1750000000, serial: "1" },
        }),
      }),
    );
    await page.route("**/alice.example.test/", (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify([
          { account: { username: "alice", email: "alice@example.test", language: "en", storageUsed: { dbDocuments: 0, attachedFiles: 0 } } },
        ]),
      }),
    );
  }

  test("sign-in → /account/profile?pryvServiceInfoUrl=…; sign-out → /signin?pryvServiceInfoUrl=…", async ({ page }) => {
    await mockPlatform(page);

    await page.goto(`/signin?pryvServiceInfoUrl=${encodeURIComponent(SVC)}`);
    await page.getByLabel("Username or email").fill("alice");
    await page.getByLabel("Password").fill("hunter2");
    await page.getByRole("button", { name: "Sign in" }).click();

    // Landed on /account/profile with pryvServiceInfoUrl preserved.
    await expect(page).toHaveURL(new RegExp(`/account/profile\\?pryvServiceInfoUrl=${encodeURIComponent(SVC).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
    await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();

    // Sign out — URL preservation is the regression we shipped a fix for.
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(new RegExp(`/signin\\?pryvServiceInfoUrl=${encodeURIComponent(SVC).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  });

  test("a cold /signin with no platform param uses the platform named in settings.json", async ({ page }) => {
    await page.route("**/settings.json", (route) =>
      route.fulfill({ contentType: "application/json", body: JSON.stringify({ serviceInfoUrl: SVC }) }),
    );
    await mockPlatform(page);

    await page.goto("/signin");
    await page.getByLabel("Username or email").fill("alice");
    await page.getByLabel("Password").fill("hunter2");
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/account\/profile/);
    await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();

    // The session was stored against that platform, so it survives a reload.
    await page.reload();
    await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
  });

  test("a signed-out deep link comes back to the page it asked for, back link included", async ({ page }) => {
    await mockPlatform(page);

    await page.goto(
      `/account/security?pryvServiceInfoUrl=${encodeURIComponent(SVC)}&backUrl=${encodeURIComponent("https://app.example.test/")}&backLabel=MyApp`,
    );
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await page.getByLabel("Username or email").fill("alice");
    await page.getByLabel("Password").fill("hunter2");
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/account\/security\?/);
    await expect(page.getByRole("link", { name: /Back to MyApp/ })).toBeVisible();
  });

  test("returning user sees Continue-as; 'Not me' clears the session back to the form", async ({ page }) => {
    await mockPlatform(page);

    // First sign-in persists the session.
    await page.goto(`/signin?pryvServiceInfoUrl=${encodeURIComponent(SVC)}`);
    await page.getByLabel("Username or email").fill("alice");
    await page.getByLabel("Password").fill("hunter2");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();

    // Revisit /signin: continue-as card instead of the credentials form.
    await page.goto(`/signin?pryvServiceInfoUrl=${encodeURIComponent(SVC)}`);
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Continue as alice/ })).toBeVisible();

    // "Not me" clears the stored session and shows the form.
    await page.getByRole("button", { name: /Not me/ }).click();
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(page.getByLabel("Username or email")).toBeVisible();
  });
});

test.describe("smoke: brand fonts after subsetting", () => {
  test("/signin heading uses Roboto Condensed 500", async ({ page }) => {
    await page.goto("/signin");
    const h1 = page.getByRole("heading", { name: "Sign in" });
    await expect(h1).toBeVisible();
    const style = await h1.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { family: cs.fontFamily, weight: cs.fontWeight };
    });
    expect(style.family.startsWith('"Roboto Condensed"')).toBe(true);
    expect(style.weight).toBe("500");
    // The cascade alone passes even when every font file 404s: load the face.
    await page.evaluate(() => document.fonts.ready);
    const faces = await h1.evaluate(async () =>
      (await document.fonts.load('500 1em "Roboto Condensed"')).map((f) => f.status),
    );
    expect(faces.length).toBeGreaterThan(0);
    expect(faces.every((s) => s === "loaded")).toBe(true);
  });
});
