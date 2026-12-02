/**
 * Real-browser visual and workflow check for the public contact form, the
 * authorized Message Inbox, and Admin → Settings → Email Configuration.
 *
 * Creates three real public submissions (no SMTP is configured, so their
 * delivery logs are genuine failures), signs in as the seeded administrator,
 * reads/replies/archives through the UI, and captures desktop/tablet/phone
 * screenshots. Test rows are left for the caller to clean up deliberately.
 *
 * Run with the frontend (5173) and API (8005) up:
 *   node e2e/contact-inbox-visual.mjs
 */
import puppeteer from "puppeteer-core";
import fs from "node:fs";

const CHROME =
  process.env.CHROME_PATH ??
  "C:/Program Files/Google/Chrome/Application/chrome.exe";
const BASE = "http://localhost:5173";
const OUT = "screenshots/contact-inbox";
const suffix = Date.now().toString().slice(-7);

fs.mkdirSync(OUT, { recursive: true });

const failures = [];
const consoleErrors = [];
const checks = [];

function check(label, condition, extra = "") {
  checks.push({ label, condition, extra });
  console.log(`${condition ? "PASS" : "FAIL"}  ${label}${extra ? `  ${extra}` : ""}`);
  if (!condition) failures.push(label);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const submissions = [
  {
    name: "Maria Santos",
    email: `maria.santos.${suffix}@example.com`,
    phone: "0917 555 0101",
    subject: "Vaccination schedule for dogs",
    message:
      "Good day. May I ask when the next anti-rabies vaccination schedule will be held in Barangay Dawis? I have two dogs to register.",
  },
  {
    name: "Juan Dela Cruz",
    email: `juan.dela.cruz.${suffix}@example.com`,
    phone: "0917 555 0102",
    subject: "Livestock dispersal application",
    message:
      "I would like to ask about the requirements for the livestock dispersal program and when the next orientation will be held.",
  },
  {
    name: "Ana Villanueva",
    email: `ana.villanueva.${suffix}@example.com`,
    phone: "0917 555 0103",
    subject: "Follow-up on health certificate",
    message:
      "I submitted a health certificate request last week. Could you confirm whether it is ready for pickup at the office?",
  },
];

async function typeInto(selector, value) {
  await page.click(selector, { clickCount: 3 });
  await page.keyboard.press("Backspace");
  await page.type(selector, value, { delay: 5 });
}

async function clickText(selector, text) {
  const clicked = await page.evaluate(
    (sel, wanted) => {
      const element = [...document.querySelectorAll(sel)].find((node) =>
        (node.textContent ?? "").trim().includes(wanted),
      );
      if (!element) return false;
      element.click();
      return true;
    },
    selector,
    text,
  );

  if (!clicked) throw new Error(`Could not find ${selector} containing "${text}"`);
}

async function waitForText(text, timeout = 20000) {
  await page.waitForFunction(
    (wanted) => document.body.innerText.includes(wanted),
    { timeout },
    text,
  );
}

async function horizontalOverflow(label) {
  const result = await page.evaluate(() => ({
    viewport: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    bodyWidth: document.body.scrollWidth,
  }));

  check(
    `${label}: no horizontal page overflow`,
    result.documentWidth <= result.viewport + 1,
    `scrollWidth=${result.documentWidth}`,
  );

  return result;
}

async function screenshot(name) {
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
  console.log(`SHOT  ${OUT}/${name}.png`);
}

let page;
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: "new",
  args: ["--no-sandbox", "--force-device-scale-factor=1"],
});

try {
  page = await browser.newPage();
  await page.emulateMediaFeatures([
    { name: "prefers-reduced-motion", value: "reduce" },
  ]);
  page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  await page.goto(`${BASE}/#contact`, { waitUntil: "networkidle2", timeout: 45000 });
  await page.waitForSelector("#contact-name", { timeout: 20000 });
  await page.addStyleTag({ content: ".tour-prompt { display: none !important; }" });

  // Three genuine public submissions through the rendered Contact form.
  for (const [index, submission] of submissions.entries()) {
    await typeInto("#contact-name", submission.name);
    await typeInto("#contact-email", submission.email);
    await typeInto("#contact-phone", submission.phone);
    await typeInto("#contact-subject", submission.subject);
    await typeInto("#contact-message", submission.message);

    await page.evaluate(() => {
      document.querySelector("#contact-name").closest("form").querySelector('button[type="submit"]').click();
    });
    await waitForText("Message received", 30000);
    check(`public submission ${index + 1}: confirmation shown`, true);

    if (index === 0) await screenshot("public-confirmation-390");

    if (index < submissions.length - 1) {
      await clickText("button", "Send another message");
      await page.waitForSelector("#contact-name");
      await sleep(150);
    }
  }

  // Sign in with the seeded administrator.
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle2", timeout: 45000 });
  await page.waitForSelector("#login-identifier", { timeout: 20000 });
  await typeInto("#login-identifier", "admin");
  await typeInto("#login-password", "password");
  await page.evaluate(() => document.querySelector("#login-identifier").closest("form").querySelector('button[type="submit"]').click());
  await page.waitForFunction(
    () => window.location.pathname.startsWith("/dashboard/"),
    { timeout: 30000 },
  );
  check("administrator signed in", true, await page.evaluate(() => window.location.pathname));

  const inboxPath = "/dashboard/admin/contact-messages";
  await page.goto(`${BASE}${inboxPath}`, { waitUntil: "networkidle2", timeout: 45000 });
  await page.waitForSelector("#contact-inbox-search", { timeout: 30000 });

  for (const submission of submissions) {
    await page.waitForFunction(
      (name) => document.body.innerText.includes(name),
      { timeout: 30000 },
      submission.name,
    );
  }

  check(
    "all three public submissions visible in the inbox",
    await page.evaluate(
      (names) => names.every((name) => document.body.innerText.includes(name)),
      submissions.map((item) => item.name),
    ),
  );

  const unreadBefore = await page.evaluate(() => {
    const badge = [...document.querySelectorAll("span")].find((node) =>
      /^\d+ unread$/.test((node.textContent ?? "").trim()),
    );
    return badge?.textContent?.trim() ?? "";
  });
  check("inbox unread count reflects the new submissions", unreadBefore === "3 unread", unreadBefore);

  await horizontalOverflow("inbox 1440");
  await screenshot("inbox-list-1440");

  for (const width of [768, 390]) {
    await page.setViewport({ width, height: width === 768 ? 1024 : 844, deviceScaleFactor: 1 });
    await sleep(250);
    await horizontalOverflow(`inbox ${width}`);
    await screenshot(`inbox-list-${width}`);
  }

  // Open one message, read it, and exercise the failed-delivery reply path.
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  await sleep(200);
  await clickText("ul button", submissions[0].name);
  await page.waitForSelector('[role="dialog"] textarea#contact-reply-body', { timeout: 30000 });
  await waitForText(submissions[0].message, 20000);
  check("message detail opened", true);
  check(
    "opening a message marks it read",
    await page.evaluate(() => document.body.innerText.includes("Read")),
  );

  await screenshot("inbox-detail-1440");
  await horizontalOverflow("inbox detail 1440");

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  await sleep(250);
  await screenshot("inbox-detail-390");
  await horizontalOverflow("inbox detail 390");

  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  await sleep(200);
  await typeInto(
    "#contact-reply-body",
    "Thank you for reaching out. The next vaccination schedule will be announced by the office.",
  );
  await clickText("button", "Send reply");
  await waitForText("Reply saved, but delivery failed", 30000);
  await waitForText("Thank you for reaching out", 30000);
  await page.waitForFunction(
    () => [...document.querySelectorAll('[role="dialog"] button')].some((button) =>
      (button.textContent ?? "").includes("Send reply"),
    ),
    { timeout: 20000 },
  );
  check("failed reply is preserved with clear feedback", true);
  check(
    "failed reply appears in reply history",
    await page.evaluate(() => document.body.innerText.includes("Failed")),
  );
  await screenshot("inbox-reply-failed-1440");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 10000 });

  // Archive a second message through the confirmation dialog.
  await clickText("ul button", submissions[1].name);
  await page.waitForSelector('[role="dialog"]', { timeout: 20000 });
  await page.waitForFunction(
    (name) => document.querySelector('[role="dialog"]')?.innerText.includes(name),
    { timeout: 20000 },
    submissions[1].name,
  );
  await clickText('[role="dialog"] button', "Archive");
  await page.waitForSelector('[role="alertdialog"]', { timeout: 10000 });
  check("archive asks for confirmation", true);
  await screenshot("inbox-archive-confirm-1440");
  await clickText('[role="alertdialog"] button', "Archive message");
  await page.waitForFunction(
    () => !document.querySelector('[role="dialog"]') && document.body.innerText.includes("Message archived"),
    { timeout: 30000 },
  );
  check("archived message leaves the inbox", true);
  await page.waitForFunction(
    () => {
      const tabs = [...document.querySelectorAll('[role="tab"]')];
      const inbox = tabs.find((tab) => tab.textContent.includes("Inbox"));
      const archived = tabs.find((tab) => tab.textContent.includes("Archived"));
      return inbox?.textContent.includes("2") && archived?.textContent.includes("1");
    },
    { timeout: 20000 },
  );
  check("tab counts update after read/archive", true, await page.evaluate(() => {
    const match = document.body.innerText.match(/(\d+) unread/);
    return match ? `${match[1]} unread` : "unknown";
  }));
  await sleep(300);
  await screenshot("inbox-mixed-1440");

  // Verify the Archived view actually contains the message.
  await clickText('[role="tab"]', "Archived");
  await page.waitForFunction(
    (name) => document.body.innerText.includes(name),
    { timeout: 20000 },
    submissions[1].name,
  );
  check("Archived view lists the archived message", true);

  // Open the remaining unread message at phone width for the mobile modal check.
  await clickText('[role="tab"]', "Unread");
  await page.waitForFunction(
    (name) => document.body.innerText.includes(name),
    { timeout: 20000 },
    submissions[2].name,
  );
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  await sleep(200);
  await clickText("ul button", submissions[2].name);
  await page.waitForSelector('[role="dialog"]', { timeout: 20000 });
  await page.waitForFunction(
    (name) => document.querySelector('[role="dialog"]')?.innerText.includes(name),
    { timeout: 20000 },
    submissions[2].name,
  );
  await waitForText(submissions[2].message, 20000);
  await screenshot("inbox-unread-detail-390");
  await horizontalOverflow("inbox unread detail 390");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 10000 });

  // Email Configuration inside System Settings.
  await page.goto(`${BASE}/dashboard/admin/settings#settings-email`, {
    waitUntil: "networkidle2",
    timeout: 45000,
  });
  await page.waitForSelector("#email-office-address", { timeout: 30000 });
  await page.addStyleTag({ content: ".tour-prompt { display: none !important; }" });
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  await page.evaluate(() => {
    document.querySelector("#settings-email")?.scrollIntoView({ block: "start" });
  });
  await sleep(300);

  check(
    "SMTP password is never prefilled",
    await page.evaluate(() => document.querySelector("#email-smtp-password")?.value === ""),
  );
  check(
    "email configuration exposes all required controls",
    await page.evaluate(() =>
      ["email-office-address", "email-smtp-host", "email-smtp-port", "email-smtp-encryption", "email-smtp-username", "email-smtp-password"]
        .every((id) => Boolean(document.getElementById(id))),
    ),
  );

  const emailSection = await page.$("#settings-email");
  await emailSection.screenshot({ path: `${OUT}/email-config-1440.png` });
  console.log(`SHOT  ${OUT}/email-config-1440.png`);
  await horizontalOverflow("email config 1440");

  for (const width of [768, 390, 320]) {
    await page.setViewport({ width, height: width === 768 ? 1024 : 844, deviceScaleFactor: 1 });
    await sleep(300);
    await page.evaluate(() => {
      document.querySelector("#settings-email")?.scrollIntoView({ block: "start" });
    });
    await sleep(150);
    await horizontalOverflow(`email config ${width}`);
    const section = await page.$("#settings-email");
    await section.screenshot({ path: `${OUT}/email-config-${width}.png` });
    console.log(`SHOT  ${OUT}/email-config-${width}.png`);
  }

  check(
    "no uncaught browser errors",
    consoleErrors.filter((error) => !/Failed to load resource.*(401|422)/.test(error)).length === 0,
    consoleErrors.slice(0, 3).join(" | "),
  );
} catch (error) {
  failures.push(error.message);
  console.error("ERROR:", error.stack ?? error.message);
  try {
    await screenshot("failure-state");
  } catch {
    // The page may already be closed.
  }
} finally {
  await browser.close();
  console.log(
    `\n${failures.length === 0 ? "CONTACT INBOX VISUAL OK" : `${failures.length} CHECK(S) FAILED`}`,
  );
  console.log(`Test email suffix: ${suffix}`);
  console.log(`Test emails: ${submissions.map((item) => item.email).join(", ")}`);
  console.log(`Screenshots: ${OUT}`);
  process.exit(failures.length === 0 ? 0 : 1);
}
