import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const popupUrl = `file://${path.join(root, "popup", "popup.html")}`;

const shots = {
  popup: path.join(root, "docs", "pr2-popup.png"),
  popupFirefox: path.join(root, "docs", "pr2-popup-firefox.png"),
};

async function capturePopup(outPath) {
  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 360, height: 420 });
    await page.goto(popupUrl, { waitUntil: "networkidle0" });
    await page.waitForSelector("#wg-blur");
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    await page.screenshot({ path: outPath });
    console.log(`Wrote ${outPath}`);
  } finally {
    await browser.close();
  }
}

async function main() {
  await capturePopup(shots.popup);
  console.log("popup-screenshots.mjs: done");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});