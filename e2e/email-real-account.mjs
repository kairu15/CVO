/**
 * Verifies that Email Configuration identifies the shipped sample Gmail
 * credentials as non-deliverable and directs the administrator to the real CVO
 * account. Also checks that saving the placeholder is refused by the API.
 */
import puppeteer from "puppeteer-core";
import fs from "node:fs";

const CHROME =
  process.env.CHROME_PATH ??
  "C:/Program Files/Google/Chrome/Application/chrome.exe";
const BASE = "http://localhost:5173";
const OUT = "screenshots/contact-inbox";
fs.mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: "new",
  args: ["--no-sandbox", "--force-device-scale-factor=1"],
});

try {
  const page = await browser.newPage();
  await page.emulateMediaFeatures([
    { name: "prefers-reduced-motion", value: "reduce" },
  ]);
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });

  await page.goto(`${BASE}/login`, { waitUntil: "networkidle2", timeout: 45000 });
  await page.waitForSelector("#login-identifier", { timeout: 20000 });
  await page.type("#login-identifier", "admin");
  await page.type("#login-password", "password");
  await page.evaluate(() =>
    document
      .querySelector("#login-identifier")
      .closest("form")
      .querySelector('button[type="submit"]')
      .click(),
  );
  await page.waitForFunction(() => location.pathname.startsWith("/dashboard/"), {
    timeout: 30000,
  });

  await page.goto(`${BASE}/dashboard/admin/settings#settings-email`, {
    waitUntil: "networkidle2",
    timeout: 45000,
  });
  await page.waitForSelector("#email-office-address", { timeout: 30000 });
  await page.evaluate(() =>
    document.querySelector("#settings-email").scrollIntoView({ block: "start" }),
  );
  await new Promise((resolve) => setTimeout(resolve, 350));

  const result = await page.evaluate(() => ({
    viewport: innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    warning: document.body.innerText.includes("Use a real CVO Gmail account"),
    badge: document.body.innerText.includes("Real account required"),
    officeHint: document.body.innerText.includes(
      "This is an example address, not a real mailbox",
    ),
    usernameHint: document.body.innerText.includes(
      "This is a sample fallback, not a real Gmail account",
    ),
    office: document.querySelector("#email-office-address").value,
    username: document.querySelector("#email-smtp-username").value,
    password: document.querySelector("#email-smtp-password").value,
  }));

  console.log(result);
  console.log(
    result.warning &&
      result.badge &&
      result.officeHint &&
      result.usernameHint &&
      result.password === "" &&
      result.documentWidth <= result.viewport + 1
      ? "PASS  desktop warning, field guidance, no overflow, blank password"
      : "FAIL  desktop warning verification",
  );
  if (!result.warning || !result.badge || !result.officeHint || !result.usernameHint) {
    process.exitCode = 1;
  }

  const section = await page.$("#settings-email");
  await section.screenshot({ path: `${OUT}/email-config-real-account-1440.png` });

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  await new Promise((resolve) => setTimeout(resolve, 300));
  await page.evaluate(() =>
    document.querySelector("#settings-email").scrollIntoView({ block: "start" }),
  );
  await new Promise((resolve) => setTimeout(resolve, 150));

  const mobile = await page.evaluate(() => ({
    viewport: innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    warning: document.body.innerText.includes("Use a real CVO Gmail account"),
    officeHint: document.body.innerText.includes(
      "This is an example address, not a real mailbox",
    ),
    usernameHint: document.body.innerText.includes(
      "This is a sample fallback, not a real Gmail account",
    ),
  }));

  console.log(mobile);
  console.log(
    mobile.warning &&
      mobile.officeHint &&
      mobile.usernameHint &&
      mobile.documentWidth <= mobile.viewport + 1
      ? "PASS  phone warning and no horizontal overflow"
      : "FAIL  phone warning verification",
  );
  if (!mobile.warning || !mobile.officeHint || !mobile.usernameHint) {
    process.exitCode = 1;
  }

  const mobileSection = await page.$("#settings-email");
  await mobileSection.screenshot({
    path: `${OUT}/email-config-real-account-390.png`,
  });

  // Saving must be refused before any SMTP attempt or settings write.
  await page.evaluate(() =>
    document
      .querySelector("#settings-email")
      .querySelector('button[type="submit"]')
      .click(),
  );
  await page.waitForFunction(
    () =>
      document.body.innerText.includes(
        "Use the real official CVO Gmail address",
      ),
    { timeout: 20000 },
  );
  const rejection = await page.evaluate(() => ({
    fieldError: document.body.innerText.includes(
      "not an example or sample address",
    ),
    documentWidth: document.documentElement.scrollWidth,
    viewport: innerWidth,
  }));
  console.log(rejection);
  console.log(
    rejection.fieldError && rejection.documentWidth <= rejection.viewport + 1
      ? "PASS  placeholder save is refused with a clear field error"
      : "FAIL  placeholder save rejection",
  );
  if (!rejection.fieldError) process.exitCode = 1;

  await page.screenshot({
    path: `${OUT}/email-config-real-account-error-390.png`,
  });
} finally {
  await browser.close();
}
