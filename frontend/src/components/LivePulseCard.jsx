import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "./Icons";

/**
 * The accent "live" card in the right column.
 *
 * A filled brand card (sage in dark mode) carrying a real, ticking clock in
 * Asia/Manila plus the two live counters the overview payload already returns:
 * visits needing review and visits in the last 30 days. The links are the
 * existing module routes — there is no timer to start or stop in this system,
 * so the reference's running/idle timer states are intentionally not imitated.
 */

const MANILA = "Asia/Manila";

function useManilaClock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  return now;
}

function timeLabel(date) {
  try {
    return date.toLocaleTimeString("en-PH", {
      timeZone: MANILA,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
  } catch {
    return date.toLocaleTimeString();
  }
}

function dateLabel(date) {
  try {
    return date.toLocaleDateString("en-PH", {
      timeZone: MANILA,
      weekday: "long",
      month: "long",
      day: "numeric",
    });
  } catch {
    return date.toLocaleDateString();
  }
}

export function LivePulseCard({
  roleKey = "admin",
  needsReview = 0,
  visitsLast30Days = 0,
  activeTechnicians = 0,
}) {
  const now = useManilaClock();

  return (
    <section className="cvo-live cvo-rise" style={{ "--rise-index": 1 }} aria-label="Program pulse">
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-2 text-xs font-semibold">
          <span aria-hidden="true" className="cvo-live__dot" />
          Program pulse
        </span>
        <span className="text-[10px] font-medium opacity-70">Asia/Manila</span>
      </div>

      <p className="mt-4 font-display text-3xl font-semibold tracking-tight tabular-nums">
        {timeLabel(now)}
      </p>
      <p className="mt-0.5 text-xs opacity-75">{dateLabel(now)}</p>

      <div
        className="mt-4 grid grid-cols-3 gap-2 border-t pt-4"
        style={{ borderColor: "color-mix(in oklab, currentColor 22%, transparent)" }}
      >
        <div>
          <p className="font-display text-xl font-semibold tabular-nums">{needsReview}</p>
          <p className="text-[10px] leading-tight opacity-75">Visits to review</p>
        </div>
        <div>
          <p className="font-display text-xl font-semibold tabular-nums">{visitsLast30Days}</p>
          <p className="text-[10px] leading-tight opacity-75">Visits · 30 days</p>
        </div>
        <div>
          <p className="font-display text-xl font-semibold tabular-nums">{activeTechnicians}</p>
          <p className="text-[10px] leading-tight opacity-75">Active technicians</p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <Link
          to={`/dashboard/${roleKey}/field-visits?verification=review`}
          className="cvo-live__chip"
        >
          <Icon name="route" className="h-3.5 w-3.5" />
          Review visits
        </Link>
        <Link to={`/dashboard/${roleKey}/monitoring`} className="cvo-live__chip">
          <Icon name="clipboard-check" className="h-3.5 w-3.5" />
          Monitoring
        </Link>
      </div>
    </section>
  );
}
