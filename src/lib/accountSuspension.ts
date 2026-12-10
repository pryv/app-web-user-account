/**
 * A suspended account: the platform's lock before the automatic deletion of an
 * account erases it (open-pryv.io `account.autoDeletion.suspension`).
 *
 * At the deadline of an automatic deletion, a platform with a grace period
 * suspends the account instead of erasing it at once: every call made with
 * one of its accesses is refused with `403 account-suspended` (the account's
 * own sessions get the erasure date in `error.data.eraseAt`), except reading
 * the schedule (`GET account/auto-deletion`), reactivating the account
 * (`POST account/auto-deletion/reactivate`) and signing out, each on its own
 * HTTP route (never in a batch). Signing in still works.
 *
 * The session's connection reports the refusal here, whichever page made the
 * call (`watchSuspension`), and the app then shows the suspended screen
 * instead of its pages (`SuspensionGate`). The record is kept in memory per
 * API endpoint, so another session (another account, or a delegate's own)
 * is not affected; reactivating or signing out clears it.
 */

import { useSyncExternalStore } from "react";
import type { PryvConnection } from "./sessionStore";

/** The platform error id of a call refused because the account is suspended. */
export const ACCOUNT_SUSPENDED = "account-suspended";

export interface SuspensionInfo {
  /** When the account will be erased (Pryv epoch seconds), when the platform said. */
  eraseAt: number | null;
}

function field(value: unknown, key: string): unknown {
  return value != null && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;
}

function eraseAtOf(error: unknown): number | null {
  const eraseAt = field(field(error, "data"), "eraseAt");
  return typeof eraseAt === "number" && Number.isFinite(eraseAt) ? eraseAt : null;
}

/**
 * The suspension a response body reports (`{ error: { id: "account-suspended" } }`),
 * or null for any other body.
 */
export function suspensionOfBody(body: unknown): SuspensionInfo | null {
  const error = field(body, "error");
  return field(error, "id") === ACCOUNT_SUSPENDED ? { eraseAt: eraseAtOf(error) } : null;
}

/**
 * The suspension an error thrown by the Pryv client reports, or null. A
 * refused batch call throws with the response body on `innerObject`; a
 * refused single call (`accessInfo`, `apiOne`) with the API error itself there.
 */
export function suspensionOfError(err: unknown): SuspensionInfo | null {
  if (field(err, "id") === ACCOUNT_SUSPENDED) return { eraseAt: eraseAtOf(err) };
  const ids = field(err, "ids");
  if (Array.isArray(ids) && ids.includes(ACCOUNT_SUSPENDED)) return { eraseAt: null };
  const inner = field(err, "innerObject");
  if (field(inner, "id") === ACCOUNT_SUSPENDED) return { eraseAt: eraseAtOf(inner) };
  return suspensionOfBody(inner);
}

// The suspended sessions, by API endpoint (in memory only).
const suspended = new Map<string, SuspensionInfo>();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** Record that the account of `apiEndpoint` is suspended (keeps a known erasure date). */
export function noteSuspended(apiEndpoint: string, info: SuspensionInfo): void {
  const prev = suspended.get(apiEndpoint);
  const eraseAt = info.eraseAt ?? prev?.eraseAt ?? null;
  if (prev != null && prev.eraseAt === eraseAt) return;
  suspended.set(apiEndpoint, { eraseAt });
  emit();
}

/** Forget the suspension of `apiEndpoint` (reactivated, or signed out). */
export function clearSuspended(apiEndpoint: string): void {
  if (suspended.delete(apiEndpoint)) emit();
}

/** The recorded suspension of `apiEndpoint`, or null. */
export function suspensionFor(apiEndpoint: string | null | undefined): SuspensionInfo | null {
  return apiEndpoint ? suspended.get(apiEndpoint) ?? null : null;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The recorded suspension of the session `connection`, re-rendering when it changes. */
export function useAccountSuspension(connection: PryvConnection | null): SuspensionInfo | null {
  const apiEndpoint = connection?.apiEndpoint ?? null;
  return useSyncExternalStore(
    subscribe,
    () => suspensionFor(apiEndpoint),
    () => null,
  );
}

const WATCHED = Symbol.for("pryv.accountSuspension.watched");

type RawCall = (path: string, data?: unknown) => Promise<unknown>;

/**
 * Report every `account-suspended` answer `connection` receives. Wraps the
 * connection's own `get` and `post` (every API call of the Pryv client goes
 * through them), in place, so the object keeps its identity; once only.
 * Returns the connection.
 */
export function watchSuspension<C extends PryvConnection | null>(connection: C): C {
  if (connection == null) return connection;
  const target = connection as unknown as Record<string | symbol, unknown>;
  if (target[WATCHED] === true) return connection;
  target[WATCHED] = true;
  for (const name of ["get", "post"]) {
    const original = target[name];
    if (typeof original !== "function") continue;
    target[name] = async function (this: unknown, path: string, data?: unknown) {
      const body = await (original as RawCall).call(connection, path, data);
      const info = suspensionOfBody(body);
      if (info != null) noteSuspended(connection.apiEndpoint, info);
      return body;
    };
  }
  return connection;
}

/** For tests: forget every recorded suspension. */
export function resetSuspensions(): void {
  suspended.clear();
  emit();
}
