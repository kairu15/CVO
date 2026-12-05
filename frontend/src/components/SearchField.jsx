import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "./Icons";
import { SearchHistoryDropdown } from "./SearchHistoryDropdown";
import { useSearchHistory } from "../hooks/useSearchHistory";

/**
 * The one search field used by every filter panel.
 *
 * A consistent height, icon position, placeholder treatment and clear button
 * across modules — the pages used to each size their own search input, so the
 * box jumped height and clipped its placeholder from screen to screen.
 *
 * `context` is this search bar's stable name (e.g. `beneficiaries`). When it
 * is set and a user is signed in, the field carries that account's recent
 * searches for this bar: a panel opens on focus (and on ArrowDown), a
 * submitted or completed search is recorded, and a saved term can be run
 * again, removed, or cleared away. Without it (the public pages), the field
 * is exactly the old field — no panel, no requests.
 *
 * Only a real search is recorded: pressing Enter, or leaving the field with at
 * least two characters — never every keystroke, and never a blank query.
 *
 * @param {object} props
 * @param {string} props.id input id (also used by the label)
 * @param {string} props.value
 * @param {(value: string) => void} props.onChange
 * @param {string} [props.label] visible label above the field
 * @param {string} [props.placeholder]
 * @param {string} [props.ariaLabel] accessible name when the label is hidden
 * @param {string} [props.className] wrapper layout class
 * @param {string} [props.inputClassName] extra input classes
 * @param {string|null} [props.context] this bar's history context
 * @param {(term: string) => void} [props.onSubmit] notified on a submitted search
 */
export function SearchField({
  id,
  value,
  onChange,
  label = "Search",
  placeholder = "Search…",
  ariaLabel,
  className = "",
  inputClassName = "",
  context = null,
  onSubmit,
}) {
  const history = useSearchHistory(context);
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const showHistory = open && history.enabled;
  const terms = history.terms;

  // Click-away closes the panel. Only bound while it is open, so a field with
  // no history adds no document listener.
  useEffect(() => {
    if (!showHistory) return undefined;

    const onPointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) {
        setOpen(false);
        setActiveIndex(-1);
      }
    };

    document.addEventListener("pointerdown", onPointerDown);

    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [showHistory]);

  function close() {
    setOpen(false);
    setActiveIndex(-1);
  }

  /** Run a saved term again: fill the field, record it (moves it to the top). */
  function pick(term) {
    onChange(term);
    history.remember(term);
    onSubmit?.(term);
    close();
    inputRef.current?.focus();
  }

  function submit() {
    const cleaned = value.trim();

    if (cleaned.length >= 2) history.remember(cleaned);

    onSubmit?.(cleaned);
    close();
  }

  function onKeyDown(event) {
    // Enter is the field's own submit, with or without a history panel.
    if (event.key === "Enter") {
      event.preventDefault();
      if (open && history.enabled && activeIndex >= 0 && terms[activeIndex]) {
        pick(terms[activeIndex]);
      } else {
        submit();
      }
      return;
    }

    if (!history.enabled) return;

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        if (terms.length === 0) {
          setOpen(true);
          return;
        }
        if (!open) {
          setOpen(true);
          setActiveIndex(0);
          return;
        }
        setActiveIndex((index) => (index + 1) % terms.length);
        return;
      case "ArrowUp":
        if (!open || terms.length === 0) return;
        event.preventDefault();
        setActiveIndex((index) => (index - 1 + terms.length) % terms.length);
        return;
      case "Escape":
        if (!open) return;
        event.preventDefault();
        // Close ONLY this panel: the page's own Escape handlers must not act.
        event.stopPropagation();
        close();
        return;
      default:
        return;
    }
  }

  function onBlur(event) {
    // Moving focus inside this field (the dropdown cancels mousedown, so it
    // never blurs) keeps the panel; leaving it completes a search.
    if (rootRef.current?.contains(event.relatedTarget)) return;

    const cleaned = value.trim();

    if (cleaned.length >= 2) history.remember(cleaned);

    close();
  }

  return (
    <div ref={rootRef} className={`filter-field filter-field--search ${className}`.trim()}>
      {label ? (
        <label htmlFor={id} className="filter-label">
          {label}
        </label>
      ) : null}

      <div className="relative min-w-0">
        <Icon
          name="search"
          className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
        />
        <input
          ref={inputRef}
          id={id}
          type="search"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onFocus={() => {
            if (terms.length > 0) setOpen(true);
          }}
          onKeyDown={onKeyDown}
          onBlur={onBlur}
          placeholder={placeholder}
          aria-label={ariaLabel ?? label ?? placeholder}
          aria-expanded={showHistory}
          aria-controls={showHistory ? listId : undefined}
          aria-activedescendant={
            showHistory && activeIndex >= 0 ? `${listId}-option-${activeIndex}` : undefined
          }
          autoComplete="off"
          className={`field pr-10 pl-9 ${inputClassName}`.trim()}
        />

        {value !== "" && (
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label="Clear search"
            className="absolute top-1/2 right-1.5 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-brand-700 dark:hover:bg-slate-200/70 dark:hover:text-slate-100"
          >
            <Icon name="close" className="h-3.5 w-3.5" />
          </button>
        )}

        {showHistory && (
          <div className="absolute top-full right-0 left-0 z-30 mt-1.5">
            <SearchHistoryDropdown
              id={listId}
              terms={terms}
              activeIndex={activeIndex}
              onHover={setActiveIndex}
              onPick={pick}
              onRemove={(term) => history.forget(term)}
              onClear={() => history.clear()}
            />
          </div>
        )}
      </div>
    </div>
  );
}
