import { tNodes } from "./tNodes";

/**
 * The fixed small print under a name an access request declared about
 * itself: the platform's words, never the app's, with the raw id the request
 * carries. Phrasing content only (a block `span`), so it fits both a
 * paragraph (the sign-in prompt) and the consent panel's `appNote` slot.
 */
export function RequesterNote({ appId, className = "" }: { appId: string; className?: string }) {
  return (
    <span data-testid="requester-declared-note" className={`block text-xs text-muted ${className}`}>
      {tNodes("consent.declaredNote", {
        id: (
          <span dir="ltr" className="font-mono break-words" style={{ unicodeBidi: "isolate" }}>
            {appId}
          </span>
        ),
      })}
    </span>
  );
}

/**
 * The purpose an access request declared, inside a fixed frame that says who
 * is speaking ("{{app}} says: ..."). Plain text: never parsed as markup and
 * never turned into a link.
 */
export function RequesterPurpose({ app, purpose, className = "" }: { app: string; purpose: string; className?: string }) {
  return (
    <span data-testid="requester-purpose" className={`block text-sm text-muted ${className}`}>
      {tNodes("consent.declaredPurpose", { app: <bdi>{app}</bdi>, purpose: <bdi>{purpose}</bdi> })}
    </span>
  );
}
