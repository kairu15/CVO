import { Link } from "react-router-dom";
import { AnimatedNumber } from "./AnimatedNumber";
import { Icon } from "./Icons";

/**
 * Dashboard KPI tile: circular outlined icon badge, muted label, big counted
 * number and one footnote line.
 *
 * The value is a raw number and is formatted here, so the number can tween on
 * refresh. `hint` stays a plain string — the existing explanatory copy
 * ("9 geo-tagged", "25 all time") is passed through untouched.
 */
export function KpiCard({
  icon,
  label,
  value,
  hint,
  to,
  index = 0,
  tone = "default",
}) {
  const numeric = Number(value) || 0;

  const body = (
    <>
      <span className="cvo-kpi__icon">
        <Icon name={icon} className="h-5 w-5" />
      </span>
      <div className="mt-4">
        <p className="cvo-kpi__label">{label}</p>
        <p className="cvo-kpi__value mt-1">
          <AnimatedNumber value={numeric} />
        </p>
        {hint && <p className="cvo-kpi__hint mt-1">{hint}</p>}
      </div>
    </>
  );

  const className = `cvo-kpi cvo-rise ${
    tone === "warning" ? "cvo-kpi--warning" : ""
  }`;
  const style = { "--rise-index": index };

  if (!to) {
    return (
      <div className={className} style={style}>
        {body}
      </div>
    );
  }

  return (
    <Link to={to} className={className} style={style}>
      {body}
    </Link>
  );
}
