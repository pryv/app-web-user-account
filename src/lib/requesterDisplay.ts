/**
 * The identity an access request declares about itself (`requesterDisplay`
 * on the `NEED_SIGNIN` poll): a display name, a logo and a one-line purpose.
 *
 * **A claim, never a credential.** Nothing proves who created an access
 * request, so whatever it says about itself is shown only as the app's own
 * claim, next to its raw id and a fixed note (see `useRequesterIdentity`).
 * The operator's catalog always wins over it, and a declared name that reads
 * like another catalogued app's name is not shown at all
 * ({@link collidesWithCatalog}).
 *
 * **Tolerant reader.** The core validates the field when the request is
 * created; this page still re-checks everything it renders, and anything
 * malformed reads as absent (an older or misbehaving core must not break the
 * consent screen). Older cores never send the field.
 */

import type { AppCatalog } from "./appCatalog";
import { localeCandidates } from "./localeMatch";
import { httpUrlOrNull } from "./safeRedirect";

/** Longest declared name, in characters (the core's limit). */
export const MAX_DECLARED_NAME = 64;
/** Longest declared purpose, in characters (the core's limit). */
export const MAX_DECLARED_PURPOSE = 140;
/** Longest logo URL, in characters. */
export const MAX_DECLARED_LOGO = 2048;
/** Most languages read from a map. */
const MAX_LANGUAGES = 32;

/** What this page renders of a request's `requesterDisplay`. */
export interface RequesterDisplay {
  /** The name for the UI language. */
  name: string;
  /** Every valid name of the request, all languages (for the catalog collision check). */
  allNames: string[];
  /** An https logo URL (the core serves only one from a host the operator listed), or null. */
  logoUri: string | null;
  /** The purpose for the UI language, or null. */
  purpose: string | null;
}

/** A language code key, as the core accepts it (`en`, `fr`, `de-CH`). */
const LANGUAGE_CODE = /^[a-z]{2,3}(-[A-Za-z0-9]{1,8})*$/;

/**
 * Control characters (newlines included), zero-width characters and bidi
 * marks, embeddings, overrides and isolates: refused in a declared text,
 * like the core does.
 */
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠⁦-⁩﻿]/;

function textOk(v: unknown, max: number): v is string {
  if (typeof v !== "string") return false;
  const t = v.trim();
  return t !== "" && Array.from(t).length <= max && !FORBIDDEN.test(v);
}

/**
 * The valid texts of a declared text (a string, or a map by language code),
 * keyed by language (`""` for a plain string), or null when the value is not
 * one of those shapes or holds no valid text. Invalid entries of a map are
 * left out.
 */
function validTexts(v: unknown, max: number): Map<string, string> | null {
  if (typeof v === "string") return textOk(v, max) ? new Map([["", v.trim()]]) : null;
  if (v == null || typeof v !== "object" || Array.isArray(v)) return null;
  const out = new Map<string, string>();
  for (const [lang, text] of Object.entries(v as Record<string, unknown>).slice(0, MAX_LANGUAGES)) {
    if (LANGUAGE_CODE.test(lang) && textOk(text, max)) out.set(lang, text.trim());
  }
  return out.size > 0 ? out : null;
}

/** The text for `language`: the language, then English (see `localeMatch.ts`), then the first entry. */
function pickText(texts: Map<string, string>, language: string): string {
  const plain = texts.get("");
  if (plain != null) return plain;
  const keys = [...texts.keys()];
  const first = localeCandidates(keys, language)[0] ?? keys[0];
  return texts.get(first) as string;
}

/** An https URL with no user information and no fragment, at most {@link MAX_DECLARED_LOGO} characters, else null. */
function logoOrNull(v: unknown): string | null {
  if (typeof v !== "string" || v.length > MAX_DECLARED_LOGO) return null;
  const url = httpUrlOrNull(v);
  if (url == null || url.protocol !== "https:") return null;
  if (url.username !== "" || url.password !== "" || url.hash !== "") return null;
  return v;
}

/**
 * Read a poll's `requesterDisplay` for the UI `language`. Null when absent or
 * malformed (not an object, no valid name). A malformed logo or purpose is
 * dropped on its own and the name kept.
 */
export function parseRequesterDisplay(raw: unknown, language: string): RequesterDisplay | null {
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const names = validTexts(r.name, MAX_DECLARED_NAME);
  if (names == null) return null;
  const purposes = validTexts(r.purpose, MAX_DECLARED_PURPOSE);
  return {
    name: pickText(names, language),
    allNames: [...names.values()],
    logoUri: logoOrNull(r.logoUri),
    purpose: purposes == null ? null : pickText(purposes, language),
  };
}

/**
 * A name as compared for collisions: compatibility forms folded (full-width
 * letters, ligatures), accents removed, case folded, spaces collapsed.
 */
export function foldName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .normalize("NFKC")
    .toUpperCase()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Whether any of the declared `names` reads as the catalog name of another
 * app than `appId`: such a name is not shown, so a request cannot borrow a
 * curated brand by declaring it.
 */
export function collidesWithCatalog(
  names: readonly string[],
  catalog: AppCatalog,
  appId: string | null | undefined,
): boolean {
  const declared = new Set(names.map(foldName));
  for (const entry of catalog.values()) {
    if (entry.id === appId) continue;
    if (declared.has(foldName(entry.name))) return true;
  }
  return false;
}
