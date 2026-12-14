/**
 * The decide proof this page holds for an access request it opened.
 *
 * On its first read of a pending request (`GET {pollUrl}`) the page sends
 * `Pryv-Decide-Challenge`, the S256 hash (base64url of SHA-256) of a verifier
 * it keeps. A core that knows the header binds the request to that challenge
 * and says so with `decideChallengeMethod: 'S256'` in the body; from then on
 * the request is decided (`POST {pollUrl}`) only with `Pryv-Decide-Verifier`.
 * The key in the link no longer decides it alone, so a link that leaks after
 * the page opened it (server logs, history, Referer, a shared screen) cannot
 * accept or refuse in the user's place. A core without the feature ignores the
 * header and echoes nothing: the page then decides as before.
 *
 * A decision sends the verifier whenever the page holds one for that poll
 * URL, echo seen or not: when the claim's answer was lost (the read retried
 * without the header) the request may still be bound, and a core that did not
 * bind it ignores the header.
 *
 * The verifier is kept per poll URL (the full URL, and sent to that URL only)
 * in localStorage, with the request's maximum life (1 h), so the flow survives
 * a reload and a password-reset or verification link opened in another tab. It
 * is removed once the request is decided, and expired entries are swept on
 * every call. Without storage it is kept in memory (a reload then meets the
 * claimed-elsewhere answer); without Web Crypto (plain http outside localhost)
 * there is no proof, and the page reads and decides without it.
 */

export const DECIDE_CHALLENGE_HEADER = "Pryv-Decide-Challenge";
export const DECIDE_VERIFIER_HEADER = "Pryv-Decide-Verifier";
/** The only method: the challenge is base64url(SHA-256(verifier)). */
export const DECIDE_CHALLENGE_METHOD = "S256";

/** A read that carried a challenge the request is not bound to (409). */
export const ACCESS_REQUEST_CLAIMED = "access-request-claimed";
/** A decision without the verifier of the challenge the request is bound to (401). */
export const INVALID_DECIDE_VERIFIER = "invalid-decide-verifier";
/** A decision on a request no page claimed, on a core that requires the proof (400). */
export const DECIDE_PROOF_REQUIRED = "decide-proof-required";

/** How long a verifier is kept: the longest life of an access request. */
export const DECIDE_PROOF_TTL_MS = 60 * 60 * 1000;

const STORE_PREFIX = "decide-proof:";
/** RFC 7636 verifier charset and length. */
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;

export interface DecideProof {
  verifier: string;
  challenge: string;
}

interface StoredProof {
  verifier: string;
  expiresAt: number;
}

/** Used when localStorage cannot be: lost with the page. */
const memory = new Map<string, StoredProof>();
/**
 * Poll URLs whose read in this page load echoed the challenge, with the
 * verifier of that challenge: the one a decision sends, even if another tab
 * has since stored its own for the same URL.
 */
const bound = new Map<string, string>();

function keyOf(pollUrl: string): string {
  let url = pollUrl;
  try {
    url = new URL(pollUrl).href;
  } catch {
    // Not a URL: keyed as given (it is fetched as given too).
  }
  return STORE_PREFIX + url;
}

/** The probe's verdict, once per page load (per storage object). */
let probed: { from: unknown; storage: Storage | null } | null = null;

function storage(): Storage | null {
  let s: Storage | undefined;
  try {
    s = globalThis.localStorage;
  } catch {
    s = undefined;
  }
  if (probed != null && probed.from === s) return probed.storage;
  let usable: Storage | null = null;
  if (s != null) {
    try {
      const probe = STORE_PREFIX + "probe";
      s.setItem(probe, "1");
      s.removeItem(probe);
      usable = s;
    } catch {
      usable = null;
    }
  }
  probed = { from: s, storage: usable };
  return usable;
}

function parse(raw: string | null): StoredProof | null {
  if (raw == null) return null;
  try {
    const v = JSON.parse(raw) as Partial<StoredProof> | null;
    if (typeof v?.verifier === "string" && VERIFIER.test(v.verifier) && typeof v.expiresAt === "number") {
      return { verifier: v.verifier, expiresAt: v.expiresAt };
    }
  } catch {
    // Not ours, or damaged: swept below.
  }
  return null;
}

/** Remove expired (and unreadable) entries, from storage and memory. */
function sweep(now: number): void {
  for (const [key, proof] of memory) if (proof.expiresAt <= now) memory.delete(key);
  const s = storage();
  if (s == null) return;
  try {
    const stale: string[] = [];
    for (let i = 0; i < s.length; i++) {
      const key = s.key(i);
      if (key == null || !key.startsWith(STORE_PREFIX)) continue;
      const proof = parse(s.getItem(key));
      if (proof == null || proof.expiresAt <= now) stale.push(key);
    }
    for (const key of stale) s.removeItem(key);
  } catch {
    // Storage went away meanwhile: nothing to sweep.
  }
}

function read(key: string, now: number): StoredProof | null {
  const s = storage();
  let proof: StoredProof | null = null;
  if (s != null) {
    try {
      proof = parse(s.getItem(key));
    } catch {
      proof = null;
    }
  }
  proof ??= memory.get(key) ?? null;
  return proof != null && proof.expiresAt > now ? proof : null;
}

function write(key: string, proof: StoredProof): void {
  const s = storage();
  if (s != null) {
    try {
      s.setItem(key, JSON.stringify(proof));
      return;
    } catch {
      // Full or refused: keep it in memory.
    }
  }
  memory.set(key, proof);
}

function remove(key: string): void {
  memory.delete(key);
  try {
    storage()?.removeItem(key);
  } catch {
    // Nothing stored.
  }
}

function webCrypto(): Crypto | null {
  const c = globalThis.crypto;
  if (c == null || typeof c.getRandomValues !== "function") return null;
  if (c.subtle == null || typeof c.subtle.digest !== "function") return null;
  return c;
}

export function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The S256 challenge of a verifier, or null when Web Crypto is missing or fails. */
export async function challengeOf(verifier: string): Promise<string | null> {
  const c = webCrypto();
  if (c == null) return null;
  try {
    const digest = await c.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    return base64url(new Uint8Array(digest));
  } catch {
    return null;
  }
}

/**
 * The proof for this poll URL: the verifier a read of this page load bound the
 * request to, else the stored one, with its challenge; a new verifier (32
 * random bytes, base64url) stored on first use. Null when Web
 * Crypto is missing or fails: the page then reads without a challenge.
 */
export async function proofFor(pollUrl: string): Promise<DecideProof | null> {
  const c = webCrypto();
  if (c == null) return null;
  const now = Date.now();
  sweep(now);
  const key = keyOf(pollUrl);
  // A read of this page load bound the request to this verifier: read again
  // with its challenge, so one another tab stored since cannot turn the
  // page's own claim into a 409 (see `decisionVerifierFor`, same order).
  const held = bound.get(key);
  if (held != null) {
    const challenge = await challengeOf(held);
    return challenge != null ? { verifier: held, challenge } : null;
  }
  let stored = read(key, now);
  let created = false;
  if (stored == null) {
    try {
      const bytes = new Uint8Array(32);
      c.getRandomValues(bytes);
      stored = { verifier: base64url(bytes), expiresAt: now + DECIDE_PROOF_TTL_MS };
    } catch {
      return null;
    }
    // Stored before the digest is awaited, so a second read started meanwhile
    // finds this verifier rather than making its own.
    write(key, stored);
    created = true;
  }
  const challenge = await challengeOf(stored.verifier);
  if (challenge == null) {
    if (created) remove(key);
    return null;
  }
  return { verifier: stored.verifier, challenge };
}

/** The stored verifier for this poll URL, or null. */
export function verifierFor(pollUrl: string): string | null {
  const now = Date.now();
  sweep(now);
  return read(keyOf(pollUrl), now)?.verifier ?? null;
}

/** Drop the verifier of this poll URL (the request is decided). */
export function forget(pollUrl: string): void {
  const key = keyOf(pollUrl);
  remove(key);
  bound.delete(key);
}

/** The core echoed the challenge of `verifier` for this poll URL: decisions must carry it. */
export function markBound(pollUrl: string, verifier: string): void {
  bound.set(keyOf(pollUrl), verifier);
}

/** Whether a read of this page load bound the request at this poll URL to our challenge. */
export function isBound(pollUrl: string): boolean {
  return bound.has(keyOf(pollUrl));
}

/**
 * The verifier a decision on this poll URL sends: the one a read of this page
 * load was echoed for, else the stored one (a claim whose answer was lost
 * still binds the request; a core that did not bind it ignores the header).
 * Null when there is none.
 */
export function decisionVerifierFor(pollUrl: string): string | null {
  return bound.get(keyOf(pollUrl)) ?? verifierFor(pollUrl);
}

/** Tests: forget what a page load keeps in memory (stands for a reload). */
export function _resetDecideProofMemoryForTest(): void {
  memory.clear();
  bound.clear();
  probed = null;
}
