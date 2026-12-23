import { useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Card, Alert } from "./ui";
import { useConfirm } from "./ConfirmDialog";
import type { PryvConnection } from "../lib/session";
import { sameAccess, type AccessDetails } from "../lib/audit";
import { formatDateTime } from "../lib/dates";
import { scopeUpdateFailure } from "../lib/scopeUpdate";
import {
  collectorStreamOf,
  grantReach,
  reachChildWords,
  reachChildrenOf,
  turnReachOff,
  type ReachOffOutcome,
} from "../lib/relationshipReach";

type Phase = "on" | "removing" | "off";

/**
 * Relationship reach of one consent grant this account gave (the access
 * details page of the grant): whether the practice's connected systems and
 * apps may read what is shared, the accesses they read through now ("Read by
 * <client> for <practice>", until when), and "Stop connected systems of this
 * practice reading" behind a confirmation. Turning it off is final for this
 * relationship: only a new accepted invitation turns it back on. While the
 * platform is still deleting accesses left over, it reads as being removed,
 * not as an error.
 *
 * Renders nothing for a relationship that never had reach.
 */
export function RelationshipReachCard({
  connection,
  grant,
  accesses,
  search,
}: {
  connection: PryvConnection;
  /** The consent grant (accepting side). */
  grant: AccessDetails;
  /** Every access of the account, as the page loaded them. */
  accesses: AccessDetails[];
  /** The current query string, carried on links. */
  search: string;
}) {
  const { t } = useTranslation();
  const [confirm, confirmDialog] = useConfirm();
  // What the page loaded, then what was read again after turning reach off.
  // The page mounts this card once per load (it is gone while a load runs).
  const [view, setView] = useState({ grant, accesses });
  const [stopping, setStopping] = useState(false);
  const [turnedOff, setTurnedOff] = useState<ReachOffOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);

  const state = grantReach(view.grant);
  const children = reachChildrenOf(view.accesses, view.grant.id);
  if (state == null && children.length === 0 && turnedOff == null) return null;

  const off = turnedOff != null || state === false;
  const phase: Phase = !off
    ? "on"
    : children.length > 0 || (turnedOff === "removing" && state !== false)
      ? "removing"
      : "off";
  const canStop = phase === "on" && collectorStreamOf(view.grant) != null;

  /** Read the accesses again: the grant now says off, its reach children are gone (or going). */
  async function refresh(): Promise<void> {
    try {
      const [res] = (await connection.api([{ method: "accesses.get", params: {} }])) as Array<{
        accesses?: AccessDetails[];
        error?: unknown;
      }>;
      if (!Array.isArray(res?.accesses)) return;
      const list = res.accesses;
      const found = list.find((a) => sameAccess(a.id, view.grant.id));
      setView({ grant: found ?? view.grant, accesses: list });
    } catch {
      /* the outcome already shown stands; the list is read again on the next visit */
    }
  }

  async function stop(): Promise<void> {
    const ok = await confirm(t("reach.confirmStop"), { confirmLabel: t("reach.confirmStopLabel"), danger: true });
    if (!ok) return;
    setStopping(true);
    setError(null);
    try {
      const outcome = await turnReachOff(connection, view.grant);
      setTurnedOff(outcome);
      await refresh();
    } catch (err: unknown) {
      setError(scopeUpdateFailure(err, t("reach.errorStop")).message);
    } finally {
      setStopping(false);
    }
  }

  return (
    <Card>
      {confirmDialog}
      <section data-testid="reach-card" data-phase={phase} aria-labelledby="reach-heading">
        <h2 id="reach-heading" className="mb-2 text-xs uppercase tracking-wide text-muted">
          {t("reach.heading")}
        </h2>
        {error && <Alert>{error}</Alert>}
        {phase === "removing" ? (
          <Alert tone="info">
            <span data-testid="reach-state">{t("reach.removing")}</span>
          </Alert>
        ) : (
          <p className="mb-3 text-sm" data-testid="reach-state">
            {phase === "on" ? t("reach.on") : t("reach.off")}
          </p>
        )}
        {children.length > 0 ? (
          <ul className="mb-3 space-y-1 text-sm" data-testid="reach-children">
            {children.map((child) => {
              const words = reachChildWords(child);
              return (
                <li key={child.id} data-testid="reach-child">
                  <Link
                    to={`/account/audit-access/${encodeURIComponent(child.id)}${search}`}
                    className="text-primary hover:underline"
                  >
                    {t("reach.child", words)}
                  </Link>
                  {child.actorName != null && child.actorClientId != null && (
                    <span className="ml-1 text-xs text-muted">({child.actorClientId})</span>
                  )}
                  {child.expires != null && (
                    <span className="ml-1 text-xs text-muted">
                      {t("reach.childUntil", { date: formatDateTime(child.expires) })}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          phase === "on" && <p className="mb-3 text-sm text-muted">{t("reach.none")}</p>
        )}
        {canStop && (
          <button
            type="button"
            onClick={() => void stop()}
            disabled={stopping}
            className="inline-flex items-center gap-1 rounded border border-danger px-3 py-1 text-sm text-danger-ink hover:bg-danger/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger disabled:opacity-50"
          >
            {stopping ? t("reach.stopping") : t("reach.stop")}
          </button>
        )}
      </section>
    </Card>
  );
}
