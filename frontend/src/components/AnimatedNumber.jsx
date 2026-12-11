import { useEffect, useRef, useState } from "react";

/**
 * Tabular number tween for KPI values.
 *
 * Renders the value immediately, then eases from whatever it last showed to
 * the new one when the data changes — so a refresh or a filter change tweens
 * old → new instead of snapping. (The first paint is always the real number,
 * which keeps the figure readable and the page testable.)
 *
 * Inert when the browser cannot animate or the reader asked for reduced
 * motion: the final number is used directly.
 */

const DURATION = 650;

function canAnimate() {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia !== "function") return false;
  if (typeof window.requestAnimationFrame !== "function") return false;
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function AnimatedNumber({
  value,
  format = (number) => Math.round(number).toLocaleString(),
  className = "",
}) {
  const target = Number.isFinite(Number(value)) ? Number(value) : 0;
  const animate = canAnimate();
  const [shown, setShown] = useState(target);
  const fromRef = useRef(target);

  useEffect(() => {
    if (!animate) return undefined;

    const from = fromRef.current;
    if (from === target) return undefined;

    let frame = 0;
    const started = performance.now();

    const tick = (now) => {
      const progress = Math.min(1, (now - started) / DURATION);
      const eased = 1 - (1 - progress) ** 3;
      setShown(from + (target - from) * eased);

      if (progress < 1) {
        frame = window.requestAnimationFrame(tick);
      } else {
        fromRef.current = target;
      }
    };

    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [animate, target]);

  return (
    <span className={className}>{format(animate ? shown : target)}</span>
  );
}
