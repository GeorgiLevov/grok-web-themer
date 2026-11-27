import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const fixture = path.join(root, "test", "fixtures", "grok-live-shell.html");
const shotsDir = "/cursor/stores/self/pr7-shots-r2";
const texAbs = path.join(root, "assets", "rain-texture.webp").replace(/\\/g, "/");

fs.mkdirSync(shotsDir, { recursive: true });

async function applyTheme(page, opts = {}) {
  await page.evaluate(
    (cfg) => {
      const html = document.documentElement;
      html.setAttribute("data-wg-enabled", cfg.enabled ? "true" : "false");
      if (!cfg.enabled) {
        return;
      }
      html.style.setProperty("--wg-texture", cfg.tex);
      html.style.setProperty("--wg-blur", `${cfg.blur}px`);
      html.style.setProperty("--wg-blur-num", String(cfg.blur));
      html.style.setProperty("--wg-darkness", String(cfg.darkness));
    },
    { tex: `url("file://${texAbs}")`, ...opts, enabled: opts.enabled !== false }
  );
}

async function shot(page, name) {
  const out = path.join(shotsDir, name);
  await page.screenshot({ path: out });
  console.log(`Wrote ${out} (saved DOM fixture)`);
}

async function main() {
  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1400, height: 900 });
    await page.goto(`file://${fixture}`, { waitUntil: "domcontentloaded" });
    await applyTheme(page, { blur: 16, darkness: 0 });
    await shot(page, "saved-dom-theme-on.png");
    await applyTheme(page, { blur: 8, darkness: 0 });
    await shot(page, "saved-dom-blur-8.png");
    await applyTheme(page, { blur: 32, darkness: 0 });
    await shot(page, "saved-dom-blur-32.png");
    await applyTheme(page, { blur: 16, darkness: 0 });
    await shot(page, "saved-dom-darkness-0.png");
    await applyTheme(page, { blur: 16, darkness: 1 });
    await shot(page, "saved-dom-darkness-1.png");
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-wg-enabled", "false");
    });
    await shot(page, "saved-dom-theme-off.png");
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});