// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { AppIcon } from "./AppIcon";

/** A requesting app's logo keeps its whole width (wide word-marks are not cropped). */

function img(size?: "md" | "sm") {
  const { container } = render(<AppIcon icon={{ type: "url", value: "https://logo.example/wide.png" }} size={size} />);
  const el = container.querySelector("img");
  if (el == null) throw new Error("no img");
  return el.className.split(/\s+/);
}

describe("[APIC] app icon", () => {
  afterEach(() => cleanup());

  it("[APIC1] md: fixed height, width follows the logo up to a cap, contained not cropped", () => {
    const cls = img();
    expect(cls).toEqual(expect.arrayContaining(["h-8", "w-auto", "max-w-24", "object-contain"]));
    expect(cls).not.toContain("object-cover");
    expect(cls).not.toContain("w-8");
  });

  it("[APIC2] sm: same rule at the small size", () => {
    const cls = img("sm");
    expect(cls).toEqual(expect.arrayContaining(["h-5", "w-auto", "max-w-16", "object-contain"]));
    expect(cls).not.toContain("object-cover");
    expect(cls).not.toContain("w-5");
  });

  it("[APIC3] an emoji icon is unchanged", () => {
    const { container } = render(<AppIcon icon={{ type: "emoji", value: "🩺" }} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe("🩺");
  });
});
