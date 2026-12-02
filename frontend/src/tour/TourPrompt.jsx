import { useTranslation } from "react-i18next";
import { Icon } from "../components/Icons";
import { tourById } from "./tourRoutes";
import { useTour } from "./TourProvider";

export function TourPrompt() {
  const { t } = useTranslation();
  const { promptId, startPrompt, notNow, dontShow } = useTour();
  const entry = promptId ? tourById(promptId) : null;

  if (!entry) return null;

  return (
    <section
      aria-label={t("tour.promptLabel")}
      className="tour-prompt fixed right-3 bottom-3 z-[70] w-[min(22rem,calc(100vw-1.5rem))] rounded-2xl border border-slate-200 bg-white p-4 shadow-panel dark:border-slate-200/70 dark:bg-slate-100"
    >
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-100">
          <Icon name="life-buoy" className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="font-display text-sm font-semibold text-slate-900">
            {t("tour.promptTitle")}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            {t("tour.promptBody", { page: t(entry.nameKey, { defaultValue: t("tour.thisPage") }) })}
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={startPrompt} className="btn-primary !min-h-9 !px-3 !py-1.5 text-xs">
          {t("tour.start")}
        </button>
        <button type="button" onClick={notNow} className="btn-secondary !min-h-9 !px-3 !py-1.5 text-xs">
          {t("tour.notNow")}
        </button>
        <button type="button" onClick={dontShow} className="ml-auto text-[11px] font-medium text-slate-500 hover:text-slate-800 hover:underline">
          {t("tour.dontShow")}
        </button>
      </div>
    </section>
  );
}
