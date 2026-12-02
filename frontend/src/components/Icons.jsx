/**
 * Inline SVG icon set.
 *
 * Hand-rolled on purpose: the project has no icon dependency, and pulling one
 * in for a dozen glyphs is not worth the bundle. Every icon is drawn on a
 * 24x24 grid with a 1.75 stroke so they sit consistently next to text.
 */

const ICONS = {
  /* Navigation & chrome */
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  home: (
    <>
      <path d="m3.5 10.5 8.5-7 8.5 7" />
      <path d="M5.5 9.5V20h13V9.5" />
      <path d="M9.5 20v-5.5h5V20" />
    </>
  ),
  close: <path d="m6 6 12 12M18 6 6 18" />,
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" />
      <path d="M12 18v3M9 21h6" />
    </>
  ),
  stop: <rect x="6.5" y="6.5" width="11" height="11" rx="2" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6.8" />
      <path d="m16.2 16.2 4.3 4.3" />
    </>
  ),
  bell: (
    <>
      <path d="M18 9.5a6 6 0 1 0-12 0c0 4.6-1.8 5.9-1.8 5.9h15.6S18 14.1 18 9.5Z" />
      <path d="M10.3 19a2 2 0 0 0 3.4 0" />
    </>
  ),
  "chevron-down": <path d="m6 9.5 6 6 6-6" />,
  wifi: (
    <>
      <path d="M2.8 9.4a13.3 13.3 0 0 1 18.4 0" />
      <path d="M6 12.8a8.6 8.6 0 0 1 12 0" />
      <path d="M8.9 16.1a4.4 4.4 0 0 1 6.2 0" />
      <path d="M12 19.4h.01" />
    </>
  ),
  "wifi-off": (
    <>
      <path d="M3.4 9.1a13.3 13.3 0 0 1 5.6-3.1" />
      <path d="M15 6a13.3 13.3 0 0 1 6.2 3.4" />
      <path d="M6.4 12.7a8.6 8.6 0 0 1 2.6-1.4" />
      <path d="M15 11.3a8.6 8.6 0 0 1 3 1.4" />
      <path d="M8.9 16.1a4.4 4.4 0 0 1 6.2 0" />
      <path d="M12 19.4h.01" />
      <path d="m4 4 16 16" />
    </>
  ),
  expand: (
    <>
      <path d="M15 3.5h5.5V9" />
      <path d="M9 20.5H3.5V15" />
      <path d="M20.5 3.5 14 10" />
      <path d="M3.5 20.5 10 14" />
    </>
  ),
  compress: (
    <>
      <path d="M4 14h6v6" />
      <path d="M20 10h-6V4" />
      <path d="m14 10 7-7" />
      <path d="m3 21 7-7" />
    </>
  ),
  focus: (
    <>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M3.5 8V5.5A2 2 0 0 1 5.5 3.5H8" />
      <path d="M16 3.5h2.5a2 2 0 0 1 2 2V8" />
      <path d="M20.5 16v2.5a2 2 0 0 1-2 2H16" />
      <path d="M8 20.5H5.5a2 2 0 0 1-2-2V16" />
    </>
  ),
  layers: (
    <>
      <path d="m12 3.5 8.5 4.2L12 11.9 3.5 7.7Z" />
      <path d="m3.5 12.4 8.5 4.2 8.5-4.2" />
      <path d="m3.5 16.9 8.5 4.2 8.5-4.2" />
    </>
  ),
  type: (
    <>
      <path d="M4.5 7V4.5h15V7" />
      <path d="M12 4.5v15" />
      <path d="M8.5 19.5h7" />
    </>
  ),
  "check-small": <path d="m5 12.5 5 5L19.5 8" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6" />
    </>
  ),
  moon: <path d="M20.2 14.2A8.3 8.3 0 0 1 9.8 3.8a8.3 8.3 0 1 0 10.4 10.4Z" />,
  monitor: (
    <>
      <rect x="3.5" y="4.5" width="17" height="12" rx="2" />
      <path d="M8 20.5h8M12 16.5v4" />
    </>
  ),
  grid: (
    <>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.8" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.8" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.8" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.8" />
    </>
  ),
  "arrow-left": <path d="M19.5 12h-14M11 6.5 5.5 12l5.5 5.5" />,
  "arrow-right": <path d="M4.5 12h14M13 6.5l5.5 5.5-5.5 5.5" />,
  check: <path d="m5 12.5 4.5 4.5L19 7" />,
  archive: (
    <>
      <rect x="3.5" y="4" width="17" height="4.5" rx="1.2" />
      <path d="M5.2 8.5V20h13.6V8.5" />
      <path d="M9.5 12.5h5" />
    </>
  ),
  trash: (
    <>
      <path d="M4.5 6.5h15" />
      <path d="M9 6.5V4.2h6v2.3" />
      <path d="m6.5 6.5 1 13h9l1-13" />
      <path d="M10 10.5v5.5M14 10.5v5.5" />
    </>
  ),
  plus: <path d="M12 5.5v13M5.5 12h13" />,
  logout: (
    <>
      <path d="M9.5 21H6a2.2 2.2 0 0 1-2.2-2.2V5.2A2.2 2.2 0 0 1 6 3h3.5" />
      <path d="m16 16.5 4.5-4.5L16 7.5" />
      <path d="M20.5 12h-11" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8.5" r="3.8" />
      <path d="M4.8 20.5a7.2 7.2 0 0 1 14.4 0" />
    </>
  ),
  lock: (
    <>
      <rect x="4.5" y="10.5" width="15" height="10" rx="2.4" />
      <path d="M8.2 10.5V7.8a3.8 3.8 0 0 1 7.6 0v2.7" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  "eye-off": (
    <>
      <path d="m4 4 16 16" />
      <path d="M9.9 5.9A9.8 9.8 0 0 1 12 5.8c6 0 9.5 6.2 9.5 6.2a17.4 17.4 0 0 1-3 3.7" />
      <path d="M6.4 7.7A17.4 17.4 0 0 0 2.5 12S6 18.2 12 18.2a9.7 9.7 0 0 0 3.7-.7" />
      <path d="M10.1 10.3a2.8 2.8 0 0 0 3.7 3.9" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.8v5M12 16.2h.01" />
    </>
  ),
  "alert-circle": (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.2v5.6M12 16.4h.01" />
    </>
  ),
  "alert-triangle": (
    <>
      <path d="M10.3 3.7 2.4 17.2A2 2 0 0 0 4.1 20h15.8a2 2 0 0 0 1.7-2.8L13.7 3.7a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9v4.2M12 17h.01" />
    </>
  ),
  "locate-fixed": (
    <>
      <circle cx="12" cy="12" r="3.2" />
      <circle cx="12" cy="12" r="7.5" />
      <path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22" />
    </>
  ),

  /* Agriculture, livestock & veterinary */
  sprout: (
    <>
      <path d="M12 21v-9" />
      <path d="M12 12c0-4.4 3.6-8 8-8 0 4.4-3.6 8-8 8Z" />
      <path d="M12 15.5c-3.9 0-7-3.1-7-7 3.9 0 7 3.1 7 7Z" />
    </>
  ),
  livestock: (
    <>
      <path d="M4.8 4.2c0 2.4.9 3.9 2.2 4.7" />
      <path d="M19.2 4.2c0 2.4-.9 3.9-2.2 4.7" />
      <path d="M12 6.2c-3.9 0-6.6 2.7-6.6 6.3 0 4 2.9 7.8 6.6 7.8s6.6-3.8 6.6-7.8c0-3.6-2.7-6.3-6.6-6.3Z" />
      <ellipse cx="9.6" cy="13" rx="1" ry="1.4" />
      <ellipse cx="14.4" cy="13" rx="1" ry="1.4" />
    </>
  ),
  "medical-cross": (
    <>
      <rect x="9.6" y="3" width="4.8" height="18" rx="1.6" />
      <rect x="3" y="9.6" width="18" height="4.8" rx="1.6" />
    </>
  ),
  activity: <path d="M3 12.5h3.5l2.2-5.6 3.6 10.6 2.4-7 1.6 2h4.7" />,
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.4" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),

  /* Location & dispersal */
  "map-pin": (
    <>
      <path d="M12 21.5s6.8-5.6 6.8-11a6.8 6.8 0 1 0-13.6 0c0 5.4 6.8 11 6.8 11Z" />
      <circle cx="12" cy="10.2" r="2.6" />
    </>
  ),
  // Pushpin — the "pinned announcement" badge.
  pin: (
    <>
      <path d="M9.5 3.5h5l-.6 6 2.6 2.5H7.5l2.6-2.5-.6-6Z" />
      <path d="M12 12v8.5" />
    </>
  ),
  map: (
    <>
      <path d="M9 4 3.5 6v13.5L9 17.5l6 2 5.5-2V4l-5.5 2Z" />
      <path d="M9 4v13.5M15 6v13.5" />
    </>
  ),
  route: (
    <>
      <circle cx="6" cy="18" r="2.8" />
      <circle cx="18" cy="6" r="2.8" />
      <path d="M8.8 18h5.4a3.8 3.8 0 0 0 3.8-3.8V8.8" />
    </>
  ),
  truck: (
    <>
      <rect x="2.5" y="7.5" width="10.2" height="9" rx="1.2" />
      <path d="M12.7 10.5h4.3l3 3v3h-7.3Z" />
      <circle cx="7" cy="18.4" r="1.8" />
      <circle cx="16.5" cy="18.4" r="1.8" />
    </>
  ),
  refresh: (
    <>
      <path d="M3.8 12a8.2 8.2 0 0 1 13.8-6" />
      <path d="M17.6 2.8v3.6H14" />
      <path d="M20.2 12a8.2 8.2 0 0 1-13.8 6" />
      <path d="M6.4 21.2v-3.6H10" />
    </>
  ),

  /* Codes & printing */
  qr: (
    <>
      <rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1.3" />
      <rect x="14" y="3.5" width="6.5" height="6.5" rx="1.3" />
      <rect x="3.5" y="14" width="6.5" height="6.5" rx="1.3" />
      <path d="M14 14h3M20.5 14v3M14 20.5h3M17.5 17.5h.01M20.5 20.5h.01" />
    </>
  ),
  printer: (
    <>
      <path d="M7 9V4h10v5" />
      <rect x="3.5" y="9" width="17" height="8" rx="2" />
      <path d="M7 14h10v6H7z" />
    </>
  ),

  /* Records & administration */
  chart: (
    <>
      <path d="M3.5 20.5h17" />
      <rect x="5" y="11" width="3.4" height="6.5" rx="1" />
      <rect x="10.3" y="6.5" width="3.4" height="11" rx="1" />
      <rect x="15.6" y="9" width="3.4" height="8.5" rx="1" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3.4" />
      <path d="M2.8 20.2a6.2 6.2 0 0 1 12.4 0" />
      <path d="M16.2 5a3.4 3.4 0 0 1 0 6.6" />
      <path d="M17.6 14.4a6.2 6.2 0 0 1 3.6 5.8" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3.2 19 6v5.8c0 4.3-2.9 7.7-7 9-4.1-1.3-7-4.7-7-9V6Z" />
      <path d="m9.2 11.8 2 2 3.6-3.8" />
    </>
  ),
  sliders: (
    <>
      <path d="M3.5 7h3.3M11 7h9.5" />
      <circle cx="9" cy="7" r="2.2" />
      <path d="M3.5 12h7.3M18.5 12h2.5" />
      <circle cx="15" cy="12" r="2.2" />
      <path d="M3.5 17h1.3M11 17h9.5" />
      <circle cx="8" cy="17" r="2.2" />
    </>
  ),
  clipboard: (
    <>
      <rect x="5" y="4.5" width="14" height="16.5" rx="2.2" />
      <path d="M9 4.5V3.8A1.3 1.3 0 0 1 10.3 2.5h3.4A1.3 1.3 0 0 1 15 3.8v.7" />
      <path d="M8.5 11h7M8.5 15h4.5" />
    </>
  ),
  "clipboard-check": (
    <>
      <rect x="5" y="4.5" width="14" height="16.5" rx="2.2" />
      <path d="M9 4.5V3.8A1.3 1.3 0 0 1 10.3 2.5h3.4A1.3 1.3 0 0 1 15 3.8v.7" />
      <path d="m8.8 13.2 2.2 2.2 4.2-4.4" />
    </>
  ),
  "file-text": (
    <>
      <path d="M14 3H7.5A1.5 1.5 0 0 0 6 4.5v15A1.5 1.5 0 0 0 7.5 21h9a1.5 1.5 0 0 0 1.5-1.5V7Z" />
      <path d="M14 3v4h4" />
      <path d="M9 12.5h6M9 16.5h4" />
    </>
  ),
  compass: (
    <>
      <circle cx="12" cy="12" r="8.8" />
      <path d="m15.8 8.2-2.1 5.5-5.5 2.1 2.1-5.5z" />
    </>
  ),
  "life-buoy": (
    <>
      <circle cx="12" cy="12" r="8.8" />
      <circle cx="12" cy="12" r="3.6" />
      <path d="m5.8 5.8 3.6 3.6M14.6 14.6l3.6 3.6M18.2 5.8l-3.6 3.6M9.4 14.6l-3.6 3.6" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.8" />
      <path d="M12 7.2V12l3.4 2" />
    </>
  ),

  /* Contact & social */
  mail: (
    <>
      <rect x="3" y="5.2" width="18" height="13.6" rx="2.4" />
      <path d="m3.8 7 8.2 6 8.2-6" />
    </>
  ),
  phone: (
    <path d="M6.6 3.2h3l1.5 3.9-2 1.4a12.2 12.2 0 0 0 6.4 6.4l1.4-2 3.9 1.5v3a2 2 0 0 1-2.2 2A17.2 17.2 0 0 1 4.6 5.4a2 2 0 0 1 2-2.2Z" />
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="8.8" />
      <path d="M3.4 12h17.2" />
      <path d="M12 3.2a14 14 0 0 1 0 17.6 14 14 0 0 1 0-17.6Z" />
    </>
  ),
  facebook: (
    <path d="M14.8 8.6h2.4V5.4h-2.4a4.4 4.4 0 0 0-4.4 4.4v2H8v3.2h2.4V21h3.2v-6h2.5l.5-3.2h-3v-1.9a1.3 1.3 0 0 1 1.2-1.3Z" />
  ),
};

/**
 * @param {object} props
 * @param {keyof typeof ICONS} props.name
 * @param {string} [props.className]
 * @param {number} [props.strokeWidth]
 */
export function Icon({ name, className = "h-5 w-5", strokeWidth = 1.75 }) {
  const glyph = ICONS[name];
  if (!glyph) return null;

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {glyph}
    </svg>
  );
}
