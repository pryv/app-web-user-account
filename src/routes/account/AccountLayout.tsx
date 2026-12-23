import { NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { LogOut, Menu, X } from "lucide-react";
import { startTransition, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { syncLocaleFromAccount } from "../../i18n";
import { useSession } from "../../lib/useSession";
import { accountNavPath, signinPath } from "../../lib/sessionPaths";
import { useDropRejectedSession } from "../../lib/rejectedSession";
import { useAccountTabs } from "../../accountTabs";
import { signInReturnOutcome } from "../../lib/accountActsGate";
import { ReturnNotice } from "../../components/consent/ReturnNotice";

/**
 * Account-management shell (signed-in subject only). Redirects to sign-in when
 * there is no active session, or when the platform rejects the stored one. Hosts the sign-out affordance so any page under
 * /account can rely on it being present without re-implementing it. After a
 * sign-in whose `returnURL` the operator's return policy did not follow, it
 * shows the link back (with its host) or the notice, as the hand-off pages do.
 */
export default function AccountLayout() {
  const { t } = useTranslation();
  const { connection, setConnection } = useSession();
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();
  const tabs = useAccountTabs();
  // Below lg the sections sit behind a menu button; from lg they are always shown.
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // A section was chosen (or the page changed): close the menu.
  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  // While open: Escape or a press outside the menu closes it.
  useEffect(() => {
    if (!menuOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    function onPointer(e: PointerEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [menuOpen]);

  // Check the stored session with the platform once: a token replaced by a
  // sign-in elsewhere, or revoked, would otherwise leave a page that looks
  // signed in while every call fails. A network error or a suspended account
  // (which has its own screen) keeps the session.
  const dropRejected = useDropRejectedSession();
  useEffect(() => {
    if (!connection) return;
    let cancelled = false;
    Promise.resolve()
      .then(() => connection.accessInfo())
      .catch((err: unknown) => {
        if (!cancelled) dropRejected(err);
      });
    return () => {
      cancelled = true;
    };
  }, [connection, dropRejected]);

  // Adopt the account's language once per session, whichever account page
  // the user lands on (a `?lang=` on the link still wins).
  useEffect(() => {
    if (!connection) return;
    let cancelled = false;
    Promise.resolve()
      .then(() => connection.api([{ method: "account.get", params: {} }]))
      .then((results) => {
        const [res] = results as Array<{ account?: { language?: string } }>;
        if (!cancelled) syncLocaleFromAccount(res?.account?.language);
      })
      .catch(() => {
        // Keep the current language.
      });
    return () => {
      cancelled = true;
    };
  }, [connection]);

  if (!connection) {
    // Come back to the page that was asked for once signed in.
    return <Navigate to={signinPath(search, pathname + search)} replace />;
  }

  function signOut() {
    // Clears localStorage + in-memory Connection. The personal access token
    // remains valid on the server (intentional: the user might want to sign
    // back in immediately). To also revoke server-side, use the Revoke
    // button in /account/apps on the user's own session access.
    //
    // Order matters: navigate FIRST so we leave the /account route before
    // setConnection(null) re-renders AccountLayout with connection===null,
    // which would otherwise fire its own <Navigate to={signinPath()}> with
    // localStorage already cleared — losing the pryvServiceInfoUrl on the
    // redirect. The router applies a navigation as a transition, so the
    // session is dropped in one too: both then land in the same render.
    const target = signinPath(search);
    navigate(target, { replace: true });
    startTransition(() => setConnection(null));
  }

  return (
    <div>
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h1 className="text-2xl">{t("account.title")}</h1>
        <button
          type="button"
          onClick={signOut}
          className="inline-flex items-center gap-1 rounded px-2 py-1 text-sm text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <LogOut size={14} aria-hidden /> {t("account.signOut")}
        </button>
      </div>
      {/* Below lg: a menu button naming the current section opens the list of
          sections. From lg: the nav is a vertical list in the left column, the
          page beside it. */}
      <div className="lg:grid lg:grid-cols-[var(--layout-nav-width)_minmax(0,1fr)] lg:items-start lg:gap-8">
        <div ref={menuRef} className="mb-6">
          <button
            type="button"
            aria-expanded={menuOpen}
            aria-controls="account-sections"
            onClick={() => setMenuOpen((o) => !o)}
            data-testid="account-menu-button"
            className="flex w-full items-center gap-2 rounded border border-divider bg-card px-3 py-2 text-left text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:hidden"
          >
            {menuOpen ? <X size={18} aria-hidden /> : <Menu size={18} aria-hidden />}
            <span className="min-w-0 flex-1 truncate">
              <span className="sr-only">{t("account.navAriaLabel")}: </span>
              {(() => {
                const current = tabs.find((tab) => pathname.startsWith(`/account/${tab.path}`));
                return current ? t(current.label, { defaultValue: current.label }) : t("account.title");
              })()}
            </span>
          </button>
          <nav
            id="account-sections"
            aria-label={t("account.navAriaLabel")}
            className={`${menuOpen ? "flex" : "hidden"} mt-2 flex-col rounded border border-divider bg-card py-1 lg:mt-0 lg:flex lg:rounded-none lg:border-0 lg:border-l lg:bg-transparent lg:py-0`}
          >
            {tabs.map((tab) => (
              <NavLink
                key={tab.path}
                to={accountNavPath(`/account/${tab.path}`, search)}
                className={({ isActive }) =>
                  `border-l-2 px-3 py-3 text-sm transition-colors lg:-ml-px lg:py-2 ${
                    isActive
                      ? "border-primary text-primary"
                      : "border-transparent text-muted hover:text-ink"
                  }`
                }
              >
                {t(tab.label, { defaultValue: tab.label })}
              </NavLink>
            ))}
          </nav>
        </div>
        <div className="min-w-0" data-testid="account-content">
          <ReturnNotice outcome={signInReturnOutcome(state)} stayKey="signin.returnNotAllowed" />
          <Outlet />
        </div>
      </div>
    </div>
  );
}
