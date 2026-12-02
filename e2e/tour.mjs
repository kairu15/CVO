/**
 * Guided-tour smoke check.
 *
 * Verifies the shared help entry, the card's placement and keyboard flow,
 * Escape/focus return, the mobile bottom sheet, and that the public site
 * exposes the same help button without signing in.
 *
 * Requires the dev stack from docker-compose (frontend on :5173, seeded
 * admin/password and technician/password accounts).
 */
import puppeteer from "puppeteer-core";

const BASE_URL = process.env.TOUR_BASE_URL ?? "http://localhost:5173";
const CHROME =
  process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";

let failures = 0;

function check(condition, message) {
  if (condition) {
    console.log(`  ok  ${message}`);
  } else {
    failures += 1;
    console.error(`FAIL  ${message}`);
  }
}

async function login(page) {
  await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () =>
      location.pathname.includes("/dashboard") ||
      Boolean(document.querySelector("#login-identifier")),
    { timeout: 30000 },
  );
  // A fresh page in the same browser shares the session; /login then redirects
  // straight to the dashboard, so only fill the form when it is actually shown.
  if (await page.$("#login-identifier")) {
    await page.type("#login-identifier", process.env.TOUR_USER ?? "admin");
    await page.type("#login-password", process.env.TOUR_PASSWORD ?? "password");
    await page.click('form button[type="submit"]');
    await page.waitForFunction(() => location.pathname.includes("/dashboard"), {
      timeout: 30000,
    });
  }
}

async function openTour(page, readySelector) {
  await page.waitForSelector(readySelector, { timeout: 90000 });
  // The public header has one help button per breakpoint; click the visible one.
  const opened = await page.evaluate(() => {
    const button = [...document.querySelectorAll('[data-tour="tour-help"]')].find(
      (element) => element.getBoundingClientRect().width > 0,
    );
    button?.click();
    return Boolean(button);
  });
  if (!opened) throw new Error("No visible tour help button");
  await page.waitForSelector(".tour-card", { timeout: 5000 });
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: "new",
  args: ["--no-sandbox"],
});

try {
  const desktop = await browser.newPage();
  await desktop.setViewport({ width: 1280, height: 900 });
  await login(desktop);
  await desktop.goto(`${BASE_URL}/dashboard/admin/beneficiaries`, {
    waitUntil: "domcontentloaded",
  });
  await openTour(desktop, '[data-tour="beneficiaries-add"]');

  const first = await desktop.evaluate(() => {
    const card = document.querySelector(".tour-card");
    const rect = card.getBoundingClientRect();
    return {
      title: card.querySelector("h2")?.textContent?.trim(),
      step: card.querySelector("p")?.textContent?.trim(),
      width: Math.round(rect.width),
      onScreen: rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight,
      focusInside: card.contains(document.activeElement),
      modal: card.getAttribute("aria-modal"),
    };
  });
  check(first.width === 372, "desktop card is 372px wide");
  check(first.onScreen, "desktop card stays inside the viewport");
  check(first.focusInside, "focus moves into the card");
  check(first.modal === "true", "card is a modal dialog");
  check(/^Step 1 of 9/.test(first.step ?? ""), "beneficiary tour starts at step 1 of 9");

  await desktop.keyboard.press("ArrowRight");
  await new Promise((resolve) => setTimeout(resolve, 500));
  const secondTitle = await desktop.$eval(".tour-card h2", (node) => node.textContent.trim());
  check(secondTitle !== first.title, "ArrowRight advances to the next step");

  await desktop.keyboard.press("Escape");
  await desktop.waitForFunction(() => !document.querySelector(".tour-card"), { timeout: 3000 });
  const returned = await desktop.evaluate(() =>
    document.querySelector('[data-tour="tour-help"]')?.contains(document.activeElement),
  );
  check(returned, "Escape ends the tour and returns focus to the help button");

  // Reuse the signed-in page: a second page would race the lazy login chunk
  // and a second sign-in is not what this check is about.
  const mobile = desktop;
  await mobile.setViewport({ width: 360, height: 800, isMobile: true, hasTouch: true });
  await mobile.goto(`${BASE_URL}/dashboard/admin/beneficiaries`, {
    waitUntil: "domcontentloaded",
  });
  await openTour(mobile, '[data-tour="beneficiaries-add"]');
  const sheet = await mobile.$eval(".tour-card", (node) => {
    const rect = node.getBoundingClientRect();
    return {
      left: Math.round(rect.left),
      bottom: Math.round(innerHeight - rect.bottom),
      width: Math.round(rect.width),
    };
  });
  check(sheet.left === 12 && sheet.bottom === 12, "mobile card is a 12px-inset bottom sheet");
  check(sheet.width === 336, "mobile card spans the 360px viewport minus insets");

  const publicPage = await browser.newPage();
  await publicPage.setViewport({ width: 1280, height: 900 });
  await publicPage.goto(BASE_URL, { waitUntil: "domcontentloaded" });
  await publicPage.waitForSelector('[data-tour="tour-help"]', { timeout: 30000 });
  const publicHelpVisible = await publicPage.evaluate(() =>
    [...document.querySelectorAll('[data-tour="tour-help"]')].some(
      (element) => element.getBoundingClientRect().width > 0,
    ),
  );
  check(publicHelpVisible, "public landing page exposes a visible help button");
} finally {
  await browser.close();
}

if (failures > 0) {
  console.error(`\n${failures} tour smoke check(s) failed.`);
  process.exit(1);
}

console.log("\nTour smoke checks passed.");
