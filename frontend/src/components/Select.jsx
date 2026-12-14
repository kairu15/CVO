import {
  Children,
  Fragment,
  isValidElement,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icons";

/**
 * One dropdown for the whole app.
 *
 * The browser draws the popup of a plain <select> itself — a cramped list with
 * the operating system's blue row that no page style can reach. This component
 * keeps the real <select> (so `id`/`label htmlFor`, `name`, `required`, form
 * submission, keyboard focus and every existing test still work) but paints a
 * clean list in its place.
 *
 * The native control stays in the page, transparent and unfocusable by mouse,
 * so a screen reader and a keyboard still see a normal select. The visible
 * button mirrors it and opens the styled list.
 *
 * Children stay `<option>`/`<optgroup>` exactly as before, so a call site only
 * changes its tag name.
 */

const PANEL_MAX_HEIGHT = 320;
const PANEL_MIN_HEIGHT = 140;
const PANEL_GAP = 4;
const VIEWPORT_MARGIN = 8;

/** Flatten option/optgroup children into one list, keeping group labels. */
function collectOptions(children, out = [], group = null) {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;

    if (child.type === Fragment) {
      collectOptions(child.props.children, out, group);
      return;
    }

    if (child.type === "optgroup") {
      collectOptions(child.props.children, out, child.props.label ?? null);
      return;
    }

    if (child.type === "option") {
      out.push({
        value: String(child.props.value ?? ""),
        label: child.props.children,
        disabled: Boolean(child.props.disabled),
        group,
      });
    }
  });

  return out;
}

/** Plain text of an option label, for the trigger's own display. */
function labelText(node) {
  if (node === null || node === undefined || node === false) return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(labelText).join("");
  if (isValidElement(node)) return labelText(node.props.children);
  return "";
}

/** Where the popup goes: below the control, or above it near the page bottom. */
function panelPlacement(rect) {
  const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_MARGIN;
  const spaceAbove = rect.top - VIEWPORT_MARGIN;
  const openUp = spaceBelow < PANEL_MIN_HEIGHT && spaceAbove > spaceBelow;

  return {
    position: "fixed",
    left: Math.max(VIEWPORT_MARGIN, rect.left),
    width: rect.width,
    maxHeight: Math.min(
      PANEL_MAX_HEIGHT,
      Math.max(PANEL_MIN_HEIGHT / 2, openUp ? spaceAbove : spaceBelow),
    ),
    ...(openUp
      ? { bottom: window.innerHeight - rect.top + PANEL_GAP }
      : { top: rect.bottom + PANEL_GAP }),
    zIndex: 80,
  };
}

/** Set the value the way a person would, so React's onChange still fires. */
function applyValue(node, next) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
  descriptor?.set?.call(node, next);
  node.dispatchEvent(new Event("change", { bubbles: true }));
}

export function Select({
  children,
  className = "",
  wrapperClassName = "",
  value,
  disabled = false,
  disabledHint = "Not available yet",
  onChange,
  ...selectProps
}) {
  const options = collectOptions(children);
  // A control given its own width (a pager, a small inline filter) keeps it;
  // everything else fills its column like the native select did.
  const autoWidth = /(^|\s)!?w-(auto|\d+|px)(\s|$)/.test(className);
  const selectedIndex = options.findIndex((option) => option.value === String(value ?? ""));
  const selected = selectedIndex >= 0 ? options[selectedIndex] : options[0] ?? null;

  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [panel, setPanel] = useState(null);
  const [hovered, setHovered] = useState(false);

  const wrapRef = useRef(null);
  const triggerRef = useRef(null);
  const listRef = useRef(null);
  const selectRef = useRef(null);

  function close() {
    setOpen(false);
  }

  function openMenu() {
    const trigger = triggerRef.current;
    if (!trigger || disabled) return;

    setPanel(panelPlacement(trigger.getBoundingClientRect()));
    setActive(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  }

  // A scroll or resize under an open popup would leave it floating away from
  // its control, so it closes instead.
  useEffect(() => {
    if (!open) return undefined;

    function onPointerDown(event) {
      if (wrapRef.current?.contains(event.target)) return;
      if (listRef.current?.contains(event.target)) return;
      close();
    }

    function onScroll(event) {
      if (listRef.current?.contains(event.target)) return;
      close();
    }

    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);

    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  function commit(next) {
    const node = selectRef.current;
    if (!node || next === undefined) return;

    setOpen(false);
    applyValue(node, next);
  }

  function onKeyDown(event) {
    const key = event.key;

    if (key === "Escape") {
      if (!open) return;
      event.preventDefault();
      close();
      return;
    }

    if (key === "Tab") {
      close();
      return;
    }

    if (key === "ArrowDown" || key === "ArrowUp") {
      event.preventDefault();

      if (!open) {
        openMenu();
        return;
      }

      setActive((index) => {
        const step = key === "ArrowDown" ? 1 : -1;
        return (index + step + options.length) % Math.max(1, options.length);
      });
      return;
    }

    if (key === "Home" && open) {
      event.preventDefault();
      setActive(0);
      return;
    }

    if (key === "End" && open) {
      event.preventDefault();
      setActive(Math.max(0, options.length - 1));
      return;
    }

    if (key === " " && !open) {
      // Space opens the list, as a native select does — just this list.
      event.preventDefault();
      openMenu();
      return;
    }

    if (key === "Enter" && open) {
      event.preventDefault();
      const option = options[active];
      if (option && !option.disabled) commit(option.value);
    }
  }

  // Pressing inside the panel must not move focus away from the real select:
  // the click on an option would otherwise be lost to the focus handling.
  const list = open && panel && typeof document !== "undefined"
    ? createPortal(
        <div
          ref={listRef}
          className="cvo-select__panel"
          style={panel}
          aria-hidden="true"
          onPointerDown={(event) => {
            // Mouse only: a touch drag may need to scroll the list.
            if (event.pointerType !== "touch") event.preventDefault();
          }}
        >
          {options.map((option, index) => {
            const showGroup = option.group && option.group !== options[index - 1]?.group;

            return (
              <Fragment key={`${option.group ?? ""}-${option.value}-${index}`}>
                {showGroup ? (
                  <p className="cvo-select__group">{option.group}</p>
                ) : null}
                <div
                  className={`cvo-select__option${
                    option.value === (selected?.value ?? "") ? " cvo-select__option--selected" : ""
                  }${index === active ? " cvo-select__option--active" : ""}${
                    option.disabled ? " cvo-select__option--disabled" : ""
                  }`}
                  data-sound-hover="dropdown-option"
                  onPointerEnter={() => setActive(index)}
                  onClick={() => {
                    if (!option.disabled) commit(option.value);
                  }}
                >
                  {option.label}
                </div>
              </Fragment>
            );
          })}
        </div>,
        document.body,
      )
    : null;

  return (
    // Keys arrive from the trigger after a click and from the real select
    // after Tab, so both use the same list.
    <div
      ref={wrapRef}
      className={`cvo-select${autoWidth ? " cvo-select--auto" : ""} ${wrapperClassName}`.trim()}
      data-disabled={disabled ? "true" : undefined}
      data-hovered={disabled && hovered ? "true" : undefined}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onKeyDown={onKeyDown}
    >
      {/* A div, not a button: a <button> is a labelable element, so a form
          label that wraps this field would bind to the trigger instead of the
          real select. */}
      <div
        ref={triggerRef}
        role="button"
        tabIndex={-1}
        aria-hidden="true"
        aria-expanded={open}
        aria-disabled={disabled || undefined}
        data-hint={disabled ? disabledHint : undefined}
        // A disabled control never takes focus, so it shows no focus ring.
        onMouseDown={(event) => {
          if (disabled) event.preventDefault();
        }}
        onClick={(event) => {
          // Many forms wrap the field in a <label>. Without this, the label
          // forwards the click to the real select, which then opens the
          // browser's own list on top of ours and keeps the pick.
          event.preventDefault();
          if (open) close();
          else openMenu();
        }}
        data-value={labelText(selected?.label)}
        className={`${className} cvo-select__trigger`.trim()}
      >
        {/* The label is drawn in CSS (content: attr(data-value)), not text: the
            real options are already in the page, so repeating the text here
            would double every match for anyone reading the page's text. */}
        <Icon
          name="chevron-down"
          className={`cvo-select__chevron${open ? " cvo-select__chevron--open" : ""}`}
        />
      </div>

      <select
        ref={selectRef}
        {...selectProps}
        value={value}
        disabled={disabled}
        onChange={(event) => {
          onChange?.(event);
          close();
        }}
        className="cvo-select__native"
      >
        {children}
      </select>

      {list}
    </div>
  );
}

export default Select;
