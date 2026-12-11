import { useMemo } from "react";
import { useThemeOptional } from "../context/ThemeContext";

/**
 * Shared chart tokens — the UI's own brand/earth palette from index.css, as
 * concrete values for SVG.
 *
 * Two sets are needed because Recharts writes colours as SVG presentation
 * attributes, which CSS utilities can't reach: the light palette's deep greens
 * (#163b2a, #2d6a4f) are 1.2–2.2:1 against the dark card and read as holes in
 * the chart. The dark set keeps the same family and ordering, lifted so every
 * series clears 3:1 against #101e18. Used by the Reports screen and the Admin
 * Dashboard Overview, so both surfaces draw from the same palette.
 */

const LIGHT = {
  primary: "#2d6a4f", // Evergreen — Classic Evergreen
  accent: "#4e8a6b", // Evergreen — Cedar Leaf
  deep: "#163b2a", // Evergreen — Deep Fir
  sage: "#558167", // Brunswick/Sage 500
  tint: "#bdd2c7", // pale sage — the idle / secondary stacked series
  olive: "#6c7a3c", // Olive 600 (agriculture)
  earth: "#ac805b", // Frappe 500 (historical / warm)
  sand: "#d1b497", // Frappe 300
  clay: "#936340", // Frappe 600
  highlight: "#af851c", // Jasmine 800 — 3.5:1 on white
  ink: "#324e69", // Ink 500 (info / neutral comparison)
  neutral: "#7992a8", // Ink 300
};

const DARK = {
  primary: "#5ea886", // Classic Evergreen, lifted for a dark card
  accent: "#83c2a1", // Cedar Leaf, lifted
  deep: "#a9d6bc", // Deep Fir becomes the lightest green series
  sage: "#7fa887",
  tint: "#4b5a52", // muted sage — secondary series on a dark card
  olive: "#b3c072",
  earth: "#d7a67f",
  sand: "#e6cdb0",
  clay: "#c68f61",
  highlight: "#e6bb5c",
  ink: "#9fb6cc",
  neutral: "#b6c9d8",
};

/** The donut's slice palette: greens for the herd, warm and olive for the rest. */
const pieFor = (colors) => [
  colors.primary,
  colors.accent,
  colors.olive,
  colors.earth,
  colors.highlight,
  colors.deep,
];

/**
 * Chart palette for the current theme.
 *
 * @returns {{
 *   colors: typeof LIGHT,
 *   pie: string[],
 *   axis: { fontSize: number, fill: string },
 * }}
 */
export function useChartColors() {
  // Page-level tests mount a chart without the app shell; light is the
  // sensible default there and matches the first paint before the theme
  // class is applied.
  const theme = useThemeOptional()?.theme ?? "light";

  return useMemo(() => {
    const colors = theme === "dark" ? DARK : LIGHT;

    return {
      colors,
      pie: pieFor(colors),
      axis: { fontSize: 11, fill: theme === "dark" ? "#a7c0b0" : "#536f8b" },
    };
  }, [theme]);
}
