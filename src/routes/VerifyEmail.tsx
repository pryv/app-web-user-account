import { useState, useEffect, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Card, Button, Field, Alert } from "../components/ui";
import { getService } from "../lib/service";
import { parseAuthParams } from "../lib/authParams";
import {
  verifyEmailValue,
  emailVerificationErrorMessage,
  ApiCallError,
  VerifyCodeLengthError,
  isShortVerifyValue,
  normalizeVerifyCode,
  formatVerifyCode,
} from "../lib/emailVerification";
import { readStored, type PryvConnection } from "../lib/sessionStore";
import { useSession } from "../lib/useSession";

/** The same API endpoint, credentials aside (`https://tok@alice.core/` is `https://alice.core/`). */
function sameEndpoint(a: string, b: string): boolean {
  try {
    const x = new URL(a);
    const y = new URL(b);
    const path = (u: URL) => u.pathname.replace(/\/+$/, "");
    return x.origin === y.origin && path(x) === path(y);
  } catch {
    return false;
  }
}

/**
 * Whether a session of the account at `apiEndpoint` is held: this tab's, or
 * one another tab stored since this page loaded, and its token still answers
 * (an expired or revoked one does not count). Another account's session does
 * not count either.
 */
async function sessionHolds(current: PryvConnection | null, apiEndpoint: string): Promise<boolean> {
  for (const held of [current, readStored()]) {
    if (held == null || !sameEndpoint(held.apiEndpoint, apiEndpoint)) continue;
    try {
      await held.accessInfo();
      return true;
    } catch {
      // Not valid any more: try the other one, if any.
    }
  }
  return false;
}

/**
 * Landing page for the verification email.
 *
 * The mailed link carries both the token and the username, because the core
 * cannot look an account up from an address once emails are stored hashed. The
 * token stays editable so someone who received the mail on another device can
 * type it in here instead of following the link. The same field takes the
 * short code the mail prints (`XXXX-XXXX`, cores from 2.0.0-rc.99): a value of
 * 16 characters or less is sent as the code, a longer one as the link token, so
 * whatever the mail printed works, from any core.
 *
 * Opening the link only pre-fills the code; the address is verified on the
 * click on "Verify email", never on load. Mail link scanners (corporate
 * gateways, previews) open every link of a message: verifying on load would
 * let them prove an address its holder never acted on.
 */
export default function VerifyEmail() {
  const { t } = useTranslation();
  const { connection } = useSession();
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const usernameFromQuery = params.get("username") ?? "";
  const [username, setUsername] = useState(usernameFromQuery);
  const [token, setToken] = useState(params.get("verifyToken") ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  /** A session of the verified account is held and answers (null: not known yet). */
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  // The token has been read into state; drop it from the address bar so the
  // history entry and any outbound Referer do not carry it. Same-path replace,
  // so the back button is unaffected.
  useEffect(() => {
    if (!params.has("verifyToken")) return;
    const kept = new URLSearchParams(window.location.search);
    kept.delete("verifyToken");
    const q = kept.toString();
    window.history.replaceState(null, "", window.location.pathname + (q ? `?${q}` : ""));
    // Once, on mount: the token is already in state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { appId } = parseAuthParams(search);
      const service = getService(search);
      const apiEndpoint = await service.apiEndpointFor(username.trim().toLowerCase());
      const { email } = await verifyEmailValue(apiEndpoint, appId, token);
      setDone(email);
      void sessionHolds(connection, apiEndpoint).then(setSignedIn);
    } catch (err: unknown) {
      if (err instanceof ApiCallError && err.id === "invalid-access-token") {
        setError(t("emailVerification.errorLinkInvalid"));
      } else if (err instanceof VerifyCodeLengthError) {
        setError(err.message);
      } else {
        setError(emailVerificationErrorMessage(err));
      }
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    // Carry the platform context on, but not the spent token: it has no further
    // use and would otherwise follow the reader into their history and Referer.
    const onward = new URLSearchParams(search);
    onward.delete("verifyToken");
    onward.delete("username");
    const onwardSearch = onward.toString() ? `?${onward.toString()}` : "";
    return (
      <Card>
        <h1 className="mb-2 text-2xl">{t("emailVerification.doneTitle")}</h1>
        <Alert tone="success">{t("emailVerification.doneBody", { email: done })}</Alert>
        <div className="mt-4 flex flex-col gap-2 text-sm">
          <Link to={`/account/profile${onwardSearch}`} className="text-primary hover:underline">
            {t("emailVerification.goToAccount")}
          </Link>
          {/* Signed in to this account, here or in another tab: "Sign in" would only be in the way. */}
          {signedIn === false && (
            <Link to={`/signin${onwardSearch}`} className="text-primary hover:underline">
              {t("emailVerification.goToSignIn")}
            </Link>
          )}
        </div>
      </Card>
    );
  }

  return (
    <Card>
      <h1 className="mb-1 text-2xl">{t("emailVerification.pageTitle")}</h1>
      <p className="mb-6 text-sm text-muted">
        {t("emailVerification.pageSubtitle")}
      </p>
      {error && <Alert>{error}</Alert>}
      <form onSubmit={onSubmit}>
        {usernameFromQuery ? (
          <div className="mb-4">
            <div className="mb-1 text-xs uppercase tracking-wide text-muted">{t("register.usernameLabel")}</div>
            <div className="text-sm">{usernameFromQuery}</div>
          </div>
        ) : (
          <Field
            id="username"
            label={t("register.usernameLabel")}
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
          />
        )}
        <Field
          id="verifyToken"
          label={t("emailVerification.codeLabel")}
          autoComplete="off"
          inputMode="text"
          autoCapitalize="characters"
          spellCheck={false}
          value={token}
          onChange={(e) => setToken(e.target.value)}
          // A short code is shown as the mail prints it; a link token is left as it is.
          onBlur={() => {
            if (token.trim() !== "" && isShortVerifyValue(token)) setToken(formatVerifyCode(normalizeVerifyCode(token)));
          }}
          required
        />
        <Button type="submit" disabled={busy}>
          {busy ? t("emailVerification.verifying") : t("emailVerification.verifySubmit")}
        </Button>
      </form>
    </Card>
  );
}
