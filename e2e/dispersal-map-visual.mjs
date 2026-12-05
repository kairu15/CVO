/**
 * Visual review of the redesigned Dispersal Map.
 *
 * Signs in as the seeded administrator, opens the Dispersal Map and captures
 * the page at desktop, tablet and phone widths while measuring the
 * map/stats proportions and any horizontal overflow.
 *
 * The dev database has no geo-tagged records, so this serves the page a
 * realistic snapshot (pins spread over the real barangay polygons) through
 * request interception — the layout is exercised, the app is untouched.
 *
 * Run with the frontend (5173) and API (8005) up:
 *   node e2e/dispersal-map-visual.mjs
 */
import puppeteer from "puppeteer-core";
import fs from "node:fs";

const CHROME =
  process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const BASE = "http://localhost:5173";
const ORIGIN = "http://localhost:5173";
const OUT = "screenshots/dispersal-map";
const GEOJSON = "frontend/public/geojson/bayawan-city-barangays.geojson";
const DATE = "2026-10-30";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

fs.mkdirSync(OUT, { recursive: true });

/* ------------------------------ fixtures ------------------------------ */

const geo = JSON.parse(fs.readFileSync(GEOJSON, "utf8"));
const centroidOf = (feature) => {
  const ring = feature.geometry.coordinates[0];
  const sum = ring.reduce((acc, [lng, lat]) => [acc[0] + lng, acc[1] + lat], [0, 0]);

  return [sum[0] / ring.length, sum[1] / ring.length];
};
const names = geo.features.map((feature) => feature.properties.name);
const points = new Map(
  geo.features.map((feature) => [feature.properties.name, centroidOf(feature)]),
);

// A believable spread: the poblacion cluster is busiest, the upland
// barangays have a handful each, and several are empty.
const PLAN = {
  Poblacion: 14,
  Dawis: 11,
  Nangka: 9,
  Tabuan: 6,
  Kalumboyan: 5,
  Villareal: 4,
  "San Jose": 4,
  Tayawan: 3,
  "Ali-is": 3,
  Maninihon: 3,
  Narra: 2,
  Bugay: 2,
  "Villasol (Bato)": 2,
  Minaba: 1,
  "San Isidro": 1,
};
const TYPES = ["Carabao", "Swine", "Goat", "Cattle", "Chicken"];
const EVENT_TYPES = ["dispersal", "dispersal", "dispersal", "re_dispersal", "pass_on"];

let animalId = 1000;
const pins = [];
const barangays = [];

for (const [index, name] of names.entries()) {
  const count = PLAN[name] ?? 0;
  const [lng, lat] = points.get(name);
  barangays.push({
    barangay_id: index + 1,
    name,
    latitude: lat,
    longitude: lng,
    pins: count,
  });

  for (let n = 0; n < count; n += 1) {
    animalId += 1;
    const angle = (n / Math.max(count, 1)) * Math.PI * 2;
    const ring = 0.0035 * (1 + (n % 3) * 0.4);

    pins.push({
      animal_id: animalId,
      ear_tag_number: `TAG-${animalId}`,
      animal_type: TYPES[animalId % TYPES.length],
      animal_status: "active",
      owner: { id: index * 10 + n + 1, label: `Household ${index * 10 + n + 1}`, masked: false },
      barangay_id: index + 1,
      barangay: name,
      latitude: lat + Math.sin(angle) * ring,
      longitude: lng + Math.cos(angle) * ring,
      location_source: n % 4 === 3 ? "barangay_centroid" : "device_gps",
      approximate: n % 4 === 3,
      last_event_id: animalId,
      last_event_date: DATE,
      event_type: EVENT_TYPES[animalId % EVENT_TYPES.length],
    });
  }
}

const DATES = {
  data: {
    dates: [
      { date: DATE, event_count: pins.length, barangay_count: barangays.filter((b) => b.pins).length },
      { date: "2026-10-28", event_count: 23, barangay_count: 9 },
    ],
    total: 2,
    page: 1,
    per_page: 60,
    scoped: false,
    version: "visual-review",
    generated_at: new Date().toISOString(),
  },
};

const SNAPSHOT = {
  data: {
    pins,
    barangays,
    skipped_no_location: 3,
    mode: "on",
    date: DATE,
    scoped: false,
    generated_at: new Date().toISOString(),
    animal_types: TYPES,
  },
};

const CORS = {
  "Access-Control-Allow-Origin": ORIGIN,
  "Access-Control-Allow-Credentials": "true",
  "Access-Control-Allow-Headers":
    "Accept, Content-Type, X-Requested-With, X-XSRF-TOKEN, X-CSRF-TOKEN, Authorization",
  "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

/* ------------------------------- the run ------------------------------ */

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: "new",
  args: ["--no-sandbox"],
});

const page = await browser.newPage();
const consoleErrors = [];
page.on("console", (message) => {
  if (message.type() === "error" && !/ERR_ABORTED|Failed to load resource/i.test(message.text()))
    consoleErrors.push(message.text());
});
page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));

await page.setRequestInterception(true);
page.on("request", (request) => {
  const url = request.url();
  const isDates = url.includes("/api/v1/map/dates");
  const isPins = url.includes("/api/v1/map/pins");

  if (!isDates && !isPins) {
    request.continue().catch(() => {});
    return;
  }
  if (request.method() === "OPTIONS") {
    request.respond({ status: 204, headers: CORS, body: "" }).catch(() => {});
    return;
  }

  request
    .respond({
      status: 200,
      headers: CORS,
      body: JSON.stringify(isDates ? DATES : SNAPSHOT),
    })
    .catch(() => {});
});

/** The map bundle compiles on its first request in dev, so wait it out. */
async function waitForCanvas(timeout = 120_000) {
  const deadline = Date.now() + timeout;

  while (Date.now() < deadline) {
    if (await page.evaluate(() => Boolean(document.querySelector(".maplibregl-canvas"))))
      return true;
    await sleep(1500);
  }

  return false;
}

await page.setViewport({ width: 1440, height: 1000 });
await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
await page.waitForSelector("#login-identifier", { timeout: 20_000 });
await page.type("#login-identifier", "admin");
await page.type("#login-password", "password");
await page.click('form:has(#login-identifier) button[type="submit"]');
await page.waitForFunction(() => window.location.pathname.startsWith("/dashboard"), {
  timeout: 30_000,
});

/** Wait until the basemap and the first-boundary frames have settled. */
async function waitForLoaded(timeout = 90_000) {
  const deadline = Date.now() + timeout;

  while (Date.now() < deadline) {
    const settled = await page.evaluate(() => {
      const map = [...document.querySelectorAll(".cvo-map-shell")]
        .map((node) => node.__cvoMap)
        .find((candidate) => candidate?.getSource?.("cvo-date-pins"));

      return Boolean(map?.loaded?.() && map?.isStyleLoaded?.());
    });

    if (settled) return true;
    await sleep(1000);
  }

  return false;
}

/** Wait until the pin layers have actually painted a marker. */
async function waitForPins(timeout = 30_000) {
  const deadline = Date.now() + timeout;

  while (Date.now() < deadline) {
    const painted = await page.evaluate(() => {
      const map = [...document.querySelectorAll(".cvo-map-shell")]
        .map((node) => node.__cvoMap)
        .find((candidate) => candidate?.getSource?.("cvo-date-pins"));
      const layers = ["cvo-date-pins-clusters", "cvo-date-pins-point"].filter((id) =>
        map?.getLayer?.(id),
      );

      return Boolean(
        map && layers.length && map.queryRenderedFeatures({ layers }).length,
      );
    });

    if (painted) return true;
    await sleep(1000);
  }

  return false;
}

const measure = () =>
  page.evaluate(() => {
    const canvas = document.querySelector(".maplibregl-canvas");
    const stats = document.querySelector('[aria-label="Dispersal statistics"]');
    const shell = canvas?.closest(".cvo-map-shell");
    const cards = [...(stats?.querySelectorAll(".rounded-xl") ?? [])].filter(
      (node) => node.closest("aside") === stats,
    );
    const legend = stats?.parentElement?.querySelector(".cvo-map-frame > .mt-3");
    const rect = (node) => {
      if (!node) return null;
      const box = node.getBoundingClientRect();
      return {
        left: Math.round(box.left),
        right: Math.round(box.right),
        // Scroll offsets make the vertical numbers comparable across pages.
        top: Math.round(box.top + window.scrollY),
        bottom: Math.round(box.bottom + window.scrollY),
        width: Math.round(box.width),
        height: Math.round(box.height),
      };
    };
    const boxes = cards.map((card) => card.getBoundingClientRect());
    // More than one shell exists (the trails container and the barangay
    // canvas); take the one that actually owns the pin layers.
    const map = [...document.querySelectorAll(".cvo-map-shell")]
      .map((node) => node.__cvoMap)
      .find((candidate) => candidate?.getSource?.("cvo-date-pins"));
    let pins = null;

    if (map) {
      const source = map.getSource("cvo-date-pins");
      const pinLayers = ["cvo-date-pins-clusters", "cvo-date-pins-point"].filter((id) =>
        map.getLayer(id),
      );
      pins = {
        layers: pinLayers,
        sourceFeatures: source?._data?.features?.length ?? null,
        rendered: pinLayers.length
          ? map.queryRenderedFeatures({ layers: pinLayers }).length
          : 0,
        zoom: Math.round(map.getZoom() * 10) / 10,
      };
    }

    return {
      pins,
      viewport: window.innerWidth,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      canvas: rect(canvas),
      shell: rect(shell),
      stats: rect(stats),
      cardWidths: boxes.map((box) => Math.round(box.width)),
      cardsStacked: boxes.every(
        (box, index) => index === 0 || box.top > boxes[index - 1].bottom,
      ),
      legend: (legend?.innerText ?? "").replace(/\s+/g, " "),
      heading: document.querySelector('[data-tour="map-header"] h2')?.innerText,
    };
  });

const shots = [
  ["desktop", 1440, 1000],
  ["tablet", 1024, 900],
  ["mobile", 390, 844],
];

for (const [name, width, height] of shots) {
  await page.setViewport({ width, height });
  await page.goto(`${BASE}/dashboard/admin/map?date=${DATE}`, {
    waitUntil: "domcontentloaded",
  });
  console.log(`${name} canvas ready:`, await waitForCanvas());
  console.log(`${name} map loaded:`, await waitForLoaded());
  console.log(`${name} pins painted:`, await waitForPins());
  await sleep(1500);

  await page.addStyleTag({ content: ".tour-prompt { display: none !important; }" });
  console.log(name, JSON.stringify(await measure()));
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });

  const stats = await page.$('[aria-label="Dispersal statistics"]');
  if (stats) await stats.screenshot({ path: `${OUT}/${name}-stats.png` });

  if (name === "desktop") {
    await page.screenshot({ path: `${OUT}/desktop-full.png`, fullPage: true });
  }
}

console.log("console errors:", consoleErrors.length ? consoleErrors.slice(0, 5) : "none");
await browser.close();
