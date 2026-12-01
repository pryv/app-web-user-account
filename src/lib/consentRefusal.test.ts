import { describe, it, expect } from "vitest";
import { consentRefusalText, refusalDetail, refusalLogLine } from "./consentRefusal";

describe("[CRFM] consentRefusalText", () => {
  it("[CRF1] an invalid grant is told by its reason, and only it reads as a mismatch", () => {
    const grant = (reason?: string) => consentRefusalText({ status: 400, errorId: "invalid-consent-grant", reason });
    expect(grant("mandatory-refused")).toEqual({ key: "consent.refusalMandatory" });
    expect(grant("choice-not-allowed")).toEqual({ key: "consent.refusalChoiceNotAllowed" });
    expect(grant("empty-grant")).toEqual({ key: "consent.refusalEmptyGrant" });
    expect(grant("not-offered")).toEqual({ key: "consent.refusalMismatch" });
    expect(grant("token-invalid")).toEqual({ key: "consent.refusalMismatch" });
    expect(grant()).toEqual({ key: "consent.refusalMismatch" });
  });

  it("[CRF2] a request the core no longer knows has expired, whatever the reason field says", () => {
    expect(consentRefusalText({ status: 400, errorId: "unknown-access-key" })).toEqual({ key: "consent.refusalExpired" });
    expect(consentRefusalText({ status: 404 })).toEqual({ key: "consent.refusalExpired" });
    expect(consentRefusalText({ status: 400, errorId: "unknown-access-key", reason: "mandatory-refused" })).toEqual({
      key: "consent.refusalExpired",
    });
  });

  it("[CRF3] an unverifiable check and a rate limit keep their own texts", () => {
    expect(consentRefusalText({ status: 503, errorId: "consent-check-unavailable" })).toEqual({ key: "consent.refusalUnverified" });
    expect(consentRefusalText({ status: 503, errorId: "external-id-check-unavailable" })).toEqual({ key: "consent.refusalUnverified" });
    expect(consentRefusalText({ status: 429, errorId: "too-many-attempts" })).toEqual({ key: "externalId.refusalTooManyAttempts" });
  });

  it("[CRF4] anything else is a generic refusal naming the status and the error id", () => {
    expect(consentRefusalText({ status: 500, errorId: "unexpected-error" })).toEqual({
      key: "consent.refusalOther",
      values: { detail: "HTTP 500 · unexpected-error" },
    });
    expect(consentRefusalText({ status: 502 })).toEqual({ key: "consent.refusalOther", values: { detail: "HTTP 502" } });
    // A reason without the grant error id is not read as a grant problem.
    expect(consentRefusalText({ status: 400, errorId: "invalid-parameters", reason: "mandatory-refused" })).toEqual({
      key: "consent.refusalOther",
      values: { detail: "HTTP 400 · invalid-parameters" },
    });
  });

  it("[CRF5] an error id that is not shaped like one is left out of the detail", () => {
    expect(refusalDetail({ status: 400, errorId: "<img src=x>" })).toBe("HTTP 400");
    expect(refusalDetail({ status: 400, errorId: "a".repeat(65) })).toBe("HTTP 400");
    expect(refusalDetail({ status: 409, errorId: "invalid-operation" })).toBe("HTTP 409 · invalid-operation");
  });
});

describe("[CRFL] refusalLogLine", () => {
  it("[CRL1] carries the status, id, reason, the core's message and the offending permissions", () => {
    const line = refusalLogLine({
      status: 400,
      errorId: "invalid-consent-grant",
      reason: "not-offered",
      message: "The access carries permissions that were not offered to the user.",
      offending: [{ streamId: "diary", level: "manage" }],
    });
    expect(line).toContain("HTTP 400 · invalid-consent-grant");
    expect(line).toContain("reason not-offered");
    expect(line).toContain("were not offered to the user");
    expect(line).toContain('"streamId":"diary"');
  });

  it("[CRL2] bounds a long core message", () => {
    const line = refusalLogLine({ status: 500, message: "x".repeat(1000) });
    expect(line.length).toBeLessThan(400);
  });
});
