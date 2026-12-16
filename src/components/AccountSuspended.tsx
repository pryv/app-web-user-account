import { startTransition, useContext, useEffect, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, LogOut } from "lucide-react";
import { Alert, Button, Card } from "./ui";
import { formatDate } from "../lib/dates";
import { SessionContext, useSession } from "../lib/useSession";
import { signinPath } from "../lib/sessionPaths";
import { clearSuspended, useAccountSuspension, type SuspensionInfo } from "../lib/accountSuspension";
import {
  AUTO_DELETION_ERRORS,
  AutoDeletionError,
  REACTIVATE_REASONS,
  getAutoDeletionView,
  reactivateAccount,
  type AutoDeletionState,
} from "../lib/autoDeletion";
import type { PryvConnection } from "../lib/sessionStore";

/**
 * Shows the suspended screen in place of the app's pages while the session's
 * account is suspended (a call met `403 account-suspended`, see
 * `src/lib/accountSuspension.ts`); the pages otherwise. Reactivating or
 * signing out brings them back.
 */
export function SuspensionGate({ children }: { children: ReactNode }) {
  // Without a session provider (a page rendered on its own) there is nothing to gate.
  const connection = useContext(SessionContext)?.connection ?? null;
  const suspension = useAccountSuspension(connection);
  if (connection == null || suspension == null) return <>{children}</>;
  // Keyed by the session: another account's screen starts afresh.
  return <AccountSuspended key={connection.apiEndpoint} connection={connection} suspension={suspension} />;
}

type Outcome =
  | { kind: "reactivated"; dateCleared: boolean }
  | { kind: "notSuspended" };

/**
 * The suspended screen: the account is locked before its automatic deletion
 * erases it, on the date shown. Its holder can reactivate it (no password: it
 * only puts the deletion off), then everything works again; a date the
 * holder chose had passed, so it is removed. Its data can be downloaded only
 * once it is reactivated. A delegate may reactivate a schedule by inactivity,
 * not a date the holder chose. Signing out (or, for a delegate, going back to
 * their own account) leaves it as it is.
 */
export function AccountSuspended({ connection, suspension }: { connection: PryvConnection; suspension: SuspensionInfo }) {
  const { t } = useTranslation();
  const { setConnection, actingAs, backToParent } = useSession();
  const { search } = useLocation();
  const navigate = useNavigate();
  const [view, setView] = useState<AutoDeletionState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState<"delegate" | "erasure" | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  // The schedule (allowed while suspended): the erasure date and its cause.
  useEffect(() => {
    let cancelled = false;
    getAutoDeletionView(connection)
      .then((v) => {
        if (cancelled) return;
        setView(v);
        // Lifted meanwhile (another tab, the operator): nothing to reactivate.
        if (v.suspended === false) setOutcome({ kind: "notSuspended" });
      })
      .catch(() => {
        // The date from the refusal, when it gave one, is shown instead.
      });
    return () => {
      cancelled = true;
    };
  }, [connection]);

  const eraseAt = view?.eraseAt ?? suspension.eraseAt;
  // Named when the platform says whose account it is (an older one does not).
  const username = typeof view?.username === "string" && view.username !== "" ? view.username : null;
  const dateSchedule = view?.effective?.mode === "date";
  // A delegate cannot reactivate a date the holder chose (the platform refuses it).
  const delegateOnDate = refused === "delegate" || (actingAs != null && dateSchedule);

  async function reactivate() {
    setBusy(true);
    setError(null);
    try {
      const res = await reactivateAccount(connection);
      setOutcome({ kind: "reactivated", dateCleared: res.dateCleared });
    } catch (err: unknown) {
      if (err instanceof AutoDeletionError && err.has(AUTO_DELETION_ERRORS.delegateRefused)) {
        setRefused("delegate");
      } else if (err instanceof AutoDeletionError && err.reason === REACTIVATE_REASONS.erasureInProgress) {
        setRefused("erasure");
      } else if (err instanceof AutoDeletionError && err.reason === REACTIVATE_REASONS.notSuspended) {
        setOutcome({ kind: "notSuspended" });
      } else {
        const message = err instanceof Error && err.message ? err.message : t("suspended.errorUnknown");
        setError(t("suspended.errorFailed", { message }));
      }
    } finally {
      setBusy(false);
    }
  }

  /** Back to the app's pages, where the user was. */
  function resume() {
    clearSuspended(connection.apiEndpoint);
  }

  function signOut() {
    // Leave first, as the account pages do, so the sign-in page keeps the
    // platform. The router applies a navigation as a transition: the session
    // is dropped in one too, so both land in the same render. The session
    // provider forgets the suspension once the sign-in page is shown: cleared
    // here, the account pages would show for a moment on the way out.
    navigate(signinPath(search), { replace: true });
    startTransition(() => setConnection(null));
  }

  function backToOwnAccount() {
    backToParent();
    clearSuspended(connection.apiEndpoint);
    navigate("/account/delegation" + search);
  }

  if (outcome != null) {
    return (
      <Card>
        <div data-testid="account-reactivated">
          <h1 className="mb-4 text-2xl">{t(outcome.kind === "reactivated" ? "suspended.doneTitle" : "suspended.notSuspendedTitle")}</h1>
          <Alert tone="success">
            {outcome.kind === "reactivated"
              ? t(outcome.dateCleared ? "suspended.doneDateCleared" : "suspended.done")
              : t("suspended.notSuspended")}
          </Alert>
          <Button type="button" className="w-auto" onClick={resume}>
            {t("suspended.continue")}
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <Card>
      <div data-testid="account-suspended">
        <h1 className="mb-4 text-2xl">
          {username != null ? t("suspended.titleNamed", { username }) : t("suspended.title")}
        </h1>
        <Alert tone="warning">
          {eraseAt != null ? t("suspended.body", { date: formatDate(eraseAt) }) : t("suspended.bodyNoDate")}
        </Alert>
        {view != null && (
          <p className="mb-3 text-sm">
            {t(dateSchedule ? "suspended.causeDate" : "suspended.causeInactivity")}
          </p>
        )}
        {refused === "erasure" ? (
          <Alert>{t("suspended.erasureStarted")}</Alert>
        ) : delegateOnDate ? (
          <p className="mb-4 text-sm text-muted" data-testid="account-suspended-delegate">
            {t("suspended.delegateDate")}
          </p>
        ) : (
          <>
            <p className="mb-4 text-sm">{t(dateSchedule ? "suspended.reactivateHintDate" : "suspended.reactivateHint")}</p>
            {error && <Alert>{error}</Alert>}
            <Button type="button" className="mb-4 w-auto" disabled={busy} onClick={() => void reactivate()}>
              {busy ? t("suspended.reactivating") : t("suspended.reactivate")}
            </Button>
          </>
        )}
        <p className="mb-4 text-sm text-muted" data-testid="account-suspended-export">
          {t("suspended.exportHint")}
        </p>
        <div className="flex flex-wrap gap-2">
          {actingAs && (
            <button
              type="button"
              onClick={backToOwnAccount}
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-sm text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <ArrowLeft size={14} aria-hidden /> {t("delegation.bannerBackTo", { username: actingAs.parentUsername })}
            </button>
          )}
          <button
            type="button"
            onClick={signOut}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-sm text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <LogOut size={14} aria-hidden /> {t("account.signOut")}
          </button>
        </div>
      </div>
    </Card>
  );
}
