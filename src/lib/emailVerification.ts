/**
 * Email-verification helpers.
 *
 * Two independent flows share this module:
 *
 *  - **At registration**, when the platform requires a proved address before an
 *    account may exist. The register endpoint mails a one-time CODE, the code is
 *    exchanged for a short-lived proof, and the proof travels with the
 *    create-account call. Whether the platform demands this is advertised on the
 *    service-info as `features.emailVerification.atRegistration`.
 *  - **On an existing account**, where an address is confirmed by opening a
 *    mailed LINK (or by pasting the token it carries). That flow is advertised
 *    as `features.emailVerification.onAccount`.
 *
 * The calls below use `fetch` rather than the Pryv client: these endpoints are
 * public, pre-account, and not part of the client's surface.
 */

import i18n from "../i18n";

export interface EmailView {
  value: string;
  primary: boolean;
  status: string;
  verifiedAt: number | null;
  verificationMethod: string | null;
  /**
   * Until when a new verification mail for this address is refused (epoch
   * seconds), null when no cooldown runs. Absent on cores that do not list it.
   */
  verificationCooldownUntil?: number | null;
}

export type EmailBadge = "verified" | "pending" | "unconfirmed";

/**
 * Verification methods that prove the holder acted on the address, as opposed
 * to it merely having been asserted at sign-up. Keep in step with the core's
 * proved-methods list: an address verified by any other means is displayed as
 * unconfirmed, because it cannot pass the core's proved-ownership checks.
 */
export const PROVED_METHODS = ["email-link", "email-code", "operator"] as const;

/** Badge for one address: proved ownership, never verified, or verified without proof. */
export function emailBadge(view: EmailView): EmailBadge {
  if (view.status === "pending") return "pending";
  const method = view.verificationMethod;
  if (method != null && (PROVED_METHODS as readonly string[]).includes(method)) {
    return "verified";
  }
  return "unconfirmed";
}

/**
 * Uppercase, keep only the server's alphabet (A-Z minus I/O, 2-9), max 10
 * chars: a core mints 10-symbol codes (8 before; an 8-symbol code still fits).
 */
export function normalizeCodeInput(raw: string): string {
  return raw
    .toUpperCase()
    .split("")
    .filter((c) => /[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/.test(c))
    .join("")
    .slice(0, 10);
}

/** 'ABCDEFGHJK' -> 'ABCDE-FGHJK' for display (the server's own grouping). */
export function formatCodeInput(code: string): string {
  if (code.length <= 5) return code;
  return code.slice(0, 5) + "-" + code.slice(5);
}

/** The part of the service info these flows read. */
export interface ServiceInfoFeatures {
  features?: {
    emailVerification?: { atRegistration?: boolean; onAccount?: boolean };
  };
}

/** Whether this platform requires a proved email address to create an account. */
export function registrationRequiresVerifiedEmail(serviceInfo: ServiceInfoFeatures): boolean {
  return serviceInfo?.features?.emailVerification?.atRegistration === true;
}

/**
 * Whether this platform offers verification on an existing account. Absent on
 * an older core, which is treated as "not available" so the UI never offers an
 * action the core would refuse.
 */
export function verificationOnAccount(serviceInfo: ServiceInfoFeatures): boolean {
  return serviceInfo?.features?.emailVerification?.onAccount === true;
}

/** An API error carrying the core's error id and data, so callers can act on both. */
export class ApiCallError extends Error {
  id: string | null;
  status: number;
  data: unknown;

  constructor(message: string, opts: { id: string | null; status: number; data: unknown }) {
    super(message);
    this.name = "ApiCallError";
    this.id = opts.id;
    this.status = opts.status;
    this.data = opts.data;
  }
}

interface ApiErrorBody {
  error?: { id?: string; message?: string; data?: unknown };
}

/** POST a JSON body to a public endpoint; throws an ApiCallError on a non-2xx answer. */
export async function postJson(url: string, body: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  });
  let parsed: (ApiErrorBody & Record<string, unknown>) | null = null;
  try {
    parsed = (await res.json()) as ApiErrorBody & Record<string, unknown>;
  } catch {
    // A body-less or non-JSON answer is tolerated; the status still decides.
    parsed = null;
  }
  if (!res.ok) {
    throw new ApiCallError(parsed?.error?.message ?? i18n.t("emailVerification.errorRequestFailed", { status: res.status }), {
      id: parsed?.error?.id ?? null,
      status: res.status,
      data: parsed?.error?.data ?? null,
    });
  }
  return parsed ?? {};
}

/** POST {register}email-challenge. Resolves on 200; throws ApiCallError otherwise. */
export async function requestEmailChallenge(
  registerUrl: string,
  email: string,
  language?: string,
): Promise<void> {
  await postJson(registerUrl + "email-challenge", { email, language });
}

/** POST {register}email-challenge/verify. Returns the emailProof. */
export async function verifyEmailChallenge(
  registerUrl: string,
  email: string,
  code: string,
): Promise<string> {
  const body = await postJson(registerUrl + "email-challenge/verify", { email, code });
  return body.emailProof as string;
}

export interface RegisterWithProofPayload {
  appId: string;
  username: string;
  password: string;
  email: string;
  hosting: string;
  language: string;
  invitationToken: string;
  /** The email-verification proof, when the platform requires a verified email. */
  emailProof?: string;
  /** The access request's external id, linked to the account at creation. */
  externalId?: { namespace: string; blindedValue: string; mode: string };
}

/**
 * POST {register}users with what the client's `createUser` does not send
 * (the email proof, the external id) alongside the usual create-account payload.
 */
export async function registerWithProof(
  registerUrl: string,
  payload: RegisterWithProofPayload,
): Promise<{ username: string; apiEndpoint: string; externalIdLinked?: boolean }> {
  const body = await postJson(registerUrl + "users", payload);
  return {
    username: body.username as string,
    apiEndpoint: body.apiEndpoint as string,
    // Only on a registration that sent an external id.
    ...(typeof body.externalIdLinked === "boolean" ? { externalIdLinked: body.externalIdLinked } : {}),
  };
}

/**
 * The short code printed in a verification mail of an existing account, next
 * to its link (open-pryv.io 2.0.0-rc.99 and later): `XXXX-XXXX`, 8 symbols of
 * the same alphabet as the registration code. Distinct from the 10-symbol
 * registration code above (`normalizeCodeInput`).
 */
export const VERIFY_CODE_LENGTH = 8;

/** A value this short is a code, never a link token (43 characters): the core draws the same line. */
const VERIFY_CODE_SHAPED_MAX = 16;

/** Whether a value typed or pasted is a short code rather than a link token. */
export function isShortVerifyValue(raw: string): boolean {
  return raw.trim().length <= VERIFY_CODE_SHAPED_MAX;
}

/**
 * What a person typed or pasted as the code: uppercase, spaces, dashes and
 * anything outside the alphabet dropped. A whole code gives exactly 8
 * symbols; any other count is not one (not capped, so a value typed too long
 * is told so rather than cut into a wrong code).
 */
export function normalizeVerifyCode(raw: string): string {
  return raw
    .toUpperCase()
    .split("")
    .filter((c) => /[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/.test(c))
    .join("");
}

/** Whether a value typed or pasted makes a whole short code once normalized. */
export function isWholeVerifyCode(raw: string): boolean {
  return normalizeVerifyCode(raw).length === VERIFY_CODE_LENGTH;
}

/** 'K7QM2XRD' -> 'K7QM-2XRD', as the mail prints it (a normalized value; shorter ones are left whole up to 4). */
export function formatVerifyCode(code: string): string {
  if (code.length <= 4) return code;
  return code.slice(0, 4) + "-" + code.slice(4);
}

/** A short value that does not make a whole code: refused here, no call made. */
export class VerifyCodeLengthError extends Error {
  constructor() {
    super(i18n.t("emailVerification.errorCodeLength"));
    this.name = "VerifyCodeLengthError";
  }
}

/** `{apiEndpoint}account/verify-email`, the endpoint's credentials left out (`fetch` refuses a URL carrying them). */
function verifyEmailUrl(apiEndpoint: string): string {
  try {
    const url = new URL(apiEndpoint);
    url.username = "";
    url.password = "";
    const base = url.toString();
    return (base.endsWith("/") ? base : base + "/") + "account/verify-email";
  } catch {
    return apiEndpoint + "account/verify-email";
  }
}

/**
 * Verify an address of an existing account with what the person has: the
 * link's token, or the mail's short code. A long value is sent as the token,
 * `{ appId, token }`; a short one as the code, `{ appId, code, email? }`
 * (`email` names the address, so a wrong code costs a try on that address
 * only). A short value that is not a whole code throws
 * `VerifyCodeLengthError` without calling the core. Returns the verified
 * address and whether it became the account's primary one.
 *
 * A core without the code (earlier than 2.0.0-rc.99) refuses `{ code }` as a
 * malformed request: answered here as the invalid-code refusal it is
 * (`ApiCallError` `invalid-access-token`), since that core's mails print no
 * short code.
 */
export async function verifyEmailValue(
  apiEndpoint: string,
  appId: string,
  value: string,
  email?: string,
): Promise<{ email: string; primary: boolean }> {
  const url = verifyEmailUrl(apiEndpoint);
  let body: Record<string, unknown>;
  if (!isShortVerifyValue(value)) {
    body = await postJson(url, { appId, token: value.trim() });
  } else {
    if (!isWholeVerifyCode(value)) throw new VerifyCodeLengthError();
    const code = normalizeVerifyCode(value);
    try {
      body = await postJson(url, { appId, code: formatVerifyCode(code), ...(email != null ? { email } : {}) });
    } catch (err: unknown) {
      if (err instanceof ApiCallError && err.id === "invalid-parameters-format") {
        throw new ApiCallError(err.message, { id: "invalid-access-token", status: err.status, data: null });
      }
      throw err;
    }
  }
  return { email: body.email as string, primary: body.primary === true };
}

/** POST {apiEndpoint}account/verify-email with { appId, token }. Returns the verified address. */
export async function verifyEmailToken(
  apiEndpoint: string,
  appId: string,
  token: string,
): Promise<string> {
  const body = await postJson(apiEndpoint + "account/verify-email", { appId, token });
  return body.email as string;
}

/** User-facing message for an ApiCallError from these calls. */
export function emailVerificationErrorMessage(err: unknown): string {
  if (!(err instanceof ApiCallError)) {
    return err instanceof Error ? err.message : i18n.t("emailVerification.errorGeneric");
  }
  const data = (err.data ?? {}) as {
    retryAfterSeconds?: number;
    reason?: string;
    attemptsRemaining?: number;
    emailVerificationRequired?: boolean;
  };
  if (err.id === "too-many-attempts") {
    if (data.reason === "exhausted") return i18n.t("emailVerification.errorCodesExhausted");
    if (typeof data.retryAfterSeconds === "number") {
      return i18n.t("emailVerification.errorRetryAfter", { seconds: data.retryAfterSeconds });
    }
  }
  if (err.id === "invalid-access-token" && typeof data.attemptsRemaining === "number") {
    if (data.attemptsRemaining === 0) return i18n.t("emailVerification.errorCodeExpired");
    if (data.attemptsRemaining === 1) return i18n.t("emailVerification.errorCodeInvalidOne");
    return i18n.t("emailVerification.errorCodeInvalidMany", { count: data.attemptsRemaining });
  }
  if (err.id === "item-already-exists") return i18n.t("emailVerification.errorEmailTaken");
  // A forced external id held by an account: the user already has one.
  if (err.id === "external-id-already-claimed") return i18n.t("externalId.registerRefusedClaimed");
  if (err.id === "forbidden" && data.emailVerificationRequired === true) {
    return i18n.t("emailVerification.errorVerifyFirst");
  }
  return err.message;
}
