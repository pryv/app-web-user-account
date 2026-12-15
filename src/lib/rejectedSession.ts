import { startTransition, useCallback, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { isSessionRejected } from "./sessionErrors";
import { signinPath } from "./sessionPaths";
import { useSession } from "./useSession";

/**
 * Drop a stored session the platform no longer accepts, and send the visitor
 * to sign in.
 *
 * A stored token dies when a sign-in with the same app id elsewhere replaces
 * it on its access, or when it is revoked. The page still looks signed in
 * until a call says otherwise; this hook turns that answer into a sign-in
 * that comes back to the page asked for (`returnTo`) and keeps the entry
 * link's params (`backUrl`, `backLabel`, the platform).
 *
 * Returns a function taking a caught error: when `isSessionRejected` accepts
 * it, the visitor is sent to `/signin` and the session is dropped (in that
 * order, as signing out does, so the account guard does not bounce first with
 * the platform already forgotten), and it returns true. Any other error (a
 * network failure, a 5xx, a suspended account, which has its own screen)
 * keeps the session and returns false. The function is stable across renders
 * and reads the current location when called.
 */
export function useDropRejectedSession(): (err: unknown) => boolean {
  const { setConnection } = useSession();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const latest = useRef({ setConnection, pathname, search, navigate });
  useEffect(() => {
    latest.current = { setConnection, pathname, search, navigate };
  });
  return useCallback((err: unknown) => {
    if (!isSessionRejected(err)) return false;
    const current = latest.current;
    current.navigate(signinPath(current.search, current.pathname + current.search), { replace: true });
    // The router applies a navigation as a transition: drop the session in
    // one too, so both land in the same render. Done plainly, it would render
    // first and the account guard would bounce with the platform forgotten.
    startTransition(() => current.setConnection(null));
    return true;
  }, []);
}
