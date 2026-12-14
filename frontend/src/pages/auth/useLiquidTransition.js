import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

/**
 * Drives the liquid panel across the auth card.
 *
 * The panel is a full-card element clipped with a closed polygon. Only the
 * edge of that polygon moves, so the browser animates one clip-path per frame
 * instead of laying out anything.
 *
 * The edge is a stack of out-of-sync sine waves (one phase per row, 54 rows),
 * smoothed against their neighbours so the line bends instead of breaking.
 * A static S-curve keeps the resting edge organic, and the wave amplitude
 * peaks in the middle of the move and falls back to zero when settled.
 */

const DURATION_MS = 1400;
const REDUCED_DURATION_MS = 320;
const ROWS = 54;

/** Resting edge positions, as a fraction of the card's width (or height). */
const REST_WIDE = 0.57; // a panel that starts on the left covers 0..0.57
const REST_NARROW = 0.43; // a panel that starts on the right covers 0.43..1
const PAST_TOP = -0.04;
const PAST_END = 1.04;

/** Wave height at the middle of the move, as a fraction of the card. */
const MAX_AMPLITUDE = 0.038;
/** Static S-curve of the resting edge. */
const S_CURVE = 0.026;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** Smooth ease-in-out (a cubic that starts and ends gently). */
function easeInOut(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function lerp(from, to, t) {
  return from + (to - from) * t;
}

/**
 * Three-point smoothing, run twice. The sine stack is already continuous; this
 * removes the small kinks a fast amplitude change would otherwise show.
 */
function smooth(values) {
  let current = values;
  for (let pass = 0; pass < 2; pass += 1) {
    const next = current.slice();
    for (let i = 1; i < current.length - 1; i += 1) {
      next[i] = current[i - 1] * 0.25 + current[i] * 0.5 + current[i + 1] * 0.25;
    }
    current = next;
  }
  return current;
}

/**
 * Offset of one row's edge from its base position.
 *
 * @param {number} t 0 at one end of the card, 1 at the other
 * @param {number} phase travels with progress, so the ripples move with it
 * @param {number} amplitude 0 when settled, largest mid-move
 * @param {number} sCurve static organic bend
 */
function edgeOffset(t, phase, amplitude, sCurve) {
  const wave =
    0.55 * Math.sin(2 * Math.PI * 1.7 * t + 2.1 * phase) +
    0.28 * Math.sin(2 * Math.PI * 3.3 * t - 3.3 * phase + 1.7) +
    0.17 * Math.sin(2 * Math.PI * 5.1 * t + 4.7 * phase + 0.6);

  // The corners stay put: the waves fade out over the first and last rows.
  const taper = clamp(Math.min(t, 1 - t) / 0.12, 0, 1);

  return amplitude * wave * taper + sCurve * Math.sin(2 * Math.PI * t + 0.35);
}

/**
 * Base position of the edge for one frame.
 *
 * The move is in two halves. First the panel grows from the side it is on
 * until it covers the whole card; then the other side's panel shrinks from
 * under the card's far edge. At the hand-over both shapes cover everything,
 * so the switch cannot be seen.
 */
function edgeBase(progress, from, to, vertical) {
  // Stacked phones give the panel a smaller share than the forms: the panel
  // only holds the brand and the headline, while the form needs the rest.
  const wide = vertical ? 0.42 : REST_WIDE;
  const narrow = vertical ? 0.58 : REST_NARROW;
  const startEdge = (side) => (side === "left" || side === "top" ? wide : narrow);
  const isStart = (side) => side === "left" || side === "top";

  if (progress < 0.5) {
    const k = easeInOut(progress / 0.5);
    const side = from;
    return lerp(startEdge(side), isStart(side) ? PAST_END : PAST_TOP, k);
  }

  const k = easeInOut((progress - 0.5) / 0.5);
  const side = to;
  return lerp(isStart(side) ? PAST_END : PAST_TOP, startEdge(side), k);
}

/** The polygon, in percentages, for one frame. */
function polygonAt({ progress, from, to, vertical }) {
  const envelope = Math.sin(Math.PI * clamp(progress, 0, 1));
  const amplitude = MAX_AMPLITUDE * Math.pow(envelope, 1.3);
  const sCurve = S_CURVE * (1 - envelope);
  const phase = progress * 1.9;

  // A long, soft bulge carried by the leading edge: the "tongue".
  const tongue = 0.055 * envelope;

  const base = edgeBase(progress, from, to, vertical);
  const rows = [];
  for (let i = 0; i < ROWS; i += 1) {
    const t = i / (ROWS - 1);
    const bulge = tongue * Math.exp(-Math.pow((t - 0.6) / 0.22, 2));
    const direction = from === to ? 0 : 1;
    rows.push(clamp(base + edgeOffset(t, phase, amplitude, sCurve) + bulge * direction, -0.06, 1.06));
  }

  const edge = smooth(rows);
  const anchor = progress < 0.5 ? from : to;
  const points = [];

  if (!vertical) {
    const startX = anchor === "left" ? 0 : 1;
    points.push([startX, 0]);
    for (let i = 0; i < ROWS; i += 1) points.push([edge[i], i / (ROWS - 1)]);
    points.push([startX, 1]);
  } else {
    const startY = anchor === "top" ? 0 : 1;
    points.push([0, startY]);
    points.push([1, startY]);
    for (let i = ROWS - 1; i >= 0; i -= 1) points.push([i / (ROWS - 1), edge[i]]);
  }

  return `polygon(${points
    .map(([x, y]) => `${(x * 100).toFixed(2)}% ${(y * 100).toFixed(2)}%`)
    .join(", ")})`;
}

/** Does this device ask for less motion? */
export function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() =>
    typeof window !== "undefined" && window.matchMedia
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false,
  );

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  return reduced;
}

/**
 * @param {object} panelRef ref to the clipped panel element
 * @param {object} options
 * @param {boolean} options.vertical true when the panel runs top/bottom
 * @param {"left"|"right"|"top"|"bottom"} options.side the settled side
 * @param {() => void} [options.onSwap] called mid-move: swap the forms
 * @param {() => void} [options.onDone] called when the panel has settled
 */
export function useLiquidTransition(panelRef, { vertical, side, onSwap, onDone } = {}) {
  const [animating, setAnimating] = useState(false);
  const [frosted, setFrosted] = useState(false);

  const frame = useRef(0);
  const reduced = usePrefersReducedMotion();
  const callbacks = useRef({ onSwap, onDone });
  const animatingRef = useRef(false);

  // Keep the latest callbacks available to the frame loop without restarting
  // it (the loop closes over `callbacks`, not over the props themselves).
  useLayoutEffect(() => {
    callbacks.current = { onSwap, onDone };
  }, [onSwap, onDone]);

  const restingPath = useMemo(
    () => () => polygonAt({ progress: 0, from: side, to: side, vertical }),
    [side, vertical],
  );

  // Settle the panel whenever its side or size changes (mount, resize, a
  // rotation on a phone). Layout effect: the resting shape must be applied
  // before the first paint, or a full white rectangle flashes for one frame.
  // While a move is running the frame loop owns the clip-path.
  useLayoutEffect(() => {
    const element = panelRef.current;
    if (!element) return undefined;

    if (!animatingRef.current) element.style.clipPath = restingPath();

    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => {
      if (animatingRef.current) return;
      element.style.clipPath = restingPath();
    });
    observer.observe(element);

    return () => observer.disconnect();
  }, [panelRef, restingPath]);

  useEffect(
    () => () => {
      if (frame.current) cancelAnimationFrame(frame.current);
    },
    [],
  );

  /**
   * Move the panel from one side to the other. Resolves when it has settled.
   *
   * @param {"left"|"right"|"top"|"bottom"} from
   * @param {"left"|"right"|"top"|"bottom"} to
   */
  const start = useCallback(
    (from, to) =>
      new Promise((resolve) => {
        const element = panelRef.current;
        if (!element) {
          resolve();
          return;
        }

        if (frame.current) cancelAnimationFrame(frame.current);

        // Reduced motion: no travelling, no waves — a plain cross-fade of the
        // two sides, which CSS handles through the reduced-motion queries.
        if (reduced) {
          animatingRef.current = true;
          setAnimating(true);
          element.style.clipPath = polygonAt({ progress: 1, from, to, vertical });
          window.setTimeout(() => callbacks.current.onSwap?.(), 110);
          window.setTimeout(() => {
            animatingRef.current = false;
            setAnimating(false);
            callbacks.current.onDone?.();
            resolve();
          }, REDUCED_DURATION_MS);
          return;
        }

        animatingRef.current = true;
        setAnimating(true);

        const startedAt = performance.now();
        let swapped = false;

        const tick = (now) => {
          const progress = clamp((now - startedAt) / DURATION_MS, 0, 1);

          element.style.clipPath = polygonAt({ progress, from, to, vertical });

          const nextFrosted = progress > 0.38 && progress < 0.64;
          setFrosted((current) => (current === nextFrosted ? current : nextFrosted));

          if (!swapped && progress >= 0.6) {
            swapped = true;
            callbacks.current.onSwap?.();
          }

          if (progress < 1) {
            frame.current = requestAnimationFrame(tick);
            return;
          }

          frame.current = 0;
          animatingRef.current = false;
          setFrosted(false);
          setAnimating(false);
          callbacks.current.onDone?.();
          resolve();
        };

        frame.current = requestAnimationFrame(tick);
      }),
    [panelRef, reduced, vertical],
  );

  return { start, animating, frosted, duration: reduced ? REDUCED_DURATION_MS : DURATION_MS };
}

export default useLiquidTransition;
