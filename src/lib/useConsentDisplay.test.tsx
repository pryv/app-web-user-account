// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, waitFor, cleanup } from "@testing-library/react";

const ext = vi.hoisted(() => ({ loadStreamLabels: vi.fn() }));
vi.mock("../extensions/streamLabels", () => ext);

import { useRequestingApp, useRequesterIdentity, useStreamLabels } from "./useConsentDisplay";
import { resetStreamLabels } from "./streamLabels";
import { resetAppCatalog } from "./appCatalog";
import { _setDeployedSettingsForTest } from "./deployedSettings";

const SVC = "https://core.test/service/info";

describe("[UCDH] consent display hooks", () => {
  beforeEach(() => {
    resetStreamLabels();
    resetAppCatalog();
    ext.loadStreamLabels.mockReset();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    _setDeployedSettingsForTest(null);
  });

  it("[UCD1] useStreamLabels starts empty, then swaps in the extension's resolver", async () => {
    ext.loadStreamLabels.mockResolvedValue((id: string) => (id === "weight" ? "Body weight" : null));
    const { result } = renderHook(() => useStreamLabels(SVC));
    expect(result.current("weight")).toBeNull();
    await waitFor(() => expect(result.current("weight")).toBe("Body weight"));
    expect(result.current("other")).toBeNull();
  });

  it("[UCD2] useStreamLabels loads nothing without a platform", () => {
    const { result } = renderHook(() => useStreamLabels(null));
    expect(result.current("weight")).toBeNull();
    expect(ext.loadStreamLabels).not.toHaveBeenCalled();
  });

  it("[UCD3] useRequestingApp resolves a catalogued id to its curated identity", async () => {
    _setDeployedSettingsForTest({ appCatalogUrl: "https://assets.test/apps/list.json" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            schemaVersion: 1,
            apps: [{ id: "diary-app", name: "Diary", description: { en: "Keeps a diary" }, icon: { type: "emoji", value: "📓" } }],
          }),
        ),
      ),
    );
    const { result } = renderHook(() => useRequestingApp("diary-app", SVC));
    await waitFor(() =>
      expect(result.current).toEqual({
        name: "Diary",
        description: "Keeps a diary",
        icon: { type: "emoji", value: "📓" },
      }),
    );
  });

  it("[UCD4] useRequestingApp stays null for an unknown id or no catalog", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const { result } = renderHook(() => useRequestingApp("diary-app", SVC));
    await new Promise((r) => setTimeout(r, 0));
    expect(result.current).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("[RQUY] useRequesterIdentity", () => {
  const CATALOG_URL = "https://assets.test/apps/list.json";
  const CATALOG_FILE = {
    schemaVersion: 1,
    apps: [{ id: "diary-app", name: "Diary Pro", icon: { type: "emoji", value: "📓" } }],
  };
  const DECLARED = {
    requestingAppId: "cycle-intelligence",
    requesterDisplay: { name: "Cycle Intelligence", logoUri: "https://logos.test/c.png", purpose: "Tracks your cycle" },
  };

  beforeEach(() => resetAppCatalog());
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    _setDeployedSettingsForTest(null);
  });

  it("[RQUE] holds the declared identity back until the catalog lookup settled", async () => {
    _setDeployedSettingsForTest({ appCatalogUrl: CATALOG_URL });
    let answer: (r: Response) => void = () => {};
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => (answer = resolve))));
    const { result } = renderHook(() => useRequesterIdentity(DECLARED, SVC));
    // Pending: the raw id, nothing the request declared.
    await new Promise((r) => setTimeout(r, 0));
    expect(result.current).toMatchObject({ source: "id", name: "cycle-intelligence", icon: null, purpose: null });
    answer(new Response(JSON.stringify(CATALOG_FILE)));
    await waitFor(() =>
      expect(result.current).toEqual({
        source: "declared",
        name: "Cycle Intelligence",
        icon: { type: "url", value: "https://logos.test/c.png" },
        description: null,
        appId: "cycle-intelligence",
        purpose: "Tracks your cycle",
      }),
    );
  });

  it("[RQUE] a failed catalog lookup settles too", async () => {
    _setDeployedSettingsForTest({ appCatalogUrl: CATALOG_URL });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 500 })));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { result } = renderHook(() => useRequesterIdentity(DECLARED, SVC));
    await waitFor(() => expect(result.current.source).toBe("declared"));
    warn.mockRestore();
  });

  it("[RQUE] no catalog configured: settles at once, without a request", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const { result } = renderHook(() => useRequesterIdentity(DECLARED, SVC));
    await waitFor(() => expect(result.current.source).toBe("declared"));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("[RQUB] the catalog wins: curated name and icon, the declared name, logo and purpose ignored", async () => {
    _setDeployedSettingsForTest({ appCatalogUrl: CATALOG_URL });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(CATALOG_FILE))));
    const { result } = renderHook(() =>
      useRequesterIdentity({ ...DECLARED, requestingAppId: "diary-app" }, SVC),
    );
    await waitFor(() =>
      expect(result.current).toMatchObject({
        source: "catalog",
        name: "Diary Pro",
        icon: { type: "emoji", value: "📓" },
        appId: "diary-app",
        purpose: null,
      }),
    );
  });

  it("[RQUE] a platform change makes the lookup pending again", async () => {
    _setDeployedSettingsForTest({ appCatalogUrl: CATALOG_URL });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(CATALOG_FILE))));
    const { result, rerender } = renderHook(({ svc }) => useRequesterIdentity(DECLARED, svc), {
      initialProps: { svc: SVC },
    });
    await waitFor(() => expect(result.current.source).toBe("declared"));
    // The next platform's catalog never answers: back to the raw id.
    _setDeployedSettingsForTest({ appCatalogUrl: "https://assets.test/other/list.json" });
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    rerender({ svc: "https://other.test/service/info" });
    await waitFor(() => expect(result.current.source).toBe("id"));
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current).toMatchObject({ source: "id", name: "cycle-intelligence", purpose: null });
  });

  it("[RQUC] a declared name that reads as another app's catalog name: the raw id", async () => {
    _setDeployedSettingsForTest({ appCatalogUrl: CATALOG_URL });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(CATALOG_FILE))));
    const { result } = renderHook(() =>
      useRequesterIdentity({ requestingAppId: "evil-app", requesterDisplay: { name: "diary PRO" } }, SVC),
    );
    await new Promise((r) => setTimeout(r, 20));
    await waitFor(() => expect(result.current).toMatchObject({ source: "id", name: "evil-app", icon: null }));
  });

  it("[RQUD] no requesterDisplay (an older core), no id: the id, or the requesting app", async () => {
    const { result } = renderHook(() => useRequesterIdentity({ requestingAppId: "some-app" }, SVC));
    await new Promise((r) => setTimeout(r, 0));
    expect(result.current).toMatchObject({ source: "id", name: "some-app", purpose: null });
    const none = renderHook(() => useRequesterIdentity({ requesterDisplay: { name: "Cycle" } }, SVC));
    await new Promise((r) => setTimeout(r, 0));
    expect(none.result.current).toMatchObject({ source: "none", name: "the requesting app", appId: null });
  });
});
