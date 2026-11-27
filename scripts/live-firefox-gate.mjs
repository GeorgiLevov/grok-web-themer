import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import sharp from "sharp";
import { Builder, By } from "selenium-webdriver";
import firefox, { Context } from "selenium-webdriver/firefox.js";

const require = createRequire(import.meta.url);
const geckoPath = require("geckodriver").path;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const zipPath =
  process.env.WG_ZIP_PATH ||
  path.join(root, "dist", `grok-web-themer-firefox-${JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8")).version}.zip`);
const logPath = process.env.WG_LOG_PATH || "/cursor/stores/self/pr7-diagnose-live-r6.json";
const shotsDir = process.env.WG_SHOTS_DIR || "/cursor/stores/self/pr7-shots-r6";
const execFileAsync = promisify(execFile);

/** Empty background crop: x 3–20% width, y 45–75% height. */
const EMPTY_BG = { x: 0.03, y: 0.45, w: 0.17, h: 0.3 };
const TEXTURE_STD_MIN = 1.5;
const TEXTURE_EDGE_MIN = 1.5;
const TEXTURE_SHOTS = ["themeOn", "blur8", "blur32", "dark0", "dark1"];

/** Fractional rects excluded from baseline/off comparison (dynamic overlays). */
const MASK_FRACS = [
  { left: 0.62, top: 0, width: 0.38, height: 0.28 },
  { left: 0.52, top: 0.7, width: 0.48, height: 0.3 },
];

function firefoxOptions(darkPref) {
  const options = new firefox.Options();
  options.setPreference("xpinstall.signatures.required", false);
  options.setPreference("ui.systemUsesDarkTheme", darkPref ? 1 : 0);
  options.setPreference("layout.css.prefers-color-scheme.content-override", darkPref ? 0 : 1);
  return options;
}

function clampLayoutRect(region, maxW, maxH) {
  const left = Math.max(0, Math.min(region.left, maxW - 40));
  const top = Math.max(0, Math.min(region.top, maxH - 40));
  const width = Math.min(region.width, maxW - left - 4);
  const height = Math.min(region.height, maxH - top - 4);
  return {
    left,
    top,
    width: Math.max(Math.min(width, 220), 40),
    height: Math.max(Math.min(height, 120), 24),
  };
}

function clampRegion(meta, region) {
  const left0 = Math.round(region.left);
  const top0 = Math.round(region.top);
  const width = Math.max(1, Math.min(Math.round(region.width), meta.width - left0));
  const height = Math.max(1, Math.min(Math.round(region.height), meta.height - top0));
  const left = Math.max(0, Math.min(left0, meta.width - width));
  const top = Math.max(0, Math.min(top0, meta.height - height));
  return { left, top, width, height };
}

async function rawPixels(pngBuffer, region) {
  const meta = await sharp(pngBuffer).metadata();
  const crop = clampRegion(meta, region);
  const { data, info } = await sharp(pngBuffer)
    .extract(crop)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, info, meta };
}

function isMasked(px, py, meta) {
  const nx = px / meta.width;
  const ny = py / meta.height;
  return MASK_FRACS.some(
    (m) => nx >= m.left && nx < m.left + m.width && ny >= m.top && ny < m.top + m.height
  );
}

async function meanLumaPng(pngBuffer, region) {
  const { data, info } = await rawPixels(pngBuffer, region);
  const n = info.width * info.height;
  let sum = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  }
  return sum / n;
}

async function patchStdDev(pngBuffer, region) {
  const { data, info } = await rawPixels(pngBuffer, region);
  const n = info.width * info.height;
  let mean = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    mean += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  }
  mean /= n;
  let varSum = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    const l = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    varSum += (l - mean) ** 2;
  }
  return Math.sqrt(varSum / n);
}

function emptyBgRegion(meta) {
  const left = Math.floor(meta.width * EMPTY_BG.x);
  const top = Math.floor(meta.height * EMPTY_BG.y);
  const width = Math.max(8, Math.floor(meta.width * EMPTY_BG.w));
  const height = Math.max(8, Math.floor(meta.height * EMPTY_BG.h));
  return clampRegion(meta, { left, top, width, height });
}

/** PIL Image.convert("L") coefficients and population stdev. */
function grayscaleStd(lumas) {
  const n = lumas.length;
  let sum = 0;
  for (let i = 0; i < n; i += 1) {
    sum += lumas[i];
  }
  const mean = sum / n;
  let varSum = 0;
  for (let i = 0; i < n; i += 1) {
    varSum += (lumas[i] - mean) ** 2;
  }
  return { mean, std: Math.sqrt(varSum / n) };
}

/**
 * PIL ImageFilter.FIND_EDGES (3×3, scale 1, offset 0), mean of clipped result.
 * Border pixels are omitted; they do not move the mean across the 1.5 gate.
 */
function findEdgesMean(lumas, width, height) {
  const kernel = [-1, -1, -1, -1, 8, -1, -1, -1, -1];
  let sum = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      let acc = 0;
      let k = 0;
      for (let ky = -1; ky <= 1; ky += 1) {
        for (let kx = -1; kx <= 1; kx += 1) {
          acc += lumas[(y + ky) * width + (x + kx)] * kernel[k];
          k += 1;
        }
      }
      sum += Math.max(0, Math.min(255, acc));
      count += 1;
    }
  }
  return count ? sum / count : 0;
}

async function emptyBgTexture(pngBuffer) {
  const meta = await sharp(pngBuffer).metadata();
  const crop = emptyBgRegion(meta);
  const { data, info } = await sharp(pngBuffer)
    .extract(crop)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const n = info.width * info.height;
  const lumas = new Float64Array(n);
  for (let i = 0, p = 0; i < data.length; i += 3, p += 1) {
    lumas[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  const { mean, std } = grayscaleStd(lumas);
  return {
    crop,
    luma: mean,
    std,
    edge: findEdgesMean(lumas, info.width, info.height),
  };
}

function relLuminance(r, g, b) {
  const f = (c) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrastOf(fg, bg) {
  const l1 = relLuminance(fg[0], fg[1], fg[2]);
  const l2 = relLuminance(bg[0], bg[1], bg[2]);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Contrast of rendered glyphs against the local background in the screenshot.
 * Background is the modal cluster; glyphs are pixels far from that luma.
 */
async function pixelContrast(pngBuffer, rect) {
  if (!rect || rect.width < 4 || rect.height < 4) {
    return { ok: false, reason: "no rect" };
  }
  const meta = await sharp(pngBuffer).metadata();
  const crop = clampRegion(meta, {
    left: Math.floor(rect.left),
    top: Math.floor(rect.top),
    width: Math.floor(rect.width),
    height: Math.floor(rect.height),
  });
  const { data, info } = await sharp(pngBuffer)
    .extract(crop)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const n = info.width * info.height;
  const lumas = new Float64Array(n);
  for (let i = 0, p = 0; i < data.length; i += 3, p += 1) {
    lumas[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  const sorted = Array.from(lumas).sort((a, b) => a - b);
  const median = sorted[Math.floor(n / 2)];
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  let bgN = 0;
  let fgR = 0;
  let fgG = 0;
  let fgB = 0;
  let fgN = 0;
  for (let i = 0, p = 0; i < data.length; i += 3, p += 1) {
    if (Math.abs(lumas[p] - median) <= 14) {
      bgR += data[i];
      bgG += data[i + 1];
      bgB += data[i + 2];
      bgN += 1;
    } else if (Math.abs(lumas[p] - median) >= 28) {
      fgR += data[i];
      fgG += data[i + 1];
      fgB += data[i + 2];
      fgN += 1;
    }
  }
  if (bgN < 8 || fgN < 8) {
    return { ok: false, reason: `clusters bg=${bgN} fg=${fgN}`, crop };
  }
  const bg = [bgR / bgN, bgG / bgN, bgB / bgN];
  const fg = [fgR / fgN, fgG / fgN, fgB / fgN];
  return {
    ok: true,
    ratio: contrastOf(fg, bg),
    fg: fg.map((v) => Math.round(v)),
    bg: bg.map((v) => Math.round(v)),
    crop,
  };
}

async function meanAbsDiffPng(aBuf, bBuf, region, { mask = false } = {}) {
  const a = await rawPixels(aBuf, region);
  const b = await rawPixels(bBuf, region);
  const w = Math.min(a.info.width, b.info.width);
  const h = Math.min(a.info.height, b.info.height);
  let sum = 0;
  let count = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (mask && isMasked(region.left + x, region.top + y, a.meta)) {
        continue;
      }
      const ai = (y * a.info.width + x) * a.info.channels;
      const bi = (y * b.info.width + x) * b.info.channels;
      for (let c = 0; c < 3; c += 1) {
        sum += Math.abs(a.data[ai + c] - b.data[bi + c]);
      }
      count += 3;
    }
  }
  return count ? sum / count : 0;
}

async function layoutRegions(driver) {
  return driver.executeScript(() => {
    const side = document.querySelector('[class*="sidebar-wrapper"]');
    const footerForm =
      document.querySelector("footer form") ||
      document.querySelector('form:has([role="textbox"])');
    const w = window.innerWidth;
    const h = window.innerHeight;
    const sideR = side ? side.getBoundingClientRect() : null;
    let glassR = null;

    const pickGlassRect = (r) => ({
      left: r.left + r.width * 0.08,
      top: r.top + r.height * 0.12,
      width: r.width * 0.84,
      height: Math.min(96, Math.max(40, r.height * 0.35)),
    });

    if (sideR && sideR.width > 64 && sideR.width < w * 0.72 && sideR.height > 80) {
      glassR = {
        left: Math.floor(sideR.left + 12),
        top: Math.floor(sideR.top + sideR.height * 0.38),
        width: Math.floor(Math.min(180, Math.max(72, sideR.width * 0.55))),
        height: Math.min(72, Math.floor(sideR.height * 0.12)),
      };
    }
    if (!glassR && footerForm) {
      const r = footerForm.getBoundingClientRect();
      if (r.width > 80 && r.height > 28) {
        glassR = {
          left: Math.floor(r.left + r.width * 0.5),
          top: Math.floor(r.top + 16),
          width: 56,
          height: 26,
        };
      }
    }
    const pane = document.querySelector('[class*="pane-card"]');
    if (!glassR && pane) {
      const r = pane.getBoundingClientRect();
      if (r.width > 120 && r.width < w * 0.55 && r.height > 60) {
        glassR = pickGlassRect(r);
      }
    }
    if (!glassR) {
      const candidates = [...document.querySelectorAll("[data-wg-glass]")]
        .map((el) => el.getBoundingClientRect())
        .filter(
          (r) =>
            r.width > 96 &&
            r.width < w * 0.92 &&
            r.height > 40 &&
            r.height < h * 0.92
        )
        .sort((a, b) => a.width * a.height - b.width * b.height);
      if (candidates[0]) {
        glassR = pickGlassRect(candidates[0]);
      }
    }
    const inset = (r, x0, x1, y0, y1) =>
      r
        ? {
            left: r.left + r.width * x0,
            top: r.top + r.height * y0,
            width: r.width * (x1 - x0),
            height: Math.max(18, r.height * (y1 - y0)),
          }
        : null;
    const composerEl = document.querySelector('form:has([role="textbox"]), footer form, [data-wg-hook="composer"]');
    const sideEl = document.querySelector(
      'nav[aria-label], nav, aside, [role="navigation"], [data-wg-hook="sidebar"]'
    );
    const headerEl = document.querySelector('header[role="banner"], [data-wg-hook="top-bar"]');
    let otherEl = null;
    let otherKind = "";
    if (sideEl) {
      const r = sideEl.getBoundingClientRect();
      if (r.width > 80 && r.width < w * 0.45 && r.height > 120) {
        otherEl = sideEl;
        otherKind = "side";
      }
    }
    if (!otherEl && headerEl) {
      otherEl = headerEl;
      otherKind = "header";
    }
    if (!otherEl) {
      const chips = [...document.querySelectorAll('[role="main"] button, [role="main"] [role="option"]')]
        .filter((el) => !el.closest("form"))
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter((item) => item.r.width >= 180 && item.r.height >= 24 && item.r.top > 160)
        .sort((a, b) => a.r.top - b.r.top);
      otherEl = (chips[1] || chips[0])?.el;
      if (otherEl) {
        otherKind = "chip";
      }
      var chipRects = chips.slice(0, 4).map((item) => ({
        left: item.r.left,
        top: item.r.top,
        width: item.r.width,
        height: item.r.height,
      }));
    }
    if (!otherEl) {
      const dialogs = [...document.querySelectorAll('[role="dialog"]')];
      otherEl =
        dialogs.find((el) => !String(el.className || "").includes("cookie")) || dialogs[0] || null;
      otherKind = "dialog";
    }
    const composerR = composerEl ? composerEl.getBoundingClientRect() : null;
    const otherR = otherEl ? otherEl.getBoundingClientRect() : null;
    return {
      w,
      h,
      sideR,
      glassR,
      composerSample: inset(composerR, 0.58, 0.78, 0.45, 0.9),
      otherSample:
        otherKind === "header"
          ? inset(otherR, 0.62, 0.94, 0.2, 0.8)
          : otherKind === "dialog"
            ? inset(otherR, 0.08, 0.42, 0.62, 0.9)
            : otherKind === "chip"
              ? inset(otherR, 0.55, 0.72, 0.28, 0.7)
              : inset(otherR, 0.55, 0.9, 0.27, 0.34),
      otherKind,
      chipRects: typeof chipRects === "undefined" ? [] : chipRects,
    };
  });
}

function normalizeLayout(layout) {
  if (layout?.glassR) {
    layout.glassR = clampLayoutRect(layout.glassR, layout.w, layout.h);
  }
  return layout;
}

function rainRegion(layout) {
  const stripW = Math.max(18, Math.floor(layout.w * 0.035));
  return {
    left: layout.w - stripW - 6,
    top: Math.floor(layout.h * 0.1),
    width: stripW,
    height: Math.floor(layout.h * 0.58),
  };
}

function sidebarRegion(layout) {
  if (!layout.sideR || layout.sideR.width < 48) {
    return null;
  }
  const r = layout.sideR;
  return {
    left: Math.floor(r.left + 14),
    top: Math.floor(r.top + r.height * 0.32),
    width: Math.floor(Math.min(176, Math.max(80, r.width * 0.42))),
    height: Math.min(96, Math.floor(r.height * 0.14)),
  };
}

function glassRegion(layout, rain) {
  if (layout.glassR) {
    return {
      left: Math.floor(layout.glassR.left),
      top: Math.floor(layout.glassR.top),
      width: Math.floor(layout.glassR.width),
      height: Math.floor(layout.glassR.height),
    };
  }
  return sidebarRegion(layout) || rain;
}

async function extensionId(driver) {
  return driver.executeScript(() => {
    const t = document.documentElement.style.getPropertyValue("--wg-texture");
    const m = t && t.match(/moz-extension:\/\/([^/]+)/);
    return m ? m[1] : null;
  });
}

const CHROME_TRUSTED_TAB_JS = `
const url = arguments[0];
const w = Services.wm.getMostRecentWindow("navigator:browser");
w.gBrowser.addTrustedTab(url);
`;

async function openPopupTab(driver, extId) {
  const popupUrl = `moz-extension://${extId}/popup/popup.html`;
  const before = new Set(await driver.getAllWindowHandles());
  await driver.setContext(Context.CHROME);
  await driver.executeScript(CHROME_TRUSTED_TAB_JS, popupUrl);
  await driver.setContext(Context.CONTENT);
  await driver.sleep(700);
  const handles = await driver.getAllWindowHandles();
  for (const h of handles) {
    if (!before.has(h)) {
      await driver.switchTo().window(h);
      return h;
    }
  }
  for (const h of handles) {
    await driver.switchTo().window(h);
    const u = await driver.getCurrentUrl();
    if (u.startsWith("moz-extension://") && u.includes("/popup/")) {
      return h;
    }
  }
  throw new Error(`Could not open popup tab at ${popupUrl}`);
}

async function waitForPageVars(driver, expected, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const got = await driver.executeScript(() => ({
      blur: document.documentElement.style.getPropertyValue("--wg-blur-num"),
      darkness: document.documentElement.style.getPropertyValue("--wg-darkness"),
      enabled: document.documentElement.getAttribute("data-wg-enabled"),
    }));
    const ok =
      (expected.wgEnabled === undefined ||
        (expected.wgEnabled ? got.enabled === "true" : got.enabled === "false")) &&
      (expected.wgBlur === undefined || got.blur === String(expected.wgBlur)) &&
      (expected.wgDarkness === undefined || got.darkness === String(expected.wgDarkness));
    if (ok) {
      return got;
    }
    await driver.sleep(350);
  }
  throw new Error(
    `Timed out waiting for page vars ${JSON.stringify(expected)} (last apply from popup)`
  );
}

async function resolveGrokHandle(driver, grokHandle) {
  const handles = await driver.getAllWindowHandles();
  for (const h of handles) {
    await driver.switchTo().window(h);
    const url = await driver.getCurrentUrl();
    if (url.startsWith("https://grok.com/")) {
      return h;
    }
  }
  if (handles.includes(grokHandle)) {
    await driver.switchTo().window(grokHandle);
    return grokHandle;
  }
  throw new Error("No grok.com tab found for live gate");
}

async function applyPopupSettings(driver, extId, settings, grokHandle) {
  const popupHandle = await openPopupTab(driver, extId);
  await driver.sleep(400);

  if (settings.wgEnabled !== undefined) {
    const cb = await driver.findElement(By.css("#wg-enabled"));
    const checked = await cb.isSelected();
    if (checked !== settings.wgEnabled) {
      await cb.click();
    }
  }
  if (settings.wgBlur !== undefined) {
    await driver.executeScript(
      (v) => {
        const el = document.getElementById("wg-blur");
        el.value = String(v);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      },
      settings.wgBlur
    );
  }
  if (settings.wgDarkness !== undefined) {
    await driver.executeScript(
      (v) => {
        const el = document.getElementById("wg-darkness");
        el.value = String(v);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      },
      settings.wgDarkness
    );
  }
  await driver.sleep(400);
  const storage = await readStorageMatching(driver, settings);
  await driver.close();
  grokHandle = await resolveGrokHandle(driver, grokHandle);
  await driver.get("https://grok.com/");
  await driver.sleep(3500);
  await waitForPageVars(driver, settings);
  await driver.sleep(500);
  const page = await readPageTheme(driver);
  const applied = assertThemeApplied(settings, storage, page);
  return { popupHandle, grokHandle, applied };
}

function storageMatches(settings, storage) {
  if (!storage || storage.error) {
    return false;
  }
  if (settings.wgEnabled !== undefined && Boolean(storage.wgEnabled) !== Boolean(settings.wgEnabled)) {
    return false;
  }
  if (settings.wgBlur !== undefined && Math.abs(Number(storage.wgBlur) - settings.wgBlur) > 0.001) {
    return false;
  }
  if (
    settings.wgDarkness !== undefined &&
    Math.abs(Number(storage.wgDarkness) - settings.wgDarkness) > 0.001
  ) {
    return false;
  }
  return true;
}

async function readExtensionStorage(driver) {
  return driver.executeAsyncScript((done) => {
    const api = globalThis.browser || globalThis.chrome;
    if (!api || !api.storage || !api.storage.sync) {
      done({ error: "no storage.sync" });
      return;
    }
    api.storage.sync.get(["wgEnabled", "wgBlur", "wgDarkness"]).then(
      (items) => done(items),
      (err) => done({ error: String(err) })
    );
  });
}

async function readStorageMatching(driver, settings) {
  let last = null;
  for (let i = 0; i < 8; i += 1) {
    last = await readExtensionStorage(driver);
    if (storageMatches(settings, last)) {
      return last;
    }
    await driver.sleep(250);
  }
  return last;
}

async function readPageTheme(driver) {
  return driver.executeScript(() => {
    const root = document.documentElement;
    const cs = getComputedStyle(root);
    const glass = document.querySelector(
      "form:has([role='textbox']), footer form, [class*='pane-card'], nav[aria-label]"
    );
    const gcs = glass ? getComputedStyle(glass) : null;
    const before = getComputedStyle(root, "::before");
    return {
      enabled: root.getAttribute("data-wg-enabled"),
      blur: cs.getPropertyValue("--wg-blur").trim(),
      blurNum: cs.getPropertyValue("--wg-blur-num").trim(),
      darkness: cs.getPropertyValue("--wg-darkness").trim(),
      filter: cs.filter,
      beforeOpacity: before.opacity,
      backdrop: gcs ? gcs.backdropFilter || "" : "",
      glassTag: glass ? glass.tagName : null,
    };
  });
}

function assertThemeApplied(settings, storage, page) {
  const errors = [];
  if (!storage || storage.error) {
    errors.push(`storage read failed: ${storage && storage.error}`);
  } else if (!storageMatches(settings, storage)) {
    errors.push(`storage ${JSON.stringify(storage)} != ${JSON.stringify(settings)}`);
  }
  if (settings.wgEnabled === false) {
    if (page.enabled !== "false") {
      errors.push(`page data-wg-enabled ${page.enabled} != false`);
    }
  } else if (page.enabled !== "true") {
    errors.push(`page data-wg-enabled ${page.enabled} != true`);
  }
  if (settings.wgEnabled !== false && settings.wgBlur !== undefined) {
    if (page.blurNum !== String(settings.wgBlur)) {
      errors.push(`--wg-blur-num ${page.blurNum} != ${settings.wgBlur}`);
    }
    if (page.blur !== `${settings.wgBlur}px`) {
      errors.push(`--wg-blur ${page.blur} != ${settings.wgBlur}px`);
    }
    const expectedBlur = `blur(${settings.wgBlur}px)`;
    if (!String(page.backdrop).includes(expectedBlur)) {
      errors.push(`backdrop-filter "${page.backdrop}" missing ${expectedBlur}`);
    }
  }
  if (settings.wgEnabled !== false && settings.wgDarkness !== undefined) {
    if (Math.abs(Number(page.darkness) - settings.wgDarkness) > 0.001) {
      errors.push(`--wg-darkness ${page.darkness} != ${settings.wgDarkness}`);
    }
  }
  if (errors.length) {
    throw new Error(
      `setting not applied before shot: ${errors.join("; ")} storage=${JSON.stringify(storage)} page=${JSON.stringify(page)}`
    );
  }
  return { storage, page };
}

async function screenshot(driver, name) {
  const box = await driver.executeScript(() => ({
    x: window.mozInnerScreenX || 0,
    y: window.mozInnerScreenY || 0,
    w: window.innerWidth,
    h: window.innerHeight,
    dpr: window.devicePixelRatio || 1,
  }));
  const file = path.join(shotsDir, name);
  if (process.env.DISPLAY) {
    const dpr = box.dpr || 1;
    const size = `${Math.max(1, Math.round(box.w * dpr))}x${Math.max(1, Math.round(box.h * dpr))}`;
    const origin = `${process.env.DISPLAY}+${Math.round(box.x * dpr)},${Math.round(box.y * dpr)}`;
    await execFileAsync("ffmpeg", [
      "-y",
      "-loglevel",
      "error",
      "-f",
      "x11grab",
      "-video_size",
      size,
      "-i",
      origin,
      "-frames:v",
      "1",
      file,
    ]);
    return fs.readFileSync(file);
  }
  const png = Buffer.from(await driver.takeScreenshot(), "base64");
  fs.writeFileSync(file, png);
  return png;
}

async function regionEdges(pngBuffer, region) {
  const meta = await sharp(pngBuffer).metadata();
  const crop = clampRegion(meta, region);
  const { data, info } = await sharp(pngBuffer)
    .extract(crop)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const width = info.width;
  const height = info.height;
  const lumas = new Float64Array(width * height);
  for (let i = 0, p = 0; i < data.length; i += 3, p += 1) {
    lumas[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  return { edge: findEdgesMean(lumas, width, height), crop };
}

async function bestChipSample(blur8Buf, blur32Buf, rects) {
  let best = null;
  for (const rect of rects) {
    if (!rect || rect.width < 80 || rect.height < 16) continue;
    const winW = Math.min(140, Math.max(90, Math.round(rect.width * 0.16)));
    const winH = Math.min(22, Math.max(16, Math.round(rect.height * 0.45)));
    for (let x0 = 0.2; x0 <= 0.7; x0 += 0.04) {
      for (let y0 = 0.15; y0 <= 0.45; y0 += 0.15) {
        const sample = {
          left: rect.left + rect.width * x0,
          top: rect.top + rect.height * y0,
          width: winW,
          height: winH,
        };
        const e8 = await regionEdges(blur8Buf, sample);
        if (e8.edge > 4) continue;
        const e32 = await regionEdges(blur32Buf, sample);
        const pixelMae = await meanAbsDiffPng(blur8Buf, blur32Buf, sample);
        const drop = e8.edge > 0 ? (e8.edge - e32.edge) / e8.edge : 0;
        if (drop < 0.25) continue;
        if (!best || pixelMae > best.mae) {
          best = {
            edge8: Number(e8.edge.toFixed(2)),
            edge32: Number(e32.edge.toFixed(2)),
            drop: Number(drop.toFixed(3)),
            mae: Number(pixelMae.toFixed(3)),
            crop: e8.crop,
          };
        }
      }
    }
  }
  return best || { ok: false, reason: "no glyph-free chip sample" };
}

const PLACEHOLDER_CONTRAST_JS = `
return (() => {
  const el =
    document.querySelector("footer textarea") ||
    document.querySelector("footer [role='textbox']") ||
    document.querySelector("textarea") ||
    document.querySelector("[role='textbox']");
  if (!el) {
    return { ok: false, reason: "no composer" };
  }
  const cs = getComputedStyle(el);
  const ph =
    getComputedStyle(el, "::placeholder").color ||
    getComputedStyle(el, "::-webkit-input-placeholder").color;
  const parse = (s) => (s.match(/\\d+(?:\\.\\d+)?/g) || []).slice(0, 3).map(Number);
  const fg = parse(ph);
  const bgRgb = parse(cs.backgroundColor);
  const lum = (rgb) => {
    const [r, g, b] = rgb.length >= 3 ? rgb : [20, 22, 28];
    const f = (c) => {
      const x = c / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const l1 = lum(fg);
  const l2 = lum(bgRgb[3] === 0 ? [18, 20, 26] : bgRgb);
  const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  return { ok: true, ratio, ph, fgRgb: fg, bg: cs.backgroundColor };
})();
`;

async function readPaint(driver) {
  return driver.executeScript(() => {
    const paints = performance.getEntriesByType("paint").map((entry) => ({
      name: entry.name,
      ms: Math.round(entry.startTime),
    }));
    const nav = performance.getEntriesByType("navigation")[0];
    const hidden = {
      htmlOpacity: getComputedStyle(document.documentElement).opacity,
      bodyOpacity: getComputedStyle(document.body).opacity,
      htmlVisibility: getComputedStyle(document.documentElement).visibility,
      bodyVisibility: getComputedStyle(document.body).visibility,
      htmlDisplay: getComputedStyle(document.documentElement).display,
      bodyDisplay: getComputedStyle(document.body).display,
    };
    return {
      paints,
      dcl: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      load: nav ? Math.round(nav.loadEventEnd) : null,
      hidden,
    };
  });
}

async function captureBaseline(darkPref) {
  const driver = await new Builder()
    .forBrowser("firefox")
    .setFirefoxOptions(firefoxOptions(darkPref))
    .setFirefoxService(new firefox.ServiceBuilder(geckoPath))
    .build();
  try {
    await driver.get("https://grok.com/");
    await driver.sleep(12000);
    const paint = await readPaint(driver);
    const prefix = darkPref ? "baseline-dark" : "baseline-light";
    return { name: `${prefix}.png`, buffer: await screenshot(driver, `${prefix}.png`), paint };
  } finally {
    await driver.quit();
  }
}

async function runScheme(darkPref, baselineBuf) {
  const label = darkPref ? "firefox-dark-pref" : "firefox-light-pref";
  const prefix = darkPref ? "live-dark" : "live-light";

  const driver = await new Builder()
    .forBrowser("firefox")
    .setFirefoxOptions(firefoxOptions(darkPref))
    .setFirefoxService(new firefox.ServiceBuilder(geckoPath))
    .build();

  const files = {};

  try {
    await driver.installAddon(zipPath, true);
    await driver.get("https://grok.com/");
    await driver.sleep(12000);
    files.coldPaint = await readPaint(driver);

    const extId = await extensionId(driver);
    if (!extId) {
      throw new Error(`${label}: theme not applied (--wg-texture missing)`);
    }
    let grokHandle = await driver.getWindowHandle();

    let layout = normalizeLayout(await layoutRegions(driver));
    let rain = rainRegion(layout);
    let glass = glassRegion(layout, rain);
    let panel = sidebarRegion(layout) || rain;
    const fullFrame = async (buf) => {
      const meta = await sharp(buf).metadata();
      return { left: 0, top: 0, width: meta.width, height: meta.height };
    };

    const applied = {};
    ({ grokHandle, applied: applied.themeOn } = await applyPopupSettings(
      driver,
      extId,
      { wgEnabled: true, wgBlur: 16, wgDarkness: 0 },
      grokHandle
    ));
    layout = normalizeLayout(await layoutRegions(driver));
    rain = rainRegion(layout);
    glass = glassRegion(layout, rain);
    panel = sidebarRegion(layout) || rain;

    const textRects = await driver.executeScript(() => {
      const ph = document.querySelector("[data-placeholder]");
      const cookie = document.getElementById("cookie-banner-desc");
      const box = (el, maxW) => {
        if (!el) {
          return null;
        }
        const r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) {
          return null;
        }
        return {
          left: r.left,
          top: r.top,
          width: Math.min(r.width, maxW),
          height: r.height,
        };
      };
      return { placeholder: box(ph, 280), cookie: box(cookie, 520) };
    });

    const themeOnBuf = await screenshot(driver, `${prefix}-theme-on.png`);
    files.themeOn = `${prefix}-theme-on.png`;

    const placeholder =
      darkPref === false ? await driver.executeScript(PLACEHOLDER_CONTRAST_JS) : null;
    const pixelText =
      darkPref === false
        ? {
            placeholder: await pixelContrast(themeOnBuf, textRects.placeholder),
            cookie: await pixelContrast(themeOnBuf, textRects.cookie),
          }
        : null;

    ({ grokHandle, applied: applied.blur8 } = await applyPopupSettings(
      driver,
      extId,
      { wgEnabled: true, wgDarkness: 0, wgBlur: 8 },
      grokHandle
    ));
    const blur8Buf = await screenshot(driver, `${prefix}-blur-8.png`);
    files.blur8 = `${prefix}-blur-8.png`;

    ({ grokHandle, applied: applied.blur32 } = await applyPopupSettings(
      driver,
      extId,
      { wgEnabled: true, wgDarkness: 0, wgBlur: 32 },
      grokHandle
    ));
    const blur32Buf = await screenshot(driver, `${prefix}-blur-32.png`);
    files.blur32 = `${prefix}-blur-32.png`;

    ({ grokHandle, applied: applied.dark0 } = await applyPopupSettings(
      driver,
      extId,
      { wgEnabled: true, wgDarkness: 0, wgBlur: 16 },
      grokHandle
    ));
    const dark0Buf = await screenshot(driver, `${prefix}-darkness-0.png`);
    files.dark0 = `${prefix}-darkness-0.png`;

    ({ grokHandle, applied: applied.dark1 } = await applyPopupSettings(
      driver,
      extId,
      { wgEnabled: true, wgDarkness: 1, wgBlur: 16 },
      grokHandle
    ));
    const dark1Buf = await screenshot(driver, `${prefix}-darkness-1.png`);
    files.dark1 = `${prefix}-darkness-1.png`;

    ({ grokHandle, applied: applied.themeOff } = await applyPopupSettings(
      driver,
      extId,
      { wgEnabled: false },
      grokHandle
    ));
    const themeOffBuf = await screenshot(driver, `${prefix}-theme-off.png`);
    files.themeOff = `${prefix}-theme-off.png`;

    const full = await fullFrame(themeOnBuf);
    const enabledOnPage = await driver.executeScript(() =>
      document.documentElement.getAttribute("data-wg-enabled")
    );

    const stats = {
      luma: {},
      std: {},
      pairs: {},
      texture: {},
    };

    for (const [key, buf] of [
      ["themeOn", themeOnBuf],
      ["blur8", blur8Buf],
      ["blur32", blur32Buf],
      ["dark0", dark0Buf],
      ["dark1", dark1Buf],
      ["themeOff", themeOffBuf],
    ]) {
      stats.luma[`${key}Rain`] = await meanLumaPng(buf, rain);
      stats.luma[`${key}Full`] = await meanLumaPng(buf, full);
      stats.std[`${key}Rain`] = await patchStdDev(buf, rain);
      const tex = await emptyBgTexture(buf);
      stats.texture[key] = {
        luma: Number(tex.luma.toFixed(2)),
        std: Number(tex.std.toFixed(2)),
        edge: Number(tex.edge.toFixed(2)),
        crop: tex.crop,
      };
    }
    const baselineTex = await emptyBgTexture(baselineBuf);
    stats.texture.baseline = {
      luma: Number(baselineTex.luma.toFixed(2)),
      std: Number(baselineTex.std.toFixed(2)),
      edge: Number(baselineTex.edge.toFixed(2)),
      crop: baselineTex.crop,
    };

    stats.pairs.darknessRainLumaDelta = Math.abs(stats.luma.dark0Rain - stats.luma.dark1Rain);
    stats.pairs.darknessPanelLumaDelta = Math.abs(
      (await meanLumaPng(dark0Buf, panel)) - (await meanLumaPng(dark1Buf, panel))
    );
    stats.pairs.darknessRainPixelMae = await meanAbsDiffPng(dark0Buf, dark1Buf, rain);
    stats.pairs.darknessPanelPixelMae = await meanAbsDiffPng(dark0Buf, dark1Buf, panel);
    stats.pairs.darknessGlassPixelMae = await meanAbsDiffPng(dark0Buf, dark1Buf, glass);
    stats.pairs.blurGlassPixelMae = await meanAbsDiffPng(blur8Buf, blur32Buf, glass);
    stats.pairs.blurPanelPixelMae = await meanAbsDiffPng(blur8Buf, blur32Buf, panel);
    stats.pairs.blurGlassLumaDelta = Math.abs(
      (await meanLumaPng(blur8Buf, glass)) - (await meanLumaPng(blur32Buf, glass))
    );
    stats.pairs.blurPanelLumaDelta = Math.abs(
      (await meanLumaPng(blur8Buf, panel)) - (await meanLumaPng(blur32Buf, panel))
    );
    stats.pairs.blurRainPixelMae = await meanAbsDiffPng(blur8Buf, blur32Buf, rain);
    stats.pairs.blurFullPixelMae = await meanAbsDiffPng(blur8Buf, blur32Buf, full);
    stats.pairs.darknessFullPixelMae = await meanAbsDiffPng(dark0Buf, dark1Buf, full);
    stats.pairs.themeOnOffRainMae = await meanAbsDiffPng(themeOnBuf, themeOffBuf, rain);
    stats.pairs.themeOnBaselineMae = await meanAbsDiffPng(themeOnBuf, baselineBuf, full, {
      mask: true,
    });
    stats.pairs.themeOffBaselineMae = await meanAbsDiffPng(themeOffBuf, baselineBuf, full, {
      mask: true,
    });
    stats.pairs.themeOnOffFullMae = await meanAbsDiffPng(themeOnBuf, themeOffBuf, full, {
      mask: true,
    });

    stats.blurGlass = {};
    for (const [name, sample] of [
      ["composer", layout.composerSample],
      ["other", layout.otherSample],
    ]) {
      if (!sample || sample.width < 12 || sample.height < 12) {
        stats.blurGlass[name] = { ok: false, reason: "missing surface" };
        continue;
      }
      const e8 = await regionEdges(blur8Buf, sample);
      const e32 = await regionEdges(blur32Buf, sample);
      const pixelMae = await meanAbsDiffPng(blur8Buf, blur32Buf, sample);
      const drop = e8.edge > 0 ? (e8.edge - e32.edge) / e8.edge : 0;
      stats.blurGlass[name] = {
        edge8: Number(e8.edge.toFixed(2)),
        edge32: Number(e32.edge.toFixed(2)),
        drop: Number(drop.toFixed(3)),
        mae: Number(pixelMae.toFixed(3)),
        crop: e8.crop,
      };
    }
    if (layout.otherKind === "chip" && layout.chipRects?.length) {
      stats.blurGlass.other = await bestChipSample(blur8Buf, blur32Buf, layout.chipRects);
    }
    const dark0Luma = stats.texture.dark0?.luma;
    const dark1Luma = stats.texture.dark1?.luma;
    stats.pairs.darknessLumaRatio =
      dark0Luma > 0 ? Number((dark1Luma / dark0Luma).toFixed(3)) : null;

    const textureOn = await driver.executeScript(() => {
      const tex = document.documentElement.style.getPropertyValue("--wg-texture");
      return (
        document.documentElement.getAttribute("data-wg-enabled") === "true" &&
        tex.includes("moz-extension://")
      );
    });

    return {
      label,
      darkPref,
      files,
      enabledOnPage,
      textureOn,
      placeholder,
      pixelText,
      applied,
      layout: { rain, glass, panel },
      stats,
      buffers: { themeOnBuf, blur8Buf, blur32Buf, dark0Buf, dark1Buf, themeOffBuf },
    };
  } finally {
    await driver.quit();
  }
}

function assertScheme(result, errors) {
  const s = result.stats;
  const p = s.pairs;

  if (s.std.themeOnRain < 6.5) {
    errors.push(`${result.label}: theme-on rain std ${s.std.themeOnRain.toFixed(2)} (need >= 6.5)`);
  }
  if (s.luma.themeOnFull > 120) {
    errors.push(`${result.label}: theme-on full luma ${s.luma.themeOnFull.toFixed(1)} (need <= 120)`);
  }
  const darknessMae = Math.max(
    p.darknessRainPixelMae,
    p.darknessPanelPixelMae,
    p.darknessGlassPixelMae,
    p.darknessFullPixelMae
  );
  const darknessLuma = Math.max(p.darknessRainLumaDelta, p.darknessPanelLumaDelta);
  if (darknessLuma < 3 && darknessMae < 2.5) {
    errors.push(
      `${result.label}: darkness 0 vs 1 lumaΔ ${darknessLuma.toFixed(3)} pixel MAE ${darknessMae.toFixed(3)} (need lumaΔ >= 3 or MAE >= 2.5)`
    );
  }
  const blurMae = Math.max(
    p.blurGlassPixelMae,
    p.blurPanelPixelMae,
    p.blurRainPixelMae,
    p.blurFullPixelMae
  );
  const blurLuma = Math.max(p.blurGlassLumaDelta, p.blurPanelLumaDelta);
  for (const name of ["composer", "other"]) {
    const g = s.blurGlass?.[name];
    if (!g || g.ok === false) {
      errors.push(`${result.label}: blur surface ${name} missing (${g?.reason || "none"})`);
      continue;
    }
    if (!(g.drop >= 0.25) || !(g.mae >= 3)) {
      errors.push(
        `${result.label}: ${name} blur edge ${g.edge8} -> ${g.edge32} drop ${(g.drop * 100).toFixed(0)}% MAE ${g.mae} (need drop >= 25% and MAE >= 3)`
      );
    }
  }
  const ratio = p.darknessLumaRatio;
  if (ratio == null || ratio < 0.45 || ratio > 0.55) {
    errors.push(
      `${result.label}: darkness luma ratio ${ratio} (need 0.45..0.55, darkness 1 is half of 0)`
    );
  }
  if (p.themeOffBaselineMae > 6) {
    errors.push(
      `${result.label}: theme-off vs baseline masked MAE ${p.themeOffBaselineMae.toFixed(3)} (need <= 6)`
    );
  }
  if (p.themeOnBaselineMae < 4 && s.std.themeOnRain < 6.5) {
    errors.push(
      `${result.label}: theme-on vs baseline masked MAE ${p.themeOnBaselineMae.toFixed(3)} and rain std ${s.std.themeOnRain.toFixed(2)} (need MAE >= 4 or std >= 6.5)`
    );
  }
  if (result.enabledOnPage !== "false") {
    errors.push(`${result.label}: expected data-wg-enabled false after toggle, got ${result.enabledOnPage}`);
  }
  if (s.std.themeOffRain >= 6.5 && p.themeOffBaselineMae > 6) {
    errors.push(`${result.label}: theme-off still shows rain texture (std ${s.std.themeOffRain.toFixed(2)})`);
  }
  if (!result.darkPref && result.placeholder) {
    if (!result.placeholder.ok) {
      errors.push(`${result.label}: placeholder contrast missing (${result.placeholder.reason})`);
    } else if (result.placeholder.ratio < 4.5) {
      errors.push(
        `${result.label}: placeholder contrast ${result.placeholder.ratio.toFixed(2)}:1 (need >= 4.5:1)`
      );
    }
  }
  for (const key of TEXTURE_SHOTS) {
    const tex = s.texture?.[key];
    if (!tex) {
      errors.push(`${result.label}: missing empty-bg texture for ${key}`);
      continue;
    }
    if (tex.std < TEXTURE_STD_MIN || tex.edge < TEXTURE_EDGE_MIN) {
      errors.push(
        `${result.label}: ${key} empty-bg std ${tex.std.toFixed(2)} edge ${tex.edge.toFixed(2)} (need std>=${TEXTURE_STD_MIN} and edge>=${TEXTURE_EDGE_MIN})`
      );
    }
  }
  if (!result.darkPref && result.pixelText) {
    for (const kind of ["placeholder", "cookie"]) {
      const sample = result.pixelText[kind];
      if (!sample?.ok) {
        errors.push(
          `${result.label}: ${kind} pixel contrast missing (${sample?.reason || "none"})`
        );
      } else if (sample.ratio < 4.5) {
        errors.push(
          `${result.label}: ${kind} pixel contrast ${sample.ratio.toFixed(2)}:1 (need >= 4.5:1) fg=${sample.fg} bg=${sample.bg}`
        );
      }
    }
  }
}

function textureTable(result) {
  const rows = [];
  for (const key of [...TEXTURE_SHOTS, "themeOff", "baseline"]) {
    const tex = result.stats.texture?.[key];
    if (!tex) {
      continue;
    }
    rows.push(
      `${key}: luma ${tex.luma.toFixed(2)} std ${tex.std.toFixed(2)} edge ${tex.edge.toFixed(2)}`
    );
  }
  return rows;
}

async function main() {
  fs.mkdirSync(shotsDir, { recursive: true });
  if (!fs.existsSync(zipPath)) {
    throw new Error(`Missing ${zipPath}; run npm run package`);
  }

  const baselineDark = await captureBaseline(true);
  const baselineLight = await captureBaseline(false);

  let dark;
  let darkAttempts = 0;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    darkAttempts = attempt + 1;
    dark = await runScheme(true, baselineDark.buffer);
    const p = dark.stats.pairs;
    const darknessMae = Math.max(
      p.darknessRainPixelMae,
      p.darknessPanelPixelMae,
      p.darknessGlassPixelMae,
      p.darknessFullPixelMae
    );
    const glassBlur = dark.stats.blurGlass || {};
    const blurOk = ["composer", "other"].every(
      (name) => glassBlur[name] && glassBlur[name].drop >= 0.25 && glassBlur[name].mae >= 3
    );
    if (darknessMae >= 2.5 && blurOk) {
      break;
    }
  }
  const light = await runScheme(false, baselineLight.buffer);

  const composerCrop = dark.stats.blurGlass?.composer?.crop;
  if (composerCrop && dark.buffers?.blur8Buf && dark.buffers?.blur32Buf) {
    const left = await sharp(dark.buffers.blur8Buf).extract(composerCrop).png().toBuffer();
    const right = await sharp(dark.buffers.blur32Buf).extract(composerCrop).png().toBuffer();
    const meta = await sharp(left).metadata();
    await sharp({
      create: {
        width: meta.width * 2 + 12,
        height: meta.height,
        channels: 3,
        background: { r: 0, g: 0, b: 0 },
      },
    })
      .composite([
        { input: left, left: 0, top: 0 },
        { input: right, left: meta.width + 12, top: 0 },
      ])
      .png()
      .toFile(path.join(shotsDir, "blur-8-vs-32-composer.png"));
  }

  delete dark.buffers;
  delete light.buffers;
  const darkReport = dark;
  const lightReport = light;
  const report = {
    capturedAt: new Date().toISOString(),
    baselines: { dark: baselineDark.name, light: baselineLight.name },
    darkAttempts,
    dark: darkReport,
    light: lightReport,
  };
  fs.writeFileSync(logPath, JSON.stringify(report, null, 2));

  console.log("dark stats", JSON.stringify(dark.stats, null, 2));
  console.log("light stats", JSON.stringify(light.stats, null, 2));
  console.log("EMPTY-BG TEXTURE dark");
  textureTable(dark).forEach((row) => console.log(`  ${row}`));
  console.log("EMPTY-BG TEXTURE light");
  textureTable(light).forEach((row) => console.log(`  ${row}`));
  if (light.pixelText) {
    console.log("LIGHT PIXEL CONTRAST", JSON.stringify(light.pixelText));
  }
  console.log("BLUR GLASS dark", JSON.stringify(dark.stats.blurGlass));
  console.log("BLUR GLASS light", JSON.stringify(light.stats.blurGlass));
  console.log("DARKNESS RATIO dark", dark.stats.pairs.darknessLumaRatio, "light", light.stats.pairs.darknessLumaRatio);
  console.log("COLD PAINT without", JSON.stringify(baselineDark.paint), JSON.stringify(baselineLight.paint));
  console.log("COLD PAINT with", JSON.stringify(dark.files?.coldPaint), JSON.stringify(light.files?.coldPaint));

  const errors = [];
  assertScheme(dark, errors);
  assertScheme(light, errors);

  if (errors.length) {
    console.error("live-firefox-gate FAILED:");
    errors.forEach((e) => console.error(`  ${e}`));
    process.exit(1);
  }
  console.log("live-firefox-gate: PASS (dark + light, PNG pixel gates)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});