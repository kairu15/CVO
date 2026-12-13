import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { getRole, roleFromPath, roleLabel } from "../config/roles";
import { DashboardHeader } from "./DashboardHeader";
import { DashboardSidebar } from "./DashboardSidebar";
import { IdleSessionGuard } from "./IdleSessionGuard";
import { OfflineBanner } from "./OfflineBanner";
import { Icon } from "./Icons";
import { PageMeta } from "./PageMeta";
import { SkeletonList } from "./Skeleton";
import { useSiteConfig } from "../hooks/useSiteConfig";
import { usePresenceHeartbeat } from "../hooks/usePresenceHeartbeat";
import { consumeDashboardEntrance } from "../lib/dashboardEntrance";

/** Desktop rail width preference. Absent means expanded. */
const COLLAPSED_KEY = "cvo.sidebarCollapsed";

/** Matches the drawer's exit animation in index.css. */
const DRAWER_EXIT_MS = 180;

/** How long the post-sign-in cover/reveal runs (matches index.css). */
const DASHBOARD_ENTRANCE_MS = 1900;

/** Timestamp of the last consumed entrance, for StrictMode's double mount. */
let entranceConsumedAt = 0;

function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false; // storage blocked (private mode) — start expanded
  }
}

/**
 * Shared shell for every role dashboard: role-conditional sidebar, top header
 * and a content area. Only the sidebar contents and header label change
 * between roles, which keeps the dashboards feeling like one system.
 *
 * The shell describes the dashboard being *viewed* rather than the user's own
 * role, because an all access account can be looking at any of them.
 *
 * Two navigation modes, split at `lg` (1024px):
 *  - Desktop/landscape tablet: a fixed rail that the user can collapse to
 *    icons only. The choice persists in localStorage and the content column
 *    eases between the two widths, so nothing jumps or overlaps.
 *  - Phone/portrait tablet: an off-canvas drawer. It is hidden until the
 *    header's menu button opens it, carries the FULL labelled navigation, and
 *    closes on a link, the backdrop, the close button or Escape. Background
 *    scrolling is locked while it is open.
 *
 * The collapsed state is deliberately desktop-only: the drawer always renders
 * expanded, because an icon-only rail is a poor primary navigation on a phone.
 */
export function DashboardLayout() {
  const { user } = useAuth();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerClosing, setDrawerClosing] = useState(false);
  const [entering, setEntering] = useState(false);
  const closingRef = useRef(false);
  const closeTimer = useRef(null);
  const openedPath = useRef(null);

  // The admin-configured inactivity window (System Settings → Session). Null
  // until the public site config loads, in which case the guard keeps its own
  // shipped default — passing undefined, not null, is what selects that
  // default.
  const { idleMinutes } = useSiteConfig();

  // Post-sign-in cover + circular reveal. AuthContext arms the one-shot flag
  // only after a successful sign-in; consuming it here means a refresh, a
  // direct dashboard URL or a later navigation never replays the animation.
  // The `entranceConsumedAt` window lets React StrictMode's intentional
  // remount re-arm the timer without ever replaying on a real remount.
  useEffect(() => {
    const fresh = consumeDashboardEntrance();
    const strictModeReplay =
      !fresh && Date.now() - entranceConsumedAt < 1_000;

    if (!fresh && !strictModeReplay) return undefined;
    if (fresh) entranceConsumedAt = Date.now();

    // Respect the OS setting: no cover, no reveal, no stagger.
    if (
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return undefined;
    }

    setEntering(true);
    const timer = window.setTimeout(
      () => setEntering(false),
      DASHBOARD_ENTRANCE_MS,
    );
    return () => window.clearTimeout(timer);
  }, []);

  // "Still here" heartbeat for the admin's Online badge. Mounted in the
  // authenticated shell, so it starts after sign-in and stops on sign-out
  // (`user` becomes null) without any other wiring.
  usePresenceHeartbeat(Boolean(user));

  // Persist the rail preference across reloads. Best-effort: private mode may
  // block storage without breaking the toggle for this session.
  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSED_KEY, collapsed ? "1" : "0");
    } catch {
      // ignore
    }
  }, [collapsed]);

  const openDrawer = useCallback(() => {
    window.clearTimeout(closeTimer.current);
    closingRef.current = false;
    setDrawerClosing(false);
    openedPath.current = location.pathname;
    setDrawerOpen(true);
  }, [location.pathname]);

  const closeDrawer = useCallback(
    (animated = true) => {
      if (closingRef.current) return;

      if (!animated) {
        setDrawerOpen(false);
        setDrawerClosing(false);
        return;
      }

      closingRef.current = true;
      setDrawerClosing(true);
      closeTimer.current = window.setTimeout(() => {
        closingRef.current = false;
        setDrawerClosing(false);
        setDrawerOpen(false);
      }, DRAWER_EXIT_MS);
    },
    [],
  );

  // A route change from outside the drawer (browser back, programmatic
  // navigation) must not leave a modal drawer — and its scroll lock — behind.
  // Link clicks set `closingRef` first, so their animated close is preserved.
  useEffect(() => {
    if (!drawerOpen || closingRef.current) return;
    if (openedPath.current === location.pathname) return;
    setDrawerOpen(false);
  }, [location.pathname, drawerOpen]);

  // Lock the page behind the drawer, and close on Escape while it is open.
  // Kept until the exit animation ends so the page cannot scroll underneath.
  useEffect(() => {
    if (!drawerOpen) return undefined;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKeyDown(event) {
      if (event.key === "Escape") closeDrawer();
    }

    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [drawerOpen, closeDrawer]);

  // Rotating to landscape or crossing the desktop breakpoint with the drawer
  // open would hide it through CSS while the body stayed locked.
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;

    const media = window.matchMedia("(min-width: 1024px)");

    function onChange(event) {
      if (event.matches) closeDrawer(false);
    }

    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [closeDrawer]);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  const activeRole = roleFromPath(location.pathname) ?? user?.role;
  const config = getRole(activeRole);
  const title = config?.dashboardLabel ?? "Dashboard";

  // Flag when an all access user is inside a workspace that is not their own.
  const viewingOtherRole = Boolean(
    user?.role && activeRole && activeRole !== user.role,
  );
  const subtitle = config
    ? `${config.label} workspace · ${user?.email ?? ""}`
    : roleLabel(user?.role);

  return (
    <div
      className={`cvo-shell min-h-screen ${collapsed ? "lg:pl-[6.5rem]" : "lg:pl-[19rem]"} ${
        entering ? "cvo-dash-entering" : ""
      }`}
    >
      {/* Full-screen cover during the reveal: a dark surface, one soft glow
          and the seal. It fades as the shell's circular clip expands. */}
      {entering && (
        <div className="cvo-dash-cover" aria-hidden="true">
          <span className="cvo-dash-cover__glow" />
          <img
            src="/logo-160.webp"
            alt=""
            width={76}
            height={76}
            className="cvo-dash-cover__mark"
            decoding="async"
          />
          <span className="cvo-dash-cover__label">Preparing your dashboard</span>
        </div>
      )}

      {/* Every authenticated screen is private: keep it out of search indexes
          and give the tab a title that names the workspace. */}
      <PageMeta
        title={`${title} | CVO Staff`}
        description={`${title} — City Veterinary Office staff workspace. Authorized personnel only.`}
        path={location.pathname}
        noindex
      />
      {/* Desktop rail — expanded (icons + labels) or collapsed (icons only). */}
      <aside
        id="app-sidebar"
        data-tour="sidebar"
        className={`fixed top-4 bottom-4 left-4 z-40 hidden overflow-hidden rounded-[22px] lg:block ${
          collapsed ? "w-[4.5rem]" : "w-[17rem]"
        }`}
      >
        <DashboardSidebar
          userRole={user?.role}
          activeRole={activeRole}
          permissions={user?.permissions}
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed((previous) => !previous)}
        />
      </aside>

      {/* Mobile drawer: full labels, solid rail, semi-transparent backdrop. */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 overflow-hidden lg:hidden">
          {/* Click-away surface. Keyboard users get the close button and
              Escape instead, so this stays out of the tab order. */}
          <div
            aria-hidden="true"
            onClick={() => closeDrawer()}
            className={`absolute inset-0 bg-slate-900/50 dark:bg-black/65 ${
              drawerClosing ? "cvo-drawer-backdrop--closing" : "cvo-drawer-backdrop"
            }`}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
            className={`absolute inset-y-0 left-0 w-72 max-w-[85vw] overflow-hidden rounded-r-[22px] shadow-panel ${
              drawerClosing ? "cvo-drawer--closing" : "cvo-drawer"
            }`}
          >
            <DashboardSidebar
              userRole={user?.role}
              activeRole={activeRole}
              permissions={user?.permissions}
              onNavigate={() => closeDrawer()}
              onClose={() => closeDrawer()}
            />
          </div>
        </div>
      )}

      <div className="flex min-h-screen flex-col lg:pr-4">
        <DashboardHeader
          title={title}
          subtitle={subtitle}
          onOpenSidebar={openDrawer}
        />
        <main
          className="min-w-0 flex-1 px-4 pt-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:px-6 lg:px-8"
          data-tour="page-content"
        >
          <OfflineBanner />
          {/* Signs the user out after a quiet period, with a countdown first
              (see IdleSessionGuard). Mounted in the authenticated shell only. */}
          <IdleSessionGuard idleMs={idleMinutes ? idleMinutes * 60_000 : undefined} />
          {viewingOtherRole && (
            <div className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-xs font-medium text-brand-900 dark:border-brand-200/60 dark:bg-brand-100 dark:text-brand-800">
              <span className="inline-flex items-center gap-1.5 rounded-pill bg-white px-2.5 py-1 font-semibold text-brand-800">
                <Icon name="shield" className="h-3.5 w-3.5" />
                {roleLabel(user.role)}
              </span>
              You are viewing the {config.label} dashboard with full access. Use
              the dashboard switcher in the sidebar to move between roles.
            </div>
          )}
          {/* Pages are code-split (see routes/index.jsx), so the chunk a
              navigation needs arrives after the route changes. The fallback
              keeps the sidebar and header in place while it loads. */}
          <Suspense fallback={<SkeletonList rows={4} />}>
            {/* Keyed by pathname: a dashboard navigation fades/slides the new
                page in, and the key guarantees the animation restarts. During
                the post-login reveal the same animation runs behind the cover,
                so it never looks like a second transition. */}
            <div
              key={location.pathname}
              className="cvo-dash-content cvo-page-enter"
            >
              <Outlet />
            </div>
          </Suspense>
        </main>
      </div>
    </div>
  );
}
