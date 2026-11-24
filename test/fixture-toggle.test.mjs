import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const fixtureUrl = `file://${path.join(root, "test", "fixture.html")}`;

const HOOKS = ["sidebar", "message-assistant", "composer"];

async function readSurfaceStyles(page, hook) {
  return page.$eval(`[data-wg-hook="${hook}"]`, (el) => {
    const cs = getComputedStyle(el);
    return {
      backdropFilter: cs.backdropFilter || cs.webkitBackdropFilter,
      backgroundColor: cs.backgroundColor,
      borderRadius: cs.borderRadius,
    };
  });
}

async function readNativeBaseline(page) {
  return page.evaluate(() => {
    const html = document.documentElement;
    html.setAttribute("data-wg-enabled", "false");
    for (const name of [
      "--wg-texture",
      "--wg-enabled",
      "--wg-density",
      "--wg-blur",
      "--wg-darkness",
      "--wg-panel-alpha",
    ]) {
      html.style.removeProperty(name);
    }
    const out = {};
    for (const hook of ["sidebar", "message-assistant", "composer"]) {
      const el = document.querySelector(`[data-wg-hook="${hook}"]`);
      const cs = getComputedStyle(el);
      out[hook] = {
        backdropFilter: cs.backdropFilter || cs.webkitBackdropFilter,
        backgroundColor: cs.backgroundColor,
        borderRadius: cs.borderRadius,
      };
    }
    return out;
  });
}

function stylesMatch(a, b) {
  assert.equal(a.backdropFilter, b.backdropFilter);
  assert.equal(a.backgroundColor, b.backgroundColor);
  assert.equal(a.borderRadius, b.borderRadius);
}

async function main() {
  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 720 });
    await page.goto(fixtureUrl, { waitUntil: "networkidle0" });

    const themed = {};
    for (const hook of HOOKS) {
      themed[hook] = await readSurfaceStyles(page, hook);
    }
    assert.ok(
      themed.sidebar.backdropFilter.includes("blur"),
      "theme should apply backdrop blur on sidebar"
    );

    const native = await readNativeBaseline(page);
    for (const hook of HOOKS) {
      stylesMatch(await readSurfaceStyles(page, hook), native[hook]);
    }

    await page.evaluate(() => {
      const html = document.documentElement;
      html.setAttribute("data-wg-enabled", "true");
      html.style.setProperty("--wg-enabled", "1");
      html.style.setProperty("--wg-density", "1");
      html.style.setProperty("--wg-blur", "16px");
      html.style.setProperty("--wg-darkness", "0.72");
      html.style.setProperty("--wg-panel-alpha", "0.65");
      html.style.setProperty(
        "--wg-texture",
        'url("../assets/wet-glass-texture.svg")'
      );
    });

    for (const hook of HOOKS) {
      stylesMatch(await readSurfaceStyles(page, hook), themed[hook]);
    }

    console.log("fixture-toggle.test.mjs: all checks passed");
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});