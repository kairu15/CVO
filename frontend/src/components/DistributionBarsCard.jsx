import { Link } from "react-router-dom";
import { AnimatedNumber } from "./AnimatedNumber";

/**
 * Ranked distribution card: a title, ranked rows with a fill-in-place bar,
 * the count and the percentage.
 *
 * Fed from data the dashboard already loads (barangay coverage today); the
 * bars grow left → right with a small stagger and the counts tween, so a
 * refresh reads as a change rather than a repaint.
 */
export function DistributionBarsCard({
  title,
  description,
  rows = [],
  total = 0,
  unit = "households",
  to,
  linkLabel = "View all",
  emptyLabel = "No records yet.",
  index = 0,
}) {
  const max = Math.max(...rows.map((row) => row.value ?? 0), 1);

  return (
    <section
      className="card cvo-rise flex flex-col p-5"
      style={{ "--rise-index": index }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-sm font-bold text-[var(--hr-text)]">
            {title}
          </h3>
          <p className="mt-0.5 text-xs text-[var(--hr-muted)]">
            {description ??
              `${total.toLocaleString()} ${unit} across ${rows.length} barangays`}
          </p>
        </div>
        {to && (
          <Link
            to={to}
            className="shrink-0 rounded-pill border border-[var(--hr-line)] px-2.5 py-1 text-[10px] font-semibold text-[var(--hr-text)] transition hover:bg-[var(--hr-surface-subtle)]"
          >
            {linkLabel}
          </Link>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-[var(--hr-line)] px-4 py-6 text-center text-xs text-[var(--hr-muted)]">
          {emptyLabel}
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-[var(--hr-line)]">
          {rows.map((row, rowIndex) => {
            const value = row.value ?? 0;
            const pct = total > 0 ? Math.round((value / total) * 100) : 0;

            return (
              <li key={row.label} className="py-2.5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate text-xs font-semibold text-[var(--hr-text)]">
                    {row.label}
                  </span>
                  <span className="shrink-0 font-display text-sm font-semibold text-[var(--hr-text)] tabular-nums">
                    <AnimatedNumber value={value} />
                    <span className="ml-2 text-[11px] font-medium text-[var(--hr-muted)]">
                      {pct}%
                    </span>
                  </span>
                </div>
                <div className="cvo-rank__track mt-2">
                  <div
                    className="cvo-rank__fill"
                    style={{
                      width: `${Math.max(4, (value / max) * 100)}%`,
                      "--i": rowIndex,
                    }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
