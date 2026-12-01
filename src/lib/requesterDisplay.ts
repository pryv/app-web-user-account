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

/** Longest declared name, in UTF-16 code units of its NFC, trimmed form (the core's limit). */
export const MAX_DECLARED_NAME = 64;
/** Longest declared purpose, in UTF-16 code units of its NFC, trimmed form (the core's limit). */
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
 * Characters that render as nothing (or as a blank) and characters that are
 * not text: refused in a declared text, so a name cannot hide an invisible
 * difference from another app's name, nor be blank. By Unicode category:
 * controls (newlines included, `Cc`), format characters (`Cf`: soft hyphen,
 * zero-width characters, bidi marks, embeddings, overrides and isolates,
 * invisible operators, tag characters), private use (`Co`), lone surrogates
 * (`Cs`), unassigned code points (`Cn`), line and paragraph separators
 * (`Zl`, `Zp`). Plus the invisible fillers and blanks that are letters,
 * marks or symbols by category: combining grapheme joiner, Hangul fillers,
 * Khmer inherent vowels, Mongolian variation selectors, braille blank,
 * Khitan filler, musical null notehead, and the variation selectors
 * U+FE00-FE0E and U+E0100-E01EF (no rendering after a letter).
 *
 * The same rules as the core's, so the core never keeps a text this page
 * then drops. Zero-width joiner and non-joiner are refused on purpose, at the
 * cost of some Persian and Indic spellings and of emoji ZWJ sequences.
 *
 * Written with escapes only: a literal invisible character in the source can
 * be dropped by an editor without anyone seeing it.
 */
const INVISIBLE_CLASS =
  "\\p{Cc}\\p{Cf}\\p{Co}\\p{Cs}\\p{Cn}\\p{Zl}\\p{Zp}" +
  "\\u{034F}\\u{115F}\\u{1160}\\u{17B4}\\u{17B5}\\u{180B}-\\u{180F}\\u{2800}\\u{3164}\\u{FFA0}" +
  "\\u{FE00}-\\u{FE0E}\\u{16FE4}\\u{1D159}\\u{E0100}-\\u{E01EF}";
/**
 * U+FE0F (emoji presentation) is kept after a symbol or an emoji, its use;
 * refused at the start of a text or right after a letter or digit, where it
 * renders as nothing.
 */
const FORBIDDEN = new RegExp(`[${INVISIBLE_CLASS}]|(?:^|[\\p{L}\\p{N}])\\u{FE0F}`, "u");
const INVISIBLE_ALL = new RegExp(`[${INVISIBLE_CLASS}\\u{FE0F}]`, "gu");
/** A name needs a letter or a digit: no mark-only, symbol-only or near-blank name. */
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/** The stored form of a declared text: NFC, trimmed. */
function storedForm(v: string): string {
  return v.normalize("NFC").trim();
}

/**
 * Whether a declared text is valid: no forbidden character in the text as
 * sent, and its stored form (NFC, trimmed) is 1 to `max` UTF-16 code units
 * (the core's count: most characters count for one, emoji for two).
 */
function textOk(v: unknown, max: number, needsLetter: boolean): v is string {
  if (typeof v !== "string" || FORBIDDEN.test(v)) return false;
  const t = storedForm(v);
  return t !== "" && t.length <= max && (!needsLetter || LETTER_OR_DIGIT.test(t));
}

/**
 * The valid texts of a declared text (a string, or a map by language code),
 * in their stored form, keyed by language (`""` for a plain string), or null
 * when the value is not one of those shapes or holds no valid text. Invalid
 * entries of a map are left out.
 */
function validTexts(v: unknown, max: number, needsLetter = false): Map<string, string> | null {
  if (typeof v === "string") return textOk(v, max, needsLetter) ? new Map([["", storedForm(v)]]) : null;
  if (v == null || typeof v !== "object" || Array.isArray(v)) return null;
  const out = new Map<string, string>();
  for (const [lang, text] of Object.entries(v as Record<string, unknown>).slice(0, MAX_LANGUAGES)) {
    if (LANGUAGE_CODE.test(lang) && textOk(text, max, needsLetter)) out.set(lang, storedForm(text));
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
  const names = validTexts(r.name, MAX_DECLARED_NAME, true);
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
 * A name as compared for collisions: invisible characters removed (even
 * though the reader refuses them), compatibility forms folded (full-width
 * letters, ligatures), accents removed, case folded, then letters and digits
 * only (spacing, punctuation and symbols dropped).
 *
 * Not caught: look-alike letters of another script (Cyrillic U+0430 for a
 * Latin "a"); the "not verified" note shown with every declared name is the
 * control there.
 */
export function foldName(name: string): string {
  return name
    .replace(INVISIBLE_ALL, "")
    // Symbols and punctuation go before the compatibility fold, which would
    // otherwise spell some of them out as letters (the trademark sign as "TM").
    .replace(/[\p{S}\p{P}\p{Z}]/gu, "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .normalize("NFKC")
    .toUpperCase()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}

/**
 * Whether any of the declared `names` reads as the catalog name of another
 * app than `appId`: such a name is not shown, so a request cannot borrow a
 * curated brand by declaring it. A catalog name with no letter or digit
 * matches nothing.
 */
export function collidesWithCatalog(
  names: readonly string[],
  catalog: AppCatalog,
  appId: string | null | undefined,
): boolean {
  const declared = new Set(names.map(foldName));
  for (const entry of catalog.values()) {
    if (entry.id === appId) continue;
    const folded = foldName(entry.name);
    if (folded !== "" && declared.has(folded)) return true;
  }
  return false;
}
