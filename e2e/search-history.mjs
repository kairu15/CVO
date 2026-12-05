/**
 * Real-browser check for the search-history dropdown.
 *
 * Signs in as the seeded administrator, exercises the Beneficiaries search bar
 * (the dropdown, saving a submitted search, newest-first order, replay,
 * remove, clear with confirmation, and the mobile layout), then checks that a
 * signed-out visitor sees no history at all.
 *
 * The dev API is a single-threaded `php artisan serve`, so a write can queue
 * behind the page's other requests for up to ~20s. The check waits for the
 * server to have the term (never for the optimistic UI) before it reloads.
 *
 * Run with the frontend (5173) and API (8005) up:
 *   node e2e/search-history.mjs
 */
import puppeteer from "puppeteer-core";
import fs from "node:fs";

const CHROME =
  process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const BASE = "http://localhost:5173";
const OUT = "screenshots/search-history";
const SOURCE = `${BASE}/dashboard/admin/beneficiaries`;
const SEARCH = "#directory-search";

fs.mkdirSync(OUT, { recursive: true });

const failures = [];
const consoleErrors = [];

function ok(label, condition, extra = "") {
  console.log(`${condition ? "PASS" : "FAIL"}  ${label}${extra ? `  ${extra}` : ""}`);
  if (!condition) failures.push(label);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: "new",
  args: ["--no-sandbox"],
});

const page = await browser.newPage();

page.on("console", (message) => {
  if (message.type() !== "error") return;
  // Aborted navigations are expected in a multi-page run.
  if (/ERR_ABORTED|Failed to load resource/i.test(message.text())) return;
  consoleErrors.push(message.text());
});
page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));

const panelText = () =>
  page.evaluate(() => document.querySelector('[aria-label="Recent searches"]')?.innerText ?? null);

const optionTerms = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('[aria-label="Recent searches"] [role="option"]')].map(
      (row) => row.querySelector("button span")?.textContent?.trim() ?? "",
    ),
  );

async function openPanel() {
  await page.click(SEARCH);
  await page.keyboard.press("ArrowDown");
  await sleep(400);
}

async function clickButton(label) {
  const clicked = await page.evaluate((wanted) => {
    const button = [...document.querySelectorAll('[aria-label="Recent searches"] button')].find(
      (node) =>
        (node.getAttribute("aria-label") ?? "").trim() === wanted ||
        (node.textContent ?? "").trim() === wanted,
    );
    if (!button) return false;
    button.click();
    return true;
  }, label);

  if (!clicked) throw new Error(`button not found: ${label}`);
  await sleep(250);
}

/** Replace the field's text; a plain click would append to the old value. */
async function replaceSearch(term) {
  await page.click(SEARCH);
  await page.keyboard.down("Control");
  await page.keyboard.press("KeyA");
  await page.keyboard.up("Control");
  await page.keyboard.press("Backspace");
  await page.keyboard.type(term, { delay: 20 });
  await page.keyboard.press("Enter");
  await sleep(1200);
}

/**
 * Give the single-threaded dev API time to process the queued writes. The
 * production server (php-fpm) answers in well under a second; the local
 * `artisan serve` serializes every request, so tests wait it out here.
 */
const settle = () => sleep(22_000);

/**
 * Open the panel, look for a term, close it again — retried until the refetch
 * that follows a reload has answered. The dev API serializes requests, so a
 * single fixed sleep can read the panel before the history has arrived.
 */
async function waitForTerm(term, timeout = 40_000) {
  const deadline = Date.now() + timeout;

  while (Date.now() < deadline) {
    await openPanel();
    const text = await panelText();
    await page.keyboard.press("Escape");

    if ((text ?? "").includes(term)) return true;

    await sleep(500);
  }

  return false;
}

async function clearHistory() {
  await openPanel();

  if ((await optionTerms()).length > 0) {
    await clickButton("Clear history");
    await clickButton("Clear all");
    await sleep(800);
  }

  await page.keyboard.press("Escape");
}

try {
  // ---------------------------------------------------------------- sign in
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#login-identifier", { timeout: 20_000 });
  await page.type("#login-identifier", "admin", { delay: 5 });
  await page.type("#login-password", "password", { delay: 5 });
  await page.click('form:has(#login-identifier) button[type="submit"]');
  await page.waitForFunction(() => window.location.pathname.startsWith("/dashboard"), {
    timeout: 30_000,
  });
  ok("sign-in reaches the dashboard", true);

  await page.goto(SOURCE, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(SEARCH, { timeout: 25_000 });
  await sleep(1500);

  // ------------------------------------------------------- empty state first
  await clearHistory();
  await openPanel();
  let text = await panelText();
  ok("first open shows the empty state", /No recent searches yet/i.test(text ?? ""), text);
  await page.keyboard.press("Escape");
  await sleep(200);
  ok("Escape closes the panel", (await panelText()) === null);

  // ------------------------------------------------- read-only typing saved
  await page.click(SEARCH);
  await page.keyboard.type("N", { delay: 20 });
  await sleep(300);
  ok("a single letter opens no panel", (await panelText()) === null);
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Escape");

  // ----------------------------------------------- a submitted search saved
  await replaceSearch("Nena");
  await openPanel();
  text = await panelText();
  ok("a submitted search appears immediately", /Nena/.test(text ?? ""), text);
  await settle();

  // ----------------------------------------------------- newest first order
  await page.keyboard.press("Escape");
  await replaceSearch("Dawis");
  await openPanel();
  const order = await optionTerms();
  ok("newest search is first", order[0] === "Dawis" && order[1] === "Nena", JSON.stringify(order));
  await page.screenshot({ path: `${OUT}/desktop-dropdown.png` });

  const param = await page.evaluate(() => new URLSearchParams(location.search).get("search"));
  ok("the page's own search still runs", param === "Dawis", param);
  ok("a duplicate search is not added twice", order.length === 2, String(order.length));

  // Duplicate: running Nena again moves it to the top without a second row.
  await page.keyboard.press("Escape");
  await replaceSearch("Nena");
  await openPanel();
  const reordered = await optionTerms();
  ok("repeated search moves to the top", reordered[0] === "Nena" && reordered.length === 2, JSON.stringify(reordered));

  // ----------------------------------------------------------- replay a term
  await page.evaluate(() => {
    const row = [...document.querySelectorAll('[aria-label="Recent searches"] [role="option"]')].find(
      (node) => node.textContent?.trim() === "Dawis",
    );
    row?.querySelector("button")?.click();
  });
  await sleep(1200);
  const replayed = await page.evaluate(() => document.querySelector("#directory-search")?.value);
  ok("clicking a saved term runs it again", replayed === "Dawis", replayed);

  // --------------------------------------------------------- remove one term
  await openPanel();
  const removed = await page.evaluate(() => {
    const button = [...document.querySelectorAll('[aria-label="Recent searches"] button')].find(
      (node) => /Remove .*Dawis/i.test(node.getAttribute("aria-label") ?? ""),
    );
    button?.click();

    return Boolean(button);
  });
  ok("an entry can be removed", removed);
  await sleep(400);
  text = await panelText();
  ok("the removed entry is gone", !/Dawis/.test(text ?? ""), text);
  await page.keyboard.press("Escape");
  await sleep(500);


  // ------------------------------------------------- clear with confirmation
  await openPanel();
  await clickButton("Clear history");
  const confirming = await panelText();
  ok("clearing asks for confirmation", /Clear all/.test(confirming ?? ""), confirming);
  await clickButton("Clear all");
  await sleep(600);
  text = await panelText();
  ok("cleared history shows the empty state", /No recent searches yet/i.test(text ?? ""), text);
  await page.keyboard.press("Escape");

  // ------------------------------------------------------------- persistence
  await replaceSearch("Nena");
  await settle();
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector(SEARCH, { timeout: 25_000 });
  const survived = await waitForTerm("Nena");
  ok("history survives a page reload", survived);

  // ------------------------------------------------------------------ mobile
  await page.setViewport({ width: 390, height: 844 });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector(SEARCH, { timeout: 25_000 });
  await sleep(1500);
  // The first-visit tour card is fixed to the bottom of a phone viewport and
  // would sit over the filter bar, so the click must not land on it.
  await page.addStyleTag({ content: ".tour-prompt { display: none !important; }" });
  await openPanel();

  const geometry = await page.evaluate(() => {
    const panel = document.querySelector('[aria-label="Recent searches"]');
    if (!panel) return null;
    const rect = panel.getBoundingClientRect();

    return {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      width: window.innerWidth,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  ok(
    "mobile panel fits the viewport without sideways scroll",
    Boolean(geometry) && geometry.left >= 0 && geometry.right <= geometry.width && geometry.overflow <= 0,
    JSON.stringify(geometry),
  );
  await page.screenshot({ path: `${OUT}/mobile-dropdown.png` });
  await page.keyboard.press("Escape");

  // ------------------------------------------------------- guest sees nothing
  // A brand-new incognito context: browser.newPage() would inherit the
  // administrator's cookies, and a "guest" that is really signed in proves
  // nothing about signed-out visitors.
  const guestContext = await browser.createBrowserContext();
  const guest = await guestContext.newPage();
  const guestHistoryRequests = [];
  guest.on("request", (request) => {
    if (request.url().includes("/search-history")) guestHistoryRequests.push(request.url());
  });

  await guest.setViewport({ width: 1440, height: 900 });
  await guest.goto(`${BASE}/transparency`, { waitUntil: "domcontentloaded" });
  // This public field carries a history context, so a signed-in visitor does
  // get a panel here — the guest must get none.
  await guest.waitForSelector("#public-barangay-search", { timeout: 40_000 });
  await sleep(1500);
  await guest.click("#public-barangay-search");
  await guest.keyboard.press("ArrowDown");
  await sleep(600);

  const guestPanel = await guest.evaluate(
    () => Boolean(document.querySelector('[aria-label="Recent searches"]')),
  );
  ok("a signed-out visitor gets no history panel", guestPanel === false);
  ok(
    "a signed-out visitor requests no history at all",
    guestHistoryRequests.length === 0,
    guestHistoryRequests.join(" | "),
  );

  const guestStatus = await guest.evaluate(async () => {
    // The API is its own origin (the dev server only proxies /secure-files),
    // so this asks the real endpoint without any session cookie.
    const response = await fetch("http://localhost:8005/api/v1/search-history", {
      headers: { Accept: "application/json" },
    });

    return response.status;
  });
  ok("the history endpoint refuses a signed-out request", guestStatus === 401, String(guestStatus));

  await guestContext.close();

  // ------------------------------------------------------------- cleanup
  await page.setViewport({ width: 1440, height: 900 });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector(SEARCH, { timeout: 25_000 });
  await sleep(1500);
  await clearHistory();

  ok("no console errors", consoleErrors.length === 0, consoleErrors.join(" | ").slice(0, 300));
} catch (error) {
  failures.push(error.message);
  console.error("ERROR", error.message);
} finally {
  await browser.close();
}

console.log(
  `\n${failures.length === 0 ? "ALL CHECKS PASSED" : `FAILURES: ${failures.join(", ")}`}`,
);
process.exit(failures.length === 0 ? 0 : 1);
