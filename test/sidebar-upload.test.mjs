// Item 1: with an uploaded image the sidebar was solid rgba(16,18,24,0.92) and hid the image.
// The sidebar must show the upload through the same glass as over the rain.
// Chromium path: html::after and --wg-bg-image. Firefox path: div[data-wg-bg-layer].
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
process.env.EXT_DIR = ROOT;
process.env.CHROME = process.env.CHROME || "/usr/bin/google-chrome";
const sharp = createRequire(import.meta.url)("sharp");
const { openFixture, injectExtension, setTheme } = await import("./r8/harness.mjs");

const checker = await sharp({ create: { width: 128, height: 128, channels: 3, background: "#000" } })
  .composite([
    { input: { create: { width: 64, height: 64, channels: 3, background: "#fff" } }, left: 0, top: 0 },
    { input: { create: { width: 64, height: 64, channels: 3, background: "#fff" } }, left: 64, top: 64 },
  ])
  .png()
  .toBuffer();
const url = "data:image/png;base64," + checker.toString("base64");

async function std(page, box) {
  const data = await sharp(await page.screenshot({ clip: box })).greyscale().raw().toBuffer();
  let s = 0;
  let q = 0;
  for (const v of data) {
    s += v;
    q += v * v;
  }
  const n = data.length;
  return Math.sqrt(q / n - (s / n) ** 2);
}

const { browser, page } = await openFixture(path.join(ROOT, "test", "fixtures", "chat-signed-in-redacted.html"), { scheme: "dark" });
try {
  await injectExtension(page);
  await setTheme(page, { blur: 0, dark: 0 });
  await page.evaluate(() => {
    document.documentElement.style.setProperty("--wg-rain-overlay", "0");
  });
  await page.addStyleTag({ content: "#app-sidebar * { visibility: hidden !important; }" });
  const sb = await page.locator("#app-sidebar").boundingBox();
  const box = { x: Math.round(sb.x + 16), y: Math.round(sb.y + 200), width: Math.round(sb.width - 32), height: 256 };
  const main = { x: Math.round(sb.x + sb.width + 40), y: box.y, width: box.width, height: box.height };
  const rainBg = await page.locator("#app-sidebar").evaluate((el) => getComputedStyle(el).backgroundColor);

  await page.evaluate((u) => {
    const r = document.documentElement;
    r.removeAttribute("data-wg-bg-host");
    const layer = r.querySelector("div[data-wg-bg-layer]");
    if (layer) layer.remove();
    r.setAttribute("data-wg-bg", "upload");
    r.style.setProperty("--wg-bg-image", `url("${u}")`);
    r.style.setProperty("--wg-bg-size", "128px auto");
    r.style.setProperty("--wg-bg-repeat", "repeat");
    r.style.setProperty("--wg-bg-position", "0 0");
  }, url);
  await page.waitForTimeout(300);
  const chromiumBg = await page.locator("#app-sidebar").evaluate((el) => getComputedStyle(el).backgroundColor);
  const crSide = await std(page, box);
  const crMain = await std(page, main);

  await page.evaluate((u) => {
    const r = document.documentElement;
    r.setAttribute("data-wg-bg", "upload");
    r.setAttribute("data-wg-bg-host", "gecko");
    r.style.removeProperty("--wg-bg-image");
    const layer = document.createElement("div");
    layer.setAttribute("data-wg-bg-layer", "");
    layer.style.backgroundImage = `url("${u}")`;
    layer.style.backgroundSize = "128px auto";
    layer.style.backgroundRepeat = "repeat";
    layer.style.backgroundPosition = "0 0";
    r.appendChild(layer);
  }, url);
  await page.waitForTimeout(300);
  const firefoxBg = await page.locator("#app-sidebar").evaluate((el) => getComputedStyle(el).backgroundColor);
  const ffSide = await std(page, box);
  const ffMain = await std(page, main);

  console.log("sidebar-upload", JSON.stringify({
    rainBg,
    chromiumBg,
    firefoxBg,
    chromium: { sidebarStd: +crSide.toFixed(1), mainStd: +crMain.toFixed(1) },
    firefox: { sidebarStd: +ffSide.toFixed(1), mainStd: +ffMain.toFixed(1) },
  }));
  assert.equal(rainBg, "rgba(16, 18, 24, 0.145)", "sidebar glass alpha");
  assert.equal(chromiumBg, rainBg, `Chromium sidebar with an upload ${chromiumBg} must match the rain glass ${rainBg}`);
  assert.ok(crMain > 60, `Chromium upload must paint in the main area (std ${crMain})`);
  assert.ok(crSide >= 0.75 * crMain, `Chromium upload must show through the sidebar: std ${crSide.toFixed(1)} vs main ${crMain.toFixed(1)}`);
  assert.equal(firefoxBg, rainBg, `Firefox layer sidebar with an upload ${firefoxBg} must match the rain glass ${rainBg}`);
  assert.ok(ffMain > 60, `Firefox layer upload must paint in the main area (std ${ffMain})`);
  assert.ok(ffSide >= 0.75 * ffMain, `Firefox layer upload must show through the sidebar: std ${ffSide.toFixed(1)} vs main ${ffMain.toFixed(1)}`);
  console.log("sidebar-upload.test.mjs: pass");
} finally {
  await browser.close();
}
