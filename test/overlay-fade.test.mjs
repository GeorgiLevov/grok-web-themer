// The image fades in under a darkness overlay that is already at its final alpha.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const css = fs.readFileSync(path.join(ROOT, "src", "selectors.css"), "utf8");
const SHELL = [18, 20, 26];
const WHITE = [255, 255, 255];
const DARK = [8, 8, 10];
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

function overlayFor(darkness) {
  return 0.5 + 0.25 * darkness;
}

function frameLuma(image, row) {
  const under = mix(SHELL, image, row.imageOpacity);
  const pixel = mix(under, [0, 0, 0], (row.overlayAlpha || 0) * (row.overlayOpacity || 0));
  return luma(pixel);
}

function coupledPeak(image, darkness) {
  const alpha = overlayFor(darkness);
  let max = 0;
  for (let i = 0; i <= 1000; i += 1) {
    const a = i / 1000;
    const y = luma(mix(mix(SHELL, image, a), [0, 0, 0], alpha * a));
    if (y > max) max = y;
  }
  return max;
}

function fadeStats(image, darkness, sample) {
  const alpha = overlayFor(darkness);
  const shellY = frameLuma(image, sample.shell);
  const final = luma(mix(mix(SHELL, image, 1), [0, 0, 0], alpha));
  const rows = sample.rows;
  let end = rows.length - 1;
  for (let i = 0; i < rows.length; i += 1) {
    if (rows[i].imageOpacity >= 0.98) {
      end = i;
      break;
    }
  }
  let maxStep = 0;
  let prev = shellY;
  let max = shellY;
  for (let i = 0; i <= end; i += 1) {
    const y = frameLuma(image, rows[i]);
    maxStep = Math.max(maxStep, Math.abs(y - prev));
    max = Math.max(max, y);
    prev = y;
  }
  return {
    maxStep,
    limit: Math.abs(shellY - final) / 8,
    max,
    final,
    frames: end + 1,
  };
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

async function sampleFirefox(page, image, darkness) {
  const rgb = `rgb(${image.join(", ")})`;
  const overlay = String(overlayFor(darkness));
  return page.evaluate(async ({ rgb, overlay }) => {
    const html = document.documentElement;
    const old = document.querySelector("[data-wg-bg-layer]");
    if (old) old.remove();
    html.style.setProperty("--wg-rain-overlay", overlay);
    html.removeAttribute("data-wg-bg");
    html.removeAttribute("data-wg-bg-host");
    html.removeAttribute("data-wg-bg-shown");
    html.setAttribute("data-wg-hold", "image");
    void getComputedStyle(html, "::after").opacity;
    html.setAttribute("data-wg-bg", "upload");
    html.setAttribute("data-wg-bg-host", "gecko");
    const layer = document.createElement("div");
    layer.setAttribute("data-wg-bg-layer", "");
    layer.style.opacity = "0";
    layer.style.backgroundImage = `linear-gradient(${rgb}, ${rgb})`;
    html.appendChild(layer);
    const rows = [];
    function read() {
      const after = getComputedStyle(html, "::after");
      const image = getComputedStyle(layer);
      const bg = after.backgroundImage;
      const alphaMatch = bg.match(/rgba?\(\s*0\s*,\s*0\s*,\s*0\s*,\s*([0-9.]+)\s*\)/) || bg.match(/rgb\(\s*0\s+0\s+0\s*\/\s*([0-9.]+)\s*\)/);
      const row = {
        imageOpacity: Number(image.opacity),
        overlayOpacity: Number(after.opacity),
        overlayAlpha: alphaMatch ? Number(alphaMatch[1]) : 0,
        overlayTransitionMs: (() => {
          const raw = String(after.transitionDuration || "0s").split(",")[0].trim();
          if (raw.endsWith("ms")) return Number.parseFloat(raw);
          if (raw.endsWith("s")) return Number.parseFloat(raw) * 1000;
          return 0;
        })(),
      };
      rows.push(row);
      return row;
    }
    void getComputedStyle(html, "::after").opacity;
    void getComputedStyle(layer).opacity;
    const shell = read();
    html.setAttribute("data-wg-bg-shown", "1");
    layer.style.opacity = "1";
    const start = performance.now();
    while (performance.now() - start < 450) {
      await new Promise((r) => requestAnimationFrame(r));
      read();
    }
    return { shell, rows };
  }, { rgb, overlay });
}

function shellRgb(row) {
  const covered = (row.overlayOpacity || 0) * (row.overlayAlpha || 0);
  return mix(SHELL, [0, 0, 0], covered).map((v) => Math.round(v));
}

async function sampleRain(browser) {
  const textureUrl = new URL("../assets/rain-texture.webp", import.meta.url);
  const texturePath = fileURLToPath(textureUrl);
  assert.equal(fs.existsSync(texturePath), true, "rain texture resolves from this test file");
  const textureHref = textureUrl.href;
  const htmlPath = path.join(os.tmpdir(), "wg-rain-luma.html");
  fs.writeFileSync(htmlPath, `<!DOCTYPE html><html data-wg-enabled="true" style="--wg-rain-overlay:0.5;--wg-blur:0px;--wg-texture:url('${textureHref}')"><head><style>${css}</style></head><body></body></html>`);
  const rainPage = await browser.newPage();
  await rainPage.goto(pathToFileURL(htmlPath).href);
  return rainPage.evaluate(async (src) => {
    const html = document.documentElement;
    const after = getComputedStyle(html, "::after");
    const bg = after.backgroundImage;
    const alphaMatch = bg.match(/rgba?\(\s*0\s*,\s*0\s*,\s*0\s*,\s*([0-9.]+)\s*\)/) || bg.match(/rgb\(\s*0\s+0\s+0\s*\/\s*([0-9.]+)\s*\)/);
    const img = new Image();
    img.src = src;
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error("rain")); });
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const alpha = alphaMatch ? Number(alphaMatch[1]) : 0;
    let sum = 0;
    let n = 0;
    for (let i = 0; i < px.length; i += 16) {
      const r = px[i] * (1 - alpha);
      const g = px[i + 1] * (1 - alpha);
      const b = px[i + 2] * (1 - alpha);
      sum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
      n += 1;
    }
    return {
      opacity: after.opacity,
      overlayAlpha: alpha,
      texture: bg.includes("rain-texture.webp"),
      meanLuma: sum / n,
    };
  }, textureHref);
}

async function sampleChromium(page) {
  return page.evaluate(async () => {
    const html = document.documentElement;
    const old = document.querySelector("[data-wg-bg-layer]");
    if (old) old.remove();
    html.removeAttribute("data-wg-bg-host");
    html.removeAttribute("data-wg-bg-shown");
    html.style.setProperty("--wg-rain-overlay", "0.5");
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
const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ["--no-sandbox", "--allow-file-access-from-files"],
});
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 240 } });
  await page.setContent(PAGE, { waitUntil: "load" });

  const firefoxSample = await sampleFirefox(page, WHITE, 0);
  assert.deepEqual(shellRgb(firefoxSample.shell), [18, 20, 26], "firefox shell frame is the stock dark colour");

  const cases = [];
  for (const [name, image] of [["white", WHITE], ["dark", DARK]]) {
    for (const darkness of [0, 0.5, 1]) {
      const sample = await sampleFirefox(page, image, darkness);
      const stats = fadeStats(image, darkness, sample);
      const peak = coupledPeak(image, darkness);
      cases.push({ name, darkness, peak, ...stats });
      assert.ok(stats.frames > 2, `${name} d=${darkness} fade was sampled`);
      if (name === "dark") {
        assert.ok(
          stats.maxStep <= stats.limit * 1.05 + 1e-12,
          `step ${stats.maxStep} > limit ${stats.limit} for ${name} d=${darkness}`
        );
      }
      const cap = Math.max(stats.final * 1.01, peak * 1.01);
      assert.ok(
        stats.max <= cap + 1e-9,
        `overbright max ${stats.max} final ${stats.final} for ${name} d=${darkness}`
      );
    }
  }

  const chromiumFrames = assessChromium(await sampleChromium(page));
  assert.equal(chromiumFrames.ok, true, "chromium " + chromiumFrames.reason);
  assert.ok(chromiumFrames.imageFrames > 2, "chromium fade was sampled");
  assert.ok(chromiumFrames.max <= chromiumFrames.final + 1e-6, "chromium composited luma stays at or under final");

  const rain = await sampleRain(browser);
  assert.equal(rain.opacity, "1", "rain overlay stays visible");
  assert.ok(Math.abs(rain.overlayAlpha - 0.5) < 0.001, "rain overlay alpha stays 0.5");
  assert.equal(rain.texture, true, "rain still uses the texture");
  assert.equal(Number(rain.meanLuma.toFixed(2)), 12.75, "rain luma stays at the e361 composite");

  const snap = await page.addStyleTag({
    content: `html[data-wg-enabled="true"][data-wg-bg-host="gecko"]::after { transition: none !important; }`,
  });
  let snapLine = "";
  for (const darkness of [0, 0.5, 1]) {
    const stats = fadeStats(DARK, darkness, await sampleFirefox(page, DARK, darkness));
    const line = `step ${stats.maxStep} > limit ${stats.limit} for dark d=${darkness}`;
    if (stats.maxStep > stats.limit + 1e-9) snapLine = line;
  }
  assert.ok(snapLine, "an overlay with no transition must fail the step test");
  console.log("mutation-a", snapLine);
  await snap.evaluate((node) => node.remove());

  const instant = await page.addStyleTag({
    content: `html[data-wg-enabled="true"][data-wg-bg-host="gecko"] div[data-wg-bg-layer] { transition: none !important; }`,
  });
  let brightLine = "";
  const brightStats = fadeStats(WHITE, 0, await sampleFirefox(page, WHITE, 0));
  if (brightStats.max > brightStats.final * 1.01 + 1e-9) {
    brightLine = `overbright max ${brightStats.max} final ${brightStats.final} for white d=0`;
  }
  assert.ok(brightLine, "an image with no fade must fail the overbright test");
  console.log("mutation-b", brightLine);
  await instant.evaluate((node) => node.remove());

  console.log("overlay-fade", JSON.stringify({
    cases: cases.map((row) => ({
      name: row.name,
      darkness: row.darkness,
      max: Number(row.max.toFixed(6)),
      final: Number(row.final.toFixed(6)),
      pctOverFinal: Number((row.final > 0 ? ((row.max / row.final) - 1) * 100 : 0).toFixed(3)),
      step: Number(row.maxStep.toFixed(6)),
      limit: Number(row.limit.toFixed(6)),
    })),
    chromium: { max: Number(chromiumFrames.max.toFixed(4)), final: Number(chromiumFrames.final.toFixed(4)), frames: chromiumFrames.imageFrames },
  }));
  console.log("overlay-fade.test.mjs: pass");
} finally {
  await browser.close();
}
