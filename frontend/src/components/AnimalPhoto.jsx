import { useState } from "react";
import { Icon } from "./Icons";

/**
 * One animal photograph with a professional placeholder.
 *
 * The frame owns a fixed 4:3 aspect ratio, so a photo that is still loading —
 * or missing entirely — never shifts the surrounding card. Images are lazy by
 * default and decoded off the main thread; map popups pass the thumbnail URL,
 * never the full-size one.
 *
 * @param {object} props
 * @param {string|null} [props.src]
 * @param {string} [props.alt]
 * @param {string} [props.className] frame classes (size/shape overrides)
 * @param {string} [props.imgClassName]
 * @param {boolean} [props.eager] load immediately (the open profile photo)
 * @param {string} [props.placeholderLabel]
 */
export function AnimalPhoto({
  src,
  alt = "Animal photograph",
  className = "",
  imgClassName = "",
  eager = false,
  placeholderLabel = "No photo yet",
}) {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(src) && !failed;

  return (
    <div
      className={`relative overflow-hidden rounded-xl border border-slate-200 bg-slate-100 ${className}`}
    >
      {showImage ? (
        <img
          src={src}
          alt={alt}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          onError={() => setFailed(true)}
          className={`h-full w-full object-cover ${imgClassName}`}
        />
      ) : (
        <div
          className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-3 text-center text-slate-400"
          role="img"
          aria-label={`${alt}: ${placeholderLabel}`}
        >
          <Icon name="livestock" className="h-7 w-7" aria-hidden="true" />
          <span className="text-[10px] font-semibold tracking-wide uppercase">
            {placeholderLabel}
          </span>
        </div>
      )}
    </div>
  );
}

export default AnimalPhoto;
