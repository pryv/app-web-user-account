import { describe, it, expect, afterEach } from "vitest";
import {
  ACCOUNT_SUSPENDED,
  clearSuspended,
  noteSuspended,
  resetSuspensions,
  suspensionFor,
  suspensionOfBody,
  suspensionOfError,
  watchSuspension,
} from "./accountSuspension";
import { AutoDeletionError } from "./autoDeletion";
import { isSessionRejected } from "./sessionErrors";
import type { PryvConnection } from "./sessionStore";

/**
 * [ASPN] A suspended account: the refusal `account-suspended` is recognised in
 * every shape the Pryv client gives it, recorded per session by the session's
 * connection whichever call meets it, and never taken for a rejected token.
 */

const REFUSAL = { id: ACCOUNT_SUSPENDED, message: "This account is suspended", data: { eraseAt: 1_900_000_000 } };

afterEach(() => {
  resetSuspensions();
});

describe("[ASPN] account suspension", () => {
  it("[ASP1] recognises the refusal of a batch, of a single call, of a route and of the auto-deletion calls", () => {
    // A refused batch: the response body on innerObject.
    expect(suspensionOfError({ message: "API call result is not an Array", innerObject: { error: REFUSAL } })).toEqual({
      eraseAt: 1_900_000_000,
    });
    // accessInfo() / apiOne(): the API error itself on innerObject.
    expect(suspensionOfError({ innerObject: REFUSAL })).toEqual({ eraseAt: 1_900_000_000 });
    // A shared access learns the state, not the date.
    expect(suspensionOfError({ innerObject: { id: ACCOUNT_SUSPENDED } })).toEqual({ eraseAt: null });
    expect(suspensionOfError(new AutoDeletionError("x", [ACCOUNT_SUSPENDED]))).toEqual({ eraseAt: null });
    expect(suspensionOfBody({ error: REFUSAL })).toEqual({ eraseAt: 1_900_000_000 });

    expect(suspensionOfError({ innerObject: { id: "invalid-access-token" } })).toBeNull();
    expect(suspensionOfError(new Error("network down"))).toBeNull();
    expect(suspensionOfError(null)).toBeNull();
    expect(suspensionOfBody({ events: [] })).toBeNull();
    expect(suspensionOfBody({ error: { id: "forbidden" } })).toBeNull();
  });

  it("[ASP2] a suspended account's token is not a rejected session (it is kept to reactivate)", () => {
    expect(isSessionRejected({ innerObject: REFUSAL, status: 403 })).toBe(false);
    expect(isSessionRejected({ response: { status: 403, body: { error: REFUSAL } } })).toBe(false);
    expect(isSessionRejected({ innerObject: { id: "invalid-access-token" } })).toBe(true);
  });

  it("[ASP3] the session's connection records the lock from any answer, and passes every answer on", async () => {
    let next: unknown = { events: [] };
    const conn = {
      apiEndpoint: "https://tok@alice.core.test/",
      get: async () => next,
      post: async () => next,
    } as unknown as PryvConnection;
    const same = watchSuspension(conn);
    expect(same).toBe(conn);
    // Wrapped once only.
    const get = conn.get;
    watchSuspension(conn);
    expect(conn.get).toBe(get);

    expect(await conn.get!("events")).toEqual({ events: [] });
    expect(suspensionFor(conn.apiEndpoint)).toBeNull();

    next = { error: { id: "forbidden" } };
    await conn.post!("", []);
    expect(suspensionFor(conn.apiEndpoint)).toBeNull();

    next = { error: REFUSAL, meta: {} };
    expect(await conn.post!("", [])).toEqual({ error: REFUSAL, meta: {} });
    expect(suspensionFor(conn.apiEndpoint)).toEqual({ eraseAt: 1_900_000_000 });
    // Another session is not affected.
    expect(suspensionFor("https://tok2@bob.core.test/")).toBeNull();
    expect(watchSuspension(null)).toBeNull();
  });

  it("[ASP4] a known erasure date is kept when a later refusal carries none; clearing forgets it", () => {
    const api = "https://tok@alice.core.test/";
    noteSuspended(api, { eraseAt: 1_900_000_000 });
    noteSuspended(api, { eraseAt: null });
    expect(suspensionFor(api)).toEqual({ eraseAt: 1_900_000_000 });
    clearSuspended(api);
    expect(suspensionFor(api)).toBeNull();
    noteSuspended(api, { eraseAt: null });
    expect(suspensionFor(api)).toEqual({ eraseAt: null });
    expect(suspensionFor(null)).toBeNull();
  });
});
