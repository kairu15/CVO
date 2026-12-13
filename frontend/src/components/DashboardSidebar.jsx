import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { NavLink } from "react-router-dom";
import { dashboardsFor, getRole, roleLabel, visibleNav } from "../config/roles";
import { useAuth } from "../context/AuthContext";
import {
  useUnreadContactMessagesCount,
  useUnreadNotificationsCount,
} from "../api/queries";
import { Brand } from "./Brand";
import { Icon } from "./Icons";
import { LogoutConfirmDialog } from "./LogoutConfirmDialog";
import { SidebarSearch } from "./SidebarSearch";

/** Groups the reader folded away. Presentation preference only. */
const FOLDED_KEY = "cvo.sidebarFolded";

function readFoldedGroups() {
  try {
    const parsed = JSON.parse(localStorage.getItem(FOLDED_KEY) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

/** Up to two initials for the footer avatar. */
function initialsOf(name) {
  if (!name) return "CVO";
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}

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
 * Desktop rail: `collapsed` hides labels, group headings and the switcher
 * caption, leaving the same icons and active state. A fixed-position tooltip
 * (rendered in a portal, so the scroll container cannot clip it) returns each
 * label on hover OR focus; an `aria-label` keeps the icon-only links named for
 * assistive tech. `onToggleCollapse` is only supplied by the desktop instance,
 * so the mobile drawer is always fully labelled.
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
  collapsed = false,
  onToggleCollapse,
}) {
  const { user } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [tip, setTip] = useState(null);
  const [folded, setFolded] = useState(readFoldedGroups);
  const logoutButtonRef = useRef(null);

  const config = getRole(activeRole);
  const switchable = dashboardsFor(userRole);
  const nav = visibleNav(activeRole, permissions);
  const owningDashboard = userRole && activeRole !== userRole ? getRole(userRole) : null;

  // Shared with the header bell via the same query key, so the sidebar adds no
  // extra polling — it just mirrors the count as a badge.
  const { data: unreadNotifications = 0 } = useUnreadNotificationsCount();
  // Only poll the contact inbox when this account can actually open it;
  // otherwise the request would 403 for ordinary staff.
  const canReadMessages =
    !Array.isArray(permissions) || permissions.includes("manage_contact_messages");
  const { data: unreadContactMessages = 0 } = useUnreadContactMessagesCount(canReadMessages);
  const badgeCounts = {
    notifications: unreadNotifications,
    contactMessages: unreadContactMessages,
  };

  /**
   * Tooltip props for the icon-only state. In expanded mode this is empty, so
   * accessible names keep coming from the visible label. `aria-controls` on
   * the toggle only makes sense for the desktop rail, which owns `#app-sidebar`.
   */
  function tipProps(label) {
    if (!collapsed) return {};

    return {
      "aria-label": label,
      onMouseEnter: (event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const rail = event.currentTarget.closest(".cvo-sidebar");
        const left = rail ? rail.getBoundingClientRect().right + 10 : rect.right + 10;
        setTip({ label, top: rect.top + rect.height / 2, left });
      },
      onMouseLeave: () => setTip(null),
      onFocus: (event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const rail = event.currentTarget.closest(".cvo-sidebar");
        const left = rail ? rail.getBoundingClientRect().right + 10 : rect.right + 10;
        setTip({ label, top: rect.top + rect.height / 2, left });
      },
      onBlur: () => setTip(null),
    };
  }

  function toggleCollapsed() {
    setTip(null);
    onToggleCollapse?.();
  }

  /** Fold/unfold one group; the choice survives a reload. */
  function toggleGroup(group) {
    setTip(null);
    setFolded((previous) => {
      const next = new Set(previous);
      if (next.has(group)) next.delete(group);
      else next.add(group);

      try {
        localStorage.setItem(FOLDED_KEY, JSON.stringify([...next]));
      } catch {
        // Storage blocked — the fold still applies for this session.
      }

      return next;
    });
  }

  return (
    <div
      className={`cvo-sidebar flex h-full flex-col${
        collapsed ? " cvo-sidebar--collapsed" : ""
      }`}
    >
      <div
        className={`cvo-sidebar__header cvo-sidebar__divider flex h-16 shrink-0 items-center gap-2 border-b ${
          collapsed ? "justify-center px-2" : "justify-between px-4"
        }`}
      >
        {/* The rail is a near-white card in light mode and a dark card in
            dark mode, so the wordmark must use the adaptive ink tokens rather
            than the white-on-brand treatment used by the public hero. */}
        <Brand className="cvo-sidebar__brand" subtitle={roleLabel(userRole)} />
        {onToggleCollapse && !collapsed && (
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label="Collapse sidebar"
            aria-expanded="true"
            aria-controls="app-sidebar"
            className="cvo-sidebar__toggle"
          >
            <Icon name="arrow-left" className="h-4 w-4" />
          </button>
        )}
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

      {/* Collapsed rail keeps the expand affordance visible under the seal. */}
      {onToggleCollapse && collapsed && (
        <div className="cvo-sidebar__collapse-bar">
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label="Expand sidebar"
            aria-expanded="false"
            aria-controls="app-sidebar"
            className="cvo-sidebar__toggle"
            {...tipProps("Expand sidebar")}
          >
            <Icon name="arrow-right" className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Permission-filtered navigation search. `nav` is already the output
          of visibleNav, so this list can never contain a page the account may
          not open. It sits outside the scroll container so its results panel
          is not clipped by the nav's overflow. */}
      <SidebarSearch
        bands={nav}
        collapsed={collapsed}
        onRequestExpand={onToggleCollapse}
        onNavigate={onNavigate}
      />

      <div
        className="cvo-sidebar__scroll flex-1 overflow-y-auto px-3 pt-3 pb-4"
        onScroll={() => setTip(null)}
      >
        {switchable.length > 1 && (
          <div className="cvo-sidebar__switcher">
            <p className="cvo-sidebar__switcher-label">
              All access · {switchable.length} dashboards
            </p>
            <ul className="cvo-sidebar__switch-list">
              {switchable.map((key) => {
                const role = getRole(key);

                return (
                  <li key={key}>
                    <NavLink
                      to={role.path}
                      onClick={onNavigate}
                      className="cvo-sidebar__link cvo-sidebar__link--switch"
                      {...tipProps(role.shortLabel)}
                    >
                      <Icon name={role.icon} className="cvo-sidebar__icon" />
                      <span className="cvo-sidebar__link-label truncate">
                        {role.shortLabel}
                      </span>
                      {key === activeRole && (
                        <Icon name="check" className="cvo-sidebar__switch-check" />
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
            className="cvo-sidebar__link cvo-sidebar__link--sm cvo-sidebar__link--boxed"
            {...tipProps(`Back to my ${owningDashboard.shortLabel} dashboard`)}
          >
            <Icon name="arrow-left" className="cvo-sidebar__icon" />
            <span className="cvo-sidebar__link-label truncate">
              Back to my {owningDashboard.shortLabel} dashboard
            </span>
          </NavLink>
        )}

        <nav aria-label="Dashboard" className="cvo-sidebar__nav" data-tour="sidebar-nav">
          {nav.map((band, bandIndex) => {
            const foldable = Boolean(band.group);
            // The icon rail always shows its items (see index.css), so it is
            // never inert even when a group was folded while expanded.
            const open = collapsed || !foldable || !folded.has(band.group);
            const bodyId = `sidebar-group-${bandIndex}`;

            return (
              <div
                key={band.group ?? `band-${bandIndex}`}
                className={`cvo-sidebar__group${
                  !band.group && bandIndex > 0 ? " cvo-sidebar__group--tail" : ""
                }`}
              >
                {/* Foldable group header; ungrouped bands (Overview, the
                    closing row) render without one. Every group starts open,
                    so nothing is hidden by default. */}
                {foldable && (
                  <button
                    type="button"
                    onClick={() => toggleGroup(band.group)}
                    aria-expanded={open}
                    aria-controls={bodyId}
                    className="cvo-sidebar__fold"
                  >
                    <span className="cvo-sidebar__fold-label">{band.group}</span>
                    <Icon
                      name="chevron-down"
                      className="cvo-sidebar__fold-chevron"
                    />
                  </button>
                )}

                <div
                  id={bodyId}
                  className="cvo-sidebar__group-body"
                  data-open={open ? "true" : "false"}
                  inert={!open ? true : undefined}
                >
                  <div className="cvo-sidebar__group-inner">
                    {band.items.map((item) => {
                const badgeCount = item.badge ? badgeCounts[item.badge] ?? 0 : 0;
                const tipLabel =
                  badgeCount > 0 ? `${item.label} (${badgeCount} unread)` : item.label;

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
                    {...tipProps(tipLabel)}
                  >
                    {({ isActive }) => (
                      <>
                        <Icon name={item.icon} className="cvo-sidebar__icon" />
                        <span className="cvo-sidebar__link-label truncate">
                          {item.label}
                        </span>
                        {badgeCount > 0 && !isActive && (
                          <>
                            <span
                              aria-hidden="true"
                              className="cvo-sidebar__badge ml-auto grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-danger px-1.5 text-[10px] font-bold text-white"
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
                    {...tipProps(`${item.label} (coming soon)`)}
                  >
                    <Icon name={item.icon} className="cvo-sidebar__icon" />
                    <span className="cvo-sidebar__link-label truncate">
                      {item.label}
                    </span>
                    <span className="cvo-sidebar__chip">Soon</span>
                  </span>
                );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </nav>
      </div>

      <div className="cvo-sidebar__footer shrink-0">
        <div className="cvo-sidebar__user">
          {user?.avatar_url ? (
            <span className="cvo-sidebar__avatar cvo-sidebar__avatar--photo">
              <img src={user.avatar_url} alt="" className="cvo-sidebar__avatar-img" />
            </span>
          ) : (
            <span className="cvo-sidebar__avatar" aria-hidden="true">
              {initialsOf(user?.name)}
            </span>
          )}
          <span className="cvo-sidebar__user-copy min-w-0">
            <span className="block truncate text-xs font-semibold text-[var(--sidebar-text-strong)]">
              {user?.name ?? roleLabel(userRole)}
            </span>
            <span className="block truncate text-[11px] text-[var(--sidebar-label)]">
              {user?.email ?? roleLabel(userRole)}
            </span>
          </span>
        </div>

        <button
          ref={logoutButtonRef}
          type="button"
          onClick={() => {
            setTip(null);
            setConfirming(true);
          }}
          className="cvo-sidebar__link cvo-sidebar__logout"
          {...tipProps("Log out")}
        >
          <Icon name="logout" className="cvo-sidebar__icon" />
          <span className="cvo-sidebar__link-label">Log out</span>
        </button>
      </div>

      {/* Portal: a fixed tooltip inside the rail's scroll container would still
          be clipped by its overflow on some browsers. */}
      {tip &&
        createPortal(
          <div
            role="tooltip"
            aria-hidden="true"
            className="cvo-sidebar__tooltip"
            style={{ top: `${tip.top}px`, left: `${tip.left}px` }}
          >
            {tip.label}
          </div>,
          document.body,
        )}

      <LogoutConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        returnFocusRef={logoutButtonRef}
      />
    </div>
  );
}
