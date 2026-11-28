import { useRef, useState } from "react";
import { adminApi } from "../api/adminApi";
import { useInvalidate } from "../api/queries";
import { getErrorMessage } from "../api/client";
import { Icon } from "./Icons";

/** "1 sheet" / "3 sheets" — the import summary never shows a bare "(s)". */
function countOf(value, singular, plural = `${singular}s`) {
  const count = value ?? 0;
  return `${count} ${count === 1 ? singular : plural}`;
}

/**
 * Import / export toolbar for the CVO "Livestock Monthly Monitoring Report"
 * Excel workbook — admin only.
 *
 * - Import: upload the consolidated report or the per-barangay individual
 *   report; every sheet is parsed and merged into the database.
 * - Export: download the current database as the same report layout, one
 *   sheet per month. The month and animal-type filters active on screen are
 *   passed through, so the file holds exactly what the admin is looking at
 *   and is named after those filters.
 *
 * @param {object} props
 * @param {string|null} [props.month] active "YYYY-MM" filter, if any
 * @param {string|null} [props.animalType] active animal-type filter, if any
 * @param {string|number|null} [props.classificationId] active classification
 *   filter — the second level of the cascade, passed through so the file
 *   holds one classification within the chosen type
 */
export function MonitoringExcelToolbar({
  month = null,
  animalType = null,
  classificationId = null,
}) {
  const fileInputRef = useRef(null);
  const invalidate = useInvalidate();
  const [importing, setImporting] = useState(false);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState(null);

  async function handleImportChange(event) {
    const file = event.target.files?.[0];
    // Allow re-selecting the same file after a failed attempt.
    event.target.value = "";
    if (!file) return;

    setImporting(true);
    setError(null);
    setSummary(null);

    try {
      const response = await adminApi.importMonitoringExcel(file);
      setSummary(response.data?.data ?? null);
      // Push the imported rows into the table immediately — without this the
      // records only appear on the next 20s poll (or a manual reload).
      invalidate.monitoring();
      invalidate.notifications();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setImporting(false);
    }
  }

  function handleExport() {
    // Session-cookie auth means a plain link downloads with credentials.
    window.location.href = classificationId
      ? adminApi.exportMonitoringExcelUrl(month, animalType, classificationId)
      : adminApi.exportMonitoringExcelUrl(month, animalType);
  }

  return (
    // `display: contents` lets the page lay the buttons and feedback out as
    // direct children of the filter row: buttons sit beside the month
    // dropdown, and any import feedback wraps full width beneath the row.
    <div className="contents">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.csv"
          onChange={handleImportChange}
          className="hidden"
          aria-label="Monitoring report workbook"
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={importing}
          className="btn-primary disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Icon name="file-text" className="h-4 w-4" />
          {importing ? "Importing…" : "Import Excel"}
        </button>

        <button
          type="button"
          onClick={handleExport}
          className="btn-secondary"
          title={
            animalType
              ? `Export only ${animalType}${classificationId ? " (one classification)" : ""}${month ? ` for ${month}` : ""}`
              : "Export every animal type"
          }
        >
          <Icon name="calendar" className="h-4 w-4" />
          {animalType ? `Export ${animalType}` : "Export Excel"}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="card w-full border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      {summary && (
        <div className="card w-full border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900">
          <p className="font-semibold">Import complete</p>
          <ul className="mt-1.5 space-y-0.5 text-xs">
            <li>
              {countOf(summary.sheets, "sheet")} read, {" "}
              {countOf(summary.rows_read, "row")} processed
            </li>
            <li>
              {countOf(summary.beneficiaries_matched, "farmer")} matched,{" "}
              {summary.beneficiaries_created} created
            </li>
            <li>
              {countOf(summary.records_created, "monitoring record")} added,{" "}
              {countOf(summary.records_skipped, "duplicate")} skipped
            </li>
            {Array.isArray(summary.animal_types) && summary.animal_types.length > 0 && (
              <li>Animal types in the file: {summary.animal_types.join(", ")}</li>
            )}
          </ul>
          {summary.errors?.length > 0 && (
            <details className="mt-2 text-xs text-red-700">
              <summary className="cursor-pointer font-medium">
                {countOf(summary.errors.length, "row")} had problems
              </summary>
              <ul className="mt-1 list-inside list-disc">
                {summary.errors.slice(0, 5).map((message, index) => (
                  <li key={index}>{message}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
