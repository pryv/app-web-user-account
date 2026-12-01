/**
 * What `/auth` tells the user when the register refused an ACCEPTED post, and
 * what it logs for whoever investigates.
 *
 * Only an `invalid-consent-grant` is about the access itself (it does not
 * match what the request offered); its `reason` says how. Anything else is
 * not the user's grant: `unknown-access-key` means the request is gone (it
 * expired, or the core that held it in memory restarted), and any other
 * refusal is reported generically with its HTTP status and error id, so a
 * screenshot is enough to tell the cases apart.
 */

import type { AccessStateUpdateResult } from "./accessFlow";

export const INVALID_CONSENT_GRANT = "invalid-consent-grant";
export const CONSENT_CHECK_UNAVAILABLE = "consent-check-unavailable";
export const EXTERNAL_ID_CHECK_UNAVAILABLE = "external-id-check-unavailable";
export const UNKNOWN_ACCESS_KEY = "unknown-access-key";
const TOO_MANY_ATTEMPTS = "too-many-attempts";

/** An i18n key and its values. */
export interface RefusalText {
  key: string;
  values?: Record<string, string>;
}

/** An error id as the API shapes them; anything else is not echoed to the page. */
const ERROR_ID = /^[a-z0-9][a-z0-9-]{0,63}$/i;

/** `HTTP 400 · invalid-parameters`, or `HTTP 502` when there is no usable id. */
export function refusalDetail(result: AccessStateUpdateResult): string {
  const id = result.errorId != null && ERROR_ID.test(result.errorId) ? result.errorId : null;
  return "HTTP " + result.status + (id != null ? " · " + id : "");
}

/** The text for a refused ACCEPTED post. */
export function consentRefusalText(result: AccessStateUpdateResult): RefusalText {
  if (result.errorId === CONSENT_CHECK_UNAVAILABLE || result.errorId === EXTERNAL_ID_CHECK_UNAVAILABLE) {
    return { key: "consent.refusalUnverified" };
  }
  if (result.errorId === TOO_MANY_ATTEMPTS) return { key: "externalId.refusalTooManyAttempts" };
  if (result.errorId === UNKNOWN_ACCESS_KEY || result.status === 404) return { key: "consent.refusalExpired" };
  if (result.errorId === INVALID_CONSENT_GRANT) {
    switch (result.reason) {
      case "mandatory-refused":
        return { key: "consent.refusalMandatory" };
      case "choice-not-allowed":
        return { key: "consent.refusalChoiceNotAllowed" };
      case "empty-grant":
        return { key: "consent.refusalEmptyGrant" };
      default:
        return { key: "consent.refusalMismatch" };
    }
  }
  return { key: "consent.refusalOther", values: { detail: refusalDetail(result) } };
}

/** Longest core message kept in a log line. */
const MAX_LOGGED_MESSAGE = 300;

/**
 * One plain-text log line for a refusal: status, id, reason, the core's own
 * message and the offending permissions, when given. For the console only.
 */
export function refusalLogLine(result: AccessStateUpdateResult): string {
  const parts = [refusalDetail(result)];
  if (result.reason != null) parts.push("reason " + result.reason);
  let line = "auth: the register refused the access (" + parts.join(", ") + ")";
  if (result.message != null) line += ": " + result.message.slice(0, MAX_LOGGED_MESSAGE);
  if (result.offending != null && result.offending.length > 0) {
    line += "; offending: " + JSON.stringify(result.offending).slice(0, MAX_LOGGED_MESSAGE);
  }
  return line;
}
