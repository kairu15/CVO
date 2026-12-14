import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icons";

/**
 * A date field with the app's own calendar.
 *
 * The real `<input type="date">` stays in the page, so the id/label, typing,
 * `min`/`max`, form submission and every existing test keep working. Its
 * browser-drawn calendar (and the browser-drawn icon) are hidden and a clean
 * month grid opens instead, in the same panel style as the shared dropdown.
 */

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const PANEL_WIDTH = 272;
const PANEL_HEIGHT = 340;
const PANEL_GAP = 4;
const VIEWPORT_MARGIN = 8;

function pad(number) {
  return String(number).padStart(2, "0");
}

/** "2026-12-13" → { year, month, day }; null when empty or partial. */
function parseIso(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ""));
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (month < 0 || month > 11) return null;
  return { year, month, day };
}

function isoOf(year, month, day) {
  return `${year}-${pad(month + 1)}-${pad(day)}`;
}

function todayParts() {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth(), day: now.getDate() };
}

function daysInMonth(year, month) {
  return new Date(year, month + 1, 0).getDate();
}

function firstWeekday(year, month) {
  return new Date(year, month, 1).getDay();
}

/** Where the calendar goes: below the field, or above it near the page bottom. */
function panelPlacement(rect) {
  const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_MARGIN;
  const spaceAbove = rect.top - VIEWPORT_MARGIN;
  const openUp = spaceBelow < PANEL_HEIGHT && spaceAbove > spaceBelow;

  return {
    position: "fixed",
    left: Math.min(
      Math.max(VIEWPORT_MARGIN, rect.left),
      Math.max(VIEWPORT_MARGIN, window.innerWidth - PANEL_WIDTH - VIEWPORT_MARGIN),
    ),
    width: PANEL_WIDTH,
    ...(openUp
      ? { bottom: window.innerHeight - rect.top + PANEL_GAP }
      : { top: rect.bottom + PANEL_GAP }),
    zIndex: 80,
  };
}

/** Set the value the way a person would, so React's onChange still fires. */
function applyValue(node, next) {
  const descriptor = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value",
  );
  descriptor?.set?.call(node, next);
  node.dispatchEvent(new Event("input", { bubbles: true }));
  node.dispatchEvent(new Event("change", { bubbles: true }));
}

export function DateField({
  id,
  value = "",
  onChange,
  className = "",
  disabled = false,
  ...inputProps
}) {
  const selected = parseIso(value);
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState(null);
  const [cursor, setCursor] = useState(
    () => parseIso(value) ?? todayParts(),
  );

  const wrapRef = useRef(null);
  const inputRef = useRef(null);
  const panelRef = useRef(null);

  const today = useMemo(() => todayParts(), []);

  function openCalendar() {
    const wrap = wrapRef.current;
    if (!wrap || disabled) return;

    setCursor(parseIso(value) ?? today);
    setPanel(panelPlacement(wrap.getBoundingClientRect()));
    setOpen(true);
  }

  function close(refocusInput = false) {
    setOpen(false);
    if (refocusInput) inputRef.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!open) return undefined;

    function onPointerDown(event) {
      if (wrapRef.current?.contains(event.target)) return;
      if (panelRef.current?.contains(event.target)) return;
      setOpen(false);
    }

    function onScroll(event) {
      if (panelRef.current?.contains(event.target)) return;
      setOpen(false);
    }

    function onResize() {
      setOpen(false);
    }

    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);

    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  // The grid takes focus so arrows and Escape work straight after opening.
  useEffect(() => {
    if (open) panelRef.current?.focus({ preventScroll: true });
  }, [open]);

  function pick(next) {
    const node = inputRef.current;
    if (!node) return;
    setOpen(false);
    applyValue(node, next);
  }

  function moveCursor(days) {
    const date = new Date(cursor.year, cursor.month, cursor.day + days);
    setCursor({
      year: date.getFullYear(),
      month: date.getMonth(),
      day: date.getDate(),
    });
  }

  function moveMonth(offset) {
    const date = new Date(cursor.year, cursor.month + offset, 1);
    const year = date.getFullYear();
    const month = date.getMonth();
    setCursor({
      year,
      month,
      day: Math.min(cursor.day, daysInMonth(year, month)),
    });
  }

  function onPanelKeyDown(event) {
    const key = event.key;

    if (key === "Escape") {
      event.preventDefault();
      close(true);
      return;
    }

    if (key === "Enter" || key === " ") {
      event.preventDefault();
      pick(isoOf(cursor.year, cursor.month, cursor.day));
      return;
    }

    const steps = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    };

    if (key in steps) {
      event.preventDefault();
      moveCursor(steps[key]);
      return;
    }

    if (key === "PageUp" || key === "PageDown") {
      event.preventDefault();
      moveMonth(key === "PageUp" ? -1 : 1);
      return;
    }

    if (key === "Home") {
      event.preventDefault();
      const date = new Date(cursor.year, cursor.month, 1);
      setCursor({ year: date.getFullYear(), month: date.getMonth(), day: 1 });
      return;
    }

    if (key === "End") {
      event.preventDefault();
      setCursor((current) => ({
        ...current,
        day: daysInMonth(current.year, current.month),
      }));
    }
  }

  const cells = useMemo(() => {
    const leading = firstWeekday(cursor.year, cursor.month);
    const total = daysInMonth(cursor.year, cursor.month);
    const list = Array.from({ length: leading }, () => null);
    for (let day = 1; day <= total; day += 1) list.push(day);
    while (list.length % 7 !== 0) list.push(null);
    return list;
  }, [cursor.year, cursor.month]);

  const selectedIso = selected ? isoOf(selected.year, selected.month, selected.day) : "";
  const cursorIso = isoOf(cursor.year, cursor.month, cursor.day);
  const todayIso = isoOf(today.year, today.month, today.day);

  const calendar = open && panel && typeof document !== "undefined"
    ? createPortal(
        <div
          ref={panelRef}
          className="cvo-date__panel"
          style={panel}
          tabIndex={-1}
          role="dialog"
          aria-label="Choose a date"
          onKeyDown={onPanelKeyDown}
        >
          <div className="cvo-date__head">
            <button
              type="button"
              className="cvo-date__nav"
              onClick={() => moveMonth(-1)}
              aria-label="Previous month"
            >
              <Icon name="arrow-left" className="h-4 w-4" />
            </button>
            <p className="cvo-date__month" aria-live="polite">
              {MONTHS[cursor.month]} {cursor.year}
            </p>
            <button
              type="button"
              className="cvo-date__nav"
              onClick={() => moveMonth(1)}
              aria-label="Next month"
            >
              <Icon name="arrow-right" className="h-4 w-4" />
            </button>
          </div>

          <div className="cvo-date__week" aria-hidden="true">
            {WEEKDAYS.map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>

          <div className="cvo-date__grid">
            {cells.map((day, index) =>
              day === null ? (
                <span key={`blank-${index}`} className="cvo-date__blank" />
              ) : (
                <button
                  key={day}
                  type="button"
                  className={`cvo-date__day${
                    isoOf(cursor.year, cursor.month, day) === selectedIso
                      ? " cvo-date__day--selected"
                      : ""
                  }${isoOf(cursor.year, cursor.month, day) === cursorIso ? " cvo-date__day--cursor" : ""}${
                    isoOf(cursor.year, cursor.month, day) === todayIso ? " cvo-date__day--today" : ""
                  }`}
                  onClick={() => pick(isoOf(cursor.year, cursor.month, day))}
                  aria-label={isoOf(cursor.year, cursor.month, day)}
                  aria-current={isoOf(cursor.year, cursor.month, day) === todayIso ? "date" : undefined}
                >
                  {day}
                </button>
              ),
            )}
          </div>

          <div className="cvo-date__foot">
            <button
              type="button"
              className="cvo-date__link"
              onClick={() => pick(todayIso)}
            >
              Today
            </button>
            <button
              type="button"
              className="cvo-date__link cvo-date__link--muted"
              onClick={() => pick("")}
            >
              Clear
            </button>
          </div>
        </div>,
        document.body,
      )
    : null;

  return (
    <div ref={wrapRef} className="cvo-date" data-disabled={disabled ? "true" : undefined}>
      <input
        ref={inputRef}
        id={id}
        type="date"
        value={value}
        onChange={onChange}
        disabled={disabled}
        className={`${className} cvo-date__input`.trim()}
        {...inputProps}
      />
      <button
        type="button"
        className="cvo-date__toggle"
        onClick={(event) => {
          // A wrapping <label> would forward this click to the input and open
          // the browser's own calendar on top of ours.
          event.preventDefault();
          if (open) close();
          else openCalendar();
        }}
        disabled={disabled}
        aria-label={open ? "Close calendar" : "Open calendar"}
        aria-expanded={open}
      >
        <Icon name="calendar" className="h-4 w-4" />
      </button>

      {calendar}
    </div>
  );
}

export default DateField;
