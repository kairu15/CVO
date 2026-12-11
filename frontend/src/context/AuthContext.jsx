import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { authApi } from "../api/authApi";
import { setForbiddenHandler, setUnauthorizedHandler } from "../api/client";
import { queryClient } from "../api/queries";
import { markDashboardEntrance } from "../lib/dashboardEntrance";
import { NOTICE_SESSION_EXPIRED, setSessionNotice } from "../lib/sessionNotice";
import { resetSearchHistory, setSearchHistoryUser } from "../lib/searchHistoryStore";

const AuthContext = createContext(null);

/**
 * Last-known session user, kept in localStorage.
 *
 * localStorage (not sessionStorage) on purpose: field staff relaunch the
 * installed PWA days later, sometimes entirely offline, and the session must
 * survive that. It is only the identity snapshot — the server still authorizes
 * every request — and it is cleared on logout and on a real 401.
 */
export const USER_STORAGE_KEY = "cvo.auth.user";

function readStoredUser() {
  try {
    const raw = localStorage.getItem(USER_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    // Unavailable storage (private browsing) or corrupt JSON: treat as guest.
    return null;
  }
}

function persistUser(user) {
  try {
    if (user) localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
    else localStorage.removeItem(USER_STORAGE_KEY);
  } catch {
    // Storage unavailable — the in-memory session still works this page load.
  }
}

/**
 * A request that never reached the server: the device is offline or the API is
 * unreachable (axios rejects without a `response`). Distinct from a real 401:
 * offline must NOT be treated as "your session ended", or a reload in the
 * field would sign the technician out and hide everything they queued.
 */
function isOfflineError(error) {
  return !error?.response;
}

/**
 * Ask the API who the caller is, without a 401 for a guest.
 *
 * `/session` always answers 200 (user or null). Older test doubles and any
 * older API build that lacks it fall back to `/user`, preserving the exact
 * previous behaviour there.
 */
function probeSession() {
  return typeof authApi.fetchSession === "function"
    ? authApi.fetchSession()
    : authApi.fetchUser();
}

/**
 * Wipe every trace of the previous session from the browser: the signed-in
 * user, the persisted snapshot and the React Query cache. Without the cache
 * clear, a stale dashboard payload can be served from memory to the next user
 * of a shared machine.
 */
function clearSession(setUser) {
  setUser(null);
  persistUser(null);
  queryClient.clear();
  // The search history belongs to the account that just left: drop the local
  // copy so the next person on this machine never sees their recent terms.
  resetSearchHistory();
}

export function AuthProvider({ children }) {
  // Seed from the last-known snapshot so an offline reload/relaunch renders
  // the dashboard instead of bouncing to /login — the fetch below revalidates
  // it as soon as the API is reachable again.
  const [user, setUser] = useState(readStoredUser);
  const [loading, setLoading] = useState(true);

  // Read inside the 401 handler without making it depend on `user`, so the
  // handler is registered once and never re-bound mid-session.
  const userRef = useRef(null);

  useEffect(() => {
    userRef.current = user;
    // The search-history store follows the session: signing in loads this
    // account's own terms, and signing out forgets them.
    setSearchHistoryUser(user?.id ?? null);
  }, [user]);

  // Any 401 anywhere in the app clears the auth state. If the app believed it
  // had a session, record why so the login screen can say the session expired
  // (a guest's first fetchUser 401 must stay silent).
  useEffect(() => {
    setUnauthorizedHandler(() => {
      // `userRef` updates in an effect; the persisted snapshot is written in
      // the same turn the fresh user is received. Read both so an immediate
      // 401 cannot race that effect and lose the session-expired notice.
      if (userRef.current || readStoredUser()) setSessionNotice(NOTICE_SESSION_EXPIRED);

      clearSession(setUser);
    });
  }, []);

  // Restore the session from the Sanctum cookie on first load. Uses the
  // guest-safe /session probe (200 + null) instead of /user so an anonymous
  // visit does not log a 401. A failed call only signs the user out when the
  // SERVER rejected it; a transport failure keeps the cached identity for
  // offline work.
  useEffect(() => {
    probeSession()
      .then((fresh) => {
        if (fresh) {
          persistUser(fresh);
          setUser(fresh);
        } else {
          // The server says there is no session: drop a stale snapshot.
          clearSession(setUser);
        }
      })
      .catch((error) => {
        if (isOfflineError(error)) return;
        clearSession(setUser);
      })
      .finally(() => setLoading(false));
  }, []);

  // Back/forward-cache restore: the page comes back frozen from history, so
  // React mounts do not re-run and the session is never re-checked. Re-validate
  // here and drop the user if the server no longer honors it.
  useEffect(() => {
    function onPageShow(event) {
      if (!event.persisted) return;

      probeSession()
        .then((fresh) => {
          if (!fresh) {
            clearSession(setUser);
            return;
          }
          persistUser(fresh);
          setUser(fresh);
        })
        .catch((error) => {
          // Re-validate against the server; a network blip must not log out.
          if (!isOfflineError(error)) clearSession(setUser);
        });
    }

    window.addEventListener("pageshow", onPageShow);

    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  const login = useCallback(async (identifier, password, remember = false) => {
    const fresh = await authApi.login({ identifier, password, remember });
    // A different account may have used this browser before this sign-in; the
    // previous person's history is already gone (clearSession), but reset here
    // too so a replaced session can never inherit it.
    resetSearchHistory();
    persistUser(fresh);
    setUser(fresh);
    // Arm the one-time dashboard entrance. Only a successful sign-in sets it,
    // so a page refresh or a direct dashboard URL never replays the animation.
    markDashboardEntrance();
  }, []);

  /**
   * Re-pull the session user — the header/menu should reflect profile edits
   * without a sign-out/sign-in cycle. A failed fetch (expired session)
   * clears the user, same as the 401 interceptor.
   */
  const refreshUser = useCallback(async () => {
    try {
      const fresh = await authApi.fetchUser();
      persistUser(fresh);
      setUser(fresh);
      return fresh;
    } catch (error) {
      // Keep the cached identity when the failure is only a dead connection.
      if (!isOfflineError(error)) clearSession(setUser);
      return null;
    }
  }, []);

  // A grant may have changed in another tab, another admin's session or the
  // Roles page itself. Re-read the capability list when the tab becomes active
  // again; a timer would add steady traffic for a rare change.
  useEffect(() => {
    if (!user?.id) return undefined;

    let lastRefresh = 0;
    const revalidate = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastRefresh < 60_000) return;
      lastRefresh = Date.now();
      refreshUser();
    };

    window.addEventListener("focus", revalidate);
    document.addEventListener("visibilitychange", revalidate);

    return () => {
      window.removeEventListener("focus", revalidate);
      document.removeEventListener("visibilitychange", revalidate);
    };
  }, [user?.id, refreshUser]);

  // A 403 is also a freshness signal: refresh the locally cached capability
  // list so the sidebar/routes stop offering an action the server just
  // refused. Throttled so a page with several parallel requests makes one
  // /user call, not one per failure.
  useEffect(() => {
    let lastRefresh = 0;

    setForbiddenHandler(() => {
      if (!userRef.current) return undefined;
      if (Date.now() - lastRefresh < 30_000) return undefined;
      lastRefresh = Date.now();
      // Returning the promise keeps the handler awaitable (tests, and any
      // future caller that wants to sequence work after the refresh). The
      // HTTP interceptor ignores the return value.
      return refreshUser();
    });

    return () => setForbiddenHandler(null);
  }, [refreshUser]);

  /**
   * Sign out. The local session is cleared no matter what the server says — a
   * failed revocation call must never trap the user on a dead page. The result
   * lets the confirmation dialog distinguish a fully confirmed logout from a
   * local-only one without pretending the server call succeeded.
   *
   * @returns {Promise<{ok: boolean, serverError: Error|null}>}
   */
  const logout = useCallback(async () => {
    let serverError = null;

    try {
      await authApi.logout();
    } catch (error) {
      // A 401 means the server session was already gone; that is a completed
      // logout, not a revocation failure worth alarming the reader about.
      if (error?.response?.status !== 401) serverError = error;
    } finally {
      clearSession(setUser);
    }

    return { ok: !serverError, serverError };
  }, []);

  /**
   * Drop the local session WITHOUT calling the server. Used when an endpoint
   * has already revoked this session server-side ("log out of all devices"),
   * where a follow-up /logout call would just 401 and trip the expired notice.
   */
  const logoutLocal = useCallback(() => {
    clearSession(setUser);
  }, []);

  const value = useMemo(
    () => ({
      user,
      loading,
      isAuthenticated: Boolean(user),
      login,
      refreshUser,
      logout,
      logoutLocal,
    }),
    [user, loading, login, refreshUser, logout, logoutLocal],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}

/**
 * The session when there is one, `null` otherwise — for presentational pieces
 * (a greeting line, an initials avatar) that must also render in isolation.
 */
export function useAuthOptional() {
  return useContext(AuthContext);
}

