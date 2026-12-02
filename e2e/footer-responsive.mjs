/**
 * Mobile-first footer audit across the requested viewports.
 *
 * Measures horizontal overflow, section stacking, touch-target sizes and
 * footer height, and writes one screenshot per width so visual regressions are
 * reviewable. Run against the live Vite server:
 *
 *   node e2e/footer-responsive.mjs
 */
import puppeteer from "puppeteer-core";
import fs from "node:fs";

const CHROME =
  process.env.CHROME_PATH ??
  "C:/Program Files/Google/Chrome/Application/chrome.exe";
const BASE = process.env.E2E_BASE ?? "http://localhost:5173";
const OUT = "screenshots/footer";
const WIDTHS = [320, 360, 375, 390, 414, 430, 768, 1024, 1440, 667, 844];
const HEIGHTS = { 667: 375, 844: 390 };
const MOBILE = new Set([320, 360, 375, 390, 414, 430, 667]);

fs.mkdirSync(OUT, { recursive: true });

let failures = 0;
const ok = (label, condition, extra = "") => {
  console.log(`${condition ? "PASS" : "FAIL"}  ${label}${extra ? `  ${extra}` : ""}`);
  if (!condition) failures += 1;
};

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: "new",
  args: ["--no-sandbox", "--force-device-scale-factor=1"],
});

try {
  const page = await browser.newPage();
  await page.goto(`${BASE}/#home`, { waitUntil: "networkidle2", timeout: 45000 });
  await page.waitForSelector('footer[data-tour="public-footer"]', { timeout: 20000 });

  for (const width of WIDTHS) {
    const height = HEIGHTS[width] ?? (MOBILE.has(width) ? 844 : 1000);
    await page.setViewport({ width, height, deviceScaleFactor: 1 });
    await page.goto(`${BASE}/#home`, { waitUntil: "networkidle2", timeout: 45000 });
    await page.waitForSelector('footer[data-tour="public-footer"]', { timeout: 20000 });
    await page.evaluate(() => {
      const footer = document.querySelector('footer[data-tour="public-footer"]');
      footer?.scrollIntoView({ block: "end", behavior: "instant" });
    });
    await new Promise((resolve) => setTimeout(resolve, 250));

    const data = await page.evaluate((viewportWidth) => {
      const footer = document.querySelector('footer[data-tour="public-footer"]');
      const rect = footer.getBoundingClientRect();
      const direct = [...footer.firstElementChild.children].map((node, index) => {
        const box = node.getBoundingClientRect();
        return {
          index,
          heading: node.querySelector("h2")?.textContent?.trim() ?? "Organization",
          left: Math.round(box.left),
          right: Math.round(box.right),
          top: Math.round(box.top),
          bottom: Math.round(box.bottom),
          width: Math.round(box.width),
          height: Math.round(box.height),
        };
      });

      const links = [...footer.querySelectorAll("a")].map((a) => {
        const box = a.getBoundingClientRect();
        const style = getComputedStyle(a);
        return {
          text: (a.textContent || a.getAttribute("aria-label") || "").trim(),
          href: a.getAttribute("href"),
          width: Math.round(box.width),
          height: Math.round(box.height),
          display: style.display,
          fontSize: style.fontSize,
          inProse: Boolean(a.closest("p")),
        };
      });

      const clipped = [...footer.querySelectorAll("*")]
        .filter((el) => {
          const style = getComputedStyle(el);
          return (
            (style.overflow === "hidden" || style.overflowX === "hidden") &&
            el.scrollWidth > el.clientWidth + 1
          );
        })
        .map((el) => el.className || el.tagName);

      const bottomBar = footer.lastElementChild;
      const bottomBox = bottomBar.getBoundingClientRect();
      const dock = document.querySelector("[data-public-dock]");
      const dockBox = dock?.getBoundingClientRect();
      const bar = document.querySelector("[data-public-bar]");
      const barBox = bar?.getBoundingClientRect();

      return {
        viewportWidth,
        documentScrollWidth: document.documentElement.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
        footer: {
          left: Math.round(rect.left),
          right: Math.round(rect.right),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        },
        direct,
        links,
        clipped,
        bottomBar: {
          top: Math.round(bottomBox.top),
          bottom: Math.round(bottomBox.bottom),
          height: Math.round(bottomBox.height),
        },
        bottomPadding: getComputedStyle(footer).paddingBottom,
        dock: dockBox
          ? { top: Math.round(dockBox.top), bottom: Math.round(dockBox.bottom), height: Math.round(dockBox.height) }
          : null,
        bar: barBox
          ? { top: Math.round(barBox.top), bottom: Math.round(barBox.bottom), height: Math.round(barBox.height) }
          : null,
        dockVisible: Boolean(dockBox && dockBox.height > 0),
        sectionIds: {
          home: Boolean(document.getElementById("home")),
          about: Boolean(document.getElementById("about")),
          services: Boolean(document.getElementById("services")),
          contact: Boolean(document.getElementById("contact")),
        },
      };
    }, width);

    // Capture the footer itself without the fixed header, phone dock or tour
    // offer covering it. Their real clearance is measured separately below.
    const hideChrome = await page.addStyleTag({
      content:
        ".public-topbar, .tour-prompt { display: none !important; }",
    });
    const name = `footer-${width}.png`;
    const footer = await page.$('footer[data-tour="public-footer"]');
    await footer.screenshot({ path: `${OUT}/${name}` });
    await hideChrome.evaluate((element) => element.remove());

    const noOverflow = data.documentScrollWidth <= width + 1;
    const inside = data.footer.left >= -1 && data.footer.right <= width + 1;
    const rows = {};
    for (const section of data.direct) {
      const key = `${section.top}-${section.bottom}`;
      rows[key] = [...(rows[key] ?? []), section];
    }
    const overlaps = Object.values(rows).some((row) => {
      for (let i = 0; i < row.length; i += 1) {
        for (let j = i + 1; j < row.length; j += 1) {
          if (row[i].right > row[j].left + 1 && row[j].right > row[i].left + 1) {
            return true;
          }
        }
      }
      return false;
    });
    const tooSmall = data.links.filter(
      (link) => MOBILE.has(width) && !link.inProse && link.height > 0 && link.height < 44,
    );
    const clipped = data.clipped.filter(Boolean);
    const brokenLinks = data.links.filter(
      (link) => !link.href || link.href === "#",
    );
    const missingTargets = [
      ["#home", data.sectionIds.home],
      ["#about", data.sectionIds.about],
      ["#services", data.sectionIds.services],
      ["#contact", data.sectionIds.contact],
    ]
      .filter(([hash, exists]) => data.links.some((link) => link.href.endsWith(hash)) && !exists)
      .map(([hash]) => hash);

    console.log(
      `\n${width}px  footer=${data.footer.height}px  sections=${data.direct.length}  links=${data.links.length}  dock=${data.dockVisible ? "yes" : "no"}  pb=${data.bottomPadding}`,
    );
    console.log(
      `  rows: ${data.direct
        .map((section) => `${section.heading}@${section.left}-${section.right}x${section.top}`)
        .join(" | ")}`,
    );
    ok(`${width}px: no horizontal document overflow`, noOverflow, `scrollWidth=${data.documentScrollWidth}`);
    ok(`${width}px: footer stays inside the viewport`, inside, `${data.footer.left}..${data.footer.right}`);
    ok(`${width}px: no overlapping footer sections`, !overlaps);
    if (MOBILE.has(width) && data.dock) {
      ok(
        `${width}px: copyright clears the fixed phone dock`,
        data.bottomBar.bottom <= data.dock.top + 1,
        `copyright=${data.bottomBar.bottom} dock=${data.dock.top}`,
      );
    }
    ok(`${width}px: no clipped text`, clipped.length === 0, clipped.slice(0, 3).join(", "));
    ok(`${width}px: every footer link has a destination`, brokenLinks.length === 0, brokenLinks.map((link) => link.text).slice(0, 3).join(", "));
    ok(`${width}px: section links have matching targets`, missingTargets.length === 0, missingTargets.join(", "));
    ok(
      `${width}px: visible links meet 44px touch height`,
      tooSmall.length === 0,
      tooSmall.map((link) => `${link.text}:${link.height}`).slice(0, 6).join(", "),
    );
    if (width === 1440) {
      ok("1440px: preserves the four-column desktop footer", data.direct.length === 4 && data.direct[1].left > data.direct[0].right, `sections=${data.direct.length}`);
    }
  }
  // Every destination in the footer, checked once at phone width. Section
  // links must land on a real element, routes must resolve to the expected
  // path, and contact schemes must be usable by the device.
  console.log("\nFooter link destinations");
  await page.setViewport({ width: 390, height: 844 });
  await page.goto(`${BASE}/#home`, { waitUntil: "networkidle2", timeout: 45000 });
  const hrefs = await page.$$eval('footer[data-tour="public-footer"] a', (links) =>
    [...new Set(links.map((link) => link.getAttribute("href")))],
  );
  for (const href of hrefs) {
    if (href.startsWith("mailto:") || href.startsWith("tel:")) {
      ok(`${href.slice(0, 32)} has a usable scheme`, !href.endsWith(":"));
      continue;
    }
    if (href.startsWith("https://www.google.com/maps/search/")) {
      ok("Get directions opens Google Maps", href.includes("query="));
      continue;
    }
    if (href.startsWith("/#")) {
      const hash = href.slice(2);
      await page.goto(`${BASE}/?linkcheck=${hash}#${hash}`, {
        waitUntil: "networkidle2",
        timeout: 45000,
      });
      const found = await page.evaluate((id) => Boolean(document.getElementById(id)), hash);
      ok(`${href} reaches a section`, found);
      continue;
    }
    if (href.startsWith("/")) {
      await page.goto(`${BASE}${href}?linkcheck=1`, {
        waitUntil: "networkidle2",
        timeout: 45000,
      });
      const path = await page.evaluate(() => window.location.pathname);
      ok(`${href} resolves`, path === href, `path=${path}`);
      continue;
    }
    ok(`${href} is a valid destination`, false);
  }
} catch (error) {
  failures += 1;
  console.error("ERROR:", error.message);
} finally {
  await browser.close();
  console.log(`\n${failures === 0 ? "FOOTER OK" : `${failures} FOOTER CHECK(S) FAILED`}`);
  console.log(`Screenshots: ${OUT}`);
  process.exit(failures === 0 ? 0 : 1);
}
