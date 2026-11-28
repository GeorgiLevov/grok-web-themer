// Firefox fades one group: image, then the darkness gradient, under one opacity.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const sharp = createRequire(import.meta.url)("sharp");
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
  const alpha = row.overlayAlpha || 0;
  if (row.grouped) {
    return luma(mix(SHELL, mix(image, [0, 0, 0], alpha), row.imageOpacity));
  }
  const under = mix(SHELL, image, row.imageOpacity);
  return luma(mix(under, [0, 0, 0], alpha * row.overlayOpacity));
}
function fadeStats(image, darkness, sample) {
  const alpha = overlayFor(darkness);
  const shellY = frameLuma(image, { ...sample.shell, overlayAlpha: alpha });
  const final = luma(mix(image, [0, 0, 0], alpha));
  const rows = sample.rows;
  let end = rows.length - 1;
  for (let i = 0; i < rows.length; i += 1) {
    if (rows[i].imageOpacity >= 0.999 && (rows[i].grouped || rows[i].overlayOpacity >= 0.999)) {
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
  return { maxStep, limit: Math.abs(shellY - final) / 8, max, final, shellY, frames: end + 1 };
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

async function sampleFirefox(page, image, darkness, mode) {
  const rgb = `rgb(${image.join(", ")})`;
  const overlay = String(overlayFor(darkness));
  return page.evaluate(async ({ rgb, overlay, mode }) => {
    const html = document.documentElement;
    const old = document.querySelector("[data-wg-bg-layer]");
    if (old) old.remove();
    html.style.setProperty("--wg-rain-overlay", overlay);
    html.style.setProperty("--wg-blur", "0px");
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
    void getComputedStyle(layer).opacity;
    const rows = [];
    function alphaOf(bg) {
      const match = String(bg).match(/rgba?\(\s*0\s*,\s*0\s*,\s*0\s*,\s*([0-9.]+)\s*\)/)
        || String(bg).match(/rgb\(\s*0\s+0\s+0\s*\/\s*([0-9.]+)\s*\)/);
      return match ? Number(match[1]) : 0;
    }
    function read() {
      const htmlAfter = getComputedStyle(html, "::after");
      const layerAfter = getComputedStyle(layer, "::after");
      const grouped = layerAfter.backgroundImage.includes("gradient") && htmlAfter.content === "none";
      const row = {
        imageOpacity: Number(getComputedStyle(layer).opacity),
        overlayOpacity: Number(htmlAfter.opacity),
        overlayAlpha: alphaOf(grouped ? layerAfter.backgroundImage : htmlAfter.backgroundImage),
        grouped,
      };
      rows.push(row);
      return row;
    }
    const shell = read();
    if (mode !== "group") html.setAttribute("data-wg-bg-shown", "1");
    layer.style.opacity = "1";
    const start = performance.now();
    while (performance.now() - start < 450) {
      await new Promise((r) => requestAnimationFrame(r));
      read();
    }
    return { shell, rows };
  }, { rgb, overlay, mode });
}

function shellRgb(row) {
  if (row.grouped || row.overlayOpacity <= 0.001) return SHELL.map((v) => Math.round(v));
  const covered = row.overlayOpacity * (row.overlayAlpha || 0);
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

async function sampleChromium(page, image, darkness) {
  const rgb = image ? `rgb(${image.join(", ")})` : "white";
  const overlay = darkness === undefined ? "0.5" : String(overlayFor(darkness));
  return page.evaluate(async ({ rgb, overlay }) => {
    const html = document.documentElement;
    const old = document.querySelector("[data-wg-bg-layer]");
    if (old) old.remove();
    html.removeAttribute("data-wg-bg-host");
    html.removeAttribute("data-wg-bg-shown");
    html.style.setProperty("--wg-rain-overlay", overlay);
    html.style.setProperty("--wg-blur", "0px");
    html.setAttribute("data-wg-hold", "image");
    html.setAttribute("data-wg-bg", "upload");
    html.style.setProperty("--wg-bg-image", `linear-gradient(${rgb}, ${rgb})`);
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
        hasImage: bg.includes("gradient") && (bg.includes("white") || bg.includes("rgb") || bg.split(",").length > 4),
      });
    }
    return rows;
  }, { rgb, overlay });
}

async function pixelAt(page, x, y) {
  const png = await page.screenshot({ type: "png" });
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * info.channels;
  return { rgb: [data[i], data[i + 1], data[i + 2]], width: info.width, height: info.height };
}

function withinOnePercent(a, b) {
  return a.every((v, i) => Math.abs(v - b[i]) <= Math.max(1, 0.01 * Math.max(v, b[i])));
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

  const firefoxSample = await sampleFirefox(page, WHITE, 0, "group");
  assert.deepEqual(shellRgb(firefoxSample.shell), [18, 20, 26], "firefox shell frame is the stock dark colour");

  const cases = [];
  for (const [name, image] of [["white", WHITE], ["dark", DARK]]) {
    for (const darkness of [0, 0.5, 1]) {
      const sample = await sampleFirefox(page, image, darkness, "group");
      const stats = fadeStats(image, darkness, sample);
      cases.push({ name, darkness, ...stats });
      assert.equal(sample.rows[0].grouped, true, `${name} d=${darkness} uses one group`);
      assert.ok(stats.frames > 2, `${name} d=${darkness} fade was sampled`);
      const cap = Math.max(stats.shellY, stats.final) * 1.01;
      const floor = Math.min(stats.shellY, stats.final) * 0.99;
      assert.ok(stats.max <= cap + 1e-9, `overbright max ${stats.max} cap ${cap} for ${name} d=${darkness}`);
      assert.ok(stats.max >= floor - 1e-9, `luma left the shell-final range for ${name} d=${darkness}`);
      assert.ok(
        stats.maxStep <= stats.limit + 1e-9,
        `step ${stats.maxStep} > limit ${stats.limit} for ${name} d=${darkness}`
      );
    }
  }

  const finals = [];
  for (const darkness of [0, 0.5, 1]) {
    await sampleFirefox(page, WHITE, darkness, "group");
    await page.waitForTimeout(40);
    const ff = await pixelAt(page, 160, 120);
    await sampleChromium(page, WHITE, darkness);
    await page.waitForTimeout(480);
    const cr = await pixelAt(page, 160, 120);
    finals.push({ darkness, ff: ff.rgb, cr: cr.rgb });
    assert.ok(
      withinOnePercent(ff.rgb, cr.rgb),
      `firefox final ${ff.rgb} chromium final ${cr.rgb} at d=${darkness}`
    );
  }

  await page.evaluate(() => {
    document.documentElement.style.setProperty("--wg-blur", "32px");
  });
  await sampleFirefox(page, WHITE, 0, "group");
  await page.waitForTimeout(40);
  const centre = await pixelAt(page, 160, 120);
  const edge = await pixelAt(page, 1, 120);
  assert.ok(
    withinOnePercent(edge.rgb, centre.rgb),
    `blur edge ${edge.rgb} centre ${centre.rgb}`
  );

  const chromiumFrames = assessChromium(await sampleChromium(page));
  assert.equal(chromiumFrames.ok, true, "chromium " + chromiumFrames.reason);
  assert.ok(chromiumFrames.imageFrames > 2, "chromium fade was sampled");
  assert.ok(chromiumFrames.max <= chromiumFrames.final + 1e-6, "chromium composited luma stays at or under final");

  const rain = await sampleRain(browser);
  assert.equal(rain.opacity, "1", "rain overlay stays visible");
  assert.ok(Math.abs(rain.overlayAlpha - 0.5) < 0.001, "rain overlay alpha stays 0.5");
  assert.equal(rain.texture, true, "rain still uses the texture");
  assert.equal(Number(rain.meanLuma.toFixed(2)), 12.75, "rain luma stays at the e361 composite");

  const two = await page.addStyleTag({
    content: `
      html[data-wg-enabled="true"][data-wg-bg-host="gecko"]::after {
        content: "" !important;
        background-image: linear-gradient(rgba(0,0,0,var(--wg-rain-overlay,0)), rgba(0,0,0,var(--wg-rain-overlay,0))) !important;
        opacity: 0 !important;
        transition: opacity 400ms ease !important;
      }
      html[data-wg-enabled="true"][data-wg-bg-shown="1"][data-wg-bg-host="gecko"]::after { opacity: 1 !important; }
      html[data-wg-enabled="true"][data-wg-bg-host="gecko"] div[data-wg-bg-layer]::after { content: none !important; background-image: none !important; }
    `,
  });
  let twoLine = "";
  for (const [name, image] of [["white", WHITE], ["dark", DARK]]) {
    for (const darkness of [0, 0.5, 1]) {
      const stats = fadeStats(image, darkness, await sampleFirefox(page, image, darkness, "two"));
      const cap = Math.max(stats.shellY, stats.final) * 1.01;
      if (stats.max > cap + 1e-9) twoLine = `overbright max ${stats.max} cap ${cap} for ${name} d=${darkness}`;
    }
  }
  assert.ok(twoLine, "a two-layer fade must fail the overbright test");
  console.log("mutation-a", twoLine);
  await two.evaluate((node) => node.remove());

  const snap = await page.addStyleTag({
    content: `
      html[data-wg-enabled="true"][data-wg-bg-host="gecko"]::after {
        content: "" !important;
        background-image: linear-gradient(rgba(0,0,0,var(--wg-rain-overlay,0)), rgba(0,0,0,var(--wg-rain-overlay,0))) !important;
        opacity: 0 !important;
        transition: none !important;
      }
      html[data-wg-enabled="true"][data-wg-bg-shown="1"][data-wg-bg-host="gecko"]::after { opacity: 1 !important; }
      html[data-wg-enabled="true"][data-wg-bg-host="gecko"] div[data-wg-bg-layer]::after { content: none !important; background-image: none !important; }
    `,
  });
  let snapLine = "";
  for (const [name, image] of [["white", WHITE], ["dark", DARK]]) {
    for (const darkness of [0, 0.5, 1]) {
      const stats = fadeStats(image, darkness, await sampleFirefox(page, image, darkness, "snap"));
      if (stats.maxStep > stats.limit + 1e-9) {
        snapLine = `step ${stats.maxStep} > limit ${stats.limit} for ${name} d=${darkness}`;
      }
    }
  }
  assert.ok(snapLine, "an overlay snap must fail the step test");
  console.log("mutation-b", snapLine);
  await snap.evaluate((node) => node.remove());

  await sampleFirefox(page, WHITE, 0, "group");
  await page.evaluate(() => document.documentElement.style.setProperty("--wg-blur", "32px"));
  const halo = await page.addStyleTag({
    content: `html[data-wg-enabled="true"][data-wg-bg-host="gecko"] div[data-wg-bg-layer] { filter: blur(32px) !important; }`,
  });
  await page.waitForTimeout(50);
  const haloCentre = await pixelAt(page, 160, 120);
  const haloEdge = await pixelAt(page, 1, 120);
  assert.ok(
    !withinOnePercent(haloEdge.rgb, haloCentre.rgb),
    `blur on the group must fail the edge test, edge ${haloEdge.rgb} centre ${haloCentre.rgb}`
  );
  console.log("mutation-c", `blur edge ${haloEdge.rgb} centre ${haloCentre.rgb}`);
  await halo.evaluate((node) => node.remove());

  console.log("overlay-fade", JSON.stringify({
    cases: cases.map((row) => ({
      name: row.name,
      darkness: row.darkness,
      max: Number(row.max.toFixed(6)),
      final: Number(row.final.toFixed(6)),
      shell: Number(row.shellY.toFixed(6)),
      step: Number(row.maxStep.toFixed(6)),
      limit: Number(row.limit.toFixed(6)),
    })),
    finals,
    blur: { edge: edge.rgb, centre: centre.rgb },
    chromium: { max: Number(chromiumFrames.max.toFixed(4)), final: Number(chromiumFrames.final.toFixed(4)), frames: chromiumFrames.imageFrames },
  }));
  console.log("overlay-fade.test.mjs: pass");
} finally {
  await browser.close();
}
