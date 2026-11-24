import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer";
import { firefox } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const popupHtml = path.join(root, "popup", "popup.html");
const popupUrl = `file://${popupHtml}`;
const agentStore = "/cursor/stores/self";

const outChrome = path.join(root, "docs", "pr2-popup.png");
const outFirefox = path.join(root, "docs", "pr2-popup-firefox.png");
const outDensityLow = path.join(root, "docs", "pr2-density-0.5.png");
const outDensityHigh = path.join(root, "docs", "pr2-density-2.png");
const fixtureUrl = `file://${path.join(root, "test", "fixture.html")}`;

async function captureChromePopup() {
  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 320, height: 420 });
    await page.goto(popupUrl, { waitUntil: "networkidle0" });
    await page.waitForSelector("#wg-density");
    fs.mkdirSync(path.dirname(outChrome), { recursive: true });
    await page.screenshot({ path: outChrome });
    console.log(`Wrote ${outChrome}`);
  } finally {
    await browser.close();
  }
}

async function captureFirefoxPopup() {
  const browser = await firefox.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setViewportSize({ width: 320, height: 420 });
    await page.goto(popupUrl, { waitUntil: "networkidle" });
    await page.waitForSelector("#wg-density");
    fs.mkdirSync(path.dirname(outFirefox), { recursive: true });
    await page.screenshot({ path: outFirefox });
    console.log(`Wrote ${outFirefox}`);
  } finally {
    await browser.close();
  }
}

async function captureDensityFixture(density, outPath) {
  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
    await page.goto(fixtureUrl, { waitUntil: "networkidle0" });
    await page.evaluate((d) => {
      document.documentElement.style.setProperty("--wg-density", String(d));
    }, density);
    await page.waitForSelector('[data-wg-hook="message-assistant"]');
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    await page.screenshot({ path: outPath, fullPage: false });
    console.log(`Wrote ${outPath}`);
  } finally {
    await browser.close();
  }
}

async function main() {
  await captureChromePopup();
  await captureFirefoxPopup();
  await captureDensityFixture(0.5, outDensityLow);
  await captureDensityFixture(2, outDensityHigh);

  fs.mkdirSync(agentStore, { recursive: true });
  for (const name of [
    "pr2-popup.png",
    "pr2-popup-firefox.png",
    "pr2-density-0.5.png",
    "pr2-density-2.png",
  ]) {
    fs.copyFileSync(path.join(root, "docs", name), path.join(agentStore, name));
  }
  console.log("Agent Store copies written");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});