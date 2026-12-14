import { forwardRef } from "react";
import { site } from "../../config/site";
import { Icon } from "../../components/Icons";

/** The three capabilities the panel highlights (same copy as the old panel). */
const POINTS = [
  {
    icon: "map-pin",
    title: "Geo-tagged records",
    body: "Every dispersed animal is pinned to its beneficiary's location.",
  },
  {
    icon: "activity",
    title: "Health monitoring",
    body: "Vaccinations and field visits stay on one animal record.",
  },
  {
    icon: "refresh",
    title: "Re-dispersal tracking",
    body: "Offspring are followed through to the next farmer in line.",
  },
];

/**
 * The off-white panel.
 *
 * It fills the card and is clipped to the shape the hook computes; only the
 * clip-path changes during a move, so the browser never re-lays-out. The inner
 * content is a separate layer that fades out while the panel travels and back
 * in when it settles, so it is never stretched by the liquid.
 *
 * Two layouts share one component:
 *   - desktop: the informational side (brand, portal badge, headline, the
 *     three capabilities and the office footer);
 *   - phones: the compact brand + illustration hero.
 *
 * Slots:
 *   - logo : /logo.png (swap the file to change it)
 */
export const LiquidPanel = forwardRef(function LiquidPanel(
  { side = "left", busy = false, frosted = false },
  ref,
) {
  return (
    <div
      ref={ref}
      className="liquid-panel"
      data-side={side}
      data-busy={busy ? "true" : undefined}
      data-frosted={frosted ? "true" : undefined}
    >
      <div className="liquid-panel__inner">
        <div className="liquid-panel__body">
          {/* ---------------------------------------------------- desktop */}
          <div className="liquid-panel__story">
            <div className="liquid-panel__brand-row">
              <img
                className="liquid-panel__logo"
                src="/logo.png"
                alt=""
                width="40"
                height="40"
                decoding="async"
              />
              <div className="liquid-panel__brand-text">
                <p className="liquid-panel__name">{site.shortName}</p>
                <p className="liquid-panel__office">{site.office}</p>
              </div>
            </div>

            <span className="liquid-panel__pill">
              <Icon name="shield" className="h-3 w-3" />
              Official staff portal
            </span>

            {/* Centred in the space between the brand and the footer, so the
                panel has no single empty gap. */}
            <div className="liquid-panel__main">
              <h2 className="liquid-panel__headline">
                Livestock and Poultry Dispersal Tracking System
              </h2>

              <p className="liquid-panel__lead">
                Tracking every animal the {site.office} disperses — from the first
                geo-tag to every re-dispersal — so livestock and poultry support
                reaches the right farmer.
              </p>

              <ul className="liquid-panel__points">
                {POINTS.map((point) => (
                  <li key={point.title} className="liquid-panel__point">
                    <span className="liquid-panel__point-icon">
                      <Icon name={point.icon} className="h-3.5 w-3.5" />
                    </span>
                    <span className="liquid-panel__point-text">
                      <span className="liquid-panel__point-title">{point.title}</span>
                      <span className="liquid-panel__point-body">{point.body}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="liquid-panel__foot">
              <p>
                <Icon name="pin" className="h-3.5 w-3.5 shrink-0" />
                {site.office} · {site.city}, {site.province}
              </p>
              <p>
                <Icon name="lock" className="h-3.5 w-3.5 shrink-0" />
                Authorized CVO personnel only. Activity is recorded in the audit
                log.
              </p>
            </div>
          </div>

          {/* ------------------------------------------------------ phone */}
          <div className="liquid-panel__hero">
            <div className="liquid-panel__brand-row">
              <img
                className="liquid-panel__logo"
                src="/logo.png"
                alt=""
                width="40"
                height="40"
                decoding="async"
              />
              <div className="liquid-panel__brand-text">
                <p className="liquid-panel__name">{site.shortName}</p>
                <p className="liquid-panel__office">{site.office}</p>
              </div>
            </div>

            <div className="liquid-panel__hero-copy">
              <h2 className="liquid-panel__hero-title">
                Livestock and Poultry Dispersal Tracking System
              </h2>
              <p className="liquid-panel__hero-lead">
                Tracking every animal the {site.office} disperses — from the first
                geo-tag to every re-dispersal — so livestock and poultry support
                reaches the right farmer.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});

export default LiquidPanel;
