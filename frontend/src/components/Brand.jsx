import { site } from "../config/site";

/**
 * CVO seal + wordmark.
 *
 * The official seal is served from `public/logo.png` (also the source of the
 * favicon set and the mobile app icon), so the browser caches it across the
 * landing page, auth page and dashboards without touching the JS bundle.
 *
 * @param {object} props
 * @param {string} [props.subtitle] secondary line, e.g. the role label
 * @param {boolean} [props.onBrand] true when sitting on the green overlay
 * @param {string} [props.className]
 */
export function Brand({ subtitle, onBrand = false, className = "" }) {
  return (
    <div className={`flex min-w-0 items-center gap-3 ${className}`}>
      {/* In dark mode the seal keeps a LITERAL light plate (not `bg-white`,
          which the `.dark` token block re-points to a dark panel): the
          artwork is dark ink on a mostly transparent PNG, so a dark plate
          would swallow it. */}
      <picture className="shrink-0">
        <source
          type="image/webp"
          srcSet="/logo-80.webp 80w, /logo-160.webp 160w"
          sizes="40px"
        />
        <img
          src="/logo.png"
          alt=""
          width={40}
          height={40}
          decoding="async"
          className={`h-10 w-10 shrink-0 rounded-xl bg-white object-contain shadow-card dark:bg-[rgba(255,255,255,0.95)] ${
            onBrand ? "ring-1 ring-white/40" : "ring-1 ring-slate-200/70 dark:ring-slate-200/30"
          }`}
        />
      </picture>
      <span className="min-w-0" data-brand-copy>
        <span
          className={`block font-display text-sm leading-tight font-bold ${
            onBrand ? "text-white" : "text-slate-900"
          }`}
        >
          {site.shortName}
        </span>
        {subtitle && (
          <span
            className={`block truncate text-xs ${
              onBrand ? "text-white/80" : "text-slate-500"
            }`}
          >
            {subtitle}
          </span>
        )}
      </span>
    </div>
  );
}
