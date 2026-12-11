import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import { Card, Button, Field, Alert } from "../components/ui";
import { getService, type FlatHosting } from "../lib/service";
import { getLegalSettings } from "../lib/deployedSettings";
import { resolveLocalizedUrl, safeLegalUrl } from "../lib/legal";
import { parseAuthParams, accessRequestSearch, hasPendingAccessRequest } from "../lib/authParams";
import { signedInTarget, registeredState } from "../lib/signInCompletion";
import { continueSignedIn } from "../lib/accountActsGate";
import { loggableError } from "../lib/apiError";
import { useRegisterActs } from "../extensions/registerActs";
import { registerEmailPolicy, type RegisterEmailPolicy } from "../extensions/registerEmail";
import { type PryvConnection } from "../lib/session";
import { useSession } from "../lib/useSession";
import { brand } from "../brand";
import { usernameRules, isValidUsername, normalizeUsernameInput } from "../lib/username";
import { registrationExternalId, requestExternalIdFromSearch, type RequestExternalId } from "../lib/externalId";
import { isClaimedElsewhere } from "../lib/accessFlow";
import {
  registrationRequiresVerifiedEmail,
  requestEmailChallenge,
  verifyEmailChallenge,
  registerWithProof,
  emailVerificationErrorMessage,
  normalizeCodeInput,
  formatCodeInput,
} from "../lib/emailVerification";

/** Account registration via `Service.createUser`. */
export default function Register() {
  const { t, i18n } = useTranslation();
  // The UI language, reduced to its base code, is what the account is created with.
  const language = i18n.language.split("-")[0];
  const { search } = useLocation();
  const navigate = useNavigate();
  const { setConnection } = useSession();
  const [username, setUsername] = useState("");
  // The operator's email slot (src/extensions/registerEmail.ts), read once:
  // the email to start with, and whether one is required.
  const [emailPolicy] = useState(() => readEmailPolicy(search));
  const [email, setEmail] = useState(emailPolicy.prefill);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [hostings, setHostings] = useState<FlatHosting[] | null>(null);
  const [selectedHosting, setSelectedHosting] = useState<string>("");
  const [hostingsError, setHostingsError] = useState<string | null>(null);
  // With several hostings the user picks one: the hosting decides where the
  // account's data is stored, so a default must not stand for their choice.
  // While the list loads (`null`) Create waits too: submitting then would send
  // `auto`, the platform's first hosting.
  const hostingsLoading = hostings == null;
  const hostingMissing = hostings != null && hostings.length > 1 && selectedHosting === "";

  // The operator's registration acts (src/extensions/registerActs.tsx), told
  // which hosting is chosen so they can describe and record it.
  const acts = useRegisterActs({ hosting: hostings?.find((h) => h.key === selectedHosting) ?? null });

  // Registration email gate. `null` until the service-info answers; the form
  // stays in its optional-email shape until we know the platform requires one.
  const [gateOn, setGateOn] = useState<boolean | null>(null);
  const [challengeSent, setChallengeSent] = useState(false);
  const [code, setCode] = useState("");
  const [emailProof, setEmailProof] = useState<string | null>(null);
  const [challengeBusy, setChallengeBusy] = useState(false);
  const [challengeNotice, setChallengeNotice] = useState<string | null>(null);

  // Terms acceptance. Shown, unticked and required only when the deployment
  // names a Terms or Privacy document: without one the tick would mean nothing.
  // Terms come from settings.json `legal.terms`, else the service-info `terms`.
  const [serviceTerms, setServiceTerms] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const lang = i18n.language;
  const legal = getLegalSettings();
  const termsUrl = resolveLocalizedUrl(legal?.terms, lang) ?? serviceTerms;
  const privacyUrl = resolveLocalizedUrl(legal?.privacy, lang);
  const termsRequired = termsUrl != null || privacyUrl != null;

  // Reached from an access request that carries an external id: the new
  // account is linked to it at creation. Read again from the poll (the query
  // carries only the poll URL), kept in memory only, never rendered.
  const requestExternalId = useRef<Promise<RequestExternalId | null> | null>(null);
  // That read was refused because another browser or device opened the
  // request first: the page says so instead of the form (see /auth).
  const [claimedElsewhere, setClaimedElsewhere] = useState(false);
  const claimedElsewhereRef = useRef(false);
  useEffect(() => {
    requestExternalId.current = hasPendingAccessRequest(search)
      ? requestExternalIdFromSearch(search).catch((err: unknown) => {
          if (isClaimedElsewhere(err)) {
            claimedElsewhereRef.current = true;
            setClaimedElsewhere(true);
          }
          return null;
        })
      : null;
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const svc = getService(search) as unknown as {
          flatHostings?: () => Promise<FlatHosting[]>;
          info: () => Promise<unknown>;
        };
        try {
          const info = await svc.info();
          if (!cancelled) {
            setGateOn(registrationRequiresVerifiedEmail(info as never));
            setServiceTerms(safeLegalUrl((info as { terms?: unknown } | null)?.terms));
          }
        } catch {
          // Older core, or the service-info is unreachable: treat the gate as
          // off rather than blocking sign-up on a flag we could not read.
          if (!cancelled) setGateOn(false);
        }
        if (typeof svc.flatHostings !== "function") {
          // Older Service shape — keep the `hosting: 'auto'` default fallback.
          if (!cancelled) setHostings([]);
          return;
        }
        const list = await svc.flatHostings();
        if (cancelled) return;
        const available = list.filter((h) => h.available !== false);
        setHostings(available);
        // A single hosting leaves nothing to choose; with several, none is pre-selected.
        if (available.length === 1) setSelectedHosting(available[0].key);
      } catch (err: unknown) {
        if (cancelled) return;
        setHostingsError(err instanceof Error ? err.message : t("register.hostingsLoadError"));
        setHostings([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [search, t]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!isValidUsername(username)) {
      setError(t("register.invalidUsername") + usernameRules());
      return;
    }
    if (password !== confirm) {
      setError(t("register.passwordMismatch"));
      return;
    }
    if (hostingsLoading) return;
    if (hostingMissing) {
      setError(t("register.hostingRequired"));
      return;
    }
    if (termsRequired && !accepted) {
      setError(t("register.acceptTermsRequired"));
      return;
    }
    if (gateOn === true && emailProof == null) {
      setError(t("emailVerification.errorVerifyFirst"));
      return;
    }
    // The field's `required` stops a blank email in the browser; this also
    // stops a submit that skips the field's validation.
    if (emailPolicy.required && email.trim() === "") {
      setError(t("register.emailRequired"));
      return;
    }
    if (!acts.ready) return;
    // A placeholder address only when the email is optional and left blank.
    const emailToSend = () => {
      const trimmed = email.trim();
      return trimmed.length > 0 || emailPolicy.required ? trimmed : randomLocalPart() + "@pryv.io";
    };
    setBusy(true);
    try {
      const { appId, serviceInfoUrl } = parseAuthParams(search);
      const service = getService(search);
      const externalId = (await requestExternalId.current) ?? null;
      // Opened elsewhere: nothing is created (the card replaces the form).
      if (claimedElsewhereRef.current) return;
      let externalIdNotLinked = false;
      if ((gateOn === true && emailProof != null) || externalId != null) {
        // The email proof and the external id ride on the create-account
        // call, which the client's createUser does not send: post it directly.
        // The server links the id when it can (`externalIdLinked`); a new
        // account needs no confirmation. When it could not, /auth says so.
        const info = (await service.info()) as unknown as { register: string };
        const withProof = gateOn === true && emailProof != null;
        const created = await registerWithProof(info.register, {
          appId,
          username,
          password,
          email: withProof ? email : emailToSend(),
          hosting: selectedHosting || (await firstAvailableHosting(service, t("register.noHostingAvailable"))),
          language,
          invitationToken: "enjoy",
          ...(withProof ? { emailProof: emailProof as string } : {}),
          ...(externalId != null ? { externalId: registrationExternalId(externalId) } : {}),
        });
        externalIdNotLinked = externalId != null && created.externalIdLinked === false;
      } else {
        // Email is optional unless the operator's slot requires it; generate a
        // placeholder when empty so the server's required-field check passes
        // (mirrors legacy `generateRandomEmailIfNeeded`).
        const finalEmail = emailToSend();
        await service.createUser({
          username,
          email: finalEmail,
          password,
          appId,
          // When the user picked a hosting from the dropdown, send the key;
          // when no hostings list was available (Service lacks flatHostings or
          // call failed) fall back to the legacy `auto` sentinel.
          hosting: selectedHosting || "auto",
          language,
        });
      }
      // Sign the fresh account in directly (same path as /signin) so the
      // user doesn't have to re-enter the credentials they just chose.
      let connection: PryvConnection;
      try {
        connection = (await service.login(
          username,
          password,
          appId,
        )) as unknown as PryvConnection;
        setConnection(connection, serviceInfoUrl);
      } catch {
        // Account exists but auto-sign-in failed (e.g. platform-side MFA
        // policy) — fall back to the confirmation card with the sign-in link.
        setDone(true);
        return;
      }
      // The operator's registration acts are written into the new account
      // now; a failure does not undo the registration (the sign-in gate
      // can ask again).
      if (acts.onRegistered) {
        try {
          await acts.onRegistered(connection);
        } catch (err: unknown) {
          console.warn("register: the registration acts could not be recorded:", loggableError(err));
        }
      }
      // Same decision as every other sign-in: a pending access request goes
      // back to /auth, then returnURL, then the hand-off page, then profile.
      const target = signedInTarget(search, connection.endpoint);
      const pending = hasPendingAccessRequest(search);
      // Replace, so /auth can still close this tab (popup mode) afterwards.
      // /auth is told the account was just created here, so it continues
      // with it rather than greeting a returning visitor.
      // The account exists and is signed in: a failure from here on is logged,
      // never reported as a failed registration.
      await continueSignedIn(connection, target, navigate,
        pending ? { replace: true, state: registeredState(username, { externalIdNotLinked }) } : { replace: false },
      ).catch((err: unknown) => console.warn("register: could not continue after sign-in:", loggableError(err)));
    } catch (err: unknown) {
      // Route through the shared mapper so a verification-related refusal reads
      // as guidance rather than as the server's raw sentence.
      setError(err instanceof Error ? emailVerificationErrorMessage(err) : t("register.failed"));
    } finally {
      setBusy(false);
    }
  }

  async function onSendCode() {
    setError(null);
    setChallengeNotice(null);
    setChallengeBusy(true);
    try {
      const service = getService(search);
      const info = (await service.info()) as unknown as { register: string };
      await requestEmailChallenge(info.register, email, language);
      setChallengeSent(true);
      setChallengeNotice(t("emailVerification.codeSent", { email }));
    } catch (err: unknown) {
      setError(emailVerificationErrorMessage(err));
    } finally {
      setChallengeBusy(false);
    }
  }

  async function onVerifyCode() {
    setError(null);
    setChallengeNotice(null);
    setChallengeBusy(true);
    try {
      const service = getService(search);
      const info = (await service.info()) as unknown as { register: string };
      const proof = await verifyEmailChallenge(info.register, email, normalizeCodeInput(code));
      setEmailProof(proof);
      setChallengeNotice(t("emailVerification.codeAccepted"));
    } catch (err: unknown) {
      // Keep the typed code so the holder can correct a single character.
      setError(emailVerificationErrorMessage(err));
    } finally {
      setChallengeBusy(false);
    }
  }

  // With a pending access request, signing in happens on /auth itself, so the
  // grant is issued in the same step.
  const signInPath = hasPendingAccessRequest(search)
    ? `/auth${accessRequestSearch(search)}`
    : `/signin${search}`;

  if (claimedElsewhere && !done) {
    return (
      <Card>
        <h1 className="mb-2 text-2xl">{t("register.title")}</h1>
        <Alert tone="warning">
          <span data-testid="decide-blocked">{t("consent.claimedElsewhere")}</span>
        </Alert>
      </Card>
    );
  }

  if (done) {
    return (
      <Card>
        <h1 className="mb-2 text-2xl">{t("register.createdTitle")}</h1>
        <Alert tone="success">{t("register.accountReady")}</Alert>
        <Link to={signInPath} className="text-primary hover:underline">
          {t("register.continueToSignIn")}
        </Link>
      </Card>
    );
  }

  return (
    <Card>
      <h1 className="mb-1 text-2xl">{t("register.title")}</h1>
      <p className="mb-6 text-sm text-muted">{t("register.subtitle", { account: brand.accountNoun })}</p>
      {error && <Alert>{error}</Alert>}
      {hostingsError && <Alert tone="info">{hostingsError}{t("register.fallbackHosting")}</Alert>}
      <form onSubmit={onSubmit}>
        <Field
          id="username"
          label={t("register.usernameLabel")}
          autoComplete="username"
          hint={usernameRules()}
          value={username}
          onChange={(e) => setUsername(normalizeUsernameInput(e.target.value))}
          required
        />
        {gateOn === true ? (
          <>
            <Field
              id="email"
              label={t("register.emailLabel")}
              type="email"
              autoComplete="email"
              hint={t("register.emailHintRequired")}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={emailProof != null}
              required
            />
            <div className="mb-4">
              {challengeNotice && <Alert tone="success">{challengeNotice}</Alert>}
              {emailProof == null ? (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => void onSendCode()}
                    disabled={challengeBusy || !email}
                  >
                    {challengeSent ? t("emailVerification.sendNewCode") : t("emailVerification.sendCode")}
                  </Button>
                  {challengeSent && (
                    <>
                      <Field
                        id="emailCode"
                        label={t("emailVerification.codeLabel")}
                        autoComplete="one-time-code"
                        inputMode="text"
                        placeholder="XXXXX-XXXXX"
                        value={formatCodeInput(code)}
                        onChange={(e) => setCode(normalizeCodeInput(e.target.value))}
                      />
                      <Button
                        type="button"
                        onClick={() => void onVerifyCode()}
                        disabled={challengeBusy || code.length === 0}
                      >
                        {t("emailVerification.verifyCode")}
                      </Button>
                    </>
                  )}
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setEmailProof(null);
                      setChallengeSent(false);
                      setCode("");
                      setChallengeNotice(null);
                    }}
                  >
                    {t("emailVerification.changeEmail")}
                  </Button>
                </>
              )}
            </div>
          </>
        ) : (
          <Field
            id="email"
            label={t("register.emailLabel")}
            type="email"
            autoComplete="email"
            hint={t(emailPolicy.required ? "register.emailHintMandatory" : "register.emailHint")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required={emailPolicy.required}
          />
        )}
        <Field
          id="password"
          label={t("password.label")}
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        <Field
          id="passwordConfirm"
          label={t("password.confirmationLabel")}
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          required
        />
        {hostings && hostings.length > 0 && (
          <div className="mb-4">
            <label htmlFor="hosting" className="mb-1 block text-sm font-medium text-muted">
              {t("register.hostingLabel")}
            </label>
            <select
              id="hosting"
              value={selectedHosting}
              onChange={(e) => setSelectedHosting(e.target.value)}
              className="w-full rounded border border-divider bg-card text-ink px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/40"
              required
            >
              {selectedHosting === "" && (
                <option value="" disabled>
                  {t("register.hostingPlaceholder")}
                </option>
              )}
              {hostings.map((h) => (
                <option key={h.key} value={h.key}>
                  {h.name || h.key}
                  {h.description ? " — " + h.description : ""}
                </option>
              ))}
            </select>
          </div>
        )}
        {/* gateOn === null means the service-info has not answered yet: submitting
            then would take the no-gate path and be refused by the core. */}
        {termsRequired && (
          <div className="mb-4 flex items-start gap-2">
            <input
              id="acceptTerms"
              type="checkbox"
              checked={accepted}
              onChange={(e) => setAccepted(e.target.checked)}
              required
              className="mt-1 h-4 w-4 shrink-0 accent-primary"
            />
            <label htmlFor="acceptTerms" className="text-sm text-ink">
              <TermsLabel termsUrl={termsUrl} privacyUrl={privacyUrl} />
            </label>
          </div>
        )}
        {acts.element != null && <div className="mb-4" data-testid="register-acts">{acts.element}</div>}
        <Button
          type="submit"
          disabled={
            busy ||
            gateOn === null ||
            (gateOn && emailProof == null) ||
            hostingsLoading ||
            hostingMissing ||
            (termsRequired && !accepted) ||
            !acts.ready
          }
        >
          {busy ? t("register.submitting") : t("register.submit")}
        </Button>
      </form>
      <div className="mt-4 text-sm">
        <Link to={signInPath} className="text-primary hover:underline">
          {t("register.alreadyHaveAccountSignIn")}
        </Link>
      </div>
    </Card>
  );
}

/** "I accept ..." naming only the documents the deployment links to. */
function TermsLabel({ termsUrl, privacyUrl }: { termsUrl: string | null; privacyUrl: string | null }) {
  const i18nKey =
    termsUrl && privacyUrl
      ? "register.acceptTermsAndPrivacy"
      : termsUrl
        ? "register.acceptTermsOnly"
        : "register.acceptPrivacyOnly";
  return (
    <Trans
      i18nKey={i18nKey}
      components={{
        terms: <LegalLink href={termsUrl ?? ""} />,
        privacy: <LegalLink href={privacyUrl ?? ""} />,
      }}
    />
  );
}

function LegalLink({ href, children }: { href: string; children?: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-primary hover:underline">
      {children}
    </a>
  );
}

/**
 * First hosting the platform reports as available, mirroring what the client's
 * `createUser({ hosting: 'auto' })` resolves internally. The gate path posts the
 * registration itself, so it has to pick the hosting the same way.
 */
async function firstAvailableHosting(service: unknown, noneMessage: string): Promise<string> {
  const svc = service as { flatHostings?: () => Promise<FlatHosting[]> };
  if (typeof svc.flatHostings === "function") {
    const list = await svc.flatHostings();
    const available = list.find((h) => h.available !== false);
    if (available) return available.key;
  }
  throw new Error(noneMessage);
}

/**
 * The operator's email slot, read defensively since a fork writes it: a
 * policy that throws is logged and leaves the email optional and empty; a
 * `prefill` that is not a string reads as empty, and only `required: true`
 * requires the email.
 */
function readEmailPolicy(search: string): { prefill: string; required: boolean } {
  try {
    const policy = registerEmailPolicy(search) as Partial<RegisterEmailPolicy> | null | undefined;
    return {
      prefill: typeof policy?.prefill === "string" ? policy.prefill : "",
      required: policy?.required === true,
    };
  } catch (err: unknown) {
    console.warn("register: the registration email policy failed, the email stays optional:", loggableError(err));
    return { prefill: "", required: false };
  }
}

function randomLocalPart(): string {
  const c = "abcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (let i = 0; i < 20; i++) s += c[Math.floor(Math.random() * c.length)];
  return s;
}
