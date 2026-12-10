import { useState } from "react";
import type { CatalogIcon } from "../lib/appCatalog";

/**
 * A requesting app's icon on a consent screen.
 *
 * The descriptor comes from the operator-curated catalog (restricted by
 * `lib/appCatalog.ts` to an emoji, an http(s) URL or a raster image data URL),
 * or is a logo the core served: an OAuth2 client's, or one an access request
 * declared, which the core serves only from hosts the operator listed and this
 * app accepts only over https.
 *
 * An image is fetched without a referrer and removed when it fails to load,
 * so a broken logo leaves no broken-image box. The height is fixed and the
 * width follows the image up to a cap, so a wide word-mark logo shows whole
 * (scaled down) instead of being cropped to its middle; a square icon keeps
 * its square.
 *
 * `alt=""` throughout: the app's name sits next to the icon in every caller,
 * so announcing the image would just repeat it.
 */
export function AppIcon({ icon, size = "md" }: { icon: CatalogIcon | null; size?: "md" | "sm" }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (icon == null) return null;
  if (icon.type === "emoji") {
    return (
      <span className={size === "sm" ? "text-base leading-5" : "text-2xl"} aria-hidden>
        {icon.value}
      </span>
    );
  }
  if (failed === icon.value) return null;
  return (
    <img
      src={icon.value}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailed(icon.value)}
      className={`${size === "sm" ? "h-5 max-w-16 rounded" : "h-8 max-w-24 rounded-md"} w-auto shrink-0 object-contain`}
    />
  );
}
