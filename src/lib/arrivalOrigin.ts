/**
 * Where the user's browser came from when it opened an access request: the
 * only evidence `/auth` holds about who started the flow.
 *
 * An access request is not authenticated, and whoever creates one reads its
 * outcome by polling its key, whatever `returnURL` it names. So a catalogued
 * id proves nothing on its own: anyone can send it. What a sender cannot
 * forge is the victim's browser arriving from the genuine app's page: a link
 * in a mail, a chat or another site arrives with another referrer, or none.
 * The catalog names an app on `/auth` only when the request was opened from
 * one of the origins its entry lists (see `useRequesterIdentity`).
 *
 * The origin is recorded once per request key and tab (`sessionStorage`),
 * never overwritten: a sign-in through another site, or any full-page hop,
 * comes back to the same tab with another referrer. No referrer, an
 * unreadable one or this app's own origin count as "no origin": nothing is
 * vouched then (fail closed). Records are never removed: they last as long as
 * the tab, one short string per request opened in it.
 *
 * Origin entries (`origins` of a catalog entry, at most {@link MAX_ORIGINS}):
 * - `https://host[:port]`, or `http://` on a loopback host only (`localhost`,
 *   `*.localhost`, `127.0.0.1`, `[::1]`; local development): that origin
 *   exactly; no path, query, fragment or user information. A plain-http
 *   origin elsewhere could be impersonated by anyone on the network path;
 * - `https://*.example.com[:port]`: every host under `example.com`, at any
 *   depth, https only; never `example.com` itself, never a base with a single
 *   label (`https://*.com`), never an IP address. There is no public-suffix
 *   list: list only domains the app fully controls.
 */

import { trustedOriginEntry } from "./originMatch";
import { httpUrlOrNull } from "./safeRedirect";

/** Most origin entries kept per catalog entry; the rest are dropped. */
export const MAX_ORIGINS = 32;
/** Longest origin entry accepted, in characters. */
const MAX_ORIGIN_CHARS = 300;

const WILDCARD_PREFIX = "https://*.";
const STORAGE_PREFIX = "arrival:";

/** Used only when this tab's sessionStorage cannot be read or written. */
const memory = new Map<string, string>();

/** The origin of `referrer`, or "" when absent, not http(s), or this app's own. */
function arrivalFrom(referrer: string): string {
  const origin = httpUrlOrNull(referrer)?.origin ?? "";
  return origin === window.location.origin ? "" : origin;
}

/**
 * Record where this tab arrived from for the access request `key`, unless it
 * was recorded already (the first arrival wins).
 */
export function recordArrival(key: string | null | undefined, referrer: string = document.referrer): void {
  if (key == null || key === "" || arrivalOriginOf(key) != null) return;
  const origin = arrivalFrom(referrer);
  try {
    sessionStorage.setItem(STORAGE_PREFIX + key, origin);
  } catch {
    memory.set(key, origin);
  }
}

/** The recorded arrival origin for `key`: "" for none, null when never recorded. */
export function arrivalOriginOf(key: string | null | undefined): string | null {
  if (key == null || key === "") return null;
  try {
    const stored = sessionStorage.getItem(STORAGE_PREFIX + key);
    if (stored != null) return stored;
  } catch {
    // Storage unavailable: the in-memory record below.
  }
  return memory.get(key) ?? null;
}

/** Forget the in-memory records (tests). */
export function resetArrivals(): void {
  memory.clear();
}

/**
 * One origin entry, normalised (lower case, punycode, default port dropped),
 * or null when it does not follow the grammar in the module comment.
 */
export function originPattern(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > MAX_ORIGIN_CHARS) return null;
  const s = raw.trim();
  if (s.slice(0, WILDCARD_PREFIX.length).toLowerCase() !== WILDCARD_PREFIX) {
    // An origin, not a page: a path, query, fragment or user information is refused.
    const u = httpUrlOrNull(s);
    if (u == null || u.username !== "" || u.password !== "" || u.pathname !== "/" || /[?#]/.test(s)) return null;
    if (u.protocol === "http:" && !isLoopback(u.hostname)) return null;
    if (u.hostname.startsWith(".")) return null;
  }
  return trustedOriginEntry(s);
}

/** `localhost`, `*.localhost`, `127.0.0.1` or `[::1]` (a parsed, lower-case hostname). */
function isLoopback(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]"
  );
}

/**
 * The key of the access request a page shows: the poll state's `key`, else
 * the one at the end of its poll URL (a core whose poll state carries none).
 */
export function requestKeyOf(
  accessState: { key?: string } | null | undefined,
  pollUrl: string | null | undefined,
): string | null {
  return accessState?.key || keyFromPollUrl(pollUrl);
}

/**
 * The access-request key at the end of a poll URL (`…/access/<key>`, as the
 * core builds it), or null. The key of the request the page really loads,
 * unlike a link's `key=` parameter.
 */
export function keyFromPollUrl(pollUrl: string | null | undefined): string | null {
  const u = httpUrlOrNull(pollUrl);
  if (u == null) return null;
  const segments = u.pathname.split("/");
  const last = segments.at(-1);
  if (last == null || last === "" || segments.at(-2) !== "access") return null;
  try {
    return decodeURIComponent(last);
  } catch {
    return null;
  }
}

/** Whether `origin` matches one of `patterns` (normalised by {@link originPattern}). */
export function originAllowed(origin: string | null | undefined, patterns: readonly string[]): boolean {
  const u = origin ? httpUrlOrNull(origin) : null;
  if (u == null) return false;
  for (const pattern of patterns) {
    if (pattern.startsWith(WILDCARD_PREFIX)) {
      if (u.protocol !== "https:") continue;
      const rest = pattern.slice(WILDCARD_PREFIX.length);
      const colon = rest.lastIndexOf(":");
      const domain = colon >= 0 ? rest.slice(0, colon) : rest;
      const port = colon >= 0 ? rest.slice(colon + 1) : "";
      if (u.port !== port || !u.hostname.endsWith("." + domain)) continue;
      // Every label above the base present: never an empty one (`.example.com`).
      const sub = u.hostname.slice(0, -(domain.length + 1));
      if (sub !== "" && !sub.split(".").includes("")) return true;
    } else if (pattern === u.origin) {
      return true;
    }
  }
  return false;
}
