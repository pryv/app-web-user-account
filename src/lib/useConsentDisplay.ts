/**
 * The background lookups a consent screen needs: who the requesting app is
 * (the operator's app catalog, plus what an access request declares about
 * itself) and the deployment's stream labels.
 *
 * Both are deliberately **progressive**: the screen renders immediately with
 * what it already has (the raw app id, the request's stream names) and
 * upgrades in place when the lookup lands. Neither may delay, block or break
 * consent. Kept in one module because every consent route (`Auth`,
 * `Oauth2Authorize`, `CmcApprove`) needs the same behaviour.
 *
 * **Who the app is, in order of trust.** The operator's catalog names an app
 * by its id, and always wins. An access request may declare a name, a logo
 * and a purpose about itself (`requesterDisplay`): nothing proves who sent
 * the request, so that name is shown only as the app's claim, always with
 * the raw id and a fixed "not verified" note, never where a catalog name
 * applies, and never when it reads as another catalogued app's name. Without
 * either, the raw id is shown.
 */

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { getAppCatalog, resolveRequestingApp, type AppCatalog, type CatalogIcon } from "./appCatalog";
import { collidesWithCatalog, parseRequesterDisplay } from "./requesterDisplay";
import { getStreamLabels, NO_STREAM_LABELS, type StreamLabelResolver } from "./streamLabels";

export interface RequestingAppDisplay {
  name: string;
  description: string | null;
  icon: CatalogIcon | null;
}

/**
 * Resolve a requesting app id to its operator-curated identity.
 *
 * `null` means "the catalog cannot vouch for this id": callers keep showing
 * the raw id, which is the honest rendering. Never returns anything the
 * requesting app itself supplied. Used by the OAuth2 and CMC pages; the
 * access-request page uses {@link useRequesterIdentity}.
 */
export function useRequestingApp(
  appId: string | null | undefined,
  serviceInfoUrl: string | null,
): RequestingAppDisplay | null {
  // The UI language (`?lang=`, the account's, the browser's, then English),
  // so the app is named in the language the rest of the screen uses.
  const { i18n } = useTranslation();
  const language = i18n.language || "en";
  const [app, setApp] = useState<RequestingAppDisplay | null>(null);

  useEffect(() => {
    if (appId == null || appId === "" || serviceInfoUrl == null) {
      setApp(null);
      return;
    }
    let cancelled = false;
    void getAppCatalog(serviceInfoUrl).then((catalog) => {
      if (!cancelled) setApp(resolveRequestingApp(catalog, appId, language));
    });
    return () => {
      cancelled = true;
    };
  }, [appId, serviceInfoUrl, language]);

  return app;
}

/**
 * Who an access request names on screen:
 * - `catalog`: the operator's catalog knows the id (curated name, icon, description);
 * - `declared`: the request's own name (and logo), shown as a claim with the id and a note;
 * - `id`: the raw `requestingAppId`;
 * - `none`: no id at all ("the requesting app").
 */
export interface RequesterIdentity {
  source: "catalog" | "declared" | "id" | "none";
  /** The name to show: catalog name, declared name, raw id, or "the requesting app". */
  name: string;
  icon: CatalogIcon | null;
  description: string | null;
  /** The request's raw `requestingAppId`, or null. */
  appId: string | null;
  /** The request's declared purpose, for the UI language (`declared` and `id` only), or null. */
  purpose: string | null;
}

/**
 * The identity of a legacy access request (`/auth`), in the order of trust
 * described in the module comment.
 *
 * Everything the request declares about itself is held back until the
 * catalog lookup has settled (loaded, failed, or not configured: at most its
 * 4 s timeout): until then the raw id is shown, so a declared name never
 * flashes where a catalog name is about to appear, and the collision check
 * always runs on the real catalog.
 */
export function useRequesterIdentity(
  accessState: { requestingAppId?: string; requesterDisplay?: unknown } | null | undefined,
  serviceInfoUrl: string | null,
): RequesterIdentity {
  const { t, i18n } = useTranslation();
  const language = i18n.language || "en";
  const appId = accessState?.requestingAppId || null;
  const rawDisplay = accessState?.requesterDisplay;
  // null while the lookup is pending.
  const [catalog, setCatalog] = useState<AppCatalog | null>(null);

  useEffect(() => {
    // Pending again on every platform change: a catalog read for another
    // platform must neither release the declared identity nor be the one the
    // collision check runs on.
    setCatalog(null);
    if (serviceInfoUrl == null) return;
    let cancelled = false;
    void getAppCatalog(serviceInfoUrl).then((c) => {
      if (!cancelled) setCatalog(c);
    });
    return () => {
      cancelled = true;
    };
  }, [serviceInfoUrl]);

  const theRequestingApp = t("consent.theRequestingApp");
  return useMemo<RequesterIdentity>(() => {
    const fallback: RequesterIdentity =
      appId != null
        ? { source: "id", name: appId, icon: null, description: null, appId, purpose: null }
        : { source: "none", name: theRequestingApp, icon: null, description: null, appId: null, purpose: null };
    if (catalog == null) return fallback;

    const declared = parseRequesterDisplay(rawDisplay, language);
    const purpose = declared?.purpose ?? null;
    const curated = resolveRequestingApp(catalog, appId, language);
    if (curated != null) {
      // No declared purpose under a curated name: anyone can send a
      // catalogued id, and the sender's words would read as the curated
      // app's, with no note. The catalog's description is the vouched text.
      return { source: "catalog", ...curated, appId, purpose: null };
    }
    // The declared name never stands alone: it needs the id the note shows.
    if (declared != null && appId != null && !collidesWithCatalog(declared.allNames, catalog, appId)) {
      return {
        source: "declared",
        name: declared.name,
        icon: declared.logoUri != null ? { type: "url", value: declared.logoUri } : null,
        description: null,
        appId,
        purpose,
      };
    }
    return { ...fallback, purpose };
  }, [catalog, rawDisplay, appId, language, theRequestingApp]);
}

/**
 * The deployment's stream-label resolver for the platform at `serviceInfoUrl`.
 *
 * Starts as {@link NO_STREAM_LABELS}, so the first paint needs nothing, then
 * swaps in the loaded resolver.
 */
export function useStreamLabels(serviceInfoUrl: string | null): StreamLabelResolver {
  const [resolver, setResolver] = useState<StreamLabelResolver>(() => NO_STREAM_LABELS);

  useEffect(() => {
    if (serviceInfoUrl == null) return;
    let cancelled = false;
    void getStreamLabels(serviceInfoUrl).then((r) => {
      // Stored via the updater form: a bare `setResolver(r)` would call `r`,
      // since React treats a function value as a state updater.
      if (!cancelled) setResolver(() => r);
    });
    return () => {
      cancelled = true;
    };
  }, [serviceInfoUrl]);

  return resolver;
}
