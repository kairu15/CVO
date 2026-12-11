/**
 * The OSM raster basemap shared by the dashboard map and the public landing
 * map — one definition so the two can never drift apart.
 *
 * MapLibre GL is free and open source (no API key, no billing account) and
 * renders WebGL vector/raster tiles. Raster OSM tiles keep the same basemap
 * the app has always had — pragmatic for an LGU deployment.
 *
 * The import below is a side effect: it registers MapLibre's worker URL, which
 * a production build otherwise leaves pointing at a file it never emits (see
 * lib/maplibreWorker.js). Every map component imports this module before it
 * constructs a map, so the worker is wired exactly once, first.
 */
import "../lib/maplibreWorker";
export const OSM_STYLE = {
  version: 8,
  sources: {
    osm: {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      maxzoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    },
    // EOX Sentinel-2 cloudless 2016: CC BY 4.0, so it stays usable for
    // commercial deployment (the 2018+ mosaics are non-commercial only).
    // Hidden until the basemap switcher asks for it; MapLibre does not fetch
    // tiles for a layer with visibility:none.
    satellite: {
      type: "raster",
      tiles: [
        "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg",
      ],
      tileSize: 256,
      maxzoom: 14,
      attribution:
        '<a href="https://s2maps.eu">Sentinel-2 cloudless</a> by <a href="https://eox.at">EOX IT Services GmbH</a> (Contains modified Copernicus Sentinel data 2016)',
    },
  },
  layers: [
    {
      id: "satellite",
      type: "raster",
      source: "satellite",
      layout: { visibility: "none" },
    },
    { id: "osm", type: "raster", source: "osm" },
  ],
};
