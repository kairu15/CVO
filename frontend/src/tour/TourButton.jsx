import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "../components/Icons";
import { useOptionalTour } from "./TourProvider";

/**
 * The one help button every covered page shares. It is rendered by the header
 * (or the public header) rather than by each page, so a page cannot forget it.
 */
export function TourButton({ className = "" }) {
  const { t } = useTranslation();
  const tour = useOptionalTour();
  const buttonRef = useRef(null);

  if (!tour?.entry) return null;
  const { entry, start, loading, isComplete } = tour;

  const finished = isComplete(entry.id);

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={() => start(entry.id, buttonRef.current)}
      disabled={loading}
      aria-label={t("tour.takeTour")}
      title={t("tour.takeTour")}
      data-tour="tour-help"
      className={`tour-help relative grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-transparent text-slate-500 transition hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 disabled:opacity-60 dark:hover:bg-brand-100 ${finished ? "" : "tour-help--unseen"} ${className}`}
    >
      <Icon name="life-buoy" className="h-[18px] w-[18px]" />
    </button>
  );
}
