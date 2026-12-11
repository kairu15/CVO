/**
 * Pill segmented control with a single sliding indicator.
 *
 * One absolutely-positioned pill moves and resizes between equal-width
 * options, so the selection animates as one continuous element rather than
 * two backgrounds swapping. Reused by the dashboard trend card and any future
 * view switcher.
 *
 * `role="tablist"` / `aria-selected` are set for assistive tech; the caller
 * owns the panel the tabs control.
 */
export function SegmentedControl({ options, value, onChange, label = "View" }) {
  const index = Math.max(
    0,
    options.findIndex((option) => option.id === value),
  );

  return (
    <div
      role="tablist"
      aria-label={label}
      className="cvo-segmented"
      style={{ "--n": options.length }}
    >
      <span
        aria-hidden="true"
        className="cvo-segmented__indicator"
        style={{ "--i": index }}
      />
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="tab"
          aria-selected={option.id === value}
          onClick={() => onChange(option.id)}
          className="cvo-segmented__btn"
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
