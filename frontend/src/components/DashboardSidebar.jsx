import { useRef, useState } from "react";
import { NavLink } from "react-router-dom";
import { dashboardsFor, getRole, roleLabel, visibleNav } from "../config/roles";
import { useUnreadNotificationsCount } from "../api/queries";
import { Brand } from "./Brand";
import { Icon } from "./Icons";
import { LogoutConfirmDialog } from "./LogoutConfirmDialog";

/**
 * Dashboard sidebar.
 *
 * Menu items come from `config/roles.js`, grouped into bands with headers
 * (Monitoring / Program / Administration) so the same concept sits in the
 * same group on every role's sidebar. Items without a `to` value are modules
 * that have not been built yet — they render as inert rows with a "Soon" tag
 * rather than as links that lead nowhere.
 *
 * An item may declare a `badge` source (e.g. `badge: "notifications"`); when
 * that source has a live count above zero the row shows a small red count
 * pill, the same signal the header bell carries. The badge is hidden while the
 * item is the current page — the page itself shows the state.
 *
 * `userRole` is the signed-in identity (shown under the logo); `activeRole` is
 * the dashboard currently being viewed. They are the same for ordinary users,
 * and differ for an all access account, which also gets a dashboard switcher.
 *
 * `onClose` is only passed by the mobile drawer, which needs its own dismiss
 * button because the drawer covers all but a sliver of the screen.
 *
 * Styling: the rail is dark in BOTH themes, so its colours come from the
 * scoped `.cvo-sidebar` variables in index.css rather than from the brand
 * ramp. Brand-100/-200 are surface tints in dark mode; using them for rail
 * text was what made inactive labels unreadable. The classes also own the
 * hover and active states (see `.cvo-sidebar__link[aria-current="page"]`), so
 * this file only describes structure.
 */
export function DashboardSidebar({
  userRole,
  activeRole,
  permissions = [],
  onNavigate,
  onClose,
}) {
  const [confirming, setConfirming] = useState(false);
  const logoutButtonRef = useRef(null);

  const config = getRole(activeRole);
  const switchable = dashboardsFor(userRole);
  const nav = visibleNav(activeRole, permissions);
  const owningDashboard = userRole && activeRole !== userRole ? getRole(userRole) : null;

  // Shared with the header bell via the same query key, so the sidebar adds no
  // extra polling — it just mirrors the count as a badge.
  const { data: unreadNotifications = 0 } = useUnreadNotificationsCount();
  const badgeCounts = { notifications: unreadNotifications };

  return (
    <div className="cvo-sidebar flex h-full flex-col">
      <div className="cvo-sidebar__divider flex h-16 shrink-0 items-center justify-between gap-2 border-b px-5">
        <Brand subtitle={roleLabel(userRole)} onBrand />
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-[var(--sidebar-icon)] transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <Icon name="close" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4">
        {switchable.length > 1 && (
          <div className="mb-4 rounded-xl border border-white/10 bg-white/5 p-2">
            <p className="cvo-sidebar__label px-2">
              All access · {switchable.length} dashboards
            </p>
            <ul className="mt-1 space-y-0.5">
              {switchable.map((key) => {
                const role = getRole(key);

                return (
                  <li key={key}>
                    <NavLink
                      to={role.path}
                      onClick={onNavigate}
                      className="cvo-sidebar__link cvo-sidebar__link--sm"
                    >
                      <Icon name={role.icon} className="cvo-sidebar__icon" />
                      <span className="truncate">{role.shortLabel}</span>
                      {key === activeRole && (
                        <Icon
                          name="check"
                          className="ml-auto h-3.5 w-3.5 shrink-0 text-[var(--sidebar-accent)]"
                        />
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {owningDashboard && (
          <NavLink
            to={owningDashboard.path}
            onClick={onNavigate}
            className="cvo-sidebar__link cvo-sidebar__link--sm cvo-sidebar__link--boxed mb-4"
          >
            <Icon name="arrow-left" className="cvo-sidebar__icon" />
            Back to my {owningDashboard.shortLabel} dashboard
          </NavLink>
        )}

        <nav aria-label="Dashboard" className="space-y-3">
          {nav.map((band, bandIndex) => (
            <div key={band.group ?? `band-${bandIndex}`} className="space-y-1">
              {/* Named group header; ungrouped bands (Overview, the closing
                  row) render without one. */}
              {band.group && <p className="cvo-sidebar__label">{band.group}</p>}

              {band.items.map((item) => {
                const badgeCount = item.badge ? badgeCounts[item.badge] ?? 0 : 0;

                return item.to ? (
                  <NavLink
                    key={item.label}
                    to={item.to}
                    onClick={onNavigate}
                    /* NavLink matches by path prefix, so the dashboard root
                       ("Overview") would stay lit on every sub-page — clicking
                       Monitoring Records appeared to do nothing. Require an exact
                       match for the root; deeper modules keep prefix matching so
                       they stay lit on their own sub-routes. */
                    end={item.to === config?.path}
                    className="cvo-sidebar__link"
                  >
                    {({ isActive }) => (
                      <>
                        <Icon name={item.icon} className="cvo-sidebar__icon" />
                        <span className="truncate">{item.label}</span>
                        {badgeCount > 0 && !isActive && (
                          <>
                            <span
                              aria-hidden="true"
                              className="ml-auto grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-danger px-1.5 text-[10px] font-bold text-white"
                            >
                              {badgeCount > 9 ? "9+" : badgeCount}
                            </span>
                            <span className="sr-only">{badgeCount} unread</span>
                          </>
                        )}
                      </>
                    )}
                  </NavLink>
                ) : (
                  <span
                    key={item.label}
                    className="cvo-sidebar__link cvo-sidebar__link--muted cursor-not-allowed"
                    title="This module has not been built yet"
                  >
                    <Icon name={item.icon} className="cvo-sidebar__icon" />
                    <span className="truncate">{item.label}</span>
                    <span className="cvo-sidebar__chip">Soon</span>
                  </span>
                );
              })}
            </div>
          ))}
        </nav>
      </div>

      <div className="cvo-sidebar__divider shrink-0 border-t p-3">
        <button
          ref={logoutButtonRef}
          type="button"
          onClick={() => setConfirming(true)}
          className="cvo-sidebar__link w-full font-semibold"
        >
          <Icon name="logout" className="cvo-sidebar__icon" />
          Log out
        </button>
      </div>

      <LogoutConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        returnFocusRef={logoutButtonRef}
      />
    </div>
  );
}
