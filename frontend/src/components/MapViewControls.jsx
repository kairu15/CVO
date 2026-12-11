import { useEffect, useState } from "react";
import { Icon } from "./Icons";
import { MapInfoDrawer } from "./MapInfoDrawer";

/**
 * The clean map chrome shared by the dashboard maps.
 *
 * Two compact glass groups instead of Leaflet/MapLibre's default controls:
 * a basemap switcher (street / satellite) bottom-left and a +/− zoom pill
 * bottom-right, above the compact attribution.
 *
 * It only drives camera moves and raster-layer visibility, so marker,
 * boundary, popup and drill-down behaviour stay exactly where they are.
 * The choice is remembered per browser; no data or API is involved.
 */

const STORAGE_KEY = "cvo.mapBasemap";

const BASEMAPS = [
  { key: "street", label: "Street map", icon: "map" },
  { key: "satellite", label: "Satellite imagery", icon: "globe" },
];

function readBasemap() {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved === "satellite" ? "satellite" : "street";
  } catch {
    return "street";
  }
}

function setLayerVisibility(map, id, visible) {
  if (!map || typeof map.getLayer !== "function" || !map.getLayer(id)) return;
  map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
}

function applyBasemap(map, basemap) {
  setLayerVisibility(map, "osm", basemap === "street");
  setLayerVisibility(map, "satellite", basemap === "satellite");
}

export function MapViewControls({ map, showBasemap = true, className = "" }) {
  const [basemap, setBasemap] = useState(readBasemap);
  const [zoom, setZoom] = useState(null);
  const [guideOpen, setGuideOpen] = useState(false);

  // Keep the disabled states honest without owning the camera.
  useEffect(() => {
    if (!map) return undefined;
    const sync = () =>
      setZoom(typeof map.getZoom === "function" ? map.getZoom() : null);
    sync();
    map.on?.("zoom", sync);
    return () => map.off?.("zoom", sync);
  }, [map]);

  // Apply the remembered basemap once the style can accept layer properties.
  useEffect(() => {
    if (!map) return undefined;
    const apply = () => applyBasemap(map, basemap);
    if (map.isStyleLoaded?.()) apply();
    else map.once?.("load", apply);
    return () => map.off?.("load", apply);
  }, [map, basemap]);

  function choose(key) {
    setBasemap(key);
    try {
      window.localStorage.setItem(STORAGE_KEY, key);
    } catch {
      // Private mode: the choice simply does not persist.
    }
  }

  if (!map) return null;

  const minZoom = map.getMinZoom?.() ?? 0;
  const maxZoom = map.getMaxZoom?.() ?? 22;
  const atMin = typeof zoom === "number" && zoom <= minZoom + 0.01;
  const atMax = typeof zoom === "number" && zoom >= maxZoom - 0.01;

  return (
    <div className={`cvo-map-controls ${className}`.trim()}>
      <div
        role="group"
        aria-label="Map guide"
        className="cvo-map-controls__group cvo-map-controls--info"
      >
        <button
          type="button"
          onClick={() => setGuideOpen(true)}
          aria-label="How to read this map"
          title="How to read this map"
          className="cvo-map-controls__button cvo-map-controls__button--guide"
        >
          <Icon name="info" className="h-4 w-4 shrink-0" />
          <span>Map guide</span>
        </button>
      </div>


      <MapInfoDrawer open={guideOpen} onClose={() => setGuideOpen(false)} />

      {showBasemap && (
        <div
          role="group"
          aria-label="Basemap"
          className="cvo-map-controls__group cvo-map-controls--basemap"
        >
          {BASEMAPS.map((option) => (
            <button
              key={option.key}
              type="button"
              onClick={() => choose(option.key)}
              aria-pressed={basemap === option.key}
              aria-label={option.label}
              title={option.label}
              className="cvo-map-controls__button"
            >
              <Icon name={option.icon} className="h-4 w-4" />
            </button>
          ))}
        </div>
      )}

      <div
        role="group"
        aria-label="Map zoom"
        className="cvo-map-controls__group cvo-map-controls--zoom"
      >
        <button
          type="button"
          onClick={() => map.zoomIn({ duration: 250 })}
          disabled={atMax}
          aria-label="Zoom in"
          title="Zoom in"
          className="cvo-map-controls__button"
        >
          <Icon name="plus" className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => map.zoomOut({ duration: 250 })}
          disabled={atMin}
          aria-label="Zoom out"
          title="Zoom out"
          className="cvo-map-controls__button"
        >
          <span aria-hidden="true" className="text-lg leading-none">
            −
          </span>
        </button>
      </div>
    </div>
  );
}
