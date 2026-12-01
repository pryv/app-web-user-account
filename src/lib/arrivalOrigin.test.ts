// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  arrivalOriginOf,
  keyFromPollUrl,
  originAllowed,
  originPattern,
  recordArrival,
  requestKeyOf,
  resetArrivals,
} from "./arrivalOrigin";
import { asOrigins } from "./appCatalog";

/** Make `document.referrer` read `value` (jsdom has no way to set it otherwise). */
function setReferrer(value: string): void {
  Object.defineProperty(document, "referrer", { configurable: true, get: () => value });
}

describe("[ARVE] the arrival origin of an access request", () => {
  beforeEach(() => {
    resetArrivals();
    sessionStorage.clear();
  });
  afterEach(() => {
    Reflect.deleteProperty(document, "referrer");
    vi.restoreAllMocks();
  });

  it("reads document.referrer: absent, this app's own origin, another origin", () => {
    setReferrer("");
    recordArrival("k-none");
    setReferrer(window.location.origin + "/signin?x=1");
    recordArrival("k-self");
    setReferrer("https://app.example.com/start/page?q=1#h");
    recordArrival("k-app");
    expect(arrivalOriginOf("k-none")).toBe("");
    expect(arrivalOriginOf("k-self")).toBe("");
    expect(arrivalOriginOf("k-app")).toBe("https://app.example.com");
    // Not http(s), or not a URL: no origin.
    recordArrival("k-odd", "android-app://com.example/");
    recordArrival("k-bad", "not a url");
    expect(arrivalOriginOf("k-odd")).toBe("");
    expect(arrivalOriginOf("k-bad")).toBe("");
  });

  it("the first arrival wins; another key is recorded on its own; no key records nothing", () => {
    recordArrival("k1", "https://app.example.com/");
    // Back to the same tab later (a sign-in elsewhere, a reload): kept.
    recordArrival("k1", "https://accounts.idp.test/");
    recordArrival("k1", "");
    expect(arrivalOriginOf("k1")).toBe("https://app.example.com");
    expect(sessionStorage.getItem("arrival:k1")).toBe("https://app.example.com");
    recordArrival("k2", "https://evil.test/");
    expect(arrivalOriginOf("k2")).toBe("https://evil.test");
    expect(arrivalOriginOf("k1")).toBe("https://app.example.com");
    // A first arrival with no origin is kept too: a later one cannot upgrade it.
    recordArrival("k3", "");
    recordArrival("k3", "https://app.example.com/");
    expect(arrivalOriginOf("k3")).toBe("");
    recordArrival(null, "https://app.example.com/");
    recordArrival("", "https://app.example.com/");
    expect(arrivalOriginOf(null)).toBeNull();
    expect(arrivalOriginOf("")).toBeNull();
    expect(arrivalOriginOf("never")).toBeNull();
  });

  it("storage unavailable: kept in memory, first arrival still wins", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    recordArrival("k1", "https://app.example.com/x");
    recordArrival("k1", "https://evil.test/");
    expect(arrivalOriginOf("k1")).toBe("https://app.example.com");
  });
});

describe("[ARVH] the request key: the poll state's, else the poll URL's", () => {
  it("reads the last segment after `access/`, decoded; nothing else", () => {
    expect(keyFromPollUrl("https://core.test/reg/access/k1")).toBe("k1");
    expect(keyFromPollUrl("https://reg.test/access/a%2Bb")).toBe("a+b");
    expect(keyFromPollUrl("https://core.test/reg/access/")).toBeNull();
    expect(keyFromPollUrl("https://core.test/reg/other/k1")).toBeNull();
    expect(keyFromPollUrl("https://core.test/reg/access/%E0%A4")).toBeNull();
    expect(keyFromPollUrl("not a url")).toBeNull();
    expect(keyFromPollUrl(null)).toBeNull();
    expect(requestKeyOf({ key: "from-state" }, "https://core.test/reg/access/k1")).toBe("from-state");
    expect(requestKeyOf({}, "https://core.test/reg/access/k1")).toBe("k1");
    expect(requestKeyOf(null, null)).toBeNull();
  });
});

describe("[ARVF] catalog origins: grammar and match", () => {
  it("normalises exact origins and wildcards, refuses the rest", () => {
    expect(originPattern("https://App.Example.com")).toBe("https://app.example.com");
    expect(originPattern("https://app.example.com/")).toBe("https://app.example.com");
    expect(originPattern("https://app.example.com:443")).toBe("https://app.example.com");
    expect(originPattern("https://app.example.com:8443")).toBe("https://app.example.com:8443");
    expect(originPattern("http://localhost:5173")).toBe("http://localhost:5173");
    // Plain http: loopback hosts only.
    expect(originPattern("http://app.localhost:8080")).toBe("http://app.localhost:8080");
    expect(originPattern("http://127.0.0.1:3000")).toBe("http://127.0.0.1:3000");
    expect(originPattern("http://[::1]:3000")).toBe("http://[::1]:3000");
    expect(originPattern("https://*.Example.com")).toBe("https://*.example.com");
    expect(originPattern("https://*.example.com:8443")).toBe("https://*.example.com:8443");
    for (const bad of [
      "http://app.example.com",
      "http://10.0.0.1:8080",
      "http://localhost.evil.test",
      "https://.example.com",
      "https://app.example.com/path",
      "https://app.example.com?x=1",
      "https://app.example.com#x",
      "https://user@app.example.com",
      "https://user:pw@app.example.com",
      "https://*.com",
      "http://*.example.com",
      "https://*.example.com/path",
      "https://a.*.example.com",
      "https://*.1.2.3",
      "ftp://app.example.com",
      "app.example.com",
      "",
      42,
      null,
      "https://" + "a".repeat(300) + ".com",
    ]) {
      expect(originPattern(bad), String(bad)).toBeNull();
    }
  });

  it("matches the exact origin (scheme and port included) and any depth under a wildcard, no look-alike", () => {
    const patterns = asOrigins(["https://app.example.com", "https://*.bridges.test", "http://localhost:5173"]) ?? [];
    expect(originAllowed("https://app.example.com", patterns)).toBe(true);
    expect(originAllowed("https://app.example.com:8443", patterns)).toBe(false);
    expect(originAllowed("http://app.example.com", patterns)).toBe(false);
    expect(originAllowed("https://other.example.com", patterns)).toBe(false);
    expect(originAllowed("https://a.bridges.test", patterns)).toBe(true);
    expect(originAllowed("https://a.b.c.bridges.test", patterns)).toBe(true);
    expect(originAllowed("https://bridges.test", patterns)).toBe(false);
    expect(originAllowed("http://a.bridges.test", patterns)).toBe(false);
    expect(originAllowed("https://a.bridges.test:8443", patterns)).toBe(false);
    expect(originAllowed("https://evil-bridges.test", patterns)).toBe(false);
    expect(originAllowed("https://bridges.test.evil.net", patterns)).toBe(false);
    expect(originAllowed("https://app.example.com.evil.net", patterns)).toBe(false);
    expect(originAllowed("https://evil-example.com", asOrigins(["https://*.example.com"]) ?? [])).toBe(false);
    expect(originAllowed("http://localhost:5173", patterns)).toBe(true);
    // An empty label above the base never matches.
    expect(originAllowed("https://.bridges.test", patterns)).toBe(false);
    expect(originAllowed("https://a..bridges.test", patterns)).toBe(false);
    expect(originAllowed("", patterns)).toBe(false);
    expect(originAllowed(null, patterns)).toBe(false);
  });

  it("asOrigins: not an array is no origins; an invalid item dropped alone; the 33rd item dropped", () => {
    expect(asOrigins(undefined)).toBeUndefined();
    expect(asOrigins("https://app.example.com")).toBeUndefined();
    expect(asOrigins(["https://app.example.com/x", "https://ok.example.com", 7])).toEqual(["https://ok.example.com"]);
    const many = Array.from({ length: 33 }, (_, i) => `https://a${i}.example.com`);
    const kept = asOrigins(many) ?? [];
    expect(kept).toHaveLength(32);
    expect(kept).not.toContain("https://a32.example.com");
  });
});
