import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer";
import { firefox } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const fixture = path.join(root, "test", "fixture.html");
const fixtureUrl = `file://${fixture}`;

const chromeOut = path.join(root, "docs", "fixture-chrome.png");
const firefoxOut = path.join(root, "docs", "fixture-firefox.png");
const agentStore = "/cursor/stores/self";

async function assertBackdropFilter(page) {
  const blur = await page.$eval(
    '[data-wg-hook="message-assistant"]',
    (el) => getComputedStyle(el).backdropFilter || getComputedStyle(el).webkitBackdropFilter
  );
  if (!blur || blur === "none") {
    throw new Error("backdrop-filter did not apply on assistant panel");
  }
  const textureOn = await page.evaluate(() => {
    const before = getComputedStyle(document.documentElement, "::before");
    return before.backgroundImage && before.backgroundImage !== "none";
  });
  if (!textureOn) {
    throw new Error("texture ::before background did not render");
  }
}

async function captureChrome() {
  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
    await page.goto(fixtureUrl, { waitUntil: "networkidle0" });
    await page.waitForSelector('[data-wg-hook="message-assistant"]');
    await assertBackdropFilter(page);
    fs.mkdirSync(path.dirname(chromeOut), { recursive: true });
    await page.screenshot({ path: chromeOut, fullPage: false });
    console.log(`Wrote ${chromeOut}`);
  } finally {
    await browser.close();
  }
}

async function captureFirefox() {
  const browser = await firefox.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(fixtureUrl, { waitUntil: "networkidle" });
    await page.waitForSelector('[data-wg-hook="message-assistant"]');
    await assertBackdropFilter(page);
    fs.mkdirSync(path.dirname(firefoxOut), { recursive: true });
    await page.screenshot({ path: firefoxOut, fullPage: false });
    console.log(`Wrote ${firefoxOut}`);
  } finally {
    await browser.close();
  }
}

async function main() {
  await captureChrome();
  await captureFirefox();
  fs.mkdirSync(agentStore, { recursive: true });
  fs.copyFileSync(chromeOut, path.join(agentStore, "pr1b-fixture-chrome.png"));
  fs.copyFileSync(firefoxOut, path.join(agentStore, "pr1b-fixture-firefox.png"));
  console.log("Agent Store copies written");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});