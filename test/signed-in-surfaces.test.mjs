/**
 * Opaque glass for the settings dialog, the account menu, and the chat title pill.
 * Synthetic fixtures mirror role/Radix structure only. Cookie and model menu stay put.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FIX = path.join(ROOT, "test", "fixtures");
const CHAT = path.join(FIX, "chat-signed-in-redacted.html");
const MENU = path.join(FIX, "model-menu-redacted.html");
const SETTINGS = path.join(FIX, "settings-dialog-synthetic.html");
const PROFILE = path.join(FIX, "profile-menu-synthetic.html");

process.env.EXT_DIR = ROOT;
process.env.CHROME =
  process.env.CHROME ||
  "/tmp/wg-browsers/chrome/linux-158.0.8127.88/chrome-linux64/chrome";

const { openFixture, injectExtension, setTheme } = await import("./r8/harness.mjs");

const OPAQUE_SEL =
  '[role="dialog"]:not([class*="cookie"]):not(#onetrust-consent-sdk [role="dialog"]):not(#onetrust-pc-sdk [role="dialog"])';
const MARK_START = "/* wg-opaque-glass */";
const MARK_END = "/* /wg-opaque-glass */";

function alphaOf(color) {
  const m = String(color).match(/rgba?\(([^)]+)\)/);
  assert.ok(m, `unparsed color ${color}`);
  const parts = m[1].split(",").map((s) => Number(s.trim()));
  return parts.length < 4 ? 1 : parts[3];
}

function relLuma(rgb) {
  const f = (c) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
}

function ratio(a, b) {
  const hi = Math.max(relLuma(a), relLuma(b));
  const lo = Math.min(relLuma(a), relLuma(b));
  return (hi + 0.05) / (lo + 0.05);
}

async function edgeEnergy(png) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  let e = 0;
  let n = 0;
  const lum = (i) => data[i] + data[i + 1] + data[i + 2];
  for (let y = 0; y < h; y += 1) {
    for (let x = 1; x < w; x += 1) {
      const i = (y * w + x) * 4;
      e += Math.abs(lum(i) - lum(i - 4));
      n += 1;
    }
  }
  return n ? e / n : 0;
}

async function contrastAgainstSurface(page, textSel, surfaceSel) {
  const fg = await page.locator(textSel).first().evaluate((el) => {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.textContent.trim() ? 1 : 3),
    });
    const n = w.nextNode();
    const host = n ? n.parentElement : el;
    return getComputedStyle(host).color;
  });
  const box = await page.locator(surfaceSel).first().boundingBox();
  const png = await page.screenshot({ clip: box });
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixels = [];
  for (let i = 0; i < data.length; i += 4) {
    pixels.push([data[i], data[i + 1], data[i + 2], data[i] + data[i + 1] + data[i + 2]]);
  }
  pixels.sort((a, b) => a[3] - b[3]);
  const bg = pixels[Math.floor(pixels.length * 0.15)].slice(0, 3);
  const m = fg.match(/rgba?\(([^)]+)\)/);
  const fgRgb = m[1].split(",").slice(0, 3).map((s) => Math.round(Number(s.trim())));
  return { ratio: ratio(fgRgb, bg), fg: fgRgb, bg };
}

async function withTheme(file) {
  const opened = await openFixture(file, { scheme: "light" });
  await injectExtension(opened.page);
  await setTheme(opened.page, { blur: 0, dark: 0 });
  return opened;
}

async function bgOf(page, sel) {
  return page.locator(sel).first().evaluate((el) => getComputedStyle(el).backgroundColor);
}

async function testSettingsDialog() {
  const { browser, page } = await withTheme(SETTINGS);
  const dialog = await bgOf(page, '[role="dialog"][aria-label="Settings"]');
  const nav = await bgOf(page, '[role="dialog"] nav');
  const panel = await bgOf(page, "#settings-panel");
  assert.ok(alphaOf(dialog) >= 0.92, `dialog alpha ${dialog}`);
  assert.ok(alphaOf(nav) >= 0.92, `nav alpha ${nav}`);
  assert.ok(alphaOf(panel) >= 0.92, `panel alpha ${panel}`);
  assert.match(dialog, /rgba?\(\s*18,\s*20,\s*26/);
  assert.match(panel, /rgba?\(\s*18,\s*20,\s*26/);

  const empty = await page.locator("#settings-empty").boundingBox();
  const shown = await edgeEnergy(await page.screenshot({ clip: empty }));
  await page.evaluate(() => {
    const bleed = document.getElementById("bleed");
    bleed.style.color = "#fff";
  });
  const hidden = await edgeEnergy(await page.screenshot({ clip: empty }));
  assert.ok(shown < 8, `settings bleed energy ${shown.toFixed(2)} (empty ${hidden.toFixed(2)})`);
  assert.ok(shown < hidden * 1.35 + 2, `settings text still bleeds ${shown.toFixed(2)} vs ${hidden.toFixed(2)}`);

  const contrast = await contrastAgainstSurface(page, "#settings-panel h2", "#settings-empty");
  assert.ok(contrast.ratio >= 4.5, `settings contrast ${contrast.ratio.toFixed(2)}`);
  console.log(`settings-dialog contrast ${contrast.ratio.toFixed(2)}:1 bg rgb(${contrast.bg.join(",")})`);

  await page.evaluate(({ start, end }) => {
    for (const el of document.querySelectorAll("style[data-wg-ext]")) {
      const i = el.textContent.indexOf(start);
      const j = el.textContent.indexOf(end);
      if (i >= 0 && j > i) el.textContent = el.textContent.slice(0, i) + el.textContent.slice(j + end.length);
    }
  }, { start: MARK_START, end: MARK_END });
  const stripped = await bgOf(page, "#settings-panel");
  assert.ok(alphaOf(stripped) < 0.92, `removing the fix must drop panel alpha, got ${stripped}`);
  await browser.close();
}

async function testProfileMenu() {
  const { browser, page } = await withTheme(PROFILE);
  const wrap = await bgOf(page, "[data-radix-popper-content-wrapper]");
  const menu = await bgOf(page, '[role="menu"][aria-label="Account"]');
  assert.ok(alphaOf(wrap) >= 0.92, `popper alpha ${wrap}`);
  assert.ok(alphaOf(menu) >= 0.92, `menu alpha ${menu}`);
  const empty = await page.locator("#menu-empty").boundingBox();
  const shown = await edgeEnergy(await page.screenshot({ clip: empty }));
  await page.evaluate(() => {
    document.getElementById("promo").style.color = "#f4f1ea";
  });
  const hidden = await edgeEnergy(await page.screenshot({ clip: empty }));
  assert.ok(shown < 8, `profile bleed energy ${shown.toFixed(2)} (empty ${hidden.toFixed(2)})`);
  assert.ok(shown < hidden * 1.35 + 2, `profile text still bleeds ${shown.toFixed(2)} vs ${hidden.toFixed(2)}`);
  const contrast = await contrastAgainstSurface(page, '[role="menuitem"]', "#menu-empty");
  assert.ok(contrast.ratio >= 4.5, `profile contrast ${contrast.ratio.toFixed(2)}`);
  console.log(`profile-menu contrast ${contrast.ratio.toFixed(2)}:1 bg rgb(${contrast.bg.join(",")})`);

  await page.evaluate(({ start, end }) => {
    for (const el of document.querySelectorAll("style[data-wg-ext]")) {
      const i = el.textContent.indexOf(start);
      const j = el.textContent.indexOf(end);
      if (i >= 0 && j > i) el.textContent = el.textContent.slice(0, i) + el.textContent.slice(j + end.length);
    }
  }, { start: MARK_START, end: MARK_END });
  const stripped = await bgOf(page, '[role="menu"][aria-label="Account"]');
  assert.ok(alphaOf(stripped) < 0.92, `removing the fix must drop menu alpha, got ${stripped}`);
  await browser.close();
}

async function testChatTitle() {
  const { browser, page } = await withTheme(CHAT);
  const title = await bgOf(page, '[data-testid="conversation-title"]');
  const span = await page.locator('[data-testid="conversation-title"]').evaluate((el) => getComputedStyle(el.parentElement).backgroundColor);
  const header = await page.locator('[data-testid="conversation-title"]').evaluate((el) => {
    const h = el.closest("header");
    return { bg: getComputedStyle(h).backgroundColor, w: h.getBoundingClientRect().width };
  });
  assert.ok(alphaOf(title) >= 0.92, `title alpha ${title}`);
  assert.ok(alphaOf(span) >= 0.92, `title wrapper alpha ${span}`);
  assert.ok(alphaOf(header.bg) < 0.2, `header bar must stay clear, got ${header.bg}`);
  assert.ok(header.w > 400, "header is the full bar");
  const contrast = await contrastAgainstSurface(
    page,
    '[data-testid="conversation-title"]',
    '[data-testid="conversation-title"]'
  );
  assert.ok(contrast.ratio >= 4.5, `title contrast ${contrast.ratio.toFixed(2)}`);
  console.log(`chat-title contrast ${contrast.ratio.toFixed(2)}:1 bg rgb(${contrast.bg.join(",")})`);

  await page.evaluate(({ start, end }) => {
    for (const el of document.querySelectorAll("style[data-wg-ext]")) {
      const i = el.textContent.indexOf(start);
      const j = el.textContent.indexOf(end);
      if (i >= 0 && j > i) el.textContent = el.textContent.slice(0, i) + el.textContent.slice(j + end.length);
    }
  }, { start: MARK_START, end: MARK_END });
  const stripped = await bgOf(page, '[data-testid="conversation-title"]');
  assert.ok(alphaOf(stripped) < 0.92, `removing the fix must drop title alpha, got ${stripped}`);
  await browser.close();
}

async function testCookieDialogNotRestyled() {
  const { browser, page } = await withTheme(CHAT);
  const hit = await page.evaluate((sel) => {
    const d = [...document.querySelectorAll('[role="dialog"]')].find(
      (el) => (el.getAttribute("aria-label") || "") === "Privacy Preference Center"
    );
    return {
      matches: d.matches(sel),
      bg: getComputedStyle(d).backgroundColor,
      inOnetrust: Boolean(d.closest("#onetrust-consent-sdk, #onetrust-pc-sdk")),
    };
  }, OPAQUE_SEL);
  assert.equal(hit.inOnetrust, true);
  assert.equal(hit.matches, false, "opaque rule must not match the cookie dialog");
  assert.match(hit.bg, /rgba?\(\s*16,\s*18,\s*24,\s*0\.8\)/, `cookie dialog changed: ${hit.bg}`);
  await browser.close();
}

async function testModelMenuUnchanged() {
  const { browser, page } = await withTheme(MENU);
  const menu = await bgOf(page, '[role="menu"][aria-label="Model"]');
  const popper = await page.evaluate(() => {
    const m = document.querySelector('[role="menu"][aria-label="Model"]');
    return Boolean(m.closest("[data-radix-popper-content-wrapper]"));
  });
  assert.equal(popper, false);
  assert.match(menu, /rgba?\(\s*16,\s*18,\s*24,\s*0\.8\)/, `model menu changed: ${menu}`);
  await browser.close();
}

await testSettingsDialog();
await testProfileMenu();
await testChatTitle();
await testCookieDialogNotRestyled();
await testModelMenuUnchanged();
console.log("signed-in-surfaces.test.mjs: all checks passed");
