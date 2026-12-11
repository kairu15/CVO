import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { useChartColors } from "../lib/charts";
import { AnimatedNumber } from "./AnimatedNumber";

/**
 * Donut card: a ring that draws itself, a centered total, and legend rows with
 * the count and share per slice.
 *
 * Fed from the existing animal-type distribution on the overview payload. The
 * ring and the legend share one palette (lib/charts), so hovering a row and
 * reading its slice never relies on colour alone — the label and value are
 * always visible.
 */

const canAnimate = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function DonutCard({
  title,
  caption,
  rows = [],
  unit = "records",
  index = 0,
}) {
  const { pie } = useChartColors();
  const total = rows.reduce((sum, row) => sum + (row.value ?? 0), 0);

  return (
    <section
      className="card cvo-rise p-5 sm:p-6"
      style={{ "--rise-index": index }}
    >
      <div>
        <h3 className="font-display text-base font-bold text-[var(--hr-text)]">
          {title}
        </h3>
        {caption && (
          <p className="mt-1 text-xs text-[var(--hr-muted)]">{caption}</p>
        )}
      </div>

      {total === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-[var(--hr-line)] px-4 py-8 text-center text-xs text-[var(--hr-muted)]">
          No records to split yet.
        </p>
      ) : (
        <div className="mt-4 grid gap-5 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)] sm:items-center">
          <div className="relative mx-auto h-44 w-44">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={rows}
                  dataKey="value"
                  nameKey="label"
                  innerRadius="68%"
                  outerRadius="94%"
                  paddingAngle={2}
                  stroke="none"
                  isAnimationActive={canAnimate()}
                  animationDuration={800}
                  animationEasing="ease-out"
                >
                  {rows.map((row, rowIndex) => (
                    <Cell
                      key={row.label}
                      fill={pie[rowIndex % pie.length]}
                    />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value) => [
                    Number(value).toLocaleString(),
                    unit,
                  ]}
                />
              </PieChart>
            </ResponsiveContainer>

            <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
              <span className="cvo-kpi__value justify-center text-2xl">
                <AnimatedNumber value={total} />
              </span>
              <span className="mt-0.5 text-[10px] font-semibold tracking-wide text-[var(--hr-muted)] uppercase">
                {unit}
              </span>
            </div>
          </div>

          <ul className="space-y-0.5">
            {rows.map((row, rowIndex) => {
              const value = row.value ?? 0;
              const pct = Math.round((value / total) * 100);

              return (
                <li
                  key={row.label}
                  className="flex items-center gap-2 rounded-lg px-1.5 py-1.5 transition hover:bg-[var(--hr-surface-subtle)]"
                >
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: pie[rowIndex % pie.length] }}
                  />
                  <span className="min-w-0 flex-1 truncate text-xs text-[var(--hr-text)]">
                    {row.label}
                  </span>
                  <span className="shrink-0 text-xs font-semibold text-[var(--hr-text)] tabular-nums">
                    {value.toLocaleString()}
                  </span>
                  <span className="w-9 shrink-0 text-right text-[11px] text-[var(--hr-muted)] tabular-nums">
                    {pct}%
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
