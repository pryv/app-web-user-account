import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Share2 } from "lucide-react";
import { Alert } from "../ui";
import { PermissionList } from "./PermissionList";
import { ConsentActions } from "./ConsentActions";
import { consentEntries, pickText, type OfferPermission } from "../../lib/consent";
import type { StreamLabelResolver } from "../../lib/streamLabels";
import { offerAsksReach } from "../../lib/relationshipReach";

/** A cross-account messaging offer, as `cmc.readOffer` returns it. */
export interface CmcOfferView {
  requester: { username: string | null; host: string; displayName?: string };
  requestedPermissions: OfferPermission[];
  consent?: Record<string, string>;
  mode: string;
  /** `reach: true`: the requester asks that its connected systems and apps may read what is shared. */
  features?: { chat?: boolean; systemMessaging?: boolean; reach?: boolean };
  /**
   * `'app'`: the grant would be delegable, the requester may create
   * sub-accesses from it (said on the block). Absent from older clients.
   */
  accessType?: "shared" | "app";
  /**
   * The requester asks to join the answering account's group as a member:
   * the block reads as a membership request, not as a data grant.
   */
  membership?: boolean;
  /**
   * The offer can be approved only by an account whose primary email address is
   * verified. Absent from older clients, which reads as not required.
   */
  requireVerifiedEmail?: boolean;
}

export interface CmcOfferBlockProps {
  /** The offer, once read. */
  offer: CmcOfferView | null;
  /** The offer is being read. */
  loading: boolean;
  /** Shown above the offer (unreadable link, failed action). */
  error: { message: string; tone: "danger" | "info" } | null;
  /** Display names for the offer's streams. */
  labelFor?: StreamLabelResolver;
  /** Which action is in flight: disables both buttons. */
  busy: "accept" | "refuse" | null;
  /** Disables both buttons (and, with `decided`, its Change button). */
  disabled?: boolean;
  /** Disables Approve only (Decline stays available). */
  approveDisabled?: boolean;
  onApprove: () => void;
  onDecline: () => void;
  /**
   * The user's decision, for a page that collects it before acting: the
   * actions are replaced by the decision and a way to change it.
   */
  decided?: "approve" | "decline" | null;
  /** Clears the decision (with `decided`). */
  onChange?: () => void;
  /** Rendered first (a page that lists several offers names each one). */
  heading?: ReactNode;
  /**
   * The account already gave this consent: this text replaces the actions
   * (there is nothing to decide).
   */
  given?: string | null;
  /** Rendered after the permissions, before the actions (e.g. the account has no email address). */
  notice?: ReactNode;
  /**
   * Rendered in place of Approve / Decline when the page cannot offer them
   * (e.g. the signed-in account is not the one expected to answer).
   */
  actionsBlocked?: ReactNode;
  /**
   * Declining refuses the whole request (`/auth` invites): the decision line
   * says so once declined.
   */
  mandatory?: boolean;
  /**
   * The person's choice on relationship reach, for an offer that asks for it
   * (`offerAsksReach`): a line of its own they may untick. Shown only with
   * `onReachChange`, never for a consent already given.
   */
  reach?: boolean;
  onReachChange?: (reach: boolean) => void;
}

/**
 * One cross-account offer: the requester's consent text first (in the
 * interface language), who asks (the capability's account, the self-asserted
 * name shown only as its own claim), what it asks for, and its own
 * Approve / Decline. Shared by
 * `/cmc-accept` (one offer, acted on at once) and `/auth` (one block per
 * invite of an access request, decided before anything is written).
 *
 * The `@pryv/cmc` accept contract is all-or-nothing, so every entry renders
 * locked.
 *
 * A delegable offer (`accessType: 'app'`) says so before the actions: the
 * requester may pass parts of the access on, each under its own name. A
 * membership offer reads as someone asking to join this account's group, for
 * the teams listed, rather than as access to data. An offer that asks for
 * relationship reach gets its own line, ticked by default, that the person may
 * untick before approving.
 */
export function CmcOfferBlock({
  offer,
  loading,
  error,
  labelFor,
  busy,
  disabled = false,
  approveDisabled = false,
  onApprove,
  onDecline,
  decided = null,
  onChange,
  heading,
  given = null,
  notice,
  actionsBlocked,
  mandatory = false,
  reach = true,
  onReachChange,
}: CmcOfferBlockProps) {
  const { t, i18n } = useTranslation();
  // The requester's statement in the interface language, not whichever
  // language the requester happened to list first.
  const consentText = pickText(offer?.consent, i18n.language || "en");
  return (
    <>
      {heading}
      {loading && <p className="mb-4 text-sm text-muted">{t("cmc.loadingOffer")}</p>}
      {error && <Alert tone={error.tone}>{error.message}</Alert>}
      {offer && (
        <>
          {/* The statement is what the person agrees to: read first, at body size. */}
          {consentText !== "" && (
            <p className="mb-3 text-base text-ink" data-testid="cmc-consent-text">
              {consentText}
            </p>
          )}
          <p className="mb-2 text-sm text-muted">
            {/* The account comes from the capability itself (verified); the
                display name is what the requester says about itself, so it is
                shown as such and never in place of the account. */}
            <strong data-testid="cmc-requester" className="text-ink">
              {offer.requester.username
                ? `${offer.requester.username}@${offer.requester.host}`
                : t("cmc.unidentifiedRequester")}
            </strong>
            {offer.requester.displayName && (
              <span> {t("cmc.callsItself", { name: offer.requester.displayName })}</span>
            )}{" "}
            {offer.membership === true ? t("cmc.membershipRequesting") : t("cmc.requestingAccess")}
          </p>
          <PermissionList entries={consentEntries(offer.requestedPermissions, { labelFor })} />
          {offer.membership === true && (
            <p className="mb-3 text-sm text-muted" data-testid="cmc-membership-notice">
              {t("cmc.membershipNotice")}
            </p>
          )}
          {offer.accessType === "app" && (
            <p className="mb-3 flex gap-2 text-sm text-ink" data-testid="cmc-delegable-notice">
              <Share2 size={14} aria-hidden className="mt-[3px] shrink-0 text-muted" />
              <span>{t("cmc.delegable")}</span>
            </p>
          )}
          {onReachChange != null && given == null && offerAsksReach(offer) && (
            <div className="mb-3 text-sm" data-testid="cmc-reach">
              <label className="flex items-start gap-2 text-ink">
                <input
                  type="checkbox"
                  className="mt-[3px] shrink-0"
                  checked={reach}
                  disabled={disabled || busy !== null}
                  onChange={(e) => onReachChange(e.target.checked)}
                  aria-describedby="cmc-reach-hint"
                />
                <span>{t("cmc.reachLabel")}</span>
              </label>
              <p id="cmc-reach-hint" className="ml-6 text-xs text-muted">
                {t("cmc.reachHint")}
              </p>
            </div>
          )}
          {notice}
        </>
      )}
      {given != null ? (
        <p className="text-sm" data-testid="cmc-offer-given">
          {given}
        </p>
      ) : decided != null ? (
        <div className="flex items-center justify-between gap-3 text-sm" data-testid="cmc-offer-decision">
          <span>
            {decided === "approve"
              ? t("cmc.inviteWillApprove")
              : mandatory
                ? t("cmc.inviteWillDeclineMandatory")
                : t("cmc.inviteWillDecline")}
          </span>
          {onChange && (
            <button
              type="button"
              onClick={onChange}
              disabled={disabled}
              className="text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
            >
              {t("cmc.inviteChange")}
            </button>
          )}
        </div>
      ) : actionsBlocked != null ? (
        actionsBlocked
      ) : (
        <ConsentActions
          busy={busy}
          disabled={disabled}
          acceptDisabled={approveDisabled}
          acceptLabel={t("cmc.approve")}
          refuseLabel={t("cmc.decline")}
          onAccept={onApprove}
          onRefuse={onDecline}
        />
      )}
    </>
  );
}
