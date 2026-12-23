import { describe, it, expect, vi } from "vitest";
import {
  REACH_CHILDREN_LEFT,
  acceptOptsWithReach,
  collectorStreamOf,
  grantReach,
  isAcceptingGrant,
  offerAsksReach,
  reachChildOf,
  reachChildWords,
  reachChildrenOf,
  turnReachOff,
  withReachOnAccept,
  type BatchConnection,
} from "./relationshipReach";

/** [RCHL] Relationship reach on the accepting account: the accept, the reach children, turning it off. */

const COLLECTORS = ":_cmc:apps:clinic:collectors:dr--example-test";

function grant(extra: Record<string, unknown> = {}, cmc: Record<string, unknown> = {}) {
  return {
    id: "g1",
    type: "app",
    permissions: [
      { streamId: "diary", level: "read" },
      { streamId: ":_cmc:inbox", level: "create-only" },
      { streamId: COLLECTORS, level: "contribute" },
    ],
    clientData: { cmc: { role: "counterparty", acceptEventId: "acc-1", features: { chat: true, reach: true }, ...cmc } },
    ...extra,
  };
}

function child(id: string, via: string, extra: Record<string, unknown> = {}, cmc: Record<string, unknown> = {}) {
  return {
    id,
    type: "shared",
    expires: 2000,
    clientData: {
      cmc: {
        role: "reach-child",
        actor: { name: "Clinic dashboard", clientId: "dash" },
        group: { username: "drclinic", host: "example.test" },
        viaAccessId: via,
        scopeStreamId: ":_cmc:apps:clinic",
        appCode: "clinic",
        ...cmc,
      },
    },
    ...extra,
  };
}

describe("[RCHL] offer and accept", () => {
  it("[RCL1] an offer asks for reach only with features.reach true, never as a membership", () => {
    expect(offerAsksReach({ features: { reach: true } })).toBe(true);
    expect(offerAsksReach({ features: { reach: true }, membership: false })).toBe(true);
    expect(offerAsksReach({ features: { reach: true }, membership: true })).toBe(false);
    expect(offerAsksReach({ features: { reach: "yes" } })).toBe(false);
    expect(offerAsksReach({ features: {} })).toBe(false);
    expect(offerAsksReach({ features: null })).toBe(false);
    expect(offerAsksReach({})).toBe(false);
    expect(offerAsksReach(null)).toBe(false);
  });

  it("[RCL2] the accept options carry features.reach only when reach is on", () => {
    expect(acceptOptsWithReach({ scopeStreamId: "s" }, true)).toEqual({ scopeStreamId: "s", features: { reach: true } });
    expect(acceptOptsWithReach({ scopeStreamId: "s" }, false)).toEqual({ scopeStreamId: "s" });
  });

  it("[RCL3] the accept trigger the library writes gets features.reach true; other calls pass unchanged", async () => {
    const apiOne = vi.fn(async (..._args: unknown[]) => ({ id: "e1" }));
    const conn = { apiOne, endpoint: "https://alice.example.test/", other: vi.fn(function (this: unknown) { return this; }) };
    const wrapped = withReachOnAccept(conn, true);
    await wrapped.apiOne(
      "events.create",
      { streamIds: ["s"], type: "consent/accept-cmc", content: { capabilityUrl: "c", features: { chat: true, systemMessaging: true } } },
      "event",
    );
    expect(apiOne).toHaveBeenLastCalledWith(
      "events.create",
      { streamIds: ["s"], type: "consent/accept-cmc", content: { capabilityUrl: "c", features: { chat: true, systemMessaging: true, reach: true } } },
      "event",
    );
    // A trigger without features at all.
    await wrapped.apiOne("events.create", { type: "consent/accept-cmc", content: { capabilityUrl: "c" } }, "event");
    expect(apiOne).toHaveBeenLastCalledWith("events.create", { type: "consent/accept-cmc", content: { capabilityUrl: "c", features: { reach: true } } }, "event");
    // Not an accept, not a create: untouched.
    const refuse = { type: "consent/refuse-cmc", content: { capabilityUrl: "c" } };
    await wrapped.apiOne("events.create", refuse, "event");
    expect(apiOne).toHaveBeenLastCalledWith("events.create", refuse, "event");
    const poll = { id: "e1" };
    await wrapped.apiOne("events.getOne", poll, "event");
    expect(apiOne).toHaveBeenLastCalledWith("events.getOne", poll, "event");
    // Everything else is the connection itself, methods bound to it.
    expect(wrapped.endpoint).toBe("https://alice.example.test/");
    expect(wrapped.other()).toBe(conn);
  });

  it("[RCL4] a value the library wrote (from 3.30.0, opts.features.reach) is left as it is", async () => {
    const apiOne = vi.fn(async (..._args: unknown[]) => ({}));
    const wrapped = withReachOnAccept({ apiOne }, true);
    const params = { type: "consent/accept-cmc", content: { features: { chat: true, reach: false } } };
    await wrapped.apiOne("events.create", params, "event");
    expect(apiOne).toHaveBeenLastCalledWith("events.create", params, "event");
  });

  it("[RCL5] reach off: the connection is handed over as it is (silence is false)", () => {
    const conn = { apiOne: vi.fn() };
    expect(withReachOnAccept(conn, false)).toBe(conn);
  });
});

describe("[RCHL] the relationship and its reach children", () => {
  it("[RCL6] the accepting side's consent grant, not the requesting side's copy", () => {
    expect(isAcceptingGrant(grant())).toBe(true);
    expect(isAcceptingGrant(grant({}, { capabilityId: "cap" }))).toBe(false);
    expect(isAcceptingGrant(grant({}, { acceptEventId: undefined }))).toBe(false);
    expect(isAcceptingGrant(grant({}, { role: "member" }))).toBe(false);
    expect(isAcceptingGrant({ id: "x" })).toBe(false);
    expect(isAcceptingGrant(null)).toBe(false);
  });

  it("[RCL7] reach as stamped: on, off, or never had", () => {
    expect(grantReach(grant())).toBe(true);
    expect(grantReach(grant({}, { features: { chat: true, reach: false } }))).toBe(false);
    expect(grantReach(grant({}, { features: { chat: true } }))).toBeNull();
    expect(grantReach(grant({}, { features: undefined }))).toBeNull();
    expect(grantReach({ id: "x" })).toBeNull();
  });

  it("[RCL8] a reach child reads as its actor, its practice and its expiry", () => {
    expect(reachChildOf(child("c1", "g1"))).toEqual({
      id: "c1",
      actorName: "Clinic dashboard",
      actorClientId: "dash",
      group: { username: "drclinic", host: "example.test" },
      expires: 2000,
      viaAccessId: "g1",
    });
    expect(reachChildOf(grant())).toBeNull();
    expect(reachChildOf({ id: 3, clientData: { cmc: { role: "reach-child" } } })).toBeNull();
    const bare = reachChildOf(child("c2", "g1", { expires: null }, { actor: {}, group: { username: "x" } }));
    expect(bare).toMatchObject({ actorName: null, actorClientId: null, group: null, expires: null });
  });

  it("[RCL9] \"Read by\" words: the name, else the client id, else a placeholder; the practice's account", () => {
    expect(reachChildWords(reachChildOf(child("c1", "g1"))!)).toEqual({ client: "Clinic dashboard", practice: "drclinic@example.test" });
    expect(reachChildWords(reachChildOf(child("c1", "g1", {}, { actor: { clientId: "dash" } }))!).client).toBe("dash");
    expect(reachChildWords(reachChildOf(child("c1", "g1", {}, { actor: {}, group: null }))!)).toEqual({
      client: "an unnamed application",
      practice: "this practice",
    });
  });

  it("[RCL10] the live children made through the grant, any of its versions, soonest expiry first", () => {
    const list = [
      grant(),
      child("c-late", "g1", { expires: 3000 }),
      child("c-soon", "g1:2", { expires: 1500 }),
      child("c-open", "g1", { expires: null }),
      child("c-other", "g2"),
      child("c-gone", "g1", { deleted: 900 }),
      child("c-expired", "g1", { expires: 900 }),
      child("c-novia", "g1", {}, { viaAccessId: undefined }),
    ];
    expect(reachChildrenOf(list, "g1:3", 1000).map((c) => c.id)).toEqual(["c-soon", "c-late", "c-open"]);
    expect(reachChildrenOf(list, "g9", 1000)).toEqual([]);
    expect(reachChildrenOf(null, "g1", 1000)).toEqual([]);
  });

  it("[RCL11] the collectors stream is the one the grant holds a permission on", () => {
    expect(collectorStreamOf(grant())).toBe(COLLECTORS);
    expect(collectorStreamOf(grant({ permissions: [{ streamId: ":_cmc:apps:clinic:study:collectors:x" }] }))).toBe(
      ":_cmc:apps:clinic:study:collectors:x",
    );
    expect(collectorStreamOf(grant({ permissions: [{ streamId: ":_cmc:apps:clinic:chats:x" }, { streamId: "collectors" }] }))).toBeNull();
    expect(collectorStreamOf(grant({ permissions: [{ streamId: ":_cmc:apps:collectors:x:y" }] }))).toBeNull();
    expect(collectorStreamOf({ id: "g" })).toBeNull();
  });
});

describe("[RCHL] turning reach off", () => {
  /** A connection answering events.create, then events.getOne with the given trigger contents in turn. */
  function conn(contents: Array<Record<string, unknown>>, createError?: Record<string, unknown>) {
    const calls: Array<{ method: string; params: unknown }> = [];
    let polled = 0;
    const c: BatchConnection = {
      api: vi.fn(async (batch: Array<{ method: string; params: unknown }>) => {
        calls.push(...batch);
        return batch.map((b) => {
          if (b.method === "events.create") return createError ? { error: createError } : { event: { id: "t1", content: { status: "pending" } } };
          return { event: { id: "t1", content: contents[Math.min(polled++, contents.length - 1)] } };
        });
      }),
    };
    return { c, calls };
  }
  const fast = { intervalMs: 1, sleep: async () => {} };

  it("[RCL12] writes features.reach false on the collectors stream for this grant, completed reads as off", async () => {
    const { c, calls } = conn([{ status: "pending" }, { status: "completed", applied: true }]);
    await expect(turnReachOff(c, grant(), fast)).resolves.toBe("off");
    expect(calls[0]).toEqual({
      method: "events.create",
      params: { streamIds: [COLLECTORS], type: "consent/scope-update-cmc", content: { accessId: "g1", features: { reach: false } } },
    });
    expect(calls.filter((x) => x.method === "events.getOne")).toHaveLength(2);
  });

  it("[RCL13] children left reads as being removed, not as an error", async () => {
    const { c } = conn([{ status: "failed", failure: { reason: REACH_CHILDREN_LEFT, detail: { accessIds: ["c1"] } } }]);
    await expect(turnReachOff(c, grant(), fast)).resolves.toBe("removing");
  });

  it("[RCL14] applied, only telling the practice failed: off", async () => {
    const { c } = conn([{ status: "failed", applied: true, failure: { reason: "cmc-handler-delivery-failed" } }]);
    await expect(turnReachOff(c, grant(), fast)).resolves.toBe("off");
  });

  it("[RCL15] a refusal throws with the platform's reason", async () => {
    const { c } = conn([{ status: "failed", failure: { reason: "cmc-scope-update-feature-refused" } }]);
    await expect(turnReachOff(c, grant(), fast)).rejects.toMatchObject({ id: "cmc-scope-update-feature-refused" });
    const refused = conn([], { id: "invalid-operation", message: "no", data: { id: "delegation-grant-requires-owner" } });
    await expect(turnReachOff(refused.c, grant(), fast)).rejects.toMatchObject({ id: "delegation-grant-requires-owner", message: "no" });
    const plain = conn([], { id: "forbidden", message: "nope" });
    await expect(turnReachOff(plain.c, grant(), fast)).rejects.toMatchObject({ id: "forbidden" });
  });

  it("[RCL16] the wait ends before an outcome: being removed", async () => {
    const { c } = conn([{ status: "pending" }]);
    await expect(turnReachOff(c, grant(), { timeoutMs: 0, ...fast })).resolves.toBe("removing");
  });

  it("[RCL17] a grant without a collectors stream writes nothing", async () => {
    const { c, calls } = conn([]);
    await expect(turnReachOff(c, grant({ permissions: [] }), fast)).rejects.toMatchObject({ id: "cmc-reach-no-collector-stream" });
    expect(calls).toHaveLength(0);
  });
});
