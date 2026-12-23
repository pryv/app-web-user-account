/**
 * Relationship reach, on the account that accepts an invite.
 *
 * An offer may ask that applications of the requesting practice (its tools,
 * the OAuth clients it authorized) read, through the consent grant, what the
 * account shares with it: `request.features.reach: true`. The accept answers
 * with `content.features.reach: true` (silence is false; a membership never
 * has it). Each such read goes through a short-lived, read-only `shared`
 * access on this account, made through the grant and stamped
 * `clientData.cmc = { role: 'reach-child', actor, group, viaAccessId, ... }`:
 * a "reach child". The account turns reach off with a
 * `consent/scope-update-cmc` on the relationship's collectors stream carrying
 * `features: { reach: false }` (never `true`: only a new accepted invitation
 * turns it back on).
 */

import i18n from "../i18n";
import { parseAttribution } from "./audit";

/** `clientData.cmc.role` of an access made through a grant for a reach read. */
export const REACH_CHILD_ROLE = "reach-child";

/**
 * Trigger failure while reach is turned off: some reach children could not be
 * deleted yet. Reach is already off on the grant (no new one can be made) and
 * the platform retries; the page shows it as being removed, not as an error.
 */
export const REACH_CHILDREN_LEFT = "cmc-scope-update-reach-children-left";

const ET_ACCEPT = "consent/accept-cmc";
const ET_SCOPE_UPDATE = "consent/scope-update-cmc";
const COLLECTOR_STREAM = /^:_cmc:apps:(?:[^:\s]+:)+collectors:[^:\s]+$/;

/** The fields of an offer (`cmc.readOffer`) that say whether it asks for reach. */
export interface ReachOfferLike {
  features?: { reach?: unknown } | null;
  membership?: boolean;
}

/** Whether the offer asks for relationship reach (never for a membership). */
export function offerAsksReach(offer: ReachOfferLike | null | undefined): boolean {
  return offer != null && offer.membership !== true && offer.features?.reach === true;
}

/** The accept options with the reach choice, as `@pryv/cmc` 3.30.0 and later read it (`opts.features.reach`). */
export function acceptOptsWithReach<T extends object>(opts: T, reach: boolean): T & { features?: { reach: true } } {
  return reach ? { ...opts, features: { reach: true } } : opts;
}

interface ApiOneConnection {
  apiOne: (method: string, params: unknown, resultKey?: string) => Promise<unknown>;
}

/**
 * The accepting connection, handed to `cmc.acceptInvite`, so that the accept
 * trigger it writes carries `content.features.reach: true` when the person
 * left reach on. `@pryv/cmc` before 3.30.0 writes `features` without `reach`
 * and ignores `opts.features`: this fills it in. From 3.30.0 the library
 * writes it from `opts.features.reach` (see `acceptOptsWithReach`), and this
 * leaves a value the library wrote as it is, so it does nothing more.
 * Reach off writes nothing (silence is false). Every other call goes through
 * unchanged.
 */
export function withReachOnAccept<C extends object>(conn: C, reach: boolean): C {
  if (!reach) return conn;
  return new Proxy(conn, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target) as unknown;
      if (prop === "apiOne" && typeof value === "function") {
        return (method: string, params: unknown, resultKey?: string) =>
          (value as ApiOneConnection["apiOne"]).call(target, method, addReach(method, params), resultKey);
      }
      return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
}

function addReach(method: string, params: unknown): unknown {
  if (method !== "events.create" || params == null || typeof params !== "object") return params;
  const p = params as { type?: unknown; content?: unknown };
  if (p.type !== ET_ACCEPT || p.content == null || typeof p.content !== "object") return params;
  const content = p.content as { features?: unknown };
  const features = content.features != null && typeof content.features === "object" ? (content.features as Record<string, unknown>) : {};
  if (features.reach !== undefined) return params;
  return { ...p, content: { ...content, features: { ...features, reach: true } } };
}

/** The fields of an access this module reads (`accesses.get`). */
export interface ReachAccessLike {
  id?: unknown;
  expires?: unknown;
  deleted?: unknown;
  permissions?: unknown;
  clientData?: unknown;
}

function cmcOf(access: ReachAccessLike | null | undefined): Record<string, unknown> | null {
  const clientData = access?.clientData;
  if (clientData == null || typeof clientData !== "object") return null;
  const cmc = (clientData as { cmc?: unknown }).cmc;
  return cmc != null && typeof cmc === "object" ? (cmc as Record<string, unknown>) : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

/**
 * The consent grant this account gave when it accepted an invite (it records
 * the accept that made it); not the requesting side's copy, which records the
 * invite's capability.
 */
export function isAcceptingGrant(access: ReachAccessLike | null | undefined): boolean {
  const cmc = cmcOf(access);
  return cmc != null && cmc.role === "counterparty" && typeof cmc.acceptEventId === "string" && !Object.hasOwn(cmc, "capabilityId");
}

/**
 * Reach on a consent grant as the platform stamped it: `true` (on), `false`
 * (turned off), or null when the relationship never had it.
 */
export function grantReach(access: ReachAccessLike | null | undefined): boolean | null {
  const features = cmcOf(access)?.features;
  if (features == null || typeof features !== "object") return null;
  const reach = (features as { reach?: unknown }).reach;
  return reach === true ? true : reach === false ? false : null;
}

/** A reach child, as the page shows it. */
export interface ReachChild {
  id: string;
  /** The requesting core's name for its application (display text, its word). */
  actorName: string | null;
  actorClientId: string | null;
  /** The practice it reads for, as the accepting core recorded it from the grant. */
  group: { username: string; host: string } | null;
  /** Unix seconds, or null. */
  expires: number | null;
  /** The grant it was made through (`viaAccessId`). */
  viaAccessId: string | null;
}

/** The access as a reach child, or null when it is not one. */
export function reachChildOf(access: ReachAccessLike | null | undefined): ReachChild | null {
  const cmc = cmcOf(access);
  if (cmc == null || cmc.role !== REACH_CHILD_ROLE || typeof access?.id !== "string") return null;
  const actor = cmc.actor != null && typeof cmc.actor === "object" ? (cmc.actor as Record<string, unknown>) : {};
  const g = cmc.group != null && typeof cmc.group === "object" ? (cmc.group as Record<string, unknown>) : {};
  const username = text(g.username);
  const host = text(g.host);
  return {
    id: access.id,
    actorName: text(actor.name),
    actorClientId: text(actor.clientId),
    group: username != null && host != null ? { username, host } : null,
    expires: typeof access.expires === "number" && Number.isFinite(access.expires) ? access.expires : null,
    viaAccessId: text(cmc.viaAccessId),
  };
}

/**
 * The words of "Read by <client> for <practice>": the application's name (its
 * client id when it has none), and the practice's account.
 */
export function reachChildWords(child: ReachChild): { client: string; practice: string } {
  return {
    client: child.actorName ?? child.actorClientId ?? i18n.t("reach.unnamedClient"),
    practice: child.group != null ? `${child.group.username}@${child.group.host}` : i18n.t("reach.unknownPractice"),
  };
}

/**
 * The live reach children of the grant `grantId` (made through it: same
 * access, whatever its version), soonest expiry first. Removed and expired
 * ones are left out.
 */
export function reachChildrenOf(
  accesses: readonly ReachAccessLike[] | null | undefined,
  grantId: string,
  nowSeconds: number = Date.now() / 1000,
): ReachChild[] {
  if (!Array.isArray(accesses) || grantId === "") return [];
  const grantBase = parseAttribution(grantId).base;
  const children: ReachChild[] = [];
  for (const a of accesses) {
    if (a == null || a.deleted != null) continue;
    const child = reachChildOf(a);
    if (child == null || child.viaAccessId == null) continue;
    if (parseAttribution(child.viaAccessId).base !== grantBase) continue;
    if (child.expires != null && child.expires <= nowSeconds) continue;
    children.push(child);
  }
  return children.sort((x, y) => (x.expires ?? Infinity) - (y.expires ?? Infinity));
}

/**
 * The relationship's collectors stream on this account
 * (`:_cmc:apps:<app>[:<path>]:collectors:<slug>`): the grant holds a
 * permission on it so the requester can write system messages. Null when the
 * grant names none.
 */
export function collectorStreamOf(access: ReachAccessLike | null | undefined): string | null {
  const permissions = access?.permissions;
  if (!Array.isArray(permissions)) return null;
  for (const p of permissions) {
    const streamId = p != null && typeof p === "object" ? (p as { streamId?: unknown }).streamId : undefined;
    if (typeof streamId === "string" && streamId.length <= 512 && COLLECTOR_STREAM.test(streamId)) return streamId;
  }
  return null;
}

/** The batch call surface this needs (`pryv` `Connection.api`). */
export interface BatchConnection {
  api: (calls: Array<{ method: string; params: unknown }>) => Promise<unknown>;
}

/** How turning reach off ended: `off`, or `removing` (reach is off, accesses are still being deleted). */
export type ReachOffOutcome = "off" | "removing";

export interface TurnReachOffOptions {
  /** How long to wait for the platform's outcome. Default 20 s (the scope update's own wait). */
  timeoutMs?: number;
  intervalMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

async function one(conn: BatchConnection, method: string, params: unknown): Promise<Record<string, unknown>> {
  const [res] = (await conn.api([{ method, params }])) as Array<Record<string, unknown> | undefined>;
  const error = res?.error as { id?: unknown; message?: unknown; data?: unknown } | undefined;
  if (error != null) {
    const dataId = error.data != null && typeof error.data === "object" ? (error.data as { id?: unknown }).id : undefined;
    const id = typeof dataId === "string" ? dataId : typeof error.id === "string" ? error.id : undefined;
    throw Object.assign(new Error(typeof error.message === "string" ? error.message : "request failed"), { id });
  }
  return res ?? {};
}

/**
 * Turn reach off on the consent grant: write the scope update on the
 * relationship's collectors stream and wait for the platform's outcome.
 * Resolves `off` once done (also when only telling the practice is still
 * pending), `removing` when some reach children are still being deleted or
 * the wait ended first; throws (with the platform's `id`) when it was refused.
 */
export async function turnReachOff(
  conn: BatchConnection,
  grant: ReachAccessLike,
  opts: TurnReachOffOptions = {},
): Promise<ReachOffOutcome> {
  const streamId = collectorStreamOf(grant);
  if (typeof grant.id !== "string" || streamId == null) {
    throw Object.assign(new Error("This relationship has no system channel to write to."), { id: "cmc-reach-no-collector-stream" });
  }
  const created = await one(conn, "events.create", {
    streamIds: [streamId],
    type: ET_SCOPE_UPDATE,
    content: { accessId: grant.id, features: { reach: false } },
  });
  const eventId = (created.event as { id?: unknown } | undefined)?.id;
  if (typeof eventId !== "string") return "removing";
  const timeoutMs = opts.timeoutMs ?? 20000;
  const intervalMs = opts.intervalMs ?? 300;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const got = await one(conn, "events.getOne", { id: eventId });
    const content = ((got.event as { content?: unknown } | undefined)?.content ?? {}) as {
      status?: unknown;
      applied?: unknown;
      failure?: { reason?: unknown } | null;
    };
    if (content.status === "completed") return "off";
    if (content.status === "failed") {
      const reason = typeof content.failure?.reason === "string" ? content.failure.reason : null;
      if (reason === REACH_CHILDREN_LEFT) return "removing";
      // Applied, only telling the practice failed: it is retried.
      if (content.applied === true) return "off";
      throw Object.assign(new Error(reason ?? "cmc-scope-update-failed"), { id: reason ?? "cmc-scope-update-failed" });
    }
    if (Date.now() >= deadline) return "removing";
    await sleep(intervalMs);
  }
}
