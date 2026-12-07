import { useState } from "react";
import { Icon } from "./Icons";

/**
 * The recent-searches panel attached to a search field.
 *
 * Mousedown is cancelled at the root: picking a term, removing one, or
 * clearing must not blur the input first (a blur would re-record the text
 * that is still in the field, undoing the removal).
 *
 * @param {object} props
 * @param {string} props.id listbox id, referenced by the input's aria-controls
 * @param {string[]} props.terms most recent first
 * @param {number} [props.activeIndex] keyboard-highlighted row (-1 = none)
 * @param {(term: string) => void} props.onPick run the saved search again
 * @param {(term: string) => void} props.onRemove drop one term
 * @param {() => void} props.onClear drop this search bar's history
 * @param {(index: number) => void} [props.onHover] highlight on hover
 */
export function SearchHistoryDropdown({
  id,
  terms,
  activeIndex = -1,
  onPick,
  onRemove,
  onClear,
  onHover,
  title = "Recent searches",
  emptyMessage = "No recent searches yet. Searches you run on this page appear here for quick reuse.",
}) {
  const [confirming, setConfirming] = useState(false);

  return (
    <div
      role="group"
      aria-label="Recent searches"
      onMouseDown={(event) => event.preventDefault()}
      className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg dark:border-slate-200 dark:bg-slate-100"
    >
      <div className="flex items-center justify-between gap-2 px-3 pt-2.5 pb-1">
        <p className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
          {title}
        </p>

        {terms.length > 0 &&
          (confirming ? (
            <span className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setConfirming(false);
                  onClear();
                }}
                className="rounded-pill bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400"
              >
                Clear all
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="rounded-pill px-2 py-1 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 dark:text-slate-400 dark:hover:bg-slate-200/70"
              >
                Cancel
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="rounded-pill px-2 py-1 text-[11px] font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 dark:hover:bg-slate-200/70 dark:hover:text-slate-300"
            >
              Clear history
            </button>
          ))}
      </div>

      {terms.length === 0 ? (
        <p className="px-3 pt-1 pb-3 text-xs text-slate-500">{emptyMessage}</p>
      ) : (
        <ul
          id={id}
          role="listbox"
          aria-label="Recent search terms"
          className="max-h-64 overflow-y-auto pb-1"
        >
          {terms.map((term, index) => (
            <li
              key={term}
              id={`${id}-option-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              onMouseEnter={() => onHover?.(index)}
              className={`group flex items-center transition-colors ${
                index === activeIndex
                  ? "bg-brand-50 dark:bg-slate-200/60"
                  : "hover:bg-brand-50 dark:hover:bg-slate-200/60"
              }`}
            >
              <button
                type="button"
                tabIndex={-1}
                onClick={() => onPick(term)}
                className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left text-xs text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-700 dark:text-slate-300"
              >
                <Icon name="search" className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span className="truncate">{term}</span>
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={() => onRemove(term)}
                aria-label={`Remove “${term}” from search history`}
                className="mr-1 grid h-7 w-7 shrink-0 place-items-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 dark:hover:bg-slate-200/70 dark:hover:text-slate-300"
              >
                <Icon name="close" className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
