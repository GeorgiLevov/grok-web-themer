import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer";
import { firefox } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const popupHtml = path.join(root, "popup", "popup.html");
const popupUrl = `file://${popupHtml}`;
const fixtureUrl = `file://${path.join(root, "test", "fixture.html")}`;
const agentStore = "/cursor/stores/self";

const shots = {
  popupChrome: path.join(root, "docs", "pr2-popup.png"),
  popupFirefox: path.join(root, "docs", "pr2-popup-firefox.png"),
  densityLow: path.join(root, "docs", "pr2-density-0.5.png"),
  densityHigh: path.join(root, "docs", "pr2-density-2.png"),
  artChrome: path.join(root, "docs", "pr2-art-default-chrome.png"),
  artFirefox: path.join(root, "docs", "pr2-art-default-firefox.png"),
};

async function assertFixtureTexture(page) {
  const textureOn = await page.evaluate(() => {
    const before = getComputedStyle(document.documentElement, "::before");
    return before.backgroundImage && before.backgroundImage !== "none";
  });
  if (!textureOn) {
    throw new Error("texture ::before background did not render");
  }
}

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
    fs.mkdirSync(path.dirname(shots.popupChrome), { recursive: true });
    await page.screenshot({ path: shots.popupChrome });
    console.log(`Wrote ${shots.popupChrome}`);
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
    fs.mkdirSync(path.dirname(shots.popupFirefox), { recursive: true });
    await page.screenshot({ path: shots.popupFirefox });
    console.log(`Wrote ${shots.popupFirefox}`);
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
    await assertFixtureTexture(page);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    await page.screenshot({ path: outPath, fullPage: false });
    console.log(`Wrote ${outPath}`);
  } finally {
    await browser.close();
  }
}

async function captureArtChrome() {
  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
    await page.goto(fixtureUrl, { waitUntil: "networkidle0" });
    await page.waitForSelector('[data-wg-hook="message-assistant"]');
    await assertFixtureTexture(page);
    fs.mkdirSync(path.dirname(shots.artChrome), { recursive: true });
    await page.screenshot({ path: shots.artChrome, fullPage: false });
    console.log(`Wrote ${shots.artChrome}`);
  } finally {
    await browser.close();
  }
}

async function captureArtFirefox() {
  const browser = await firefox.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(fixtureUrl, { waitUntil: "networkidle" });
    await page.waitForSelector('[data-wg-hook="message-assistant"]');
    await assertFixtureTexture(page);
    fs.mkdirSync(path.dirname(shots.artFirefox), { recursive: true });
    await page.screenshot({ path: shots.artFirefox, fullPage: false });
    console.log(`Wrote ${shots.artFirefox}`);
  } finally {
    await browser.close();
  }
}

async function main() {
  await captureChromePopup();
  await captureFirefoxPopup();
  await captureArtChrome();
  await captureArtFirefox();
  await captureDensityFixture(0.5, shots.densityLow);
  await captureDensityFixture(2, shots.densityHigh);

  fs.mkdirSync(agentStore, { recursive: true });
  for (const name of [
    "pr2-popup.png",
    "pr2-popup-firefox.png",
    "pr2-art-default-chrome.png",
    "pr2-art-default-firefox.png",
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