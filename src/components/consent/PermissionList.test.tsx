// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";

/** [PRMW] Permission rows wrap at spaces, never mid-word. */

import { PermissionList } from "./PermissionList";
import type { ConsentEntry } from "../../lib/consent";

const entries = [
  { streamId: "csf", level: "read", label: "Cerebrospinal fluid results", permission: { streamId: "csf", level: "read" }, currentlyGranted: true },
  { streamId: "weight", level: "read", label: "Weight", permission: { streamId: "weight", level: "read" } },
] as unknown as ConsentEntry[];

afterEach(() => cleanup());

function rows(): HTMLElement[] {
  return Array.from(document.querySelectorAll("li"));
}

describe("[PRMW] PermissionList wrapping", () => {
  it("[PRMW1] read-only rows break words only when a token overflows (no break-all)", () => {
    render(<PermissionList entries={entries} />);
    expect(rows()).toHaveLength(2);
    for (const li of rows()) {
      expect(li.className).not.toMatch(/break-all/);
      expect(li.className).toMatch(/break-words/);
    }
  });

  it("[PRMW2] checkbox rows let the label shrink and the hint flow to the next line", () => {
    render(<PermissionList entries={entries} flags={[true, false]} onToggle={() => {}} />);
    const li = rows()[0];
    expect(li.className).not.toMatch(/break-all/);
    expect(li.querySelector("label")?.className).toMatch(/flex-wrap/);
    expect(li.querySelector("label > span")?.className).toMatch(/min-w-0/);
  });
});
