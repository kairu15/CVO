import { useEffect, useRef, useState } from "react";
import { AnimalPhoto } from "./AnimalPhoto";
import { ConfirmDialog } from "./ConfirmDialog";
import { Icon } from "./Icons";
import { InlineAlert } from "./InlineAlert";
import { ButtonSpinner } from "./LoadingSpinner";
import { getErrorMessage, getFieldErrors, mediaUrl } from "../api/client";
import { animalOwnershipApi } from "../api/animalOwnershipApi";
import { useToast } from "../context/ToastContext";

const MAX_BYTES = 5 * 1024 * 1024;
const MIN_EDGE = 100;
const MAX_EDGE = 4500;
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

/**
 * The one animal-photo control, used by the animal profile and the dispersal
 * form.
 *
 * Two modes:
 *  - WITH `animalId` (an existing record): choosing a file uploads it at once,
 *    with a real progress bar. Replace and remove act on the server.
 *  - WITHOUT `animalId` (an animal being created): the chosen file is only
 *    previewed and handed to the parent via `onPendingFile`; it is uploaded
 *    after the animal exists, so a failed upload can never create a duplicate
 *    animal record.
 *
 * Validation runs before the request (type, size, pixel edges) and the server
 * repeats every rule — this is feedback, not the boundary.
 */
export function AnimalPhotoField({
  animalId = null,
  photoUrl = null,
  canManage = false,
  onChanged = null,
  pendingFile = null,
  onPendingFile = null,
  className = "",
}) {
  const toast = useToast();
  const inputRef = useRef(null);
  const objectUrlRef = useRef(null);

  const [localPreview, setLocalPreview] = useState(null);
  const [progress, setProgress] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  // The create-form's pending file owns its preview; the record's server photo
  // is the fallback. A local preview always wins while it exists.
  const pendingPreview = usePendingPreview(pendingFile, objectUrlRef);

  useEffect(() => {
    if (!success) return undefined;
    const timer = window.setTimeout(() => setSuccess(null), 5000);
    return () => window.clearTimeout(timer);
  }, [success]);

  // An in-flight preview must not leak its blob URL when the dialog closes.
  useEffect(
    () => () => {
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    },
    [],
  );

  const shownUrl = localPreview ?? pendingPreview ?? mediaUrl(photoUrl);
  const hasPhoto = Boolean(shownUrl);

  async function validate(file) {
    if (!ALLOWED_TYPES.includes(file.type)) {
      return "Choose a JPG, PNG or WebP image.";
    }

    if (file.size > MAX_BYTES) {
      return "The photograph is too large. Choose an image under 5 MB.";
    }

    const dimensions = await readDimensions(file);

    if (!dimensions) {
      return "The file could not be read as an image. Try another photo.";
    }

    if (dimensions.width < MIN_EDGE || dimensions.height < MIN_EDGE) {
      return `The photograph must be at least ${MIN_EDGE} × ${MIN_EDGE} pixels.`;
    }

    if (dimensions.width > MAX_EDGE || dimensions.height > MAX_EDGE) {
      return `The photograph must be at most ${MAX_EDGE} pixels on each side.`;
    }

    return null;
  }

  async function choose(file) {
    if (!file || uploading || removing) return;

    setError(null);
    setSuccess(null);

    const validationError = await validate(file);

    if (validationError) {
      setError(validationError);
      return;
    }

    revokeLocalPreview();

    // A new animal does not exist yet: keep the file until the record is saved.
    // Its preview is owned by the pending-file hook below.
    if (!animalId) {
      onPendingFile?.(file);
      return;
    }

    const preview = URL.createObjectURL(file);
    objectUrlRef.current = preview;
    setLocalPreview(preview);

    setUploading(true);
    setProgress(0);

    try {
      const profile = await animalOwnershipApi.uploadPhoto(animalId, file, (event) => {
        if (event.total) {
          setProgress(Math.round((event.loaded / event.total) * 100));
        }
      });

      setProgress(100);
      setSuccess("Photograph saved.");
      toast?.success?.("Animal photograph saved.");
      revokeLocalPreview();
      onChanged?.(profile);
    } catch (err) {
      const fields = getFieldErrors(err);
      setError(fields?.image ?? getErrorMessage(err));
      revokeLocalPreview();
      setProgress(null);
    } finally {
      setUploading(false);
    }
  }

  async function remove() {
    setConfirmRemove(false);
    setError(null);
    setSuccess(null);

    // A pending file on a not-yet-created animal is removed locally.
    if (!animalId) {
      revokeLocalPreview();
      onPendingFile?.(null);
      return;
    }

    setRemoving(true);

    try {
      await animalOwnershipApi.removePhoto(animalId);
      revokeLocalPreview();
      setSuccess("Photograph removed. The animal record is unchanged.");
      toast?.success?.("Photograph removed.");
      onChanged?.(null);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setRemoving(false);
      setProgress(null);
    }
  }

  function revokeLocalPreview() {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    setLocalPreview(null);
  }

  function onDrop(event) {
    event.preventDefault();
    setDragActive(false);
    choose(event.dataTransfer?.files?.[0]);
  }

  if (!canManage) {
    return (
      <div className={className}>
        <AnimalPhoto
          src={shownUrl}
          alt="Animal photograph"
          className="aspect-[4/3] w-full max-w-sm"
        />
        {!hasPhoto && (
          <p className="mt-2 text-xs text-slate-500">
            No photograph has been uploaded for this animal.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className={className}>
      <div
        onDragOver={(event) => {
          event.preventDefault();
          if (!uploading) setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={onDrop}
        className={`relative rounded-xl border-2 border-dashed p-2 transition ${
          dragActive ? "border-brand-500 bg-brand-50" : "border-slate-200 bg-white"
        }`}
      >
        <AnimalPhoto
          src={shownUrl}
          alt="Animal photograph"
          className="aspect-[4/3] w-full"
          placeholderLabel={animalId ? "No photo yet" : "Photo preview"}
          eager={Boolean(shownUrl) && !animalId}
        />

        {uploading && (
          <div className="absolute inset-x-2 top-2 rounded-lg bg-slate-900/70 px-3 py-2 text-white">
            <div className="flex items-center justify-between text-[11px] font-semibold">
              <span>Uploading…</span>
              <span>{progress ?? 0}%</span>
            </div>
            <div
              className="mt-1.5 h-1.5 overflow-hidden rounded-pill bg-white/25"
              role="progressbar"
              aria-label="Animal photograph upload progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress ?? 0}
            >
              <div
                className="h-full rounded-pill bg-white transition-[width]"
                style={{ width: `${progress ?? 0}%` }}
              />
            </div>
          </div>
        )}

        {removing && (
          <div className="absolute inset-0 grid place-items-center rounded-xl bg-white/75">
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
              <ButtonSpinner /> Removing…
            </span>
          </div>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          choose(file);
        }}
        aria-label="Choose animal photograph"
      />

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn-secondary !px-3.5 !py-1.5 text-xs"
          onClick={() => inputRef.current?.click()}
          disabled={uploading || removing}
        >
          {uploading ? <ButtonSpinner /> : <Icon name={hasPhoto ? "refresh" : "plus"} className="h-3.5 w-3.5" />}
          {hasPhoto ? "Replace photo" : "Upload photo"}
        </button>

        {hasPhoto && (
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-pill border border-red-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-60"
            onClick={() => setConfirmRemove(true)}
            disabled={uploading || removing}
          >
            <Icon name="trash" className="h-3.5 w-3.5" />
            Remove photo
          </button>
        )}

        {!animalId && (
          <span className="text-[11px] text-slate-500">
            Uploads when you save the animal.
          </span>
        )}
      </div>

      <p className="mt-2 text-[11px] text-slate-500">
        JPG, PNG or WebP · up to 5 MB · 100–4500 px per side. You can drag a photo
        onto the preview.
      </p>

      {error && (
        <div className="mt-2">
          <InlineAlert message={error} onDismiss={() => setError(null)} />
        </div>
      )}

      {success && (
        <div className="mt-2">
          <InlineAlert tone="success" message={success} onDismiss={() => setSuccess(null)} />
        </div>
      )}

      {!photoUrl && !pendingPreview && !error && (
        <p className="mt-2 text-xs text-slate-500">
          {animalId
            ? "No photograph yet — the map will show a placeholder until one is uploaded."
            : "No photograph selected yet."}
        </p>
      )}

      <ConfirmDialog
        open={confirmRemove}
        title="Remove this photograph?"
        message="The animal record stays exactly as it is. Only the photo is deleted."
        confirmLabel="Remove photo"
        cancelLabel="Keep photo"
        onConfirm={remove}
        onCancel={() => setConfirmRemove(false)}
      />
    </div>
  );
}

/** Read pixel dimensions from a browser preview without uploading the file. */
function readDimensions(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const image = new Image();

    image.onload = () => {
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
      URL.revokeObjectURL(url);
    };

    image.onerror = () => {
      resolve(null);
      URL.revokeObjectURL(url);
    };

    image.src = url;
  });
}

/**
 * The object URL for a create-form's pending file, kept alive across renders
 * and revoked when the file changes or the field unmounts.
 */
function usePendingPreview(file, sharedRef) {
  const [url, setUrl] = useState(null);
  const ownRef = useRef(null);

  useEffect(() => {
    if (!file) {
      if (ownRef.current) {
        URL.revokeObjectURL(ownRef.current);
        ownRef.current = null;
      }
      setUrl(null);
      return undefined;
    }

    const next = URL.createObjectURL(file);
    ownRef.current = next;
    sharedRef.current = next;
    setUrl(next);

    return () => {
      URL.revokeObjectURL(next);
      if (ownRef.current === next) ownRef.current = null;
    };
  }, [file, sharedRef]);

  return url;
}

export default AnimalPhotoField;
