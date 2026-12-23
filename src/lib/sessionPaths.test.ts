// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * [SRTP] The sign-in bounce: which page a signed-out visitor returns to, and
 * which entry-link params survive the trip.
 */

vi.mock("pryv", () => ({ default: { Service: class {}, Connection: class {} } }));

import { safeReturnTo, signinPath, accountPath, accountNavPath } from "./sessionPaths";
import { _setDeployedSettingsForTest } from "./deployedSettings";

const SI = "https://core.test/reg/service/info";

function queryOf(path: string): URLSearchParams {
  const i = path.indexOf("?");
  return new URLSearchParams(i < 0 ? "" : path.slice(i));
}

describe("[SRTP] safeReturnTo", () => {
  it("[SRT1] accepts account pages and change-password, with their query", () => {
    expect(safeReturnTo("/account/security?backLabel=X")).toBe("/account/security?backLabel=X");
    expect(safeReturnTo("/change-password")).toBe("/change-password");
  });

  it("[SRT2] rejects anything that is not a same-origin account path", () => {
    for (const raw of [
      null,
      "",
      "//evil.test/account/x",
      "/\\evil.test",
      "javascript:alert(1)",
      "https://evil.test/account/x",
      "account/security",
      "/signin",
      "/signin?returnTo=%2Faccount%2Fx",
      "/cmc-accept?capabilityUrl=https%3A%2F%2Fcore%2Fcap",
      "/auth?poll=x",
      "/accountx",
      "/change-password-now",
    ]) {
      expect(safeReturnTo(raw)).toBeNull();
    }
  });

  it("[SRT3] normalises dot segments before checking the prefix", () => {
    expect(safeReturnTo("/account/../cmc-accept?capabilityUrl=x")).toBeNull();
    expect(safeReturnTo("/account/%2e%2e/cmc-accept")).toBeNull();
    expect(safeReturnTo("/account\\..\\cmc-accept")).toBeNull();
  });

  it("[SRT8] strips a nested returnTo and refuses an oversized value", () => {
    expect(safeReturnTo("/account/apps?returnTo=%2Faccount%2Fsecurity&x=1")).toBe("/account/apps?x=1");
    expect(safeReturnTo("/account/apps?x=" + "a".repeat(3000))).toBeNull();
  });

  it("[SRT9] a managed account named on an access page (as=) survives the bounce", () => {
    expect(safeReturnTo("/account/audit-access/acc-1?as=kiddo&returnTo=/x")).toBe("/account/audit-access/acc-1?as=kiddo");
  });
});

describe("[SRTP] signinPath / accountPath", () => {
  beforeEach(() => localStorage.clear());

  it("[SRT4] carries the platform, the hand-off params and a validated returnTo", () => {
    const path = signinPath(
      `?pryvServiceInfoUrl=${encodeURIComponent(SI)}&backUrl=https%3A%2F%2Fapp.test&backLabel=App&username=alice&other=1`,
      "/account/security?backLabel=App",
    );
    const q = queryOf(path);
    expect(path.startsWith("/signin?")).toBe(true);
    expect(q.get("pryvServiceInfoUrl")).toBe(SI);
    expect(q.get("backUrl")).toBe("https://app.test");
    expect(q.get("backLabel")).toBe("App");
    expect(q.get("username")).toBe("alice");
    expect(q.get("returnTo")).toBe("/account/security?backLabel=App");
    expect(q.get("other")).toBeNull();
  });

  it("[SRT5] drops an unsafe returnTo, keeps an existing one on a re-bounce", () => {
    expect(queryOf(signinPath("", "https://evil.test")).get("returnTo")).toBeNull();
    expect(queryOf(signinPath("?returnTo=%2Faccount%2Fapps")).get("returnTo")).toBe("/account/apps");
  });

  it("[SRT6] stays bare without anything to carry", () => {
    expect(signinPath()).toBe("/signin");
  });

  it("[SRT7] accountPath keeps the platform and the hand-off params only", () => {
    const path = accountPath("/account/profile", "?backLabel=App&returnTo=%2Faccount%2Fx", SI);
    const q = queryOf(path);
    expect(path.startsWith("/account/profile?")).toBe(true);
    expect(q.get("pryvServiceInfoUrl")).toBe(SI);
    expect(q.get("backLabel")).toBe("App");
    expect(q.get("returnTo")).toBeNull();
    expect(accountPath("/account/profile", "", null)).toBe("/account/profile");
  });

  it("[SRTA] accountNavPath keeps the platform, the hand-off params and lang, not the page's own params", () => {
    expect(
      accountNavPath("/account/apps", "?app=c1&kind=read&as=kiddo&capability=cap&lang=fr&backLabel=App&pryvServiceInfoUrl=x"),
    ).toBe("/account/apps?pryvServiceInfoUrl=x&backLabel=App&lang=fr");
    expect(accountNavPath("/account/apps", "?app=c1&lang=fr")).toBe("/account/apps?lang=fr");
    expect(accountNavPath("/account/apps", "?app=c1")).toBe("/account/apps");
    expect(accountNavPath("/account/apps", undefined)).toBe("/account/apps");
  });
});

describe("[SPDF] signinPath platform fallback", () => {
  const DEPLOY_URL = "https://reg.deploy.test/service/info";
  beforeEach(() => {
    localStorage.clear();
    _setDeployedSettingsForTest({ serviceInfoUrl: DEPLOY_URL });
  });
  afterEach(() => _setDeployedSettingsForTest(null));

  it("[SPD1] uses the deployment default when neither the query nor a session names one", () => {
    expect(queryOf(signinPath("")).get("pryvServiceInfoUrl")).toBe(DEPLOY_URL);
  });

  it("[SPD2] the query, then the stored session, win over the default", () => {
    expect(queryOf(signinPath(`?pryvServiceInfoUrl=${encodeURIComponent(SI)}`)).get("pryvServiceInfoUrl")).toBe(SI);
    localStorage.setItem("pryv.session.serviceInfoUrl", SI);
    expect(queryOf(signinPath("")).get("pryvServiceInfoUrl")).toBe(SI);
  });
});
