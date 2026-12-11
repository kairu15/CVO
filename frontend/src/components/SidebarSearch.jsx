import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon } from "./Icons";
import { SearchHistoryDropdown } from "./SearchHistoryDropdown";
import { useSearchHistory } from "../hooks/useSearchHistory";

/** History context for the sidebar only — never shared with table/map bars. */
const HISTORY_CONTEXT = "navigation";

/** How many results the dropdown renders; the config lists are short. */
const MAX_RESULTS = 10;

/**
 * Extra words that describe a destination without duplicating its route.
 * Labels, groups, paths and icons still come from `config/roles.js`; this map
 * only helps someone who searches for the job ("accounts") rather than the
 * page name ("User Management").
 */
const KEYWORDS = {
  Overview: "dashboard home landing start",
  "Monitoring Records": "monitoring livestock records observations",
  Beneficiaries: "beneficiaries farmers households residents",
  "Field Visits": "visits field trips monitoring",
  Technicians: "technicians staff fieldwork assignments",
  "Message Inbox": "messages contact inbox email inquiries",
  "Dispersal Map": "map dispersal pins geotag location locations animals flight path",
  "Barangay Dispersal": "barangay reports analytics charts dispersal",
  "User Management": "users accounts staff team",
  "Roles & Permissions": "roles permissions access capabilities matrix",
  Archive: "archive deleted records restore purge",
  "Backup & Recovery": "backup backups restore recovery integrity",
  "Audit Trail": "audit logs activity history trail",
  Reports: "reports analytics charts exports",
  Announcements: "announcements news updates",
  "Public Documents": "documents files downloads transparency",
  "System Settings": "settings configuration preferences office",
  Notifications: "notifications alerts unread",
  "Health Records": "health clinical medical treatment records",
  "Vaccination Schedule": "vaccine vaccination schedule immunization doses",
  "Case Notes": "cases clinical notes follow up",
  "Animal Health Monitoring": "animal health monitoring disease symptoms",
  "Geo-Tagging Map": "map geotag gps pins locations animals",
  "Dispersal Records": "dispersal records map animals movements",
  "Re-Dispersal Tracking": "redispersal re-dispersal tracking map animals handover",
  Profile: "profile account personal password security preferences",
};

/**
 * Pages every signed-in account can open from the header's account menu but
 * that are intentionally NOT sidebar entries. Kept here (not added to
 * `config/roles.js`) so searching can still find them without changing the
 * navigation structure. A sidebar item with the same route always wins.
 */
const ACCOUNT_PAGES = [
  { label: "Profile", to: "/dashboard/profile", icon: "user", group: "Account" },
];

function normalize(value) {
  return String(value ?? "").trim().toLowerCase();
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Flatten the already-permission-filtered bands into searchable pages. */
function searchableItems(bands) {
  const items = (bands ?? []).flatMap((band) =>
    (band.items ?? [])
      .filter((item) => Boolean(item.to))
      .map((item) => ({
        ...item,
        group: band.group ?? null,
      })),
  );
  const routes = new Set(items.map((item) => item.to));

  return [
    ...items,
    ...ACCOUNT_PAGES.filter((page) => !routes.has(page.to)).map((page) => ({
      ...page,
    })),
  ];
}

function scoreItem(item, tokens) {
  const label = normalize(item.label);
  const haystack = [
    label,
    normalize(item.group),
    normalize(item.to),
    normalize(KEYWORDS[item.label]),
  ].join(" ");

  if (!tokens.every((token) => haystack.includes(token))) return null;

  // Lower score wins: exact label, label prefix, word prefix, label match,
  // then a keyword/route match. Config order breaks ties.
  if (label === tokens.join(" ")) return 0;
  if (label.startsWith(tokens[0])) return 1;
  if (label.split(/\s+/).some((word) => word.startsWith(tokens[0]))) return 2;
  if (tokens.every((token) => label.includes(token))) return 3;

  return 4;
}

/** Wrap the matching parts of a label in <mark>; other text is untouched. */
function Highlight({ text, tokens }) {
  if (tokens.length === 0) return text;

  const pattern = new RegExp(`(${tokens.map(escapeRegExp).join("|")})`, "gi");
  const tokenSet = new Set(tokens.map((token) => token.toLowerCase()));
  const parts = String(text).split(pattern);

  return parts.map((part, index) =>
    tokenSet.has(part.toLowerCase()) ? (
      <mark
        key={`${part}-${index}`}
        className="rounded bg-brand-200/80 px-0.5 text-brand-900 dark:bg-brand-700/50 dark:text-white"
      >
        {part}
      </mark>
    ) : (
      <span key={`${part}-${index}`}>{part}</span>
    ),
  );
}

/**
 * The sidebar's navigation search.
 *
 * It searches ONLY the items this account may already see: `DashboardSidebar`
 * passes the output of `visibleNav`, so an admin item filtered out by the
 * permission matrix can never appear here, and a technician result can never
 * lead into an admin-only route. Matching is local; no request is made.
 *
 * Recent NAVIGATION searches live in their own `navigation` history context,
 * so they never mix with a table/map/module search bar. The list appears when
 * the empty field is focused; a submitted page search is saved when the user
 * picks a result.
 *
 * Keyboard: Ctrl/Cmd+K focus, ArrowUp/ArrowDown move, Enter opens, Escape
 * closes and blurs. In the collapsed desktop rail the field becomes an icon
 * button that expands the rail first.
 */
export function SidebarSearch({
  bands = [],
  collapsed = false,
  onRequestExpand = null,
  onNavigate = null,
  className = "",
}) {
  const navigate = useNavigate();
  const history = useSearchHistory(HISTORY_CONTEXT);
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const listId = useId();

  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [focusAfterExpand, setFocusAfterExpand] = useState(false);

  const items = useMemo(() => searchableItems(bands), [bands]);
  const trimmed = query.trim();
  const tokens = useMemo(
    () => trimmed.toLowerCase().split(/\s+/).filter(Boolean),
    [trimmed],
  );

  const results = useMemo(() => {
    if (tokens.length === 0) return [];

    return items
      .map((item, order) => ({ item, score: scoreItem(item, tokens), order }))
      .filter((entry) => entry.score !== null)
      .sort((a, b) => a.score - b.score || a.order - b.order)
      .slice(0, MAX_RESULTS)
      .map((entry) => entry.item);
  }, [items, tokens]);

  const showHistory = open && trimmed === "" && history.enabled;
  const showResults = open && trimmed !== "";
  const options = showHistory ? history.terms : results;

  // Focus the field after the collapsed rail expands. Runs only on the
  // transition the icon button (or the hotkey) requested.
  useEffect(() => {
    if (collapsed || !focusAfterExpand) return;

    setFocusAfterExpand(false);
    setOpen(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [collapsed, focusAfterExpand]);

  // Ctrl/Cmd+K anywhere in the dashboard. Both the desktop rail and the
  // mobile drawer mount this component; only the visible instance acts.
  useEffect(() => {
    function onKeyDown(event) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;

      event.preventDefault();

      if (collapsed) {
        setFocusAfterExpand(true);
        onRequestExpand?.();
        return;
      }

      const input = inputRef.current;

      // `getClientRects()` is empty for the rail hidden below `lg`.
      if (!input || input.getClientRects().length === 0) return;

      input.focus();
      setOpen(true);
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [collapsed, onRequestExpand]);

  // Click-away closes the panel.
  useEffect(() => {
    if (!open) return undefined;

    function onPointerDown(event) {
      if (!rootRef.current?.contains(event.target)) {
        setOpen(false);
        setActiveIndex(-1);
      }
    }

    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function close() {
    setOpen(false);
    setActiveIndex(-1);
  }

  function selectItem(item) {
    const cleaned = query.trim();

    if (cleaned.length >= 2) history.remember(cleaned);

    close();
    setQuery("");
    inputRef.current?.blur();
    onNavigate?.();
    navigate(item.to);
  }

  function pickHistoryTerm(term) {
    setQuery(term);
    setActiveIndex(-1);
    setOpen(true);
    history.remember(term);
    inputRef.current?.focus();
  }

  function onKeyDown(event) {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        if (!open) {
          setOpen(true);
          setActiveIndex(options.length > 0 ? 0 : -1);
          return;
        }
        if (options.length === 0) return;
        setActiveIndex((index) => (index + 1) % options.length);
        return;
      case "ArrowUp":
        event.preventDefault();
        if (!open || options.length === 0) return;
        setActiveIndex((index) => (index - 1 + options.length) % options.length);
        return;
      case "Enter": {
        if (!open) return;
        event.preventDefault();

        if (showHistory) {
          const term = options[activeIndex];
          if (term) pickHistoryTerm(term);
          return;
        }

        const item = results[activeIndex >= 0 ? activeIndex : 0];
        if (item) selectItem(item);
        return;
      }
      case "Escape":
        if (!open) return;
        event.preventDefault();
        event.stopPropagation();
        close();
        inputRef.current?.blur();
        return;
      default:
        return;
    }
  }

  if (collapsed) {
    return (
      <div className={`cvo-sidebar__search cvo-sidebar__search--collapsed ${className}`.trim()}>
        <button
          type="button"
          aria-label="Search navigation (Ctrl+K)"
          title="Search navigation (Ctrl+K)"
          onClick={() => {
            setFocusAfterExpand(true);
            onRequestExpand?.();
          }}
          className="cvo-sidebar__search-icon"
        >
          <Icon name="search" className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <div ref={rootRef} className={`cvo-sidebar__search relative z-20 ${className}`.trim()}>
      <div className="relative">
        <div className="flex h-9 items-center gap-2 rounded-xl border border-white/10 bg-black/20 px-2.5 transition focus-within:border-white/40 focus-within:ring-2 focus-within:ring-white/10">
          <Icon name="search" className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />

          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setOpen(true);
              setActiveIndex(event.target.value.trim() === "" ? -1 : 0);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={onKeyDown}
            placeholder="Search navigation..."
            aria-label="Search navigation"
            role="combobox"
            aria-expanded={open}
            aria-controls={showHistory || showResults ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={
              open && activeIndex >= 0 && options[activeIndex]
                ? `${listId}-option-${activeIndex}`
                : undefined
            }
            autoComplete="off"
            spellCheck="false"
            className="h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-xs font-medium text-white placeholder:text-[var(--sidebar-label)] focus:ring-0 focus:outline-none"
          />

          {query !== "" ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setActiveIndex(-1);
                inputRef.current?.focus();
              }}
              aria-label="Clear navigation search"
              className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[var(--sidebar-icon)] transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <Icon name="close" className="h-3 w-3" />
            </button>
          ) : (
            <kbd
              aria-hidden="true"
              className="hidden shrink-0 rounded border border-white/15 bg-white/5 px-1.5 py-0.5 text-[9px] font-semibold tracking-wide text-[var(--sidebar-label)] sm:inline"
            >
              Ctrl K
            </kbd>
          )}
        </div>

        {showHistory && (
          <div className="absolute inset-x-0 top-full z-50 mt-2">
            <SearchHistoryDropdown
              id={listId}
              terms={history.terms}
              activeIndex={activeIndex}
              onHover={setActiveIndex}
              onPick={pickHistoryTerm}
              onRemove={(term) => history.forget(term)}
              onClear={() => history.clear()}
              title="Recent navigation searches"
              emptyMessage="Navigation searches you run appear here for quick reuse."
            />
          </div>
        )}

        {showResults && (
          <div
            className="absolute inset-x-0 top-full z-50 mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-200 dark:bg-slate-100"
            role="group"
            aria-label="Navigation results"
          >
            <p className="px-3 pt-2.5 pb-1 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
              {results.length === 0 ? "No results" : "Pages"}
            </p>

            {results.length === 0 ? (
              <div role="status" className="px-3 pt-1 pb-3 text-xs text-slate-600">
                <p className="font-semibold text-slate-700">No results found</p>
                <p className="mt-1">
                  No page matches “{trimmed}”. Try “monitoring”, “map” or
                  “settings”.
                </p>
              </div>
            ) : (
              <ul
                id={listId}
                role="listbox"
                aria-label="Matching navigation pages"
                className="max-h-72 overflow-y-auto pb-1"
              >
                {results.map((item, index) => (
                  <li
                    key={`${item.to}-${item.label}`}
                    id={`${listId}-option-${index}`}
                    role="option"
                    aria-selected={index === activeIndex}
                    className={
                      index === activeIndex
                        ? "bg-brand-50 dark:bg-slate-200/60"
                        : "hover:bg-brand-50 dark:hover:bg-slate-200/60"
                    }
                  >
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label={item.label}
                      onClick={() => selectItem(item)}
                      className="flex w-full min-w-0 items-center gap-2.5 px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-700"
                    >
                      <Icon
                        name={item.icon}
                        className="h-4 w-4 shrink-0 text-brand-700 dark:text-brand-300"
                      />
                      <span className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-800 dark:text-slate-800">
                        <Highlight text={item.label} tokens={tokens} />
                      </span>
                      {item.group && (
                        <span className="shrink-0 text-[10px] font-medium text-slate-400">
                          {item.group}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <p className="border-t border-[var(--hr-line)] px-3 py-1.5 text-[10px] text-slate-400 dark:border-slate-200">
              ↑ ↓ to move · Enter to open · Esc to close
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export default SidebarSearch;
