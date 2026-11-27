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
const TITLE = path.join(FIX, "chat-title-redacted.html");
const TITLE_MENU = path.join(FIX, "conversation-title-menu-synthetic.html");
const MENU = path.join(FIX, "model-menu-redacted.html");
const SETTINGS = path.join(FIX, "settings-dialog-synthetic.html");
const SETTINGS_CAPTURE = path.join(FIX, "settings-redacted.html");
const PROFILE = path.join(FIX, "profile-menu-synthetic.html");

process.env.EXT_DIR = ROOT;
process.env.CHROME =
  process.env.CHROME ||
  "/tmp/wg-browsers/chrome/linux-158.0.8127.88/chrome-linux64/chrome";

const { openFixture, injectExtension, setTheme } = await import("./r8/harness.mjs");

const OT = ":not(#onetrust-pc-sdk):not(#onetrust-pc-sdk *):not(#onetrust-consent-sdk):not(#onetrust-consent-sdk *)";
const DIALOG_SEL = `[role="dialog"]:not([class*="cookie"])${OT}`;
const MENU_SEL = `[role="menu"]${OT}`;
const MARK_START = "/* wg-opaque-glass */";
const MARK_END = "/* /wg-opaque-glass */";
const TRIGGER_START = "/* wg-title-trigger */";
const TRIGGER_END = "/* /wg-title-trigger */";
const SETTINGS_START = "/* wg-settings-glass */";
const SETTINGS_END = "/* /wg-settings-glass */";
const PROFILE_SEL = '[role="menu"][data-open]:not([aria-label="Model"]):not([data-testid="conversation-title-menu"])';
const TRIGGER = 'button[data-testid="conversation-title-trigger"]';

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
  const menuBlur = await page.locator('[role="menu"][aria-label="Account"]').evaluate((el) => getComputedStyle(el).backdropFilter);
  assert.ok(blurPx(menuBlur) >= 24, `profile blur ${menuBlur}`);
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

  await stripMarker(page, MARK_START, MARK_END);
  await stripMarker(page, "/* wg-profile-glass */", "/* /wg-profile-glass */");
  const stripped = await bgOf(page, '[role="menu"][aria-label="Account"]');
  assert.ok(alphaOf(stripped) < 0.92, `removing the fix must drop menu alpha, got ${stripped}`);
  await browser.close();
}

function blurPx(filter) {
  const m = String(filter).match(/blur\(([0-9.]+)px\)/);
  return m ? Number(m[1]) : 0;
}

async function testSettingsCapture() {
  const { browser, page } = await withTheme(SETTINGS_CAPTURE);
  await page.evaluate(() => {
    const bleed = document.createElement("div");
    bleed.id = "bleed";
    bleed.textContent = "CHAT TEXT ".repeat(120);
    bleed.style.cssText = "position:fixed;inset:0;z-index:0;background:#fff;color:#111;font:700 42px/1.05 sans-serif;padding:16px";
    document.body.prepend(bleed);
    const dialog = document.querySelector('[role="dialog"][data-open]');
    dialog.style.position = "relative";
    dialog.style.zIndex = "2";
  });
  const surfaces = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"][data-open]');
    const nav = [...dialog.querySelectorAll("nav")].sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
    const panel = dialog.querySelector("[data-settings-scroll-viewport]");
    const read = (el) => {
      const c = getComputedStyle(el);
      return { bg: c.backgroundColor, bf: c.backdropFilter };
    };
    return { root: read(dialog), nav: read(nav), panel: read(panel) };
  });
  for (const [name, row] of Object.entries(surfaces)) {
    assert.ok(alphaOf(row.bg) >= 0.92, `${name} alpha ${row.bg}`);
    assert.ok(blurPx(row.bf) >= 24, `${name} blur ${row.bf}`);
    assert.ok(!String(row.bf).includes("var("), `${name} still uses the blur var`);
  }
  await page.locator('[role="dialog"] h1').evaluate((el) => el.scrollIntoView({ block: "center", inline: "center" }));
  const contrast = await contrastAgainstSurface(page, '[role="dialog"] h1', '[role="dialog"] h1');
  assert.ok(contrast.ratio >= 4.5, `settings label contrast ${contrast.ratio.toFixed(2)}`);
  console.log(`settings-capture contrast ${contrast.ratio.toFixed(2)}:1 bg rgb(${contrast.bg.join(",")})`);

  const crop = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"][data-open]');
    const candidates = [...dialog.querySelectorAll("div, nav, section")];
    for (const el of candidates) {
      const r = el.getBoundingClientRect();
      if (r.width < 80 || r.height < 36) continue;
      if (r.x < 0 || r.y < 0 || r.y > innerHeight - 40 || r.x > innerWidth - 90) continue;
      if ((el.innerText || "").trim()) continue;
      return {
        x: Math.max(0, r.x + 8),
        y: Math.max(0, r.y + 8),
        width: Math.min(72, r.width - 16, innerWidth - r.x - 8),
        height: Math.min(28, r.height - 16, innerHeight - r.y - 8),
      };
    }
    const nav = [...dialog.querySelectorAll("nav")].sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
    const r = nav.getBoundingClientRect();
    return { x: Math.max(0, r.right - 18), y: Math.max(0, r.y + 24), width: 12, height: 20 };
  });
  const shown = await edgeEnergy(await page.screenshot({ clip: crop }));
  await page.evaluate(() => { document.getElementById("bleed").style.color = "#fff"; });
  const hidden = await edgeEnergy(await page.screenshot({ clip: crop }));
  console.log(`settings edge energy with chat text ${shown.toFixed(2)} empty behind ${hidden.toFixed(2)}`);
  assert.ok(shown < 8, `settings bleed energy ${shown.toFixed(2)}`);
  assert.ok(shown < hidden * 1.35 + 2, `settings text still bleeds ${shown.toFixed(2)} vs ${hidden.toFixed(2)}`);

  await stripMarker(page, SETTINGS_START, SETTINGS_END);
  const dropped = await page.evaluate(() => getComputedStyle(document.querySelector('[role="dialog"][data-open]')).backdropFilter);
  assert.ok(blurPx(dropped) < 1, `removing the settings fix must drop the fixed blur, got ${dropped}`);
  await browser.close();
}

async function paintCapturedTrigger(page) {
  await page.evaluate(() => {
    const b = document.querySelector('button[data-testid="conversation-title-trigger"]');
    const bg = b.getAttribute("data-cbg");
    const cc = b.getAttribute("data-cc");
    const s = document.createElement("style");
    s.setAttribute("data-captured-trigger", "");
    s.textContent = `
      button[data-testid="conversation-title-trigger"],
      button[data-testid="conversation-title-trigger"]:hover,
      button[data-testid="conversation-title-trigger"]:focus-visible,
      button[data-testid="conversation-title-trigger"][aria-expanded="true"],
      button[data-testid="conversation-title-trigger"][data-state="open"] {
        background-color: ${bg};
        color: ${cc};
      }`;
    document.head.appendChild(s);
  });
}

async function stripMarker(page, start, end) {
  await page.evaluate(({ start, end }) => {
    for (const el of document.querySelectorAll("style[data-wg-ext]")) {
      const i = el.textContent.indexOf(start);
      const j = el.textContent.indexOf(end);
      if (i >= 0 && j > i) el.textContent = el.textContent.slice(0, i) + el.textContent.slice(j + end.length);
    }
  }, { start, end });
}

async function testChatTitleTrigger() {
  const { browser, page } = await withTheme(TITLE);
  await paintCapturedTrigger(page);
  const shell = await page.evaluate(() => {
    const title = document.querySelector('[data-testid="conversation-title"]');
    const header = title.closest("header");
    return {
      title: getComputedStyle(title).backgroundColor,
      header: getComputedStyle(header).backgroundColor,
      headerW: header.getBoundingClientRect().width,
    };
  });
  assert.ok(alphaOf(shell.title) < 0.2, `title node must stay clear, got ${shell.title}`);
  assert.ok(alphaOf(shell.header) < 0.2, `header must stay clear, got ${shell.header}`);

  for (const size of [{ w: 1472, h: 1080 }, { w: 1920, h: 1080 }]) {
    await page.setViewportSize({ width: size.w, height: size.h });
    const bg = await bgOf(page, TRIGGER);
    assert.ok(alphaOf(bg) >= 0.92, `${size.w} trigger alpha ${bg}`);
    assert.match(bg, /rgba?\(\s*18,\s*20,\s*26/);
    const contrast = await contrastAgainstSurface(page, TRIGGER, TRIGGER);
    assert.ok(contrast.ratio >= 4.5, `${size.w} trigger contrast ${contrast.ratio.toFixed(2)}`);
    console.log(`chat-title-trigger ${size.w} contrast ${contrast.ratio.toFixed(2)}:1 bg rgb(${contrast.bg.join(",")})`);
  }

  await page.locator(TRIGGER).evaluate((el) => {
    el.setAttribute("aria-expanded", "true");
    el.setAttribute("data-state", "open");
  });
  const openBg = await bgOf(page, `${TRIGGER}[aria-expanded="true"][data-state="open"]`);
  assert.match(openBg, /rgba?\(\s*18,\s*20,\s*26/);
  const openContrast = await contrastAgainstSurface(page, TRIGGER, TRIGGER);
  assert.ok(openContrast.ratio >= 4.5, `open trigger contrast ${openContrast.ratio.toFixed(2)}`);
  console.log(`chat-title-trigger open contrast ${openContrast.ratio.toFixed(2)}:1`);

  await page.locator(TRIGGER).hover();
  const hoverBg = await bgOf(page, TRIGGER);
  assert.match(hoverBg, /rgba?\(\s*18,\s*20,\s*26/, `hover ${hoverBg}`);

  await page.locator(TRIGGER).evaluate((el) => el.focus({ focusVisible: true }));
  const focused = await page.locator(TRIGGER).evaluate((el) => el.matches(":focus-visible"));
  assert.equal(focused, true, "trigger accepts focus-visible");
  const focusBg = await bgOf(page, TRIGGER);
  assert.match(focusBg, /rgba?\(\s*18,\s*20,\s*26/, `focus-visible ${focusBg}`);

  await stripMarker(page, TRIGGER_START, TRIGGER_END);
  const dropped = await contrastAgainstSurface(page, TRIGGER, TRIGGER);
  assert.ok(dropped.ratio < 4.5, `removing the trigger rule must fail AA, got ${dropped.ratio.toFixed(2)}`);
  await browser.close();
}

async function testConversationTitleMenu() {
  const { browser, page } = await withTheme(TITLE_MENU);
  const menu = await bgOf(page, '[role="menu"][data-testid="conversation-title-menu"]');
  assert.ok(alphaOf(menu) >= 0.92, `title menu alpha ${menu}`);
  assert.match(menu, /rgba?\(\s*18,\s*20,\s*26/);
  const titleState = await page.locator('[data-testid="conversation-title-menu"]').evaluate((el, sel) => ({
    matches: el.matches(sel),
    bf: getComputedStyle(el).backdropFilter,
  }), PROFILE_SEL);
  assert.equal(titleState.matches, false, "profile rule must not match the title menu");
  assert.ok(blurPx(titleState.bf) < 1, `title menu blur changed by the profile rule: ${titleState.bf}`);
  const empty = await page.locator("#menu-empty").boundingBox();
  const shown = await edgeEnergy(await page.screenshot({ clip: empty }));
  await page.evaluate(() => { document.getElementById("behind").style.color = "#fff"; });
  const hidden = await edgeEnergy(await page.screenshot({ clip: empty }));
  assert.ok(shown < 8, `title menu bleed ${shown.toFixed(2)} vs ${hidden.toFixed(2)}`);
  const contrast = await contrastAgainstSurface(page, '[role="menuitem"]', "#menu-empty");
  assert.ok(contrast.ratio >= 4.5, `title menu contrast ${contrast.ratio.toFixed(2)}`);
  console.log(`conversation-title-menu contrast ${contrast.ratio.toFixed(2)}:1 bg rgb(${contrast.bg.join(",")})`);
  await stripMarker(page, "/* wg-title-menu */", "/* /wg-title-menu */");
  const stripped = await bgOf(page, '[role="menu"][data-testid="conversation-title-menu"]');
  assert.ok(alphaOf(stripped) < 0.92, `removing the menu rule must drop alpha, got ${stripped}`);
  await browser.close();
}

async function testCookieDialogNotRestyled() {
  const { browser, page } = await openFixture(CHAT, { scheme: "light" });
  await injectExtension(page);
  await setTheme(page, { enabled: false });
  const off = await page.evaluate(() => {
    const pick = (el) => el ? { bg: getComputedStyle(el).backgroundColor, color: getComputedStyle(el).color, bf: getComputedStyle(el).backdropFilter } : null;
    return {
      pc: pick(document.querySelector("#onetrust-pc-sdk")),
      consent: pick(document.querySelector("#onetrust-consent-sdk")),
      dialog: pick(document.querySelector('#onetrust-pc-sdk [role="dialog"], #onetrust-consent-sdk [role="dialog"]')),
    };
  });
  await setTheme(page, { blur: 0, dark: 0 });
  const on = await page.evaluate((sels) => {
    const pick = (el) => el ? { bg: getComputedStyle(el).backgroundColor, color: getComputedStyle(el).color, bf: getComputedStyle(el).backdropFilter } : null;
    const dialog = document.querySelector('#onetrust-pc-sdk [role="dialog"], #onetrust-consent-sdk [role="dialog"]');
    return {
      pc: pick(document.querySelector("#onetrust-pc-sdk")),
      consent: pick(document.querySelector("#onetrust-consent-sdk")),
      dialog: pick(dialog),
      dialogMatches: dialog.matches(sels.dialog),
      menuMatches: [...document.querySelectorAll("#onetrust-pc-sdk [role='menu'], #onetrust-consent-sdk [role='menu']")].map((el) => el.matches(sels.menu)),
    };
  }, { dialog: DIALOG_SEL, menu: MENU_SEL });
  assert.ok(off.pc && off.consent && off.dialog, "both OneTrust roots and the dialog are in the fixture");
  assert.deepEqual(on.pc, off.pc, `preference center restyled ${JSON.stringify(on.pc)} vs ${JSON.stringify(off.pc)}`);
  assert.deepEqual(on.consent, off.consent, `consent sdk restyled ${JSON.stringify(on.consent)} vs ${JSON.stringify(off.consent)}`);
  assert.deepEqual(on.dialog, off.dialog, `cookie dialog restyled ${JSON.stringify(on.dialog)} vs ${JSON.stringify(off.dialog)}`);
  assert.equal(on.dialogMatches, false, "dialog rule must not match OneTrust");
  assert.ok(on.menuMatches.every((m) => m === false), "menu rule must not match OneTrust");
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
  const modelBlur = await page.locator('[role="menu"][aria-label="Model"]').evaluate((el) => getComputedStyle(el).backdropFilter);
  assert.ok(blurPx(modelBlur) < 1, `model menu blur changed: ${modelBlur}`);
  await browser.close();
}

await testSettingsDialog();
await testSettingsCapture();
await testProfileMenu();
await testChatTitleTrigger();
await testConversationTitleMenu();
await testCookieDialogNotRestyled();
await testModelMenuUnchanged();
console.log("signed-in-surfaces.test.mjs: all checks passed");
