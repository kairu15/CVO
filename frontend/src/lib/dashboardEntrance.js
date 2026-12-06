/**
 * One-shot marker for the post-sign-in dashboard entrance.
 *
 * The flag lives in sessionStorage (not localStorage) so it dies with the tab
 * and never replays days later, and AuthContext only writes it after a
 * SUCCESSFUL login. DashboardLayout consumes it once, so a refresh or a direct
 * dashboard URL does not replay the animation.
 */
const KEY = "cvo.dashboard.enter";

/** Called by AuthContext after login succeeds. */
export function markDashboardEntrance() {
  try {
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    // Storage blocked (private mode): simply skip the entrance.
  }
}

/**
 * @returns {boolean} true when this mount is the first render after a sign-in
 *   (and the marker is fresh). Removes the marker.
 */
export function consumeDashboardEntrance() {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return false;

    // A marker older than 15 seconds is stale (e.g. a tab restored from
    // history); it must not surprise the user with an entrance later.
    const fresh = Date.now() - Number(raw) < 15_000;
    sessionStorage.removeItem(KEY);
    return fresh;
  } catch {
    return false;
  }
}
