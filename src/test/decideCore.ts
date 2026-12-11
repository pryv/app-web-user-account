import {
  ACCESS_REQUEST_CLAIMED,
  DECIDE_CHALLENGE_HEADER,
  DECIDE_PROOF_REQUIRED,
  DECIDE_VERIFIER_HEADER,
  INVALID_DECIDE_VERIFIER,
  challengeOf,
} from "../lib/decideProof";

/**
 * A stand-in for a core's access-request routes, answering one pending
 * request at `pollUrl` as the decide-proof contract states it:
 *
 *   - GET with `Pryv-Decide-Challenge` on a pending request: the first one
 *     binds it (body + `decideChallengeMethod: 'S256'`), the same one again is
 *     echoed, another one is `409 access-request-claimed`; a malformed one is
 *     `400 invalid-parameters`. Without the header: the body as before.
 *   - POST on a bound request: without the verifier of its challenge,
 *     `401 invalid-decide-verifier`, the request left pending; on an unbound
 *     one with `requireProof`, `400 decide-proof-required`.
 *   - A decision: ACCEPTED answers 200, REFUSED / ERROR answer 403 with the
 *     decided state (`{ status, reasonId, message }`); the same decision
 *     again gets the same answer, another one 409. A read of a decided
 *     request answers the same code and body (the header ignored).
 *
 * `knowsProof: false` is a core from before the feature: headers ignored,
 * nothing echoed. Any other URL answers `serviceInfo` when it is listed,
 * else 404.
 */
export interface MockDecideCore {
  fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  /** The challenge the request is bound to, null while unclaimed. */
  claimed: () => string | null;
  /** The request's status (NEED_SIGNIN until decided). */
  status: () => string;
  reads: Array<{ url: string; challenge: string | null }>;
  posts: Array<{ url: string; verifier: string | null; status: unknown; answer: number }>;
}

const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

export function mockDecideCore(opts: {
  pollUrl: string;
  pending: Record<string, unknown>;
  knowsProof?: boolean;
  requireProof?: boolean;
  serviceInfo?: Record<string, unknown>;
}): MockDecideCore {
  const knowsProof = opts.knowsProof ?? true;
  let claimed: string | null = null;
  let status = "NEED_SIGNIN";
  let decided: { code: number; body: Record<string, unknown> } | null = null;
  const reads: MockDecideCore["reads"] = [];
  const posts: MockDecideCore["posts"] = [];

  async function handle(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = String(input);
    const headers = new Headers(init?.headers);
    const bare = url.split("?")[0];
    if (bare !== opts.pollUrl) {
      if (opts.serviceInfo != null && url in opts.serviceInfo) return json(200, opts.serviceInfo[url]);
      return json(404, { error: { id: "unknown-resource" } });
    }
    if ((init?.method ?? "GET") === "GET") {
      const challenge = headers.get(DECIDE_CHALLENGE_HEADER);
      reads.push({ url, challenge });
      if (decided != null) return json(decided.code, decided.body);
      if (!knowsProof || challenge == null) return json(201, { ...opts.pending, status });
      if (!CHALLENGE.test(challenge)) {
        return json(400, { error: { id: "invalid-parameters", data: { param: DECIDE_CHALLENGE_HEADER } } });
      }
      if (claimed != null && claimed !== challenge) {
        return json(409, {
          error: { id: ACCESS_REQUEST_CLAIMED, message: "This access request was already opened by another auth page session." },
        });
      }
      claimed = challenge;
      return json(201, { ...opts.pending, status, decideChallengeMethod: "S256" });
    }
    const verifier = headers.get(DECIDE_VERIFIER_HEADER);
    const body = JSON.parse(String(init?.body ?? "{}")) as { status?: unknown; reasonId?: unknown; message?: unknown };
    const answer = async (): Promise<Response> => {
      if (knowsProof && claimed != null) {
        const ok = verifier != null && (await challengeOf(verifier)) === claimed;
        if (!ok) {
          return json(401, {
            error: { id: INVALID_DECIDE_VERIFIER, message: "This access request can only be decided by the auth page session that opened it." },
          });
        }
      } else if (knowsProof && opts.requireProof) {
        return json(400, { error: { id: DECIDE_PROOF_REQUIRED, data: { param: DECIDE_CHALLENGE_HEADER } } });
      }
      if (decided != null) {
        return body.status === status
          ? json(decided.code, decided.body)
          : json(409, {
            error: { id: "invalid-operation", message: "This access request was already decided (" + status + ").", data: { status } },
          });
      }
      status = String(body.status);
      // As the core: ACCEPTED 200; REFUSED / ERROR 403 with the decided state.
      decided = status === "ACCEPTED"
        ? { code: 200, body: { status } }
        : { code: 403, body: { status, reasonId: body.reasonId, message: body.message } };
      return json(decided.code, decided.body);
    };
    const res = await answer();
    posts.push({ url, verifier, status: body.status, answer: res.status });
    return res;
  }

  return { fetch: handle, claimed: () => claimed, status: () => status, reads, posts };
}
