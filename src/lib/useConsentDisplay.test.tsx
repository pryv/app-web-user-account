// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, waitFor, cleanup, act } from "@testing-library/react";

const ext = vi.hoisted(() => ({ loadStreamLabels: vi.fn() }));
vi.mock("../extensions/streamLabels", () => ext);

import { useRequestingApp, useRequesterIdentity, useStreamLabels } from "./useConsentDisplay";
import { resetStreamLabels } from "./streamLabels";
import { getAppCatalog, resetAppCatalog } from "./appCatalog";
import { recordArrival, resetArrivals } from "./arrivalOrigin";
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
    apps: [
      { id: "diary-app", name: "Diary Pro", icon: { type: "emoji", value: "📓" }, origins: ["https://diary.test"] },
      { id: "notes-app", name: "Notes Plus", icon: { type: "emoji", value: "🗒" } },
      { id: "bridge-app", name: "Bridge", origins: ["https://*.bridges.test"] },
    ],
  };
  const DECLARED = {
    requestingAppId: "cycle-intelligence",
    requesterDisplay: { name: "Cycle Intelligence", logoUri: "https://logos.test/c.png", purpose: "Tracks your cycle" },
  };

  beforeEach(() => {
    resetAppCatalog();
    resetArrivals();
    sessionStorage.clear();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    _setDeployedSettingsForTest(null);
  });

  /** The hook's identity for `state` once the catalog lookup settled. */
  async function settled(state: Parameters<typeof useRequesterIdentity>[0]) {
    _setDeployedSettingsForTest({ appCatalogUrl: CATALOG_URL });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(CATALOG_FILE))));
    vi.spyOn(console, "info").mockImplementation(() => {});
    const { result } = renderHook(() => useRequesterIdentity(state, SVC));
    // The hook's own lookup (memoised): its answer reached the hook first.
    await act(async () => {
      await getAppCatalog(SVC);
    });
    return result.current;
  }

  it("[ARVA] a catalogued id opened from one of its origins: the catalog's name and icon, no purpose", async () => {
    recordArrival("k1", "https://diary.test/app/page?x=1");
    const identity = await settled({ ...DECLARED, key: "k1", requestingAppId: "diary-app" });
    expect(identity).toEqual({
      source: "catalog",
      name: "Diary Pro",
      icon: { type: "emoji", value: "📓" },
      description: null,
      appId: "diary-app",
      purpose: null,
    });
  });

  it("[ARVB] the same entry opened with no referrer, from another origin or from this app: the raw id", async () => {
    for (const [key, referrer] of [
      ["k-none", ""],
      ["k-other", "https://evil.test/phish"],
      ["k-self", window.location.origin + "/auth"],
    ]) {
      recordArrival(key, referrer);
      const identity = await settled({ key, requestingAppId: "diary-app" });
      expect(identity).toEqual({
        source: "id",
        name: "diary-app",
        icon: null,
        description: null,
        appId: "diary-app",
        purpose: null,
      });
      cleanup();
    }
    // Never recorded (a key the page did not see): the raw id too.
    expect(await settled({ key: "k-unknown", requestingAppId: "diary-app" })).toMatchObject({ source: "id" });
    expect(console.info).toHaveBeenCalledWith(
      '[appCatalog] "diary-app" is listed but not shown by name: arrival origin not confirmed',
    );
  });

  it("[ARVF] a wildcard entry: any host under the base is vouched, the base and look-alikes are not", async () => {
    recordArrival("k-deep", "https://a.b.bridges.test/start");
    expect(await settled({ key: "k-deep", requestingAppId: "bridge-app" })).toMatchObject({
      source: "catalog",
      name: "Bridge",
    });
    cleanup();
    for (const [key, referrer] of [
      ["k-base", "https://bridges.test/"],
      ["k-look", "https://evil-bridges.test/"],
      ["k-http", "http://a.bridges.test/"],
    ]) {
      recordArrival(key, referrer);
      expect(await settled({ key, requestingAppId: "bridge-app" })).toMatchObject({ source: "id", name: "bridge-app" });
      cleanup();
    }
  });

  it("[ARVH] a poll state without `key`: the key at the end of the poll URL is read", async () => {
    recordArrival("k1", "https://diary.test/");
    _setDeployedSettingsForTest({ appCatalogUrl: CATALOG_URL });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(CATALOG_FILE))));
    const { result } = renderHook(() =>
      useRequesterIdentity({ requestingAppId: "diary-app" }, SVC, "https://core.test/reg/access/k1"),
    );
    await waitFor(() => expect(result.current).toMatchObject({ source: "catalog", name: "Diary Pro" }));
    cleanup();
    // The poll state's own key wins over the poll URL's.
    recordArrival("k2", "https://evil.test/");
    expect(
      await settled({ key: "k2", requestingAppId: "diary-app" }),
    ).toMatchObject({ source: "id" });
  });

  it("[ARVB] the integrator notice is logged once per request and app, not on every recompute", async () => {
    recordArrival("k-log", "https://evil.test/");
    _setDeployedSettingsForTest({ appCatalogUrl: CATALOG_URL });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(CATALOG_FILE))));
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const { result, rerender } = renderHook(({ display }) =>
      useRequesterIdentity({ key: "k-log", requestingAppId: "diary-app", requesterDisplay: display }, SVC), {
      initialProps: { display: { name: "One" } as unknown },
    });
    await waitFor(() => expect(result.current.name).toBe("One"));
    rerender({ display: { name: "Two" } });
    await waitFor(() => expect(result.current.name).toBe("Two"));
    expect(info.mock.calls.filter(([m]) => String(m).includes('"diary-app" is listed'))).toHaveLength(1);
  });

  it("[ARVC] an entry without origins: the raw id, whatever the referrer; the purpose as on the id tier", async () => {
    recordArrival("k1", "https://notes.test/");
    const identity = await settled({
      key: "k1",
      requestingAppId: "notes-app",
      requesterDisplay: { name: "Totally Different", purpose: "Keeps notes" },
    });
    // A declared name other than a catalog name: the declared tier, with its note.
    expect(identity).toMatchObject({ source: "declared", name: "Totally Different", purpose: "Keeps notes" });
    cleanup();
    expect(await settled({ key: "k1", requestingAppId: "notes-app" })).toMatchObject({
      source: "id",
      name: "notes-app",
      icon: null,
    });
  });

  it("[ARVD] an unvouched catalogued id declaring its own catalog name (or a variant): the raw id; another name: declared", async () => {
    recordArrival("k1", "https://evil.test/");
    for (const name of ["Diary Pro", "díary-PRO"]) {
      expect(
        await settled({ key: "k1", requestingAppId: "diary-app", requesterDisplay: { name, purpose: "Sign in again" } }),
      ).toMatchObject({ source: "id", name: "diary-app", icon: null, purpose: "Sign in again" });
      cleanup();
    }
    expect(
      await settled({ key: "k1", requestingAppId: "diary-app", requesterDisplay: { name: "Cycle Intelligence" } }),
    ).toMatchObject({ source: "declared", name: "Cycle Intelligence", appId: "diary-app" });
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
    // Opened from the app's own origin, which its entry lists.
    recordArrival("k1", "https://diary.test/");
    const { result } = renderHook(() =>
      useRequesterIdentity({ ...DECLARED, key: "k1", requestingAppId: "diary-app" }, SVC),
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
