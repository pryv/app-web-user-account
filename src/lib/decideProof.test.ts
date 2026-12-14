// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { webcrypto } from "node:crypto";
import {
  DECIDE_PROOF_TTL_MS,
  _resetDecideProofMemoryForTest,
  challengeOf,
  forget,
  isBound,
  markBound,
  proofFor,
  verifierFor,
} from "./decideProof";

/**
 * The verifier the auth page keeps for a request it opened, and the challenge
 * it claims the request with. Pinned: the RFC 7636 S256 transform, one
 * verifier per poll URL kept across a reload for the request's life, the
 * sweep of expired entries, and the two fallbacks (no storage: memory; no Web
 * Crypto: no proof at all).
 */

const POLL = "https://core.test/reg/access/k1";
const OTHER = "https://core.test/reg/access/k2";
const B64URL_43 = /^[A-Za-z0-9_-]{43}$/;

function storedKeys(): string[] {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i) as string);
  return keys.filter((k) => k.startsWith("decide-proof:"));
}

describe("[DPRF] decide proof: verifier, challenge, storage", () => {
  beforeEach(() => {
    // The Web Crypto of the platform, whatever the test DOM offers.
    vi.stubGlobal("crypto", webcrypto);
    localStorage.clear();
    _resetDecideProofMemoryForTest();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    localStorage.clear();
    _resetDecideProofMemoryForTest();
  });

  it("[DPR1] a verifier is 32 random bytes in base64url (43 characters), its challenge the S256 of it", async () => {
    const proof = await proofFor(POLL);
    expect(proof).not.toBe(null);
    expect(proof!.verifier).toMatch(B64URL_43);
    expect(proof!.challenge).toMatch(B64URL_43);
    expect(proof!.challenge).not.toBe(proof!.verifier);
    expect(await challengeOf(proof!.verifier)).toBe(proof!.challenge);
  });

  it("[DPR2] the challenge transform is RFC 7636's (appendix B vector)", async () => {
    expect(await challengeOf("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
  });

  it("[DPR3] one verifier per poll URL, kept in localStorage for the request's life and across a reload", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-11T10:00:00Z"));
    const first = await proofFor(POLL);
    _resetDecideProofMemoryForTest(); // a reload: memory gone, storage kept
    const again = await proofFor(POLL);
    expect(again).toEqual(first);
    expect(verifierFor(POLL)).toBe(first!.verifier);
    const other = await proofFor(OTHER);
    expect(other!.verifier).not.toBe(first!.verifier);

    expect(storedKeys().sort()).toEqual(["decide-proof:" + POLL, "decide-proof:" + OTHER]);
    const stored = JSON.parse(localStorage.getItem("decide-proof:" + POLL) as string);
    expect(stored).toEqual({ verifier: first!.verifier, expiresAt: Date.now() + DECIDE_PROOF_TTL_MS });
    expect(DECIDE_PROOF_TTL_MS).toBe(60 * 60 * 1000);
  });

  it("[DPR4] expired entries are swept on any call, other storage keys untouched", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-11T10:00:00Z"));
    const first = await proofFor(POLL);
    localStorage.setItem("decide-proof:https://core.test/reg/access/broken", "not json");
    localStorage.setItem("pryv-other-key", "kept");

    vi.setSystemTime(Date.now() + DECIDE_PROOF_TTL_MS - 1);
    expect(verifierFor(POLL)).toBe(first!.verifier);
    // The damaged entry went with the first sweep.
    expect(storedKeys()).toEqual(["decide-proof:" + POLL]);

    vi.setSystemTime(Date.now() + 2);
    // A call for another request sweeps this one.
    await proofFor(OTHER);
    expect(storedKeys()).toEqual(["decide-proof:" + OTHER]);
    expect(verifierFor(POLL)).toBe(null);
    // A new proof for the expired request is a new verifier.
    expect((await proofFor(POLL))!.verifier).not.toBe(first!.verifier);
    expect(localStorage.getItem("pryv-other-key")).toBe("kept");
  });

  it("[DPR5] forget drops the verifier and the binding of that poll URL only", async () => {
    const first = await proofFor(POLL);
    const other = await proofFor(OTHER);
    markBound(POLL, first!.verifier);
    markBound(OTHER, other!.verifier);
    forget(POLL);
    expect(verifierFor(POLL)).toBe(null);
    expect(isBound(POLL)).toBe(false);
    expect(storedKeys()).toEqual(["decide-proof:" + OTHER]);
    expect(verifierFor(OTHER)).toBe(other!.verifier);
    expect(isBound(OTHER)).toBe(true);
  });

  it("[DPRB] once a read bound the request, the proof is that verifier's, whatever another tab stored since", async () => {
    const first = await proofFor(POLL);
    markBound(POLL, first!.verifier);
    // Another tab stored its own verifier for the same poll URL.
    const otherTabs = "y".repeat(43);
    localStorage.setItem("decide-proof:" + POLL, JSON.stringify({ verifier: otherTabs, expiresAt: Date.now() + 60_000 }));
    expect(await proofFor(POLL)).toEqual(first);
    // A reload: no binding any more, the stored one is read.
    _resetDecideProofMemoryForTest();
    expect((await proofFor(POLL))!.verifier).toBe(otherTabs);
  });

  it("[DPR6] without storage the verifier is kept in memory, and a reload loses it", async () => {
    vi.stubGlobal("localStorage", {
      get length(): number {
        throw new Error("SecurityError");
      },
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("SecurityError");
      },
      removeItem: () => {
        throw new Error("SecurityError");
      },
      key: () => {
        throw new Error("SecurityError");
      },
    });
    const first = await proofFor(POLL);
    expect(first).not.toBe(null);
    expect((await proofFor(POLL))!.verifier).toBe(first!.verifier);
    expect(verifierFor(POLL)).toBe(first!.verifier);
    _resetDecideProofMemoryForTest();
    expect(verifierFor(POLL)).toBe(null);
    expect((await proofFor(POLL))!.verifier).not.toBe(first!.verifier);
  });

  it("[DPR7] without Web Crypto, or when the digest fails, there is no proof and nothing is stored", async () => {
    vi.stubGlobal("crypto", undefined);
    expect(await proofFor(POLL)).toBe(null);
    vi.stubGlobal("crypto", { getRandomValues: webcrypto.getRandomValues.bind(webcrypto) });
    expect(await proofFor(POLL)).toBe(null);
    vi.stubGlobal("crypto", {
      getRandomValues: webcrypto.getRandomValues.bind(webcrypto),
      subtle: {
        digest: async () => {
          throw new Error("NotSupportedError");
        },
      },
    });
    expect(await proofFor(POLL)).toBe(null);
    expect(storedKeys()).toEqual([]);
    expect(verifierFor(POLL)).toBe(null);
  });

  it("[DPR8] the poll URL is the key as a URL: the same request spelled the same way shares it, another host does not", async () => {
    const proof = await proofFor(POLL);
    expect(verifierFor("https://CORE.test/reg/access/k1")).toBe(proof!.verifier);
    expect(verifierFor("https://core.test.evil.example/reg/access/k1")).toBe(null);
    expect(verifierFor("https://core.test/reg/access/k1?x=1")).toBe(null);
  });
});
