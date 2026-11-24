/**
 * Unzip the Edge store package, load it in Chromium, screenshot the popup.
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { packageExtension } from "./package.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const outRepo = path.join(root, "docs", "pr4-edge-load.png");
const outStore = path.join("/cursor/stores/self", "pr4-edge-load.png");

async function extensionIdFromPreferences(userDataDir) {
  const prefsPath = path.join(userDataDir, "Default", "Preferences");
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (fs.existsSync(prefsPath)) {
      const prefs = JSON.parse(fs.readFileSync(prefsPath, "utf8"));
      const settings = prefs.extensions?.settings || {};
      for (const [id, meta] of Object.entries(settings)) {
        const extensionPath = meta.path || "";
        if (
          extensionPath.includes("grok-rainy-glass") ||
          extensionPath.includes("edge-unpacked")
        ) {
          return id;
        }
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("Could not read extension id from Chrome preferences after load");
}

async function main() {
  const { edgeZip } = packageExtension(root);
  const extDir = path.join(root, "dist", ".edge-unpacked");
  fs.rmSync(extDir, { recursive: true, force: true });
  fs.mkdirSync(extDir, { recursive: true });
  execFileSync("unzip", ["-q", "-o", edgeZip, "-d", extDir], { stdio: "pipe" });

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "wg-edge-profile-"));

  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: "chromium",
    headless: false,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      `--disable-extensions-except=${extDir}`,
      `--load-extension=${extDir}`,
    ],
  });

  try {
    const extensionId = await extensionIdFromPreferences(userDataDir);
    const popupUrl = `chrome-extension://${extensionId}/popup/popup.html`;
    const page = await context.newPage();
    await page.setViewportSize({ width: 320, height: 420 });
    await page.goto(popupUrl, { waitUntil: "domcontentloaded", timeout: 15000 });
    await page.waitForSelector("#wg-density", { timeout: 10000 });
    fs.mkdirSync(path.dirname(outRepo), { recursive: true });
    await page.screenshot({ path: outRepo });
    fs.mkdirSync(path.dirname(outStore), { recursive: true });
    fs.copyFileSync(outRepo, outStore);
    console.log(`Wrote ${outRepo}`);
    console.log(`Wrote ${outStore}`);
    console.log(`Extension id: ${extensionId}`);
  } finally {
    await context.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
    fs.rmSync(extDir, { recursive: true, force: true });
  }
}

await main();