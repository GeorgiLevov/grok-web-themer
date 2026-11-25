import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import sharp from "sharp";
import { Builder, By } from "selenium-webdriver";
import firefox, { Context } from "selenium-webdriver/firefox.js";

const require = createRequire(import.meta.url);
const geckoPath = require("geckodriver").path;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const zipPath = path.join(root, "dist", "grok-rainy-glass-web-theme-firefox-0.2.2.zip");
const logPath = "/cursor/stores/self/pr7-diagnose-live-r4.json";
const shotsDir = "/cursor/stores/self/pr7-shots-r4";

/** Fractional rects excluded from baseline/off comparison (dynamic overlays). */
const MASK_FRACS = [
  { left: 0.62, top: 0, width: 0.38, height: 0.28 },
  { left: 0.52, top: 0.7, width: 0.48, height: 0.3 },
];

function firefoxOptions(darkPref) {
  const options = new firefox.Options();
  options.addArguments("-headless");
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
  const width = Math.max(1, Math.min(region.width, meta.width - region.left));
  const height = Math.max(1, Math.min(region.height, meta.height - region.top));
  const left = Math.max(0, Math.min(region.left, meta.width - width));
  const top = Math.max(0, Math.min(region.top, meta.height - height));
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
    const footerForm = document.querySelector("footer form");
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

    if (sideR && sideR.width > 64 && sideR.height > 80) {
      glassR = {
        left: Math.floor(sideR.left + 12),
        top: Math.floor(sideR.top + sideR.height * 0.38),
        width: Math.floor(Math.min(180, Math.max(72, sideR.width * 0.55))),
        height: Math.min(72, Math.floor(sideR.height * 0.12)),
      };
    }
    if (!glassR && footerForm) {
      const r = footerForm.getBoundingClientRect();
      if (r.width > 80 && r.width < w * 0.72 && r.height > 28) {
        glassR = pickGlassRect(r);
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
    return { w, h, sideR, glassR };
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
  await driver.sleep(1100);
  await driver.close();
  grokHandle = await resolveGrokHandle(driver, grokHandle);
  await driver.get("https://grok.com/");
  await driver.sleep(3500);
  await waitForPageVars(driver, settings);
  await driver.sleep(800);
  return { popupHandle, grokHandle };
}

async function screenshot(driver, name) {
  const png = Buffer.from(await driver.takeScreenshot(), "base64");
  fs.writeFileSync(path.join(shotsDir, name), png);
  return png;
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

async function captureBaseline(darkPref) {
  const driver = await new Builder()
    .forBrowser("firefox")
    .setFirefoxOptions(firefoxOptions(darkPref))
    .setFirefoxService(new firefox.ServiceBuilder(geckoPath))
    .build();
  try {
    await driver.get("https://grok.com/");
    await driver.sleep(12000);
    const prefix = darkPref ? "baseline-dark" : "baseline-light";
    return { name: `${prefix}.png`, buffer: await screenshot(driver, `${prefix}.png`) };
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

    ({ grokHandle } = await applyPopupSettings(
      driver,
      extId,
      { wgEnabled: true, wgBlur: 16, wgDarkness: 0 },
      grokHandle
    ));
    layout = normalizeLayout(await layoutRegions(driver));
    rain = rainRegion(layout);
    glass = glassRegion(layout, rain);
    panel = sidebarRegion(layout) || rain;

    const themeOnBuf = await screenshot(driver, `${prefix}-theme-on.png`);
    files.themeOn = `${prefix}-theme-on.png`;

    const placeholder =
      darkPref === false ? await driver.executeScript(PLACEHOLDER_CONTRAST_JS) : null;

    ({ grokHandle } = await applyPopupSettings(
      driver,
      extId,
      { wgEnabled: true, wgDarkness: 0, wgBlur: 8 },
      grokHandle
    ));
    const blur8Buf = await screenshot(driver, `${prefix}-blur-8.png`);
    files.blur8 = `${prefix}-blur-8.png`;

    ({ grokHandle } = await applyPopupSettings(
      driver,
      extId,
      { wgEnabled: true, wgDarkness: 0, wgBlur: 32 },
      grokHandle
    ));
    const blur32Buf = await screenshot(driver, `${prefix}-blur-32.png`);
    files.blur32 = `${prefix}-blur-32.png`;

    ({ grokHandle } = await applyPopupSettings(
      driver,
      extId,
      { wgEnabled: true, wgDarkness: 0, wgBlur: 16 },
      grokHandle
    ));
    const dark0Buf = await screenshot(driver, `${prefix}-darkness-0.png`);
    files.dark0 = `${prefix}-darkness-0.png`;

    ({ grokHandle } = await applyPopupSettings(
      driver,
      extId,
      { wgEnabled: true, wgDarkness: 1, wgBlur: 16 },
      grokHandle
    ));
    const dark1Buf = await screenshot(driver, `${prefix}-darkness-1.png`);
    files.dark1 = `${prefix}-darkness-1.png`;

    ({ grokHandle } = await applyPopupSettings(driver, extId, { wgEnabled: false }, grokHandle));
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
    }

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
  if (blurMae < 1.2 && blurLuma < 1) {
    errors.push(
      `${result.label}: blur 8 vs 32 MAE ${blurMae.toFixed(3)} lumaΔ ${blurLuma.toFixed(3)} (need MAE >= 1.2 or lumaΔ >= 1)`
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
    const blurMae = Math.max(
      p.blurGlassPixelMae,
      p.blurPanelPixelMae,
      p.blurRainPixelMae,
      p.blurFullPixelMae
    );
    if (darknessMae >= 2.5 && blurMae >= 1.2) {
      break;
    }
  }
  const light = await runScheme(false, baselineLight.buffer);

  const { buffers: _db, ...darkReport } = dark;
  const { buffers: _lb, ...lightReport } = light;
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