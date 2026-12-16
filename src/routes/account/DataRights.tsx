import { startTransition, useEffect, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { tNodes } from "../../components/consent/tNodes";
import { Card, Field, Alert } from "../../components/ui";
import { Trash2, Download } from "lucide-react";
import { useSession } from "../../lib/useSession";
import { signinPath } from "../../lib/sessionPaths";
import { storedServiceInfoUrl } from "../../lib/sessionStore";
import { parseAuthParams } from "../../lib/authParams";
import { accountDeletionUrl } from "../../lib/accountDeletion";
import AutoDeletionCard from "./AutoDeletionCard";

/** Anchor of the export card, the target of "download your data first". */
const EXPORT_ANCHOR_ID = "data-export";

/**
 * Data rights (GDPR / Art.17).
 *
 * Account delete: wired to `DELETE {home core}users/{username}` (the public
 * `auth.delete` route, served at a core's root, see `accountDeletionUrl`).
 * Requires the subject to re-confirm the destructive action by typing their
 * username.
 *
 * Export: hands off to `pryv-account-backup-webapp` (operator-hostable
 * sample that consumes the browser-isomorphic `@pryv/account-backup`
 * fetchers and streams ZIPs). We link out rather than embed the library —
 * `@pryv/account-backup` is git-clone-only, so vendoring it would force
 * every operator fork to carry an extra repo. No token crosses the URL;
 * the subject authenticates in the backup app. Operators point at their own
 * deploy via `VITE_BACKUP_WEBAPP_URL`.
 *
 * Automatic deletion (a date, or a period without use): `AutoDeletionCard`,
 * shown when the platform offers it.
 */
const BACKUP_WEBAPP_URL =
  import.meta.env.VITE_BACKUP_WEBAPP_URL ||
  "https://pryv.github.io/pryv-account-backup-webapp/";

export default function DataRights() {
  const { t } = useTranslation();
  const { connection, setConnection } = useSession();
  const navigate = useNavigate();
  const { search } = useLocation();
  const [username, setUsername] = useState<string | null>(null);
  const [confirm, setConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!connection) return;
    connection.username().then(setUsername).catch(() => setUsername(null));
  }, [connection]);

  const matched = !!username && confirm === username;

  // Build the backup hand-off URL: pre-fill the platform + offer a back link.
  // No token — the subject signs in at the backup app.
  function exportUrl(): string {
    const svc = parseAuthParams(search).serviceInfoUrl ?? storedServiceInfoUrl();
    const u = new URL(BACKUP_WEBAPP_URL);
    if (svc) u.searchParams.set("pryvServiceInfoUrl", svc);
    u.searchParams.set("backUrl", window.location.href);
    u.searchParams.set("backLabel", t("data.backLabel"));
    return u.toString();
  }

  async function deleteAccount() {
    if (!connection || !username) return;
    setDeleting(true);
    setError(null);
    try {
      const c = connection as unknown as { endpoint: string; token: string };
      const info = await connection.service.info().catch(() => null);
      const register = typeof info?.register === "string" ? info.register : null;
      const url = await accountDeletionUrl({ register, endpoint: c.endpoint, username });
      const res = await fetch(url, {
        method: "DELETE",
        headers: { Authorization: c.token },
      });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(t("data.deleteFailed", { status: res.status, body: body.slice(0, 200) }));
      }
      // Server confirmed deletion — wipe local session and bounce home.
      // Navigate FIRST, and drop the session in a transition as the
      // navigation is: see AccountLayout signOut for the same race fix.
      // No returnTo: the account's pages are gone with it.
      const target = signinPath();
      navigate(target, { replace: true });
      startTransition(() => setConnection(null));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t("data.errDelete"));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="space-y-4">
      <div id={EXPORT_ANCHOR_ID} className="scroll-mt-4">
        <Card>
          <div className="mb-1 text-xs uppercase tracking-wide text-muted">
            {t("data.exportTitle")}
          </div>
          <p className="mb-3 text-sm text-muted">
            {t("data.exportIntro")}
          </p>
          <a
            href={exportUrl()}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 rounded bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <Download size={14} aria-hidden />
            {t("data.startExport")}
          </a>
        </Card>
      </div>
      <Card>
        <div className="mb-1 text-xs uppercase tracking-wide text-danger-ink">
          {t("data.deleteTitle")}
        </div>
        <p className="mb-3 text-sm text-muted">
          {t("data.deleteIntro")}
        </p>
        {error && <Alert>{error}</Alert>}
        <p className="mb-2 text-sm">
          {tNodes("data.confirmPrompt", { username: <strong>{username ?? t("data.yourUsername")}</strong> })}
        </p>
        <Field
          id="confirm-username"
          label={t("data.confirmUsernameLabel")}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
        <button
          type="button"
          onClick={deleteAccount}
          disabled={!matched || deleting}
          className="inline-flex items-center gap-2 rounded border border-danger px-4 py-2 text-sm text-danger-ink hover:bg-danger/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger disabled:opacity-50"
        >
          <Trash2 size={14} aria-hidden />
          {deleting ? t("common.deleting") : t("data.deleteButton")}
        </button>
      </Card>
      <AutoDeletionCard exportAnchorId={EXPORT_ANCHOR_ID} />
    </section>
  );
}
