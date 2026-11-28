// The image fades in under a darkness overlay that is already at its final alpha.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const css = fs.readFileSync(path.join(ROOT, "src", "selectors.css"), "utf8");
const SHELL = [18, 20, 26];
const WHITE = [255, 255, 255];
const FINAL_ALPHA = 0.5;

function lin(c) {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}
function luma(rgb) {
  return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
}
function mix(a, b, t) {
  return a.map((c, i) => c * (1 - t) + b[i] * t);
}

function assessFirefox(samples) {
  const final = luma(mix(WHITE, [0, 0, 0], FINAL_ALPHA));
  let max = 0;
  let imageFrames = 0;
  for (const row of samples) {
    const under = mix(SHELL, WHITE, row.imageOpacity);
    const pixel = mix(under, [0, 0, 0], row.overlayAlpha * row.overlayOpacity);
    const y = luma(pixel);
    if (y > max) max = y;
    if (row.imageOpacity > 0.001) {
      imageFrames += 1;
      if (Math.abs(row.overlayOpacity - 1) > 0.001 || Math.abs(row.overlayAlpha - FINAL_ALPHA) > 0.001) {
        return { ok: false, max, final, imageFrames, reason: "overlay not final" };
      }
      if (row.overlayTransitionMs > 0) {
        return { ok: false, max, final, imageFrames, reason: "overlay transition" };
      }
    }
  }
  return { ok: imageFrames > 0 && max <= final + 1e-6, max, final, imageFrames, reason: max <= final + 1e-6 ? "" : "overbright" };
}

function assessChromium(samples) {
  const final = luma(mix(WHITE, [0, 0, 0], FINAL_ALPHA));
  let max = 0;
  let imageFrames = 0;
  for (const row of samples) {
    if (row.opacity <= 0.001) continue;
    imageFrames += 1;
    if (Math.abs(row.gradientAlpha - FINAL_ALPHA) > 0.001 || !row.hasImage) {
      return { ok: false, max, final, imageFrames, reason: "gradient missing" };
    }
    const painted = mix(WHITE, [0, 0, 0], row.gradientAlpha);
    const pixel = mix(SHELL, painted, row.opacity);
    const y = luma(pixel);
    if (y > max) max = y;
    if (y > final + 1e-6) return { ok: false, max, final, imageFrames, reason: "overbright" };
  }
  return { ok: imageFrames > 0, max, final, imageFrames, reason: "" };
}

const PAGE = `<!DOCTYPE html>
<html data-wg-enabled="true" style="--wg-rain-overlay: 0.5; --wg-blur: 0px; --wg-bg-size: cover; --wg-bg-position: center; --wg-bg-repeat: no-repeat; background-color: rgb(18, 20, 26);">
<head><style>${css}</style></head>
<body></body>
</html>`;

async function sampleFirefox(page) {
  return page.evaluate(async () => {
    const html = document.documentElement;
    const old = document.querySelector("[data-wg-bg-layer]");
    if (old) old.remove();
    html.setAttribute("data-wg-hold", "image");
    html.removeAttribute("data-wg-bg-shown");
    html.setAttribute("data-wg-bg", "upload");
    html.setAttribute("data-wg-bg-host", "gecko");
    const layer = document.createElement("div");
    layer.setAttribute("data-wg-bg-layer", "");
    layer.style.opacity = "0";
    layer.style.backgroundImage = "linear-gradient(white, white)";
    html.appendChild(layer);
    void getComputedStyle(html, "::after").opacity;
    void getComputedStyle(layer).opacity;
    const rows = [];
    function read() {
      const after = getComputedStyle(html, "::after");
      const image = getComputedStyle(layer);
      const bg = after.backgroundImage;
      const alphaMatch = bg.match(/rgba?\(\s*0\s*,\s*0\s*,\s*0\s*,\s*([0-9.]+)\s*\)/) || bg.match(/rgb\(\s*0\s+0\s+0\s*\/\s*([0-9.]+)\s*\)/);
      rows.push({
        imageOpacity: Number(image.opacity),
        overlayOpacity: Number(after.opacity),
        overlayAlpha: alphaMatch ? Number(alphaMatch[1]) : 0,
        overlayTransitionMs: (() => {
          const raw = String(after.transitionDuration || "0s").split(",")[0].trim();
          if (raw.endsWith("ms")) return Number.parseFloat(raw);
          if (raw.endsWith("s")) return Number.parseFloat(raw) * 1000;
          return 0;
        })(),
      });
    }
    read();
    layer.style.opacity = "1";
    html.setAttribute("data-wg-bg-shown", "1");
    const start = performance.now();
    while (performance.now() - start < 450) {
      await new Promise((r) => requestAnimationFrame(r));
      read();
    }
    return rows;
  });
}

async function sampleChromium(page) {
  return page.evaluate(async () => {
    const html = document.documentElement;
    const old = document.querySelector("[data-wg-bg-layer]");
    if (old) old.remove();
    html.removeAttribute("data-wg-bg-host");
    html.removeAttribute("data-wg-bg-shown");
    html.setAttribute("data-wg-hold", "image");
    html.setAttribute("data-wg-bg", "upload");
    html.style.setProperty("--wg-bg-image", "linear-gradient(white, white)");
    void getComputedStyle(html, "::after").opacity;
    html.setAttribute("data-wg-bg-shown", "1");
    const rows = [];
    const start = performance.now();
    while (performance.now() - start < 450) {
      await new Promise((r) => requestAnimationFrame(r));
      const after = getComputedStyle(html, "::after");
      const bg = after.backgroundImage;
      const alphaMatch = bg.match(/rgba?\(\s*0\s*,\s*0\s*,\s*0\s*,\s*([0-9.]+)\s*\)/) || bg.match(/rgb\(\s*0\s+0\s+0\s*\/\s*([0-9.]+)\s*\)/);
      rows.push({
        opacity: Number(after.opacity),
        gradientAlpha: alphaMatch ? Number(alphaMatch[1]) : 0,
        hasImage: bg.includes("gradient") && (bg.includes("white") || bg.split(",").length > 4 || bg.includes("url(") || bg.indexOf("linear-gradient") !== bg.lastIndexOf("linear-gradient")),
      });
    }
    return rows;
  });
}

const chrome = process.env.CHROME || "/usr/bin/google-chrome";
const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 240 } });
  await page.setContent(PAGE, { waitUntil: "load" });

  const firefox = assessFirefox(await sampleFirefox(page));
  assert.equal(firefox.ok, true, "firefox " + firefox.reason + " max " + firefox.max + " final " + firefox.final);
  assert.ok(firefox.imageFrames > 2, "firefox fade was sampled");
  assert.ok(firefox.max <= firefox.final + 1e-6, "firefox composited luma stays at or under final");

  const chromiumFrames = assessChromium(await sampleChromium(page));
  assert.equal(chromiumFrames.ok, true, "chromium " + chromiumFrames.reason);
  assert.ok(chromiumFrames.imageFrames > 2, "chromium fade was sampled");
  assert.ok(chromiumFrames.max <= chromiumFrames.final + 1e-6, "chromium composited luma stays at or under final");

  await page.addStyleTag({
    content: `
      html[data-wg-enabled="true"][data-wg-bg-host="gecko"]::after {
        transition: opacity 400ms linear !important;
        opacity: 0 !important;
      }
      html[data-wg-enabled="true"][data-wg-bg-shown="1"][data-wg-bg-host="gecko"]::after {
        opacity: 1 !important;
      }
    `,
  });
  const mutated = assessFirefox(await sampleFirefox(page));
  assert.equal(mutated.ok, false, "an overlay transition must fail the frame log");

  console.log("overlay-fade", JSON.stringify({
    firefox: { max: Number(firefox.max.toFixed(4)), final: Number(firefox.final.toFixed(4)), frames: firefox.imageFrames },
    chromium: { max: Number(chromiumFrames.max.toFixed(4)), final: Number(chromiumFrames.final.toFixed(4)), frames: chromiumFrames.imageFrames },
  }));
  console.log("overlay-fade.test.mjs: pass");
} finally {
  await browser.close();
}
