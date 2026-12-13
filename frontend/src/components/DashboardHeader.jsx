import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { notificationsApi } from "../api/notificationsApi";
import {
  useInvalidate,
  useNotificationsFeed,
  useUnreadNotificationsCount,
} from "../api/queries";
import { searchApi } from "../api/searchApi";
import { getErrorMessage } from "../api/client";
import { useFlashHighlight } from "../hooks/useFlashHighlight";
import { useTheme } from "../context/ThemeContext";
import { Icon } from "./Icons";
import { ConnectivityStatus } from "./ConnectivityStatus";
import { SyncStatusBadge } from "./SyncStatusBadge";
import { SkeletonList } from "./Skeleton";
import { AccountMenu } from "./AccountMenu";
import { SearchHistoryDropdown } from "./SearchHistoryDropdown";
import { TourButton } from "../tour/TourButton";
import { useSearchHistory } from "../hooks/useSearchHistory";

const SEARCH_GROUP_ICONS = {
  beneficiary: "map-pin",
  "monitoring-record": "clipboard-check",
  account: "users",
};

const NOTIFICATION_ICONS = {
  "vaccination-overdue": "alert-circle",
  "vaccination-due-soon": "calendar",
  dispersal: "truck",
  "re-dispersal": "refresh",
  "beneficiary-added": "users",
  "technician-assigned": "user",
  "technician-reassigned": "refresh",
  "field-visit-photo": "map-pin",
  "field-visit-completed": "clipboard-check",
  "animal-dispersed": "truck",
  "animal-re-dispersed": "refresh",
  "animal-returned": "arrow-left",
  "animal-event-voided": "alert-circle",
  // Smart Alerts — same glyphs as the notifications page's Flagged tab.
  "smart-vaccination-overdue": "alert-circle",
  "smart-bcs-out-of-range": "medical-cross",
  "smart-no-recent-visit": "map-pin",
  "smart-barangay-flag": "chart",
};

const MIN_QUERY = 2;

/** "32 days overdue" / "due in 19 days" — same wording as the alerts page. */
function dueHint(days) {
  if (days === null || days === undefined) return null;
  if (days === 0) return "due today";
  if (days < 0) return `${Math.abs(days)} ${Math.abs(days) === 1 ? "day" : "days"} overdue`;
  return `due in ${days} ${days === 1 ? "day" : "days"}`;
}

function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString();
}

/**
 * Light/dark flip with a circular reveal from the button.
 *
 * The theme itself lives in ThemeContext (shared with the account menu); this
 * button only supplies the click point the reveal grows from.
 */
function ThemeToggleButton() {
  const { theme, revealThemeAt } = useTheme();
  const next = theme === "dark" ? "light" : "dark";

  return (
    <button
      type="button"
      onClick={revealThemeAt}
      aria-label={`Switch to ${next} mode`}
      title={`${next === "light" ? "Light" : "Dark"} mode`}
      className="cvo-icon-btn cvo-theme-toggle"
    >
      <Icon name={theme === "dark" ? "sun" : "moon"} className="h-5 w-5" />
    </button>
  );
}

export function DashboardHeader({ title, subtitle, onOpenSidebar }) {
  const { user } = useAuth();
  const [panel, setPanel] = useState(null); // "search" | "notifications" | null
  const [query, setQuery] = useState("");

  // The header search uses the same per-account history as every page search
  // bar, under its own `global` context.
  const history = useSearchHistory("global");

  const close = () => setPanel(null);

  const headerRef = useRef(null);

  /**
   * Click outside → close.
   *
   * The panels also render a `fixed inset-0` backdrop, but the header's
   * `backdrop-blur` makes it the containing block for fixed descendants, so
   * that backdrop only ever covers the 64px header strip — clicking the page
   * below the header left the menu open. This document-level listener closes
   * the open panel wherever the click lands; clicks inside the header are
   * still handled by the backdrop.
   */
  useEffect(() => {
    if (!panel) return undefined;

    function onPointerDown(event) {
      if (!headerRef.current?.contains(event.target)) setPanel(null);
    }

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);

    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
    };
  }, [panel]);

  return (
    <header
      ref={headerRef}
      className="cvo-topbar sticky top-0 z-30 flex shrink-0 flex-col border-b backdrop-blur lg:top-4 lg:mx-8 lg:mt-4 lg:rounded-[20px] lg:border"
    >
      {/* The header row. Kept as its own flex row so the connectivity bar
          below spans the full width without squeezing the search, sync badge,
          bell or profile controls off the right edge. */}
      {/* The shell is authenticated-only, so there is no in-app back button:
          after sign-in or a refresh it would offer a route back into the
          sign-in flow. The browser's own back control still works. */}
      <div className="flex h-16 items-center gap-2 px-4 sm:gap-3 sm:px-6">
        <button
          type="button"
          onClick={onOpenSidebar}
          aria-label="Open navigation"
          className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-slate-500 transition hover:bg-brand-50 hover:text-brand-700 lg:hidden dark:hover:bg-brand-100 dark:hover:text-brand-700"
        >
          <Icon name="menu" />
        </button>

        <div className="min-w-0 flex-1" data-tour="page-header">
          <h1 className="truncate font-display text-sm font-bold text-slate-900 sm:text-lg">
            {title}
          </h1>
          {subtitle && (
            <p className="hidden truncate text-xs text-slate-500 sm:block">{subtitle}</p>
          )}
        </div>

        {/* Search — queries the same role-scoped records the list pages show.
            Nothing outside the user's own scope can come back, because the
            scoping happens server-side, not here. */}
        <div data-search-box className="relative hidden xl:block">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const cleaned = query.trim();
              if (cleaned.length >= 2) history.remember(cleaned);
              setPanel("search");
            }}
          >
            <Icon
              name="search"
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPanel("search");
              }}
              onFocus={() => {
                // An empty field opens the recent searches, a filled one the
                // live results — the same rule as every page search bar.
                if (query.trim() === "" && history.terms.length > 0) setPanel("search");
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape" && panel === "search") {
                  event.preventDefault();
                  setPanel(null);
                }
              }}
              onBlur={(event) => {
                // Leaving the search box completes a search; moving into the
                // panel (its controls cancel mousedown) does not.
                if (event.currentTarget.closest("[data-search-box]")?.contains(event.relatedTarget)) {
                  return;
                }
                const cleaned = query.trim();
                if (cleaned.length >= 2) history.remember(cleaned);
              }}
              aria-label="Search records"
              aria-expanded={panel === "search"}
              placeholder="Search by name or ID"
              autoComplete="off"
              className="field w-60 pr-14 pl-9 text-xs"
            />
            <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded-md border border-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-400 dark:border-slate-200/60">
              ⌘K
            </kbd>
          </form>

          {panel === "search" && (
            <>
              <button
                type="button"
                aria-label="Close search"
                onClick={close}
                className="fixed inset-0 z-10 cursor-default"
              />
              {history.enabled && query.trim() === "" ? (
                <div className="absolute top-full right-0 z-20 mt-2 w-80">
                  <SearchHistoryDropdown
                    terms={history.terms}
                    onPick={(term) => {
                      setQuery(term);
                      history.remember(term);
                      setPanel("search");
                    }}
                    onRemove={(term) => history.forget(term)}
                    onClear={() => history.clear()}
                  />
                </div>
              ) : (
                <SearchPanel query={query} onNavigate={close} />
              )}
            </>
          )}
        </div>

        {/* Offline sync — a persistent count of anything still to sync, so a
            technician can verify nothing was lost even after days offline. */}
        <SyncStatusBadge />

        <TourButton />

        {/* Notifications — the live alert feed (same endpoint the
            notifications page reads), with a badge only when something needs
            attention, so an empty feed reads as "all clear", not "broken". */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setPanel(panel === "notifications" ? null : "notifications")}
            aria-label="Notifications"
            aria-expanded={panel === "notifications"}
            data-tour="notifications"
            className="relative grid h-10 w-10 place-items-center rounded-xl text-slate-500 transition hover:bg-brand-50 hover:text-brand-700"
          >
            <Icon name="bell" />
            <NotificationBadge active={panel === "notifications"} />
          </button>

          {panel === "notifications" && (
            <>
              <button
                type="button"
                aria-label="Close notifications"
                onClick={close}
                className="fixed inset-0 z-10 cursor-default"
              />
              <NotificationPanel onNavigate={close} />
            </>
          )}
        </div>

        {/* Theme — the same two-state flip the account menu offers, with a
            circular reveal growing from the click point. Hidden on phones so
            the header controls never overflow; the account menu carries the
            same appearance control there. */}
        <span className="hidden sm:block">
          <ThemeToggleButton />
        </span>

        {/* Profile */}
        <AccountMenu user={user} onOpen={close} />
      </div>

      {/* Connectivity: a persistent, full-width offline bar (visible for the
          whole time the device is offline) plus a reconnect toast when the
          connection returns. Sits below the row, inside the sticky header. */}
      <ConnectivityStatus />
    </header>
  );
}

/**
 * The debounced search results panel.
 *
 * Lives outside the header's own state so typing re-renders only this panel
 * and its request cycle, not the whole header (and the bell with it).
 */
function SearchPanel({ query, onNavigate }) {
  const { user } = useAuth();
  const trimmed = query.trim();
  const short = trimmed.length < MIN_QUERY;

  const [state, setState] = useState({ status: "idle", groups: [], total: 0, error: null });
  const latestQuery = useRef(trimmed);

  useEffect(() => {
    // Below the minimum there is nothing to fetch: the hint panel renders
    // straight from `short`, and any previous results simply stay unused.
    if (short) return undefined;

    latestQuery.current = trimmed;
    setState((prev) => ({ ...prev, status: "loading" }));

    // Debounced, and stale responses discarded: fast typing must not let an
    // older answer overwrite a newer one.
    const timer = setTimeout(async () => {
      try {
        const { groups, total } = await searchApi.search(trimmed);

        if (latestQuery.current === trimmed) {
          setState({ status: "done", groups, total, error: null });
        }
      } catch (err) {
        if (latestQuery.current === trimmed) {
          setState({ status: "done", groups: [], total: 0, error: getErrorMessage(err) });
        }
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [trimmed, short]);

  if (short) {
    // Accounts are a staff-only search group; the copy reflects that.
    const canSeeAccounts = ["admin", "technician"].includes(user?.role);

    return (
      <div className="card absolute right-0 z-20 mt-2 w-80 p-4">
        <p className="font-display text-sm font-semibold text-slate-900">Search records</p>
        <p className="mt-1.5 text-xs text-slate-500">
          Type at least {MIN_QUERY} characters — households, monitoring visits
          {canSeeAccounts ? " and accounts" : ""} are searched by name,
          barangay or animal.
        </p>
      </div>
    );
  }

  if (state.status === "loading" || state.status === "idle") {
    return (
      <div className="card absolute right-0 z-20 mt-2 w-80 overflow-hidden">
        <SkeletonList className="space-y-2 p-4" rowClassName="h-10" />
      </div>
    );
  }

  if (state.error) {
    return (
      <div className="card absolute right-0 z-20 mt-2 w-80 p-4">
        <p className="font-display text-sm font-semibold text-slate-900">Search failed</p>
        <p className="mt-1.5 text-xs text-red-600">{state.error}</p>
      </div>
    );
  }

  if (state.total === 0) {
    return (
      <div className="card absolute right-0 z-20 mt-2 w-80 p-4">
        <p className="font-display text-sm font-semibold text-slate-900">No matches</p>
        <p className="mt-1.5 text-xs text-slate-500">
          Nothing in your records matches “{trimmed}”. Only records you can
          already open are searched.
        </p>
      </div>
    );
  }

  return (
    <div className="card absolute right-0 z-20 mt-2 max-h-96 w-80 overflow-y-auto p-2">
      {state.groups.map((group) => (
        <div key={group.type} className="p-2">
          <p className="px-1 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
            {group.label} · {group.total}
          </p>
          <ul className="mt-1 space-y-0.5">
            {group.results.map((result) => (
              <li key={`${group.type}-${result.id}`}>
                <Link
                  to={result.link}
                  onClick={onNavigate}
                  className="flex items-start gap-2.5 rounded-xl px-2 py-2 transition hover:bg-brand-50"
                >
                  <Icon
                    name={SEARCH_GROUP_ICONS[group.type] ?? "search"}
                    className="mt-0.5 h-4 w-4 shrink-0 text-brand-700"
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-semibold text-slate-900">
                      {result.title}
                    </span>
                    {result.subtitle && (
                      <span className="block truncate text-[11px] text-slate-500">
                        {result.subtitle}
                      </span>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/**
 * The unread-event count behind the bell: a polled number, not a one-shot
 * dot. Hidden at 0 (no "0" badge), capped at "9+" so two digits never
 * stretch the pill. Invisible while the panel is open — the panel itself
 * shows the state, and the count refetches the moment events are read.
 */
function NotificationBadge({ active }) {
  const { data: unread = 0 } = useUnreadNotificationsCount();

  if (unread === 0 || active) return null;

  return (
    <span className="absolute -top-1 -right-1 grid h-4.5 min-w-4.5 place-items-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white ring-2 ring-white">
      {unread > 9 ? "9+" : unread}
    </span>
  );
}

/**
 * The bell's dropdown: the top of the same feed the notifications page
 * renders in full, so the two surfaces cannot disagree about what happened.
 *
 * Fed by the polled query, so it keeps updating while open, and "Mark all
 * read" writes through to the server and invalidates the badge query in the
 * same tick — the badge decrements immediately, not on the next poll.
 */
function NotificationPanel({ onNavigate }) {
  const { user } = useAuth();
  const invalidate = useInvalidate();
  const navigate = useNavigate();
  const [marking, setMarking] = useState(false);

  // The clicked notification tints for a beat before the panel closes and
  // the route changes; the destination flashes the same beneficiary's row.
  const [flashId, setFlashId] = useFlashHighlight(null, 1500);
  const navTimer = useRef(null);
  useEffect(() => () => clearTimeout(navTimer.current), []);
  // Five is the glance: enough to see what needs attention, short enough to
  // sit in the dropdown without covering the page behind it. The full history
  // lives on the role's notifications page ("View all").
  const { data, isLoading, error } = useNotificationsFeed(5);

  const alerts = data?.alerts ?? [];
  const counts = data?.counts ?? {};
  const attention = (counts.urgent ?? 0) + (counts.warning ?? 0);
  const unreadEvents = counts.unread_events ?? 0;

  // Every role has its own full notifications page now; the panel is the
  // quick glance, the page the full history.
  const allHref = user?.role ? `/dashboard/${user.role}/notifications` : null;

  async function markAllRead() {
    setMarking(true);

    try {
      await notificationsApi.markAllRead();
      invalidate.notifications();
    } finally {
      setMarking(false);
    }
  }

  /**
   * Opening an event clears just that one from the badge; a derived alert has
   * no read state to write. Navigation is never blocked on the write — the
   * invalidated poll catches up either way.
   */
  function openAlert(event, alert) {
    // Tint first, then close + navigate, so the tap reads before the panel
    // goes. The destination reads the same beneficiary id to flash its row.
    event.preventDefault();
    setFlashId(alert.id);

    if (typeof alert.id === "string" && alert.id.startsWith("event-") && !alert.read) {
      const id = Number(alert.id.slice("event-".length));

      notificationsApi
        .markRead(id)
        .then(() => invalidate.notifications())
        .catch(() => {});
    }

    const state =
      alert.beneficiary_id !== null && alert.beneficiary_id !== undefined
        ? { highlightBeneficiaryId: alert.beneficiary_id }
        : undefined;

    clearTimeout(navTimer.current);
    navTimer.current = setTimeout(() => {
      onNavigate();
      navigate(alert.link, { state });
    }, 220);
  }

  return (
    <div className="card absolute right-0 z-20 mt-2 flex max-h-[70vh] w-80 flex-col p-4">
      <div className="flex shrink-0 items-center justify-between">
        <p className="font-display text-sm font-semibold text-slate-900">Notifications</p>
        {attention > 0 && (
          <span className="rounded-pill bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-700">
            {attention} needing action
          </span>
        )}
      </div>

      {isLoading ? (
        <div className="mt-3">
          <SkeletonList className="space-y-2" rows={2} rowClassName="h-12" />
        </div>
      ) : error ? (
        <p className="mt-2 text-xs text-red-600">{getErrorMessage(error)}</p>
      ) : alerts.length === 0 ? (
        <p className="mt-2 text-xs text-slate-500">
          Nothing needs attention and no movements have been recorded yet.
          Alerts appear here when a dispersal is recorded or a vaccination
          falls due.
        </p>
      ) : (
        <ul className="mt-2 -mr-1 min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
          {alerts.map((alert) => {
            const hint = dueHint(alert.days_until_due);
            const meta = [formatDate(alert.date), hint].filter(Boolean).join(" · ");
            const isEvent = typeof alert.id === "string" && alert.id.startsWith("event-");

            return (
              <li key={alert.id}>
                <Link
                  to={alert.link}
                  onClick={(event) => openAlert(event, alert)}
                  data-sound-hover="notification"
                  className={`flex items-start gap-2.5 rounded-xl px-2 py-2 transition-colors duration-700 ${
                    flashId === alert.id
                      ? "bg-sky-50 dark:bg-sky-100/50"
                      : isEvent && !alert.read
                        ? "bg-brand-50/70"
                        : "hover:bg-brand-50"
                  }`}
                >
                  <Icon
                    name={NOTIFICATION_ICONS[alert.type] ?? "bell"}
                    className="mt-0.5 h-4 w-4 shrink-0 text-brand-700"
                  />
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-slate-900">
                      {alert.title}
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">
                      {alert.message}
                    </span>
                    {meta && (
                      <span className="mt-0.5 block text-[11px] text-slate-400">{meta}</span>
                    )}
                  </span>
                  {isEvent && !alert.read && (
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-500" />
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-3 flex shrink-0 items-center gap-2">
        {unreadEvents > 0 && (
          <button
            type="button"
            onClick={markAllRead}
            disabled={marking}
            className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-brand-300 hover:bg-brand-50 disabled:opacity-60 dark:border-slate-200/70 dark:hover:bg-brand-100/60"
          >
            {marking ? "Marking…" : "Mark all read"}
          </button>
        )}
        {allHref && (
          <Link
            to={allHref}
            onClick={onNavigate}
            className={`flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-brand-300 hover:bg-brand-50 dark:border-slate-200/70 dark:hover:bg-brand-100/60 ${
              unreadEvents > 0 ? "flex-1" : "w-full"
            }`}
          >
            View all
            <Icon name="arrow-right" className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>
    </div>
  );
}
