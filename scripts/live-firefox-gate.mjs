import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import sharp from "sharp";
import { Builder } from "selenium-webdriver";
import firefox from "selenium-webdriver/firefox.js";

const require = createRequire(import.meta.url);
const geckoPath = require("geckodriver").path;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const zipPath = path.join(root, "dist", "grok-rainy-glass-web-theme-firefox-0.2.2.zip");
const logPath = "/cursor/stores/self/pr7-diagnose-live-r3.json";
const shotsDir = "/cursor/stores/self/pr7-shots-r3";

const METRICS_JS = `
const done = arguments[arguments.length - 1];
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(12000);
  const html = document.documentElement;
  html.classList.add("dark");
  html.classList.remove("light");
  const w = window.innerWidth;
  const h = window.innerHeight;
  const center = document.elementFromPoint(Math.floor(w/2), Math.floor(h/2));
  const h1 = document.querySelector('[role="main"] h1') || document.querySelector("h1");
  const glassEl =
    document.querySelector('[class*="sidebar-wrapper"]') ||
    document.querySelector("footer form") ||
    document.querySelector('form[role="search"]');
  const pick = (el) =>
    el ? { tag: el.tagName, role: el.getAttribute("role"), class: String(el.className || "").slice(0, 60) } : null;
  const contrast = (fg, bg) => {
    const lum = (rgb) => {
      const [r, g, b] = rgb.map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const l1 = lum(fg);
    const l2 = lum(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  let headlineContrast = null;
  if (h1) {
    const cs = getComputedStyle(h1);
    const fg = cs.color.match(/\\d+/g)?.map(Number) ?? [0, 0, 0];
    headlineContrast = contrast(fg, [20, 22, 28]);
  }
  const rainBefore = getComputedStyle(html, "::before");
  const glassCs = glassEl ? getComputedStyle(glassEl) : null;
  done({
    center: pick(center),
    htmlClass: html.className,
    bodyBg: getComputedStyle(document.body).backgroundColor,
    htmlBg: getComputedStyle(html).backgroundColor,
    wgDarkness: html.style.getPropertyValue("--wg-darkness") || getComputedStyle(html).getPropertyValue("--wg-darkness"),
    wgOverlay: html.style.getPropertyValue("--wg-rain-overlay") || getComputedStyle(html).getPropertyValue("--wg-rain-overlay"),
    wgBlur: html.style.getPropertyValue("--wg-blur") || getComputedStyle(html).getPropertyValue("--wg-blur"),
    rainBeforeOpacity: rainBefore.opacity,
    rainBeforeZ: rainBefore.zIndex,
    glassBackdrop: glassCs ? glassCs.backdropFilter || glassCs.webkitBackdropFilter : null,
    headlineContrast,
  });
})();
`;

const READ_STYLE_JS = `
return (() => {
  const html = document.documentElement;
  const cs = getComputedStyle(html);
  const glassEl =
    document.querySelector('[class*="sidebar-wrapper"]') ||
    document.querySelector("footer form") ||
    document.querySelector('form[role="search"]');
  const rainBefore = getComputedStyle(html, "::before");
  const glassCs = glassEl ? getComputedStyle(glassEl) : null;
  return {
    darkness: cs.getPropertyValue("--wg-darkness").trim(),
    overlay: cs.getPropertyValue("--wg-rain-overlay").trim(),
    blur: cs.getPropertyValue("--wg-blur").trim(),
    rainBeforeOpacity: rainBefore.opacity,
    glassBackdrop: glassCs ? glassCs.backdropFilter || glassCs.webkitBackdropFilter : "",
  };
})();
`;

function clampRegion(meta, region) {
  const width = Math.max(1, Math.min(region.width, meta.width - region.left));
  const height = Math.max(1, Math.min(region.height, meta.height - region.top));
  const left = Math.max(0, Math.min(region.left, meta.width - width));
  const top = Math.max(0, Math.min(region.top, meta.height - height));
  return { left, top, width, height };
}

async function meanLumaPng(pngBuffer, region) {
  const meta = await sharp(pngBuffer).metadata();
  const crop = clampRegion(meta, region);
  const { data, info } = await sharp(pngBuffer)
    .extract(crop)
    .raw()
    .toBuffer({ resolveWithObject: true });
  let sum = 0;
  const n = info.width * info.height;
  for (let i = 0; i < data.length; i += info.channels) {
    sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  }
  return sum / n;
}

async function patchStdDev(pngBuffer, region) {
  const meta = await sharp(pngBuffer).metadata();
  const crop = clampRegion(meta, region);
  const { data } = await sharp(pngBuffer).extract(crop).greyscale().raw().toBuffer({ resolveWithObject: true });
  const n = data.length;
  let mean = 0;
  for (const v of data) {
    mean += v;
  }
  mean /= n;
  let varSum = 0;
  for (const v of data) {
    varSum += (v - mean) ** 2;
  }
  return Math.sqrt(varSum / n);
}

async function extensionId(driver) {
  return driver.executeScript(() => {
    const t = document.documentElement.style.getPropertyValue("--wg-texture");
    const m = t && t.match(/moz-extension:\/\/([^/]+)/);
    return m ? m[1] : null;
  });
}

async function syncPrefs(driver, prefs) {
  await driver.executeAsyncScript(
    function (payload, done) {
      const detail = { wgSchema: 2, wgEnabled: true, ...payload };
      let finished = false;
      const doneOnce = (err) => {
        if (finished) {
          return;
        }
        finished = true;
        window.removeEventListener("wg-gate-sync-ack", onCustomAck);
        window.removeEventListener("message", onMessage);
        done(err);
      };
      const onCustomAck = () => doneOnce(null);
      const onMessage = (ev) => {
        if (ev.source === window && ev.data && ev.data.type === "wg-gate-sync-ack") {
          doneOnce(null);
        }
      };
      window.addEventListener("wg-gate-sync-ack", onCustomAck, { once: true });
      window.addEventListener("message", onMessage);
      window.postMessage({ type: "wg-gate-sync", detail }, "*");
      try {
        document.documentElement.setAttribute(
          "data-wg-gate-payload",
          JSON.stringify(detail)
        );
      } catch (e) {
        /* attribute path is primary on live grok */
      }
      setTimeout(() => doneOnce("wg-gate-sync timeout"), 8000);
    },
    prefs
  );
  await driver.sleep(1200);
}

async function screenshot(driver, name) {
  const png = Buffer.from(await driver.takeScreenshot(), "base64");
  const out = path.join(shotsDir, name);
  fs.writeFileSync(out, png);
  return png;
}

async function runScheme(label, darkPref) {
  const options = new firefox.Options();
  options.addArguments("-headless");
  options.setPreference("xpinstall.signatures.required", false);
  options.setPreference("ui.systemUsesDarkTheme", darkPref ? 1 : 0);
  options.setPreference("layout.css.prefers-color-scheme.content-override", darkPref ? 0 : 1);

  const driver = await new Builder()
    .forBrowser("firefox")
    .setFirefoxOptions(options)
    .setFirefoxService(new firefox.ServiceBuilder(geckoPath))
    .build();

  try {
    await driver.installAddon(zipPath, true);
    await driver.get("https://grok.com/");
    await driver.sleep(12000);
    const extId = await extensionId(driver);
    if (!extId) {
      throw new Error(`${label}: could not resolve extension id`);
    }
    const probe = await driver.executeAsyncScript(METRICS_JS);

    const vp = await driver.executeScript(() => ({
      w: window.innerWidth,
      h: window.innerHeight,
    }));
    const layout = await driver.executeScript(() => {
      const side = document.querySelector('[class*="sidebar-wrapper"]');
      const main = document.querySelector('[role="main"]') || document.querySelector("main");
      const sideR = side ? side.getBoundingClientRect() : null;
      const mainR = main ? main.getBoundingClientRect() : null;
      let glassR = null;
      const candidates = [
        ...document.querySelectorAll(
          '[class*="sidebar-wrapper"], footer form, [role="search"], form[role="search"]'
        ),
      ];
      for (const el of candidates) {
        const cs = getComputedStyle(el);
        const bf = cs.backdropFilter || cs.webkitBackdropFilter || "";
        if (!bf.includes("blur")) {
          continue;
        }
        const r = el.getBoundingClientRect();
        if (r.width > 72 && r.height > 36) {
          glassR = {
            left: r.left + r.width * 0.2,
            top: r.top + r.height * 0.2,
            width: r.width * 0.55,
            height: r.height * 0.45,
          };
          break;
        }
      }
      const w = window.innerWidth;
      const h = window.innerHeight;
      return { w, h, sideR, mainR, glassR };
    });
    const rainRegion = {
      left: Math.max(
        4,
        Math.floor(
          (layout.sideR ? layout.sideR.right + 8 : layout.w * 0.14)
        )
      ),
      top: Math.floor(layout.h * 0.12),
      width: Math.floor(layout.w * 0.16),
      height: Math.floor(layout.h * 0.42),
    };
    const glassRegion = layout.glassR
      ? {
          left: Math.floor(layout.glassR.left),
          top: Math.floor(layout.glassR.top),
          width: Math.floor(layout.glassR.width),
          height: Math.floor(layout.glassR.height),
        }
      : rainRegion;

    const prefix = darkPref ? "live-dark" : "live-light";
    const onBuf = await screenshot(driver, `${prefix}-theme-on.png`);
    const onMeta = await sharp(onBuf).metadata();
    const fullFrame = {
      left: 0,
      top: 0,
      width: onMeta.width,
      height: onMeta.height,
    };
    const themeOnLuma = await meanLumaPng(onBuf, rainRegion);
    const themeOnStd = await patchStdDev(onBuf, rainRegion);
    const themeOnFullLuma = await meanLumaPng(onBuf, fullFrame);

    await syncPrefs(driver, { wgDarkness: 0, wgBlur: 8 });
    const styleBlur8 = await driver.executeScript(READ_STYLE_JS);
    const blur8Buf = await screenshot(driver, `${prefix}-blur-8.png`);
    const blur8GlassLuma = await meanLumaPng(blur8Buf, glassRegion);

    await syncPrefs(driver, { wgDarkness: 0, wgBlur: 32 });
    const styleBlur32 = await driver.executeScript(READ_STYLE_JS);
    const blur32Buf = await screenshot(driver, `${prefix}-blur-32.png`);
    const blur32GlassLuma = await meanLumaPng(blur32Buf, glassRegion);

    await syncPrefs(driver, { wgDarkness: 0, wgBlur: 16 });
    const styleDark0 = await driver.executeScript(READ_STYLE_JS);
    const dark0Buf = await screenshot(driver, `${prefix}-darkness-0.png`);
    const lumaDark0 = await meanLumaPng(dark0Buf, rainRegion);

    await syncPrefs(driver, { wgDarkness: 1, wgBlur: 16 });
    const styleDark1 = await driver.executeScript(READ_STYLE_JS);
    const dark1Buf = await screenshot(driver, `${prefix}-darkness-1.png`);
    const lumaDark1 = await meanLumaPng(dark1Buf, rainRegion);

    await driver.executeScript(() => {
      document.documentElement.setAttribute("data-wg-enabled", "false");
    });
    await driver.sleep(300);
    await screenshot(driver, `${prefix}-theme-off.png`);

    return {
      label,
      darkPref,
      probe,
      metrics: {
        themeOnLuma,
        themeOnStd,
        themeOnFullLuma,
        lumaDark0,
        lumaDark1,
        darknessLumaDelta: lumaDark0 - lumaDark1,
        styleBlur8,
        styleBlur32,
        styleDark0,
        styleDark1,
        blur8Std: await patchStdDev(blur8Buf, glassRegion),
        blur32Std: await patchStdDev(blur32Buf, glassRegion),
        blur8GlassLuma,
        blur32GlassLuma,
        blurGlassLumaDelta: Math.abs(blur8GlassLuma - blur32GlassLuma),
      },
    };
  } finally {
    await driver.quit();
  }
}

function parseBlurPx(backdrop) {
  const m = String(backdrop || "").match(/blur\((\d+(?:\.\d+)?)px\)/);
  return m ? Number(m[1]) : 0;
}

function assertGate(results) {
  const errors = [];
  const m = results.metrics;

  if (m.themeOnFullLuma > 120) {
    errors.push(
      `${results.label}: full frame mean luma ${m.themeOnFullLuma.toFixed(1)} (expected <= 120)`
    );
  }
  if (m.themeOnLuma > 200) {
    errors.push(`${results.label}: rain region mean luma ${m.themeOnLuma.toFixed(1)} (expected < 200)`);
  }
  if (m.themeOnStd < 6.5) {
    errors.push(`${results.label}: rain texture std ${m.themeOnStd.toFixed(2)} (expected >= 6.5)`);
  }
  if (m.darknessLumaDelta < 3) {
    errors.push(`${results.label}: darkness luma delta ${m.darknessLumaDelta.toFixed(2)} (expected >= 3)`);
  }
  const b8 = parseBlurPx(m.styleBlur8.glassBackdrop);
  const b32 = parseBlurPx(m.styleBlur32.glassBackdrop);
  if (b8 < 6 || b32 < 28) {
    errors.push(`${results.label}: blur CSS b8=${b8} b32=${b32} (expected ~8 and ~32)`);
  }
  if (b32 - b8 < 20) {
    errors.push(`${results.label}: blur px delta ${(b32 - b8).toFixed(1)} (expected >= 20)`);
  }
  const o0 = parseFloat(m.styleDark0.overlay || "0");
  const o1 = parseFloat(m.styleDark1.overlay || "0");
  if (o1 - o0 < 0.2) {
    errors.push(`${results.label}: overlay delta ${(o1 - o0).toFixed(2)} (expected >= 0.2)`);
  }
  const op0 = parseFloat(m.styleDark0.rainBeforeOpacity || "1");
  const op1 = parseFloat(m.styleDark1.rainBeforeOpacity || "1");
  if (op0 - op1 < 0.08) {
    errors.push(`${results.label}: rain opacity delta ${(op0 - op1).toFixed(3)} (expected >= 0.08)`);
  }
  if (results.probe.headlineContrast !== null && results.probe.headlineContrast < 4.5) {
    errors.push(
      `${results.label}: headline contrast ${results.probe.headlineContrast.toFixed(2)}:1 (expected >= 4.5:1)`
    );
  }
  return errors;
}

async function main() {
  fs.mkdirSync(shotsDir, { recursive: true });
  if (!fs.existsSync(zipPath)) {
    throw new Error(`Missing ${zipPath}`);
  }

  const dark = await runScheme("firefox-dark-pref", true);
  const light = await runScheme("firefox-light-pref", false);
  const report = { dark, light, capturedAt: new Date().toISOString() };
  fs.writeFileSync(logPath, JSON.stringify(report, null, 2));

  console.log("dark metrics", JSON.stringify(dark.metrics, null, 2));
  console.log("light metrics", JSON.stringify(light.metrics, null, 2));

  const errors = [...assertGate(dark), ...assertGate(light)];
  if (errors.length) {
    console.error("live-firefox-gate FAILED:");
    errors.forEach((e) => console.error(`  ${e}`));
    process.exit(1);
  }
  console.log("live-firefox-gate: PASS (dark + light)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});