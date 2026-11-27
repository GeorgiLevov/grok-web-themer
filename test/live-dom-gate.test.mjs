import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const fixture = path.join(root, "test", "fixtures", "grok-live-shell.html");
const texPath = path.join(root, "assets", "rain-texture.webp");

function textureUrl() {
  return `url("${pathToFileURLForHtml(texPath)}")`;
}

function pathToFileURLForHtml(abs) {
  return abs.replace(/\\/g, "/");
}

function failMissingFixture() {
  console.error(
    "live-dom-gate: missing test/fixtures/grok-live-shell.html — run: npm run fixtures:grok-shell"
  );
  process.exitCode = 1;
}

async function enableTheme(page) {
  await page.evaluate((tex) => {
    const html = document.documentElement;
    html.setAttribute("data-wg-enabled", "true");
    html.style.setProperty("--wg-texture", tex);
    html.style.setProperty("--wg-enabled", "1");
    html.style.setProperty("--wg-blur", "16px");
    html.style.setProperty("--wg-blur-num", "16");
    html.style.setProperty("--wg-darkness", "0");
    html.style.setProperty("--wg-rain-overlay", "0.25");
    html.style.setProperty("--wg-panel-alpha", "0.65");
  }, textureUrl());
}

async function probe(page, label) {
  return page.evaluate((lbl) => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const centerEl = document.elementFromPoint(Math.floor(w / 2), Math.floor(h / 2));
    const textbox = document.querySelector('[role="textbox"]');
    const main = document.querySelector('[role="main"]');
    let composerPoint = null;
    if (textbox) {
      const r = textbox.getBoundingClientRect();
      composerPoint = document.elementFromPoint(
        Math.floor(r.left + r.width / 2),
        Math.floor(r.top + r.height / 2)
      );
    }
    const cs = (el) =>
      el
        ? {
            tag: el.tagName,
            id: el.id || null,
            class: String(el.className || "").slice(0, 80),
            role: el.getAttribute?.("role") || null,
          }
        : null;
    const mainCs = main ? getComputedStyle(main) : null;
    const tbCs = textbox ? getComputedStyle(textbox) : null;
    return {
      label: lbl,
      center: cs(centerEl),
      composerHit: cs(composerPoint),
      mainOpacity: mainCs ? mainCs.opacity : null,
      textColor: tbCs ? tbCs.color : null,
      textAlpha: tbCs ? parseFloat(tbCs.opacity || "1") : null,
      wgVars: {
        darkness: getComputedStyle(document.documentElement).getPropertyValue("--wg-darkness"),
        overlay: getComputedStyle(document.documentElement).getPropertyValue("--wg-rain-overlay"),
        blur: getComputedStyle(document.documentElement).getPropertyValue("--wg-blur"),
      },
    };
  }, label);
}

function isRainOnly(hit) {
  if (!hit) {
    return true;
  }
  const tag = hit.tag;
  return tag === "HTML" || tag === "BODY";
}

function alphaFromColor(color) {
  if (!color) {
    return 0;
  }
  const m = color.match(/rgba?\(([^)]+)\)/);
  if (!m) {
    return color === "transparent" ? 0 : 1;
  }
  const parts = m[1].split(",").map((p) => p.trim());
  if (parts.length === 4) {
    return parseFloat(parts[3]);
  }
  return 1;
}

async function main() {
  if (!fs.existsSync(fixture)) {
    failMissingFixture();
    return;
  }
  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1400, height: 900 });
    const url = `file://${fixture}`;
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 120000 });
    await enableTheme(page);
    await page.waitForFunction(() => document.querySelector('[role="main"]'));
    const sample = await probe(page, "gate");
    console.log("live-dom-gate probe:", JSON.stringify(sample, null, 2));

    assert.ok(sample.composerHit, "composer elementFromPoint must hit an element");
    assert.ok(
      !isRainOnly(sample.composerHit),
      `composer hit must be inside app, got ${JSON.stringify(sample.composerHit)}`
    );
    assert.ok(
      sample.composerHit.role === "textbox" ||
        sample.composerHit.tag === "DIV" ||
        sample.composerHit.tag === "FORM",
      `composer region hit ${JSON.stringify(sample.composerHit)}`
    );
    const textAlpha = alphaFromColor(sample.textColor);
    assert.ok(textAlpha > 0, `text color alpha must be > 0, got ${sample.textColor}`);
    assert.ok(
      parseFloat(sample.mainOpacity ?? "1") > 0,
      `main opacity must be > 0, got ${sample.mainOpacity}`
    );

  const rainBefore = await page.evaluate(() => {
      const before = getComputedStyle(document.documentElement, "::before");
      return { zIndex: before.zIndex, opacity: before.opacity };
    });
  const rainAfter = await page.evaluate(() => {
      const after = getComputedStyle(document.documentElement, "::after");
      return { zIndex: after.zIndex, opacity: after.opacity };
    });
    assert.equal(rainAfter.zIndex, "0", "rain ::after z-index 0");
    assert.equal(rainBefore.zIndex, "0", "rain ::before z-index 0");

    console.log("live-dom-gate.test.mjs: all checks passed");
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});