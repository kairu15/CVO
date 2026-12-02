import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTour } from "./TourProvider";
import { TourCard } from "./TourCard";

const TARGET_PADDING = 6;
const HEADER_SAFE_AREA = 88;

function visibleTarget(selector) {
  // The public header renders one help button per breakpoint; prefer the one
  // that is actually displayed rather than the first DOM match.
  const element = Array.from(document.querySelectorAll(selector)).find((candidate) => {
    const box = candidate.getBoundingClientRect();
    return box.width >= 1 && box.height >= 1;
  });
  if (!element) return null;

  const rect = element.getBoundingClientRect();
  const style = window.getComputedStyle(element);
  if (
    rect.width < 1 ||
    rect.height < 1 ||
    style.display === "none" ||
    style.visibility === "hidden" ||
    Number(style.opacity) === 0
  ) {
    return null;
  }

  return element;
}

function reducedMotion() {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

export function TourOverlay() {
  const {
    tour,
    next,
    previous,
    end,
  } = useTour();
  const [rect, setRect] = useState(null);
  const [ready, setReady] = useState(false);
  const targetRef = useRef(null);
  const frameRef = useRef(0);
  // Remember where the step change came from so a missing target is skipped in
  // the direction the reader is travelling (Back must not jump forward).
  const lastIndexRef = useRef(0);
  const tourIdRef = useRef(null);
  const step = tour?.steps[tour.index] ?? null;

  // Root inerting keeps the rest of the app out of the tab order and away
  // from screen readers while the dialog is open. The overlay itself is a
  // body portal, so it is not inside this root.
  useEffect(() => {
    if (!tour) return undefined;
    const root = document.getElementById("root");
    if (!root) return undefined;
    const wasInert = root.inert;
    const previousAria = root.getAttribute("aria-hidden");
    root.inert = true;
    root.setAttribute("aria-hidden", "true");

    return () => {
      root.inert = wasInert;
      if (previousAria === null) root.removeAttribute("aria-hidden");
      else root.setAttribute("aria-hidden", previousAria);
    };
  }, [tour]);

  // Prepare and reveal one step. `before()` may open a panel or switch a tab.
  useEffect(() => {
    if (!tour || !step) return undefined;
    let cancelled = false;
    const newTour = tourIdRef.current !== tour.entry.id;
    tourIdRef.current = tour.entry.id;
    const cameFrom = newTour ? tour.index : lastIndexRef.current;
    lastIndexRef.current = tour.index;
    setReady(false);
    setRect(null);

    async function prepare() {
      try {
        await step.before?.();
      } catch (error) {
        if (import.meta.env.DEV) console.warn("[tour] before() failed", error);
      }

      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (cancelled) return;

      // Pages load their panels after the shell renders. Give a real target a
      // short grace period instead of skipping it while the skeleton is still
      // on screen; only a target that never appears is skipped.
      let target = null;
      for (let attempt = 0; attempt < 15; attempt += 1) {
        target = visibleTarget(step.target);
        if (target || cancelled) break;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      if (cancelled) return;
      targetRef.current = target;

      if (!target) {
        if (import.meta.env.DEV) {
          console.warn(`[tour] Missing target ${step.target}; skipping "${step.titleKey ?? step.id ?? "step"}".`);
        }
        window.setTimeout(() => {
          if (!cancelled) {
            if (tour.index < cameFrom) previous();
            else next();
          }
        }, 180);
        return;
      }

      const bounds = target.getBoundingClientRect();
      const fixed = window.getComputedStyle(target).position === "fixed"
        || Boolean(target.closest('[role="dialog"]'));
      if (!fixed && (bounds.top < HEADER_SAFE_AREA || bounds.bottom > window.innerHeight - 120)) {
        target.scrollIntoView({
          block: "center",
          inline: "nearest",
          behavior: reducedMotion() ? "auto" : "smooth",
        });
      }

      setReady(true);
    }

    prepare();
    return () => {
      cancelled = true;
    };
  }, [next, previous, step, tour]);

  // Follow the target through page scrolls and resizes, including targets in
  // a scroll container. One rAF per event keeps measurements off the scroll
  // hot path.
  useEffect(() => {
    if (!tour || !ready) return undefined;

    function measure() {
      const target = targetRef.current;
      if (!target) return;
      const bounds = target.getBoundingClientRect();
      setRect({
        x: bounds.left - TARGET_PADDING,
        y: bounds.top - TARGET_PADDING,
        width: Math.max(0, bounds.width + TARGET_PADDING * 2),
        height: Math.max(0, bounds.height + TARGET_PADDING * 2),
        anchor: {
          left: bounds.left,
          top: bounds.top,
          right: bounds.right,
          bottom: bounds.bottom,
          width: bounds.width,
          height: bounds.height,
        },
      });
    }

    function schedule() {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = requestAnimationFrame(measure);
    }

    measure();
    const observer = new ResizeObserver(schedule);
    observer.observe(targetRef.current);
    window.addEventListener("scroll", schedule, { capture: true, passive: true });
    window.addEventListener("resize", schedule);

    return () => {
      cancelAnimationFrame(frameRef.current);
      observer.disconnect();
      window.removeEventListener("scroll", schedule, { capture: true });
      window.removeEventListener("resize", schedule);
    };
  }, [ready, tour]);

  // Keyboard operation. Enter is left to the focused button when the user is
  // on an interactive control; on the card surface it advances like the
  // reference tour.
  useEffect(() => {
    if (!tour) return undefined;

    function onKeyDown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        end();
        return;
      }

      if (event.key === "ArrowRight") {
        event.preventDefault();
        next();
        return;
      }

      if (event.key === "ArrowLeft") {
        event.preventDefault();
        previous();
        return;
      }

      if (event.key === "Enter") {
        const active = document.activeElement;
        if (active?.closest?.("button, a, input, select, textarea")) return;
        event.preventDefault();
        next();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [end, next, previous, tour]);

  if (!tour || !step) return null;

  return createPortal(
    <div className="tour-root" data-tour-root>
      {!rect ? (
        <div
          className="fixed inset-0"
          style={{ backgroundColor: "rgb(8 10 14 / 0.6)" }}
          aria-hidden="true"
        />
      ) : (
        <div
          className="tour-spot"
          data-tour-spotlight
          aria-hidden="true"
          style={{
            transform: `translate3d(${rect.x}px, ${rect.y}px, 0)`,
            width: rect.width,
            height: rect.height,
          }}
        />
      )}

      <TourCard
        step={step}
        index={tour.index}
        total={tour.steps.length}
        target={rect?.anchor ?? null}
        onNext={next}
        onPrevious={previous}
        onClose={() => end()}
      />
    </div>,
    document.body,
  );
}
