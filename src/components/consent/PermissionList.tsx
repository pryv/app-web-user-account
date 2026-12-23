import { useTranslation } from "react-i18next";
import i18n from "../../i18n";
import { levelLabel, type ConsentEntry } from "../../lib/consent";

/**
 * What the app holds today on a held row: "(already allowed)" when it holds
 * the level shown, else the level it holds and the one it now asks for.
 */
function heldHint(e: ConsentEntry): string {
  const p = e.permission;
  if (e.heldLevel == null || !("streamId" in p)) return i18n.t("consent.currentlyGranted");
  return i18n.t("consent.currentlyGrantedOtherLevel", {
    current: levelLabel(e.heldLevel),
    requested: levelLabel(p.level),
  });
}

/**
 * The ONE permission render for every consent surface (full lexicon:
 * stream AND feature permissions, mandatory entries locked).
 *
 * Two visual modes:
 *   - with `onToggle` — checkbox rows: locked entries are checked+disabled,
 *     unlocked ones follow `flags`. Checkbox ids are `${idPrefix}-${i}`
 *     (the OAuth flow passes `oauthScope` for rig/e2e continuity).
 *   - without `onToggle` — plain read-only rows (all-or-nothing surfaces
 *     where no per-entry choice exists).
 */
export function PermissionList({
  entries,
  flags,
  onToggle,
  idPrefix = "consentScope",
}: {
  entries: ConsentEntry[];
  flags?: boolean[];
  onToggle?: (index: number, checked: boolean) => void;
  idPrefix?: string;
}) {
  return (
    <ul className="mb-2 space-y-1 text-sm">
      {entries.map((e, i) => (
        <PermissionRow key={i} entry={e} index={i} flags={flags} onToggle={onToggle} idPrefix={idPrefix} />
      ))}
    </ul>
  );
}

/**
 * One permission row, `index` being its place in the FLAT entry list (the
 * checkbox id is `${idPrefix}-${index}` wherever the row is rendered).
 */
export function PermissionRow({
  entry: e,
  index: i,
  flags,
  onToggle,
  idPrefix = "consentScope",
}: {
  entry: ConsentEntry;
  index: number;
  flags?: boolean[];
  onToggle?: (index: number, checked: boolean) => void;
  idPrefix?: string;
}) {
  const { t } = useTranslation();
  return (
    // Words wrap at spaces; only a token longer than the row (a raw id) is
    // broken. `break-all` split labels and hints mid-word in a narrow card.
    <li className="rounded bg-body px-3 py-2 break-words">
      {onToggle ? (
        <label className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <input
            id={idPrefix + "-" + i}
            type="checkbox"
            checked={e.locked || (flags?.[i] ?? e.initiallyTicked)}
            disabled={e.locked}
            onChange={(ev) => onToggle(i, ev.target.checked)}
          />
          <span className="min-w-0">{e.label}</span>
          {e.showRequiredHint && (
            <span className="text-xs text-muted">{t("consent.requiredByApp")}</span>
          )}
          {e.currentlyGranted && (
            <span className="text-xs text-muted">{heldHint(e)}</span>
          )}
        </label>
      ) : (
        <>
          <span>{e.label}</span>
          {e.currentlyGranted && (
            <span className="ml-2 text-xs text-muted">{heldHint(e)}</span>
          )}
        </>
      )}
    </li>
  );
}
