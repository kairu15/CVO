import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "../components/Icons";

const GAP = 16;
const MARGIN = 12;
const CARD_WIDTH = 372;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function placeCard(target, size, viewport) {
  if (!target) {
    return {
      placement: "center",
      style: {
        left: Math.max(MARGIN, (viewport.width - size.width) / 2),
        top: Math.max(MARGIN, (viewport.height - size.height) / 2),
      },
      arrow: null,
    };
  }

  if (viewport.width < 640) {
    return { placement: "sheet", style: {}, arrow: null };
  }

  const width = size.width || CARD_WIDTH;
  const height = size.height || 220;
  const below = viewport.height - target.bottom - GAP;
  const above = target.top - GAP;
  const right = viewport.width - target.right - GAP;
  const left = target.left - GAP;

  let placement = "bottom";
  if (below >= height + MARGIN) placement = "bottom";
  else if (above >= height + MARGIN) placement = "top";
  else if (right >= width + MARGIN) placement = "right";
  else if (left >= width + MARGIN) placement = "left";

  let x = target.left + target.width / 2 - width / 2;
  let y = target.bottom + GAP;
  if (placement === "top") y = target.top - height - GAP;
  if (placement === "right") {
    x = target.right + GAP;
    y = target.top + target.height / 2 - height / 2;
  }
  if (placement === "left") {
    x = target.left - width - GAP;
    y = target.top + target.height / 2 - height / 2;
  }
  if (placement === "center") {
    x = (viewport.width - width) / 2;
    y = (viewport.height - height) / 2;
  }

  x = clamp(x, MARGIN, Math.max(MARGIN, viewport.width - width - MARGIN));
  y = clamp(y, MARGIN, Math.max(MARGIN, viewport.height - height - MARGIN));

  let arrow = null;
  if (placement === "bottom" || placement === "top") {
    arrow = {
      left: clamp(target.left + target.width / 2 - x - 6, 18, width - 30),
      ...(placement === "bottom" ? { top: -6 } : { bottom: -6 }),
    };
  } else {
    arrow = {
      top: clamp(target.top + target.height / 2 - y - 6, 18, height - 30),
      ...(placement === "right" ? { left: -6 } : { right: -6 }),
    };
  }

  return { placement, style: { left: x, top: y }, arrow };
}

export function TourCard({ step, index, total, target, onNext, onPrevious, onClose }) {
  const { t } = useTranslation();
  const cardRef = useRef(null);
  const primaryRef = useRef(null);
  const [size, setSize] = useState({ width: CARD_WIDTH, height: 220 });
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));

  useEffect(() => {
    function onResize() {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    }
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useLayoutEffect(() => {
    if (!cardRef.current) return;
    const bounds = cardRef.current.getBoundingClientRect();
    setSize({ width: bounds.width, height: bounds.height });
  }, [index, step, viewport]);

  useEffect(() => {
    // Move focus with the step, not only on open: keyboard users hear the
    // new content and can press Enter immediately.
    const timer = window.setTimeout(() => primaryRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [index]);

  const position = placeCard(target, size, viewport);
  const titleId = `tour-title-${step.id ?? index}`;
  const last = index + 1 >= total;

  function onKeyDown(event) {
    if (event.key !== "Tab") return;
    const focusable = cardRef.current?.querySelectorAll(
      'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    if (!focusable?.length) return;
    const first = focusable[0];
    const lastItem = focusable[focusable.length - 1];

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      lastItem.focus();
    } else if (!event.shiftKey && document.activeElement === lastItem) {
      event.preventDefault();
      first.focus();
    }
  }

  const placementLabel = position.placement === "sheet" ? "bottom" : position.placement;

  return (
    <div
      ref={cardRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-tour-card
      onKeyDown={onKeyDown}
      className="tour-card"
      style={position.style}
    >
      <span
        className="absolute top-0 left-0 h-[3px] rounded-r-pill bg-brand-600 transition-[width] duration-300 dark:bg-brand-300"
        style={{ width: `${((index + 1) / total) * 100}%` }}
        aria-hidden="true"
      />
      {position.arrow ? (
        <span
          className="tour-card__arrow z-[-1]"
          style={position.arrow}
          data-placement={placementLabel}
          aria-hidden="true"
        />
      ) : null}

      <div className="tour-card__content p-4">
        <div className="flex items-center justify-between gap-3">
          <p className="font-mono text-[10px] font-semibold tracking-[0.14em] text-slate-500 uppercase">
            {t("tour.stepOf", { current: index + 1, total })}
          </p>
          <div className="flex items-center gap-1" aria-hidden="true">
            {Array.from({ length: total }, (_, dot) => (
              <span
                key={dot}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  dot === index ? "w-4 bg-brand-600 dark:bg-brand-300" : "w-1.5 bg-slate-300 dark:bg-slate-200"
                }`}
              />
            ))}
          </div>
        </div>

        <h2 id={titleId} className="mt-2 font-display text-base font-semibold tracking-[-0.01em] text-slate-900">
          {t(step.titleKey, { defaultValue: step.title ?? "" })}
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
          {t(step.bodyKey, { defaultValue: step.body ?? "" })}
        </p>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-1 py-1 text-xs font-medium text-slate-500 transition hover:text-slate-900"
          >
            {t("tour.skip")}
          </button>

          <div className="flex items-center gap-1.5">
            {index > 0 && (
              <button
                type="button"
                onClick={onPrevious}
                className="btn-secondary !min-h-10 !px-3 !py-1.5 text-xs"
              >
                <Icon name="arrow-left" className="h-3.5 w-3.5" />
                {t("tour.back")}
              </button>
            )}
            <button
              ref={primaryRef}
              type="button"
              onClick={onNext}
              data-tour-primary
              className="btn-primary !min-h-10 !px-3.5 !py-1.5 text-xs"
            >
              {last ? t("tour.done") : t("tour.next")}
              {!last && <Icon name="arrow-right" className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>

      <span className="sr-only" aria-live="polite">
        {t("tour.announcement", {
          current: index + 1,
          total,
          title: t(step.titleKey, { defaultValue: step.title ?? "" }),
        })}
      </span>
    </div>
  );
}
