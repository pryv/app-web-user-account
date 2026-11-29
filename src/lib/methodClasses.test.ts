import { describe, it, expect } from "vitest";
import { classifyMethod, METHOD_CLASSES } from "./methodClasses";

/**
 * [MCLS] Method classes. FIXTURE is shared verbatim with the core's
 * classifier test, so the app's chart and the core's `usage` counters agree.
 */

const FIXTURE: Array<[string, string]> = [
  ["events.get", "read"],
  ["events.getOne", "read"],
  ["events.getAttachment", "read"],
  ["streams.get", "read"],
  ["accesses.checkApp", "read"],
  ["service.info", "read"],
  ["account.usernameChanges", "read"],
  ["delegations.listControlled", "read"],
  ["sharedSecrets.retrieve", "read"],
  ["getAccessInfo", "read"],
  ["audit.getSummary", "read"],
  ["events.create", "write"],
  ["events.update", "write"],
  ["events.deleteAttachment", "write"],
  ["accesses.delete", "write"],
  ["account.changePassword", "write"],
  ["account.externalIds.claim", "write"],
  ["delegations.acceptAttach", "write"],
  ["webhooks.test", "write"],
  ["account.requestPasswordReset", "write"],
  ["account.transferClaim", "write"],
  ["webhooks.rotateSecret", "write"],
  ["oauthApps.submit", "write"],
  ["oauthApps.withdraw", "write"],
  ["auth.login", "session"],
  ["auth.logout", "session"],
  ["mfa.verify", "session"],
  ["auth.hostings", "session"],
  ["callBatch", "batch"],
];

describe("[MCLS] classifyMethod", () => {
  it("[MCL1] the shared fixture", () => {
    for (const [method, cls] of FIXTURE) expect([method, classifyMethod(method)]).toEqual([method, cls]);
  });

  it("[MCL2] write extras: deactivate, erase, rotate, adminRelease, extIdRelease", () => {
    expect(classifyMethod("system.deactivateMfa")).toBe("write");
    expect(classifyMethod("webhooks.rotateSecret")).toBe("write");
    expect(classifyMethod("system.extIdRelease")).toBe("write");
    expect(classifyMethod("account.externalIds.adminRelease")).toBe("write");
    expect(classifyMethod("account.autoDeletion.erase")).toBe("write");
  });

  it("[MCL6] submit and withdraw are writes (the developer API's acts on an application)", () => {
    expect(classifyMethod("oauthApps.submit")).toBe("write");
    expect(classifyMethod("oauthApps.withdraw")).toBe("write");
    expect(classifyMethod("oauthApps.list")).toBe("read");
  });

  it("[MCL3] OAuth audit ids are session; an unknown verb is other", () => {
    expect(classifyMethod("oauth.consent.granted")).toBe("session");
    expect(classifyMethod("sso.callback")).toBe("session");
    expect(classifyMethod("events.frobnicate")).toBe("other");
  });

  it("[MCL5] a lowercased method id (SQLite audit stream listing) keeps its class", () => {
    for (const [method, cls] of FIXTURE) expect([method, classifyMethod(method.toLowerCase())]).toEqual([method, cls]);
    expect(classifyMethod("callbatch")).toBe("batch");
    expect(classifyMethod("system.extidrelease")).toBe("write");
    expect(classifyMethod("account.externalids.adminrelease")).toBe("write");
    expect(classifyMethod("getaccessinfo")).toBe("read");
  });

  it("[MCL4] the public classes", () => {
    expect([...METHOD_CLASSES]).toEqual(["read", "write", "session", "other"]);
  });
});
