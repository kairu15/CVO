import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Modal } from "./Modal";
import { AnimalPhotoField } from "./AnimalPhotoField";
import { InlineAlert } from "./InlineAlert";
import { SkeletonDetail } from "./Skeleton";
import { Icon } from "./Icons";
import { getErrorMessage } from "../api/client";
import { animalOwnershipApi } from "../api/animalOwnershipApi";
import { useAuth } from "../context/AuthContext";

const STATUS_LABELS = {
  active: "Active",
  deceased: "Deceased",
  returned: "Returned to CVO",
};

const SEX_LABELS = { M: "Male", F: "Female" };

const LOCATION_LABELS = {
  device_gps: "Device GPS",
  manual_pin: "Manual pin",
  owner_geotag: "Owner geotag",
  barangay_centroid: "Barangay centre",
};

function label(value) {
  if (value === null || value === undefined || value === "") return "Not recorded";
  return String(value);
}

function formatDate(value) {
  if (!value) return "Not recorded";
  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/**
 * One animal's record, opened from a map pin or the barangay records panel.
 *
 * The photograph is the full-size image (the map only ever loaded its
 * thumbnail). Identity details come from the `animals` row; the holder and
 * barangay from the current ownership link; health/vaccination answers are the
 * CURRENT HOLDER's household rows and are labelled that way. Staff with the
 * dispersal capability can upload, replace or remove the photo without leaving
 * the record, and the animal row itself is never recreated.
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {number|null} props.animalId
 * @param {object|null} [props.initial] pin/card data shown while loading
 * @param {() => void} props.onClose
 * @param {() => void} [props.onPhotoChanged] ask the map to refetch
 */
export function AnimalProfileModal({ open, animalId, initial = null, onClose, onPhotoChanged }) {
  const { user } = useAuth();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    if (!animalId) return;

    setLoading(true);
    setError(null);

    try {
      setProfile(await animalOwnershipApi.animal(animalId));
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [animalId]);

  useEffect(() => {
    if (!open) {
      setProfile(null);
      setError(null);
      return;
    }
    load();
  }, [open, load]);

  const canManage = (user?.permissions ?? []).includes("manage_dispersal");
  const animal = profile ?? null;

  // Fall back to the pin/card while the profile is loading so the dialog opens
  // with the right identity instead of a grey shell.
  const tag = animal?.ear_tag_number ?? initial?.ear_tag_number ?? null;
  const animalIdShown = animal?.id ?? animalId ?? initial?.animal_id ?? initial?.id;

  return (
    <Modal open={open} title="Animal record" onClose={onClose} contentClassName="max-w-2xl">
      {loading && !animal ? (
        <SkeletonDetail />
      ) : error ? (
        <div className="space-y-3">
          <InlineAlert message={error} onDismiss={() => setError(null)} />
          <button type="button" className="btn-secondary !px-3.5 !py-1.5 text-xs" onClick={load}>
            Try again
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
            <AnimalPhotoField
              animalId={animal?.id ?? animalId}
              photoUrl={animal?.photo_url ?? initial?.photo_url ?? null}
              canManage={canManage}
              onChanged={(next) => {
                // Upload answers with the refreshed profile; removal answers
                // with null. Clear the photo fields in place either way so the
                // dialog never keeps showing a deleted image.
                if (next) {
                  setProfile(next);
                } else {
                  setProfile((prev) =>
                    prev
                      ? {
                          ...prev,
                          has_photo: false,
                          photo_url: null,
                          photo_thumbnail_url: null,
                          photo_width: null,
                          photo_height: null,
                          photo_updated_at: null,
                        }
                      : prev,
                  );
                }
                onPhotoChanged?.();
              }}
            />

            <div className="min-w-0">
              <p className="eyebrow">Animal identity</p>
              <h3 className="mt-1 font-display text-xl font-bold text-slate-900">
                {tag ? `#${tag}` : `Animal #${animalIdShown}`}
              </h3>
              <p className="mt-1 text-sm text-slate-600">
                {label(animal?.species ?? animal?.animal_type_name ?? animal?.animal_type ?? initial?.animal_type)}
                {animal?.breed || animal?.animal_classification ? (
                  <> · {animal?.breed ?? animal?.animal_classification}</>
                ) : null}
              </p>

              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
                <div>
                  <dt className="text-[10px] font-semibold tracking-wide text-slate-400 uppercase">Sex</dt>
                  <dd className="text-slate-800">
                    {SEX_LABELS[animal?.sex ?? initial?.animal_sex] ?? label(animal?.sex ?? initial?.animal_sex)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] font-semibold tracking-wide text-slate-400 uppercase">Status</dt>
                  <dd className="text-slate-800">
                    {STATUS_LABELS[animal?.status ?? initial?.animal_status] ??
                      label(animal?.status ?? initial?.animal_status)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] font-semibold tracking-wide text-slate-400 uppercase">Breed / class</dt>
                  <dd className="text-slate-800">
                    {label(animal?.breed ?? animal?.animal_classification ?? initial?.animal_classification)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] font-semibold tracking-wide text-slate-400 uppercase">Animal type</dt>
                  <dd className="text-slate-800">
                    {label(animal?.species ?? animal?.animal_type_name ?? animal?.animal_type ?? initial?.animal_type)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] font-semibold tracking-wide text-slate-400 uppercase">Owner</dt>
                  <dd className="text-slate-800">{label(animal?.owner?.name ?? initial?.owner?.label)}</dd>
                </div>
                <div>
                  <dt className="text-[10px] font-semibold tracking-wide text-slate-400 uppercase">Barangay</dt>
                  <dd className="text-slate-800">
                    {label(animal?.barangay ?? animal?.owner?.barangay ?? initial?.barangay)}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-[10px] font-semibold tracking-wide text-slate-400 uppercase">
                    GPS location
                  </dt>
                  <dd className="text-slate-800">
                    {animal?.location ? (
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs tabular-nums">
                          {animal.location.latitude.toFixed(5)}, {animal.location.longitude.toFixed(5)}
                        </span>
                        <span className="text-xs text-slate-500">
                          · {LOCATION_LABELS[animal.location.source] ?? animal.location.source}
                          {animal.location.approximate ? " (approximate)" : ""}
                        </span>
                      </span>
                    ) : initial?.latitude !== null && initial?.latitude !== undefined ? (
                      <span className="font-mono text-xs tabular-nums">
                        {Number(initial.latitude).toFixed(5)}, {Number(initial.longitude).toFixed(5)}
                        {initial.approximate ? " · approximate" : ""}
                      </span>
                    ) : (
                      "Not recorded"
                    )}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-[10px] font-semibold tracking-wide text-slate-400 uppercase">
                    Last ownership event
                  </dt>
                  <dd className="text-slate-800">
                    {animal?.last_event
                      ? `${formatDate(animal.last_event.event_date)} · ${animal.last_event.type_label ?? animal.last_event.type}`
                      : "Not recorded"}
                  </dd>
                </div>
              </dl>

              {animal?.owner?.id && (
                <Link
                  to={`/dashboard/${user?.role ?? "admin"}/beneficiaries/${animal.owner.id}/lineage`}
                  className="btn-secondary mt-4 !px-3.5 !py-1.5 text-xs"
                >
                  <Icon name="route" className="h-3.5 w-3.5" />
                  View household record
                </Link>
              )}
            </div>
          </div>

          {animal?.health && (animal.health.latest_record || animal.health.latest_vaccination) && (
            <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <h4 className="font-display text-sm font-semibold text-slate-900">
                Current holder's health &amp; vaccination
              </h4>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Household-level records for {animal.owner?.name ?? "the current holder"} — the
                animal identity above is unchanged by a change of holder.
              </p>
              <dl className="mt-2.5 grid gap-2 text-xs sm:grid-cols-2">
                <div>
                  <dt className="font-semibold text-slate-500">Latest clinical record</dt>
                  <dd className="text-slate-800">
                    {animal.health.latest_record
                      ? `${formatDate(animal.health.latest_record.date_recorded)} · ${label(
                          animal.health.latest_record.diagnosis ?? animal.health.latest_record.outcome,
                        )}`
                      : "None recorded"}
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold text-slate-500">Latest vaccination</dt>
                  <dd className="text-slate-800">
                    {animal.health.latest_vaccination
                      ? `${animal.health.latest_vaccination.vaccine_name} · ${formatDate(
                          animal.health.latest_vaccination.administered_on,
                        )}`
                      : "None recorded"}
                  </dd>
                </div>
              </dl>
            </section>
          )}

          {!animal && (
            <p className="text-xs text-slate-500">
              The full record could not be loaded, so only the map pin details are shown.
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}

export default AnimalProfileModal;
