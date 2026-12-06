import { CIRCLE_PALETTE } from "../lib/mapCircles";

/**
 * Circle-size key for the barangay maps.
 *
 * Four maps rendered the same swatch row by hand (landing, dashboard overview,
 * barangay flow and the dispersal page); this is that row in one place, so the
 * key cannot drift from the circles it explains. Presentation is unchanged:
 * the same fill, white ring/glow and ascending sample sizes.
 *
 * @param {object} props
 * @param {Array<{value: number|string, size: string|number}>} props.samples
 * @param {string} [props.label] leading label, normally "Circle size"
 * @param {string} [props.metric] what the circle represents, e.g. "animals"
 */
export function CircleSizeLegend({ samples, label = "Circle size", metric = "records" }) {
  if (!samples || samples.length === 0) return null;

  return (
    <div className="flex items-center gap-2">
      <span className="font-semibold">{label}</span>
      <span>{metric}</span>
      <span className="flex items-end gap-1" aria-hidden="true">
        {samples.map((sample) => (
          <span
            key={sample.value}
            className="inline-block rounded-full"
            style={{
              width: sample.size,
              height: sample.size,
              background: CIRCLE_PALETTE.fill,
              boxShadow: `0 0 0 2px #fff, 0 0 8px ${CIRCLE_PALETTE.glow}66`,
            }}
            title={`${sample.value}`}
          />
        ))}
      </span>
    </div>
  );
}
