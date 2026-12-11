import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useChartColors } from "../lib/charts";
import { SegmentedControl } from "./SegmentedControl";

/**
 * The dashboard's hero chart: one activity chart over the trailing 12 months,
 * switched between the three groupings the aggregate already returns.
 *
 * Every series is existing data from `GET /api/v1/admin/dashboard`:
 *   Monitoring     monitoring.records_by_month (one bar per month)
 *   Dispersals     dispersal.trend (dispersals + re-dispersals stacked)
 *   Beneficiaries  beneficiaries.registrations_by_month (one bar per month)
 *
 * The tabs are presentation only: no new query, and the y-axis rescales from
 * whatever the selected series contains.
 */

const TABS = [
  { id: "monitoring", label: "Monitoring" },
  { id: "dispersals", label: "Dispersals" },
  { id: "beneficiaries", label: "Beneficiaries" },
];

const shortMonth = (row) => ({
  ...row,
  short: row.label?.replace(/ \d{4}$/, "") ?? row.month ?? "",
});

export function ProgramTrendCard({ monitoring = [], dispersals = [], beneficiaries = [] }) {
  const [tab, setTab] = useState("monitoring");
  const { colors, axis } = useChartColors();

  const rows = useMemo(() => {
    if (tab === "dispersals") return dispersals.map(shortMonth);
    if (tab === "beneficiaries") return beneficiaries.map(shortMonth);
    return monitoring.map(shortMonth);
  }, [tab, monitoring, dispersals, beneficiaries]);

  const stacked = tab === "dispersals";
  const total = rows.reduce(
    (sum, row) =>
      sum +
      (stacked
        ? (row.dispersals ?? 0) + (row.re_dispersals ?? 0)
        : (row.total ?? 0)),
    0,
  );
  const hasData = rows.some((row) =>
    stacked
      ? (row.dispersals ?? 0) + (row.re_dispersals ?? 0) > 0
      : (row.total ?? 0) > 0,
  );

  return (
    <section className="card cvo-rise flex flex-col p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-base font-bold text-[var(--hr-text)]">
            Program activity
          </h3>
          <p className="mt-1 text-xs text-[var(--hr-muted)]">
            Trailing 12 months · city-wide
          </p>
        </div>
        <SegmentedControl
          options={TABS}
          value={tab}
          onChange={setTab}
          label="Program activity grouping"
        />
      </div>

      <div className="mt-5 h-[16.5rem]">
        {hasData ? (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={rows}
              margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
              barCategoryGap="28%"
            >
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="#e5e2d9"
                vertical={false}
              />
              <XAxis
                dataKey="short"
                tick={axis}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                tick={axis}
                tickLine={false}
                axisLine={false}
                allowDecimals={false}
              />
              <Tooltip
                cursor={{ fill: "rgb(22 71 51 / 0.06)" }}
                formatter={(value, name) => [
                  Number(value).toLocaleString(),
                  name,
                ]}
              />
              {stacked ? (
                <>
                  <Bar
                    dataKey="dispersals"
                    name="Dispersals"
                    stackId="activity"
                    fill={colors.primary}
                    maxBarSize={24}
                    animationDuration={750}
                  />
                  <Bar
                    dataKey="re_dispersals"
                    name="Re-dispersals"
                    stackId="activity"
                    fill={colors.tint}
                    radius={[6, 6, 0, 0]}
                    maxBarSize={24}
                    animationDuration={750}
                  />
                </>
              ) : (
                <Bar
                  dataKey="total"
                  name={tab === "beneficiaries" ? "Registered" : "Records"}
                  fill={colors.primary}
                  radius={[6, 6, 0, 0]}
                  maxBarSize={24}
                  animationDuration={750}
                />
              )}
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <div className="grid h-full place-items-center rounded-xl border border-dashed border-[var(--hr-line)] text-xs text-[var(--hr-muted)]">
            No records in the trailing 12 months.
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--hr-line)] pt-3">
        <div className="flex flex-wrap items-center gap-4 text-[11px] text-[var(--hr-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-2 w-2 rounded-full"
              style={{ background: colors.primary }}
            />
            {stacked
              ? "Dispersals"
              : tab === "beneficiaries"
                ? "New registrations"
                : "Monitoring records"}
          </span>
          {stacked && (
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full"
                style={{ background: colors.tint }}
              />
              Re-dispersals
            </span>
          )}
        </div>
        <p className="text-[11px] text-[var(--hr-muted)]">
          Total{" "}
          <span className="font-display text-sm font-semibold text-[var(--hr-text)] tabular-nums">
            {total.toLocaleString()}
          </span>
        </p>
      </div>
    </section>
  );
}
