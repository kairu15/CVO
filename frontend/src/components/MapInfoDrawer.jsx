import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icons";

/**
 * "How to read this map": legend help, the program's own glossary and the
 * basemap credits, in the shared right-side drawer.
 *
 * Presentation only — no data, map or API access.
 */

const LEGEND = [
  {
    color: "#20523b",
    shape: "dot",
    label: "Dispersed animal or household",
  },
  {
    color: "#af851c",
    shape: "dot",
    label: "Approximate location (barangay centre, hollow pin)",
  },
  {
    color: "#20523b",
    shape: "cluster",
    label: "Cluster — the number counts animals, click to separate",
  },
  {
    color: "#5b8f74",
    shape: "line",
    label: "Movement or ownership trail",
  },
];

const GLOSSARY = [
  {
    term: "Dispersal",
    body: "The release of livestock or poultry to a qualified farmer-beneficiary under the city program.",
  },
  {
    term: "Re-dispersal",
    body: "A later release of animals from one beneficiary or farm to another, continuing the program chain.",
  },
  {
    term: "Pass-on",
    body: "The agreed turnover of offspring or animals from one beneficiary to the next in line.",
  },
  {
    term: "Beneficiary",
    body: "A farmer or household recorded as the recipient of a dispersal. Beneficiaries are program records, not website accounts.",
  },
  {
    term: "Geo-tagging",
    body: "Recording the map coordinates of a household, farm or dispersal so the record can be located and visited.",
  },
  {
    term: "Barangay / LGU",
    body: "The barangay is the smallest local unit; the LGU is the city government that runs the program.",
  },
];

export function MapInfoDrawer({ open, onClose }) {
  const closeRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;

    function onKey(event) {
      if (event.key === "Escape") onClose();
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    document.addEventListener("keydown", onKey);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[70]">
      <div
        aria-hidden="true"
        onClick={onClose}
        className="cvo-scrim modal-backdrop-enter absolute inset-0"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="map-guide-title"
        className="drawer-panel absolute inset-y-0 right-0 flex w-full max-w-md flex-col overflow-y-auto bg-[var(--hr-surface)] shadow-2xl"
      >
        <header className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-[var(--hr-line)] bg-[var(--hr-surface)]/95 px-5 py-4 backdrop-blur">
          <div>
            <p className="eyebrow">Map guide</p>
            <h2
              id="map-guide-title"
              className="mt-0.5 font-display text-lg font-bold text-slate-900"
            >
              How to read this map
            </h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close map guide"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-slate-500 transition hover:bg-[var(--hr-surface-subtle)] hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
          >
            <Icon name="close" />
          </button>
        </header>

        <div className="overlay-rows space-y-6 p-5 sm:p-6">
          <section aria-label="Legend">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Markers and lines
            </h3>
            <ul className="mt-3 space-y-2.5">
              {LEGEND.map((item) => (
                <li
                  key={item.label}
                  className="flex items-start gap-3 text-xs leading-relaxed text-slate-600"
                >
                  <span
                    aria-hidden="true"
                    className={`mt-0.5 shrink-0 ${
                      item.shape === "line"
                        ? "mt-2 h-0.5 w-4 rounded-full"
                        : item.shape === "cluster"
                          ? "h-5 w-5 rounded-full ring-2 ring-white"
                          : "h-3 w-3 rounded-full ring-2 ring-white"
                    }`}
                    style={{
                      backgroundColor: item.color,
                      boxShadow: "0 1px 3px rgb(12 20 30 / 0.25)",
                    }}
                  />
                  {item.label}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs leading-relaxed text-slate-500">
              Boundary fill shows the number of animals recorded in each
              barangay. Dashed paths mean at least one stop is only known at
              barangay level.
            </p>
          </section>

          <section aria-label="Glossary">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Glossary
            </h3>
            <div className="mt-3 space-y-2">
              {GLOSSARY.map((entry) => (
                <details
                  key={entry.term}
                  className="group rounded-xl border border-[var(--hr-line)] bg-[var(--hr-surface-subtle)] px-3.5 py-2.5 [&_summary::-webkit-details-marker]:hidden"
                >
                  <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-slate-800">
                    {entry.term}
                    <Icon
                      name="chevron-down"
                      className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 group-open:rotate-180"
                    />
                  </summary>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600">
                    {entry.body}
                  </p>
                </details>
              ))}
            </div>
          </section>

          <section aria-label="Credits">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Data and imagery
            </h3>
            <ul className="mt-2 space-y-1.5 text-[11px] leading-relaxed text-slate-500">
              <li>
                Street basemap © OpenStreetMap contributors.
              </li>
              <li>
                Satellite basemap: Sentinel-2 cloudless by EOX IT Services GmbH
                (Contains modified Copernicus Sentinel data 2016), CC BY 4.0.
              </li>
              <li>
                Barangay boundaries are the PSGC-based boundaries served by this
                application.
              </li>
              <li>
                Records shown are the office's own dispersal and monitoring
                data.
              </li>
            </ul>
          </section>
        </div>
      </aside>
    </div>,
    document.body,
  );
}
