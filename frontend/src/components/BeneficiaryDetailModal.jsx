import { useEffect, useState } from "react";
import { Select } from "./Select";
import { Link } from "react-router-dom";
import { Modal } from "./Modal";
import { Icon } from "./Icons";

/**
 * Floating details window for one beneficiary — opened by clicking the
 * beneficiary's name in the admin directory.
 *
 * Renders from the row the list already loaded (the admin endpoint includes
 * technician, coordinates and location_source), so opening it never fires
 * another request. Wraps the shared Modal for the overlay, Escape handling
 * and scroll lock.
 *
 * @param {object} props
 * @param {object|null} props.beneficiary the clicked row, or null (closed)
 * @param {() => void} props.onClose
 * @param {(id: number|null) => string} [props.technicianName] fallback
 *   resolver for the technician name from the page's own list
 * @param {(beneficiary: object, mode: "disperse"|"re-disperse") => void}
 *   [props.onOpenDispersal] renders the dispositions that open the shared
 *   DispersalDialog for this household
 * @param {Array<object>} [props.technicians] assignment options
 * @param {(beneficiary: object, technicianId: number|null) => void}
 *   [props.onAssignTechnician] renders the inline assignment control
 * @param {boolean} [props.assigning] disables it while the request runs
 */
export function BeneficiaryDetailModal({
  beneficiary,
  onClose,
  technicianName,
  onOpenDispersal,
  technicians = [],
  onAssignTechnician,
  assigning = false,
}) {
  // Assignment is edited here rather than only through the bulk bar: after
  // opening a household, attaching its technician is the most likely action.
  const [assignId, setAssignId] = useState("");

  useEffect(() => {
    setAssignId(beneficiary?.technician_id != null ? String(beneficiary.technician_id) : "");
  }, [beneficiary?.id, beneficiary?.technician_id]);

  if (!beneficiary) return null;

  const sourceLabels = {
    gps: "GPS fix",
    map_pin: "Map pin",
    manual: "Manual entry",
  };

  const pairs = [
    ["Name of farmer", beneficiary.name_of_farmer],
    ["Address (barangay)", beneficiary.address],
    ["Type of animal", beneficiary.animal_type],
    ["Classification", beneficiary.animal_classification],
    [
      "Sex",
      beneficiary.sex === "M" ? "Male" : beneficiary.sex === "F" ? "Female" : beneficiary.sex,
    ],
    [
      "Assigned technician",
      beneficiary.technician_id
        ? (beneficiary.technician?.name ?? technicianName?.(beneficiary.technician_id) ?? null)
        : "Unassigned",
    ],
    ["Monitoring records", String(beneficiary.monitoring_records_count ?? 0)],
    [
      "Last visit",
      beneficiary.last_monitored_at
        ? String(beneficiary.last_monitored_at).slice(0, 10)
        : "Never visited",
    ],
    ["Location captured by", sourceLabels[beneficiary.location_source] ?? null],
    [
      "Coordinates",
      beneficiary.latitude != null && beneficiary.longitude != null
        ? `${beneficiary.latitude}, ${beneficiary.longitude}`
        : null,
    ],
    ["Enrolled", beneficiary.created_at ? beneficiary.created_at.slice(0, 10) : null],
  ].filter(([, value]) => value !== null && value !== undefined && value !== "");

  return (
    <Modal
      open
      title="Beneficiary details"
      onClose={onClose}
    >
      <p className="-mt-2 text-xs text-slate-500">
        Everything on this record was entered by the CVO staff when the
        beneficiary was enrolled and is read-only here; monitoring records
        fill it in over time.
      </p>

      <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        {pairs.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className="mt-0.5 font-semibold text-slate-900">{value}</dd>
          </div>
        ))}
      </dl>

      {onAssignTechnician && technicians.length > 0 && (
        <div className="mt-4 rounded-xl border border-slate-200 p-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1">
              <label
                htmlFor="detail-technician"
                className="block text-xs font-medium text-slate-600"
              >
                Assign technician
              </label>
              <Select
                id="detail-technician"
                className="field mt-1.5"
                value={assignId}
                onChange={(event) => setAssignId(event.target.value)}
                disabled={assigning}
              >
                <option value="">Select technician</option>
                {technicians.map((technician) => (
                  <option key={technician.id} value={technician.id}>
                    {technician.name}
                  </option>
                ))}
              </Select>
            </div>
            <button
              type="button"
              className="btn-primary !px-3.5 !py-1.5 text-xs"
              disabled={assigning}
              onClick={() =>
                onAssignTechnician(
                  beneficiary,
                  assignId === "" ? null : Number(assignId),
                )
              }
            >
              {assigning ? "Saving…" : "Save assignment"}
            </button>
          </div>
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--hr-line)] pt-4">
        {beneficiary.id ? (
          <div className="flex flex-wrap items-center gap-2">
            {onOpenDispersal && (
              <button
                type="button"
                className="btn-primary !px-3.5 !py-1.5 text-xs"
                onClick={() => onOpenDispersal(beneficiary, "re-disperse")}
              >
                <Icon name="refresh" className="h-3.5 w-3.5" />
                Re-disperse animal
              </button>
            )}
            {onOpenDispersal && (
              <button
                type="button"
                className="btn-secondary !px-3.5 !py-1.5 text-xs"
                onClick={() => onOpenDispersal(beneficiary, "disperse")}
              >
                <Icon name="plus" className="h-3.5 w-3.5" />
                Disperse animal
              </button>
            )}
            <Link
              to={`/dashboard/admin/beneficiaries/${beneficiary.id}/lineage`}
              className="btn-secondary !px-3.5 !py-1.5 text-xs"
            >
              <Icon name="route" className="h-3.5 w-3.5" />
              View dispersal lineage
            </Link>
            <Link
              to={`/dashboard/admin/beneficiaries/${beneficiary.id}/tag`}
              className="btn-secondary !px-3.5 !py-1.5 text-xs"
            >
              <Icon name="printer" className="h-3.5 w-3.5" />
              Print ear tag
            </Link>
          </div>
        ) : (
          <span />
        )}
        <button type="button" className="btn-primary !px-3.5 !py-1.5 text-xs" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}
