import { useMemo, useState } from "react";
import { Select } from "./Select";
import { REPORT_TEMPLATES, reportsApi } from "../api/reportsApi";
import { getErrorMessage } from "../api/client";
import { useToast } from "../context/ToastContext";
import { Icon } from "./Icons";
import { Modal } from "./Modal";

/**
 * "Export Report" — the printable report built on the office's own Excel
 * template (see ReportTemplateService on the API).
 *
 * The admin edits the report name before exporting: it becomes the title
 * printed on the template's cover sheet AND the download filename (the server
 * slugs it). The default follows the filters the page is showing, but once the
 * name is edited it is never overwritten by a filter change — an admin typing a
 * name must not lose it to a dropdown.
 *
 * "Preview file" asks the API for the same title, cover fields and roster the
 * workbook will contain and renders them in a modal. Preview and download share
 * one payload, so what is checked is what is downloaded; the typed name is
 * echoed back by the server rather than reconstructed on the client.
 *
 * Generation can take a moment on a full dataset, so the button carries the
 * usual loading label and the outcome is announced with a toast (plus an inline
 * alert on failure, where the message stays readable).
 */

/** Month names for the "YYYY-MM" filter's label, timezone-free. */
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** The request allows 120 characters; clamp the generated default too. */
const MAX_NAME_LENGTH = 120;

function monthLabel(month) {
  if (!month) return null;

  const [year, index] = String(month).split("-");
  const name = MONTH_NAMES[Number(index) - 1];

  return name && year ? `${name} ${year}` : null;
}

/** Count characters (not UTF-16 units), so an emoji is never split in half. */
function clampName(value) {
  return Array.from(value).slice(0, MAX_NAME_LENGTH).join("");
}

/** Save an in-memory file through a temporary object URL. */
function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();

  // Let the click start before the URL is released.
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function formatPreviewTime(value) {
  if (!value) return "";

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function ReportExportPanel({
  barangay = "",
  month = null,
  animalType = null,
  category = null,
  beneficiary = "",
  dispersalType = "",
  from = "",
  to = "",
  onExported,
}) {
  const toast = useToast();

  const [template, setTemplate] = useState(REPORT_TEMPLATES[0].value);
  // Null until the admin types: the name then follows the filters, and a
  // deliberate rename is never overwritten by a later filter change.
  const [customName, setCustomName] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [error, setError] = useState(null);

  const defaultName = useMemo(() => {
    const scope = monthLabel(month) ?? "All Months";
    const label = (REPORT_TEMPLATES.find((option) => option.value === template) ?? REPORT_TEMPLATES[0]).label;

    const detail = [
      beneficiary ? `Beneficiary: ${beneficiary}` : null,
      dispersalType ? dispersalType.replaceAll("_", "-") : null,
    ]
      .filter(Boolean)
      .join(" · ");

    return clampName(
      `${label} — ${barangay || "All Barangays"} — ${scope}${detail ? ` — ${detail}` : ""}`,
    );
  }, [barangay, month, template, beneficiary, dispersalType]);

  const name = customName ?? defaultName;
  const busy = exporting || previewing;

  /** One payload for the preview and the download — no chance of drift. */
  function buildPayload(reportName) {
    return {
      template,
      name: reportName,
      barangay: barangay || undefined,
      animal_type: animalType || undefined,
      category: category || undefined,
      beneficiary: beneficiary || undefined,
      dispersal_type: dispersalType || undefined,
      month: month || undefined,
      from: from || undefined,
      to: to || undefined,
    };
  }

  const activeFilters = [
    barangay ? `Barangay: ${barangay}` : "All barangays",
    category ? `Category: ${category}` : null,
    animalType ? `Animal type: ${animalType}` : null,
    beneficiary ? `Beneficiary: ${beneficiary}` : null,
    dispersalType ? `Dispersal: ${dispersalType.replaceAll("_", " ")}` : null,
    month ? `Month: ${monthLabel(month)}` : null,
    from || to ? `Dates: ${from || "earliest"} to ${to || "today"}` : null,
  ].filter(Boolean);

  async function handlePreview() {
    const trimmed = name.trim();
    if (trimmed === "" || busy) return;

    setPreviewing(true);
    setError(null);

    try {
      const data = await reportsApi.previewTemplate(buildPayload(trimmed));
      setPreview(data);
      setPreviewOpen(true);
    } catch (err) {
      const message = getErrorMessage(err);
      setError(message);
      toast.error(message);
    } finally {
      setPreviewing(false);
    }
  }

  async function download(reportName) {
    if (exporting) return;

    setExporting(true);
    setError(null);

    try {
      const { blob, filename } = await reportsApi.exportTemplate(buildPayload(reportName));

      saveBlob(blob, filename);
      setPreviewOpen(false);
      onExported?.();
      toast.success(`Report downloaded: ${filename}`);
    } catch (err) {
      const message = getErrorMessage(err);
      setError(message);
      toast.error(message);
    } finally {
      setExporting(false);
    }
  }

  function handleSubmit(event) {
    event.preventDefault();

    const trimmed = name.trim();
    if (trimmed === "" || busy) return;

    download(trimmed);
  }

  return (
    <>
      <form onSubmit={handleSubmit} className="mt-5 border-t border-[var(--hr-line)] pt-4">
        <div className="filter-toolbar">
          {REPORT_TEMPLATES.length > 1 && (
            <div>
              <label htmlFor="report-template" className="block text-xs font-semibold text-slate-600">
                Template
              </label>
              <Select
                id="report-template"
                value={template}
                onChange={(event) => setTemplate(event.target.value)}
                className="field mt-1 text-xs"
              >
                {REPORT_TEMPLATES.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </div>
          )}

          <div className="filter-field--wide min-w-0">
            <label htmlFor="report-name" className="block text-xs font-semibold text-slate-600">
              Report name
            </label>
            <input
              id="report-name"
              type="text"
              value={name}
              maxLength={MAX_NAME_LENGTH}
              onChange={(event) => setCustomName(event.target.value)}
              className="field mt-1 w-full text-xs"
              aria-describedby="report-name-help"
            />
          </div>

          <button
            type="button"
            onClick={handlePreview}
            className="btn-secondary disabled:cursor-not-allowed disabled:opacity-60"
            disabled={busy || name.trim() === ""}
          >
            <Icon name="eye" className="h-4 w-4" />
            {previewing ? "Loading preview…" : "Preview file"}
          </button>

          <button
            type="submit"
            className="btn-primary disabled:cursor-not-allowed disabled:opacity-60"
            disabled={busy || name.trim() === ""}
          >
            <Icon name="printer" className="h-4 w-4" />
            {exporting ? "Generating…" : "Export Report"}
          </button>
        </div>

        <p id="report-name-help" className="mt-2 text-[11px] text-slate-500">
          This exact name becomes the document title and filename. Preview the file
          to check the name and roster before downloading; both use the filters above.
        </p>

        {error && (
          <p role="alert" className="mt-2 text-xs font-medium text-red-700">
            {error}
          </p>
        )}
      </form>

      <Modal
        open={previewOpen}
        title="Report file preview"
        onClose={() => setPreviewOpen(false)}
        contentClassName="max-w-5xl"
      >
        {preview && (
          <>
            <p className="text-[11px] text-slate-500">
              This is the cover sheet and roster written to the Excel file. The
              download contains every matching record.
            </p>

            <div className="mt-3 rounded-xl border border-slate-200 bg-white p-5 text-slate-900 sm:p-6">
              <p className="text-[10px] font-semibold tracking-widest text-slate-500 uppercase">
                City Veterinary Office · Bayawan City
              </p>
              <h3 className="mt-1 font-display text-lg font-bold sm:text-xl">
                {preview.name}
              </h3>
              {preview.month_label && (
                <p className="mt-1 text-xs text-slate-600">
                  For the month of {preview.month_label}
                </p>
              )}

              <p className="mt-3 text-[11px] text-slate-600">
                Prepared by: <span className="font-semibold">{preview.prepared_by}</span>
                {formatPreviewTime(preview.generated_at)
                  ? ` · ${formatPreviewTime(preview.generated_at)}`
                  : ""}
              </p>

              <p className="mt-1 text-[11px] text-slate-600">
                {activeFilters.join(" · ")}
              </p>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-[10px]">
                  <caption className="sr-only">
                    Dispersal roster in the exported report
                  </caption>
                  <thead>
                    <tr className="border-b border-slate-300 bg-slate-50 text-left">
                      {preview.columns?.map((column) => (
                        <th key={column.key} scope="col" className="px-2 py-1.5 font-semibold">
                          {column.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows?.length ? (
                      preview.rows.map((row, index) => (
                        <tr key={index} className="border-b border-[var(--hr-line)] align-top">
                          {preview.columns?.map((column) => (
                            <td key={column.key} className="px-2 py-1.5">
                              {row[column.key] || "—"}
                            </td>
                          ))}
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td
                          colSpan={preview.columns?.length || 1}
                          className="px-2 py-4 text-center italic text-slate-500"
                        >
                          No dispersal records match the selected filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <p className="mt-3 text-[10px] text-slate-500">
                {preview.rows?.length ?? 0} of {preview.total ?? 0} matching{" "}
                {preview.total === 1 ? "record" : "records"} shown
                {preview.truncated
                  ? " — the download includes every matching record."
                  : "."}
              </p>
            </div>

            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setPreviewOpen(false)} className="btn-secondary">
                Close
              </button>
              <button
                type="button"
                onClick={() => download(name.trim())}
                disabled={busy || name.trim() === ""}
                className="btn-primary disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Icon name="printer" className="h-4 w-4" />
                {exporting ? "Generating…" : "Download .xlsx"}
              </button>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}
