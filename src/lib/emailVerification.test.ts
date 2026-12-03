import { describe, it, expect, vi, afterEach } from "vitest";
import {
  emailBadge,
  normalizeCodeInput,
  formatCodeInput,
  registrationRequiresVerifiedEmail,
  verificationOnAccount,
  requestEmailChallenge,
  verifyEmailChallenge,
  registerWithProof,
  verifyEmailToken,
  verifyEmailValue,
  isShortVerifyValue,
  normalizeVerifyCode,
  isWholeVerifyCode,
  formatVerifyCode,
  VerifyCodeLengthError,
  emailVerificationErrorMessage,
  ApiCallError,
  type EmailView,
} from "./emailVerification";

function view(over: Partial<EmailView>): EmailView {
  return {
    value: "a@b.test",
    primary: true,
    status: "verified",
    verifiedAt: 1,
    verificationMethod: "email-link",
    ...over,
  };
}

/** Stub fetch with one JSON reply; returns the mock for call inspection. */
function stubFetch(body: unknown, ok = true, status = 200) {
  const mock = vi.fn(async (_url: string, _init: { body: string }) => ({
    ok,
    status,
    json: async () => body,
  }));
  vi.stubGlobal("fetch", mock);
  return mock;
}

afterEach(() => vi.unstubAllGlobals());

describe("emailBadge", () => {
  it("treats link, code and operator verification as proved", () => {
    expect(emailBadge(view({ verificationMethod: "email-link" }))).toBe("verified");
    expect(emailBadge(view({ verificationMethod: "email-code" }))).toBe("verified");
    expect(emailBadge(view({ verificationMethod: "operator" }))).toBe("verified");
  });

  it("marks a pending address pending whatever the method says", () => {
    expect(emailBadge(view({ status: "pending", verificationMethod: null }))).toBe("pending");
  });

  it("marks a merely asserted address unconfirmed", () => {
    expect(emailBadge(view({ verificationMethod: "registration" }))).toBe("unconfirmed");
    expect(emailBadge(view({ verificationMethod: "legacy" }))).toBe("unconfirmed");
    expect(emailBadge(view({ verificationMethod: null }))).toBe("unconfirmed");
  });
});

describe("code input", () => {
  it("uppercases, drops characters outside the server alphabet and caps at 10", () => {
    expect(normalizeCodeInput(" abcde-fghjk2 ")).toBe("ABCDEFGHJK");
    // An 8-symbol code from an older core still goes through whole.
    expect(normalizeCodeInput(" abcd-efgh ")).toBe("ABCDEFGH");
  });

  it("drops the ambiguous letters the server never mints", () => {
    // I and O are absent from the server alphabet (they read as 1 and 0).
    expect(normalizeCodeInput("aioAIO")).toBe("AA");
    expect(normalizeCodeInput("01")).toBe("");
  });

  it("formats in two groups of five only once there is a second group", () => {
    expect(formatCodeInput("ABCDEFGHJK")).toBe("ABCDE-FGHJK");
    expect(formatCodeInput("ABCDE")).toBe("ABCDE");
    expect(formatCodeInput("ABC")).toBe("ABC");
  });
});

describe("service-info feature flags", () => {
  it("reports the registration gate only when explicitly true", () => {
    expect(registrationRequiresVerifiedEmail({})).toBe(false);
    expect(
      registrationRequiresVerifiedEmail({ features: { emailVerification: { atRegistration: true } } }),
    ).toBe(true);
  });

  it("reports on-account verification only when explicitly true", () => {
    expect(verificationOnAccount({})).toBe(false);
    expect(verificationOnAccount({ features: { emailVerification: { onAccount: true } } })).toBe(true);
  });
});

describe("challenge calls", () => {
  it("posts the challenge request to the register endpoint", async () => {
    const mock = stubFetch({ sent: true });
    await requestEmailChallenge("https://reg.test/", "a@b.test", "en");
    expect(mock.mock.calls[0][0]).toBe("https://reg.test/email-challenge");
    expect(JSON.parse(mock.mock.calls[0][1].body)).toEqual({ email: "a@b.test", language: "en" });
  });

  it("returns the proof from the verify step", async () => {
    stubFetch({ emailProof: "PROOF" });
    expect(await verifyEmailChallenge("https://reg.test/", "a@b.test", "ABCDEFGH")).toBe("PROOF");
  });

  it("surfaces the error id, status and data on a throttled reply", async () => {
    stubFetch(
      { error: { id: "too-many-attempts", message: "m", data: { retryAfterSeconds: 60 } } },
      false,
      429,
    );
    await expect(requestEmailChallenge("https://reg.test/", "a@b.test")).rejects.toMatchObject({
      id: "too-many-attempts",
      status: 429,
      data: { retryAfterSeconds: 60 },
    });
  });

  it("sends every payload key including the proof when registering", async () => {
    const mock = stubFetch({ username: "u1", apiEndpoint: "https://tok@u1.test/" });
    const payload = {
      appId: "app",
      username: "u1",
      password: "pw",
      email: "a@b.test",
      hosting: "h",
      language: "en",
      invitationToken: "enjoy",
      emailProof: "PROOF",
    };
    const out = await registerWithProof("https://reg.test/", payload);
    expect(mock.mock.calls[0][0]).toBe("https://reg.test/users");
    expect(JSON.parse(mock.mock.calls[0][1].body)).toEqual(payload);
    expect(out).toEqual({ username: "u1", apiEndpoint: "https://tok@u1.test/" });
  });

  it("posts the token and appId to the account verify endpoint", async () => {
    const mock = stubFetch({ email: "a@b.test" });
    const email = await verifyEmailToken("https://u1.test/", "app", "TOKEN");
    expect(mock.mock.calls[0][0]).toBe("https://u1.test/account/verify-email");
    expect(JSON.parse(mock.mock.calls[0][1].body)).toEqual({ appId: "app", token: "TOKEN" });
    expect(email).toBe("a@b.test");
  });
});

describe("[VECA] account verification code", () => {
  const LINK_TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdE";

  it("[VECA1] a value of 16 characters or less is a code, a link token is not", () => {
    expect(isShortVerifyValue("K7QM-2XRD")).toBe(true);
    expect(isShortVerifyValue("  k7qm 2xrd  ")).toBe(true);
    expect(isShortVerifyValue("1234567890123456")).toBe(true);
    expect(isShortVerifyValue("12345678901234567")).toBe(false);
    expect(isShortVerifyValue(LINK_TOKEN)).toBe(false);
  });

  it("[VECA2] normalizes: uppercase, spaces, dashes and symbols outside the alphabet dropped", () => {
    expect(normalizeVerifyCode(" k7qm-2xrd ")).toBe("K7QM2XRD");
    expect(normalizeVerifyCode("k7 qm 2x rd")).toBe("K7QM2XRD");
    // 0, O, 1 and I are not in the alphabet.
    expect(normalizeVerifyCode("O0I1k7qm")).toBe("K7QM");
    expect(isWholeVerifyCode("K7QM-2XRD")).toBe(true);
    expect(isWholeVerifyCode("K7QM-2XR")).toBe(false);
    expect(isWholeVerifyCode("K7QM-2XRDA")).toBe(false);
  });

  it("[VECA3] formats in two groups of four", () => {
    expect(formatVerifyCode("K7QM2XRD")).toBe("K7QM-2XRD");
    expect(formatVerifyCode("K7Q")).toBe("K7Q");
  });

  it("[VECA4] a short value posts { appId, code, email }, a long one { appId, token }, without the endpoint's credentials", async () => {
    const mock = stubFetch({ email: "a@b.test", primary: true });
    const out = await verifyEmailValue("https://tok@u1.test/", "app", " k7qm 2xrd ", "a@b.test");
    expect(mock.mock.calls[0][0]).toBe("https://u1.test/account/verify-email");
    expect(JSON.parse(mock.mock.calls[0][1].body)).toEqual({ appId: "app", code: "K7QM-2XRD", email: "a@b.test" });
    expect(out).toEqual({ email: "a@b.test", primary: true });
    await verifyEmailValue("https://tok@core.test/u1/", "app", LINK_TOKEN);
    expect(mock.mock.calls[1][0]).toBe("https://core.test/u1/account/verify-email");
    expect(JSON.parse(mock.mock.calls[1][1].body)).toEqual({ appId: "app", token: LINK_TOKEN });
    // No `email` given: none sent.
    await verifyEmailValue("https://u1.test/", "app", "K7QM-2XRD");
    expect(JSON.parse(mock.mock.calls[2][1].body)).toEqual({ appId: "app", code: "K7QM-2XRD" });
  });

  it("[VECA5] a short value of the wrong length makes no call", async () => {
    const mock = stubFetch({ email: "a@b.test" });
    await expect(verifyEmailValue("https://u1.test/", "app", "K7QM-2XR")).rejects.toBeInstanceOf(VerifyCodeLengthError);
    expect(mock).not.toHaveBeenCalled();
  });

  it("[VECA6] a core without the code refuses its shape: answered as an invalid code", async () => {
    stubFetch({ error: { id: "invalid-parameters-format", message: "bad" } }, false, 400);
    await expect(verifyEmailValue("https://u1.test/", "app", "K7QM-2XRD")).rejects.toMatchObject({
      id: "invalid-access-token",
      status: 400,
    });
    // A long token refused as malformed is left as it is.
    stubFetch({ error: { id: "invalid-parameters-format", message: "bad" } }, false, 400);
    await expect(verifyEmailValue("https://u1.test/", "app", LINK_TOKEN)).rejects.toMatchObject({
      id: "invalid-parameters-format",
    });
  });
});

describe("emailVerificationErrorMessage", () => {
  const err = (id: string, data: unknown, message = "server said so") =>
    new ApiCallError(message, { id, status: 400, data });

  it("names the wait in seconds when throttled", () => {
    expect(emailVerificationErrorMessage(err("too-many-attempts", { retryAfterSeconds: 60 }))).toContain(
      "60 seconds",
    );
  });

  it("tells the holder to request a new code once attempts are spent", () => {
    expect(emailVerificationErrorMessage(err("too-many-attempts", { reason: "exhausted" }))).toBe(
      "Too many wrong codes. Request a new code.",
    );
  });

  it("counts down remaining attempts, and singularises the last one", () => {
    expect(emailVerificationErrorMessage(err("invalid-access-token", { attemptsRemaining: 3 }))).toBe(
      "That code is not valid. 3 attempts left.",
    );
    expect(emailVerificationErrorMessage(err("invalid-access-token", { attemptsRemaining: 1 }))).toBe(
      "That code is not valid. 1 attempt left.",
    );
  });

  it("reports an exhausted code as expired rather than as zero attempts", () => {
    expect(emailVerificationErrorMessage(err("invalid-access-token", { attemptsRemaining: 0 }))).toBe(
      "That code has expired. Request a new one.",
    );
  });

  it("explains a taken address and an unproved one", () => {
    expect(emailVerificationErrorMessage(err("item-already-exists", { email: "a@b.test" }))).toBe(
      "An account already uses this email address.",
    );
    expect(
      emailVerificationErrorMessage(err("forbidden", { emailVerificationRequired: true })),
    ).toBe("Please verify your email address first.");
  });

  it("falls back to the server message, then to a generic one", () => {
    expect(emailVerificationErrorMessage(err("unexpected-error", null, "boom"))).toBe("boom");
    expect(emailVerificationErrorMessage(new Error("plain"))).toBe("plain");
    expect(emailVerificationErrorMessage("not an error")).toBe(
      "Something went wrong. Please try again.",
    );
  });
});
