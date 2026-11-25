/**
 * Signed-in fixture gate. Local redacted snapshots only.
 * Scripts are blocked. The page URL is intercepted, so grok.com is not contacted.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FIX = path.join(ROOT, "test", "fixtures");
const SHOTS = process.env.R8_SHOTS || path.join(ROOT, "test", "r8", "shots");
const CHAT = path.join(FIX, "chat-signed-in-redacted.html");
const MENU = path.join(FIX, "model-menu-redacted.html");

process.env.EXT_DIR = ROOT;
process.env.CHROME =
  process.env.CHROME ||
  "/tmp/wg-browsers/chrome/linux-158.0.8127.88/chrome-linux64/chrome";

const {
  openFixture,
  injectExtension,
  setTheme,
  probe,
  blurControl,
  contrastReport,
  contrastOf,
  compare,
} = await import("./r8/harness.mjs");

fs.mkdirSync(SHOTS, { recursive: true });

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

function testCssHooks() {
  const css = fs.readFileSync(path.join(ROOT, "src", "selectors.css"), "utf8");
  const where = css.match(/html\[data-wg-enabled="true"\] :where\(body \*:not/g) || [];
  assert.equal(where.length, 2, "both transparent rules must be wrapped in :where()");
  assert.match(css, /\[data-testid="user-message"\]/);
  assert.match(css, /box-shadow: inset 0 0 0 1px rgba\(255, 255, 255, 0\.28\)/);
  assert.match(css, /\[role="log"\]\[data-testid="chat-transcript-scroller"\][\s\S]*mask: none/);
  assert.match(css, /#app-sidebar, aside:has\(\[data-sidebar-item-label\]\)/);
  assert.equal(css.includes("min-width: 240px"), false, "main-button min-width rule must be gone");
  assert.match(css, /\[data-slot="composer-pill-row"\] > \* > button/);
  assert.match(css, /rgba\(16, 18, 24, 0\.80\)/);
  assert.match(css, /svg:not\(\[fill="none"\]\)[\s\S]*fill: currentColor/);
  assert.match(css, /::placeholder/);
  assert.match(css, /color: #c5cad3/);
}

async function testChatHooksAndContrast() {
  const { browser, page } = await openFixture(CHAT, { scheme: "light" });
  await injectExtension(page);
  await setTheme(page, { blur: 16, dark: 0 });
  const probed = await probe(page);
  fs.writeFileSync(path.join(SHOTS, "probe-chat.json"), JSON.stringify(probed, null, 2));

  const bubble = probed.userBubble;
  assert.ok(bubble.found > 0, "user-message hook");
  assert.match(bubble.computed.backgroundColor, /rgba?\(70,\s*78,\s*86,\s*0\.62\)/);
  assert.match(bubble.computed.border, /0px/);
  assert.match(String(bubble.computed.backdropFilter), /blur/);
  const shadow = await page.locator(`[data-testid="user-message"]`).first().evaluate((el) => getComputedStyle(el).boxShadow);
  assert.match(shadow, /inset/);

  const mask = await page.locator(`[role="log"][data-testid="chat-transcript-scroller"]`).first().evaluate((el) => {
    const c = getComputedStyle(el);
    return { mask: c.maskImage || c.webkitMaskImage, webkit: c.webkitMaskImage };
  });
  assert.equal(mask.webkit, "none");

  const chips = await page.locator(`[data-slot="composer-pill-row"] button`).evaluateAll((els) =>
    els.map((el) => el.getBoundingClientRect().width)
  );
  assert.ok(chips.length > 0, "composer chips");
  for (const w of chips) assert.ok(w < 200, `chip width ${w} must stay under 200`);

  const actions = await page.locator(`[data-testid="response-footer-actions"] button`).evaluateAll((els) =>
    els.map((el) => el.getBoundingClientRect().width)
  );
  for (const w of actions) assert.ok(w < 80, `response action width ${w} must not be a 240px pill`);

  const newChatBg = probed.newChat.computed.backgroundColor;
  assert.equal(/254,\s*254,\s*252/.test(newChatBg), false, "New chat must not keep the light fill");

  await page.screenshot({ path: path.join(SHOTS, "chat-theme-on.png") });
  await browser.close();

  const contrast = await contrastReport(CHAT, { scheme: "light" });
  fs.writeFileSync(path.join(SHOTS, "contrast-chat.json"), JSON.stringify(contrast, null, 2));
  assert.ok(contrast.newChat.ratio >= 4.5, `New chat ${contrast.newChat.ratio}`);
  assert.ok(contrast.userBubble.ratio >= 4.5, `bubble text ${contrast.userBubble.ratio}`);
  assert.ok(contrast.assistantText.ratio >= 4.5, `assistant ${contrast.assistantText.ratio}`);

  const { browser: b2, page: p2 } = await openFixture(CHAT, { scheme: "light" });
  await injectExtension(p2);
  await setTheme(p2, { blur: 16, dark: 0 });
  const composer = await contrastOf(p2, `[role="textbox"][aria-label="Message Grok"], [data-testid="chat-input"] [role="textbox"]`);
  const connect = await contrastOf(p2, `#app-sidebar button[data-account-action]`);
  const edge = await p2.evaluate(async () => {
    const bubble = document.querySelector(`[data-testid="user-message"]`);
    const br = bubble.getBoundingClientRect();
    const log = bubble.closest(`[role="log"]`);
    const lr = log.getBoundingClientRect();
    const shot = (rect) => {
      const c = document.createElement("canvas");
      c.width = Math.max(2, Math.round(rect.width));
      c.height = Math.max(2, Math.round(rect.height));
      return { x: rect.x, y: rect.y, w: c.width, h: c.height };
    };
    const bubbleClip = { x: br.x + 6, y: br.y + 6, width: Math.max(8, br.width - 12), height: Math.max(8, br.height - 12) };
    const paneClip = { x: lr.x + 24, y: br.y, width: 48, height: Math.max(8, br.height) };
    return { bubbleClip, paneClip, shadow: getComputedStyle(bubble).boxShadow };
  });
  const bubblePng = await p2.screenshot({ clip: edge.bubbleClip });
  const panePng = await p2.screenshot({ clip: edge.paneClip });
  const means = await p2.evaluate(async ({ a, b }) => {
    async function mean(b64) {
      const img = new Image();
      img.src = "data:image/png;base64," + b64;
      await img.decode();
      const c = new OffscreenCanvas(img.width, img.height);
      const g = c.getContext("2d");
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, img.width, img.height).data;
      let r = 0, g2 = 0, b2 = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; g2 += d[i + 1]; b2 += d[i + 2]; n++; }
      return [Math.round(r / n), Math.round(g2 / n), Math.round(b2 / n)];
    }
    return { bubble: await mean(a), pane: await mean(b) };
  }, { a: bubblePng.toString("base64"), b: panePng.toString("base64") });
  fs.writeFileSync(path.join(SHOTS, "bubble-fill.png"), bubblePng);
  fs.writeFileSync(path.join(SHOTS, "pane-beside-bubble.png"), panePng);
  fs.writeFileSync(path.join(SHOTS, "contrast-extra.json"), JSON.stringify({ composer, connect, means, shadow: edge.shadow }, null, 2));
  assert.ok(composer && composer.ratio >= 4.5, `composer ${composer && composer.ratio}`);
  assert.ok(connect && connect.ratio >= 3, `connect apps ${connect && connect.ratio}`);
  const fillRatio = ratio(means.bubble, means.pane);
  const hasEdge = /inset/.test(edge.shadow);
  assert.ok(fillRatio >= 1.2 || hasEdge, `bubble fill vs pane ${fillRatio.toFixed(2)} rgb ${means.bubble} vs ${means.pane}; inset ring ${hasEdge}`);
  await b2.close();
}

async function testModelMenu() {
  const contrast = await contrastReport(MENU, { scheme: "light" });
  fs.writeFileSync(path.join(SHOTS, "contrast-menu.json"), JSON.stringify(contrast, null, 2));
  assert.ok(contrast.modelMenuItem && contrast.modelMenuItem.ratio >= 4.5, `menu item ${contrast.modelMenuItem && contrast.modelMenuItem.ratio}`);

  const { browser, page } = await openFixture(MENU, { scheme: "light" });
  await injectExtension(page);
  await setTheme(page, { blur: 16, dark: 0 });
  await page.evaluate(() => {
    const m = document.querySelector('[role="menu"]');
    if (m && m.parentElement) m.parentElement.style.transform = "translate(820px, 561px)";
  });
  const vis = await page.evaluate(() => {
    const menu = document.querySelector('[role="menu"]');
    const mr = menu.getBoundingClientRect();
    const items = [...menu.querySelectorAll('[role="menuitemcheckbox"]')].map((el) => {
      const r = el.getBoundingClientRect();
      return {
        text: (el.innerText || "").trim().slice(0, 40),
        top: r.top,
        bottom: r.bottom,
        left: r.left,
        right: r.right,
        inside: r.top >= mr.top - 1 && r.bottom <= mr.bottom + 1 && r.left >= mr.left - 1 && r.right <= mr.right + 1 && r.height > 8,
      };
    });
    const bg = getComputedStyle(menu).backgroundColor;
    return { bg, menu: { w: mr.width, h: mr.height }, items };
  });
  fs.writeFileSync(path.join(SHOTS, "menu-visibility.json"), JSON.stringify(vis, null, 2));
  await page.screenshot({ path: path.join(SHOTS, "model-menu.png") });
  await browser.close();
  assert.match(vis.bg, /rgba?\(16,\s*18,\s*24,\s*0\.8\)/);
  const heavy = vis.items.find((it) => /heavy/i.test(it.text));
  assert.ok(heavy, "Heavy item present");
  assert.equal(heavy.inside, true, `Heavy must sit inside the menu: ${JSON.stringify(heavy)}`);
  assert.ok(vis.items.every((it) => it.inside), "every model-menu item fully inside the menu");
}

async function testCheckerAndThemeOff() {
  const blur = await blurControl(CHAT, { scheme: "light", backdrop: "checker", outDir: SHOTS, tag: "r8-" });
  fs.writeFileSync(path.join(SHOTS, "blur-checker.json"), JSON.stringify(blur, null, 2));
  for (const name of ["composer", "sidebar"]) {
    const row = blur[name];
    const tex8 = row.b8_vs_b32.stdA;
    const tex32 = row.b8_vs_b32.stdB;
    const off = row.b32_vs_off.stdB;
    assert.ok(tex32 < 0.2 * tex8, `${name} tex32 ${tex32} must be < 0.2 * tex8 ${tex8}`);
    assert.ok(off > 100, `${name} theme-off checker std ${off} must stay near 127.5`);
    assert.ok(off > tex32 * 20, `${name} theme-off std must stay far above tex32`);
  }

  const offShot = async (inject) => {
    const { browser, page } = await openFixture(CHAT, { scheme: "light" });
    if (inject) {
      await injectExtension(page);
      await setTheme(page, { enabled: false });
    }
    const png = await page.screenshot();
    await browser.close();
    return png;
  };
  const themedOff = await offShot(true);
  const stock = await offShot(false);
  fs.writeFileSync(path.join(SHOTS, "theme-off.png"), themedOff);
  fs.writeFileSync(path.join(SHOTS, "stock.png"), stock);
  const { browser, page } = await openFixture(CHAT, { scheme: "light" });
  const diff = await compare(page, themedOff, stock);
  await browser.close();
  fs.writeFileSync(path.join(SHOTS, "theme-off-mae.json"), JSON.stringify(diff, null, 2));
  assert.equal(diff.mae, 0, `theme-off vs stock MAE ${diff.mae}`);
}

async function testBubbleFillContrast() {
  const { browser, page } = await openFixture(CHAT, { scheme: "light" });
  await injectExtension(page);
  await setTheme(page, { blur: 16, dark: 0 });
  const measured = await page.evaluate(async () => {
    const bubble = document.querySelector(`[data-testid="user-message"]`);
    const br = bubble.getBoundingClientRect();
    const log = bubble.closest(`[role="log"]`);
    const lr = log.getBoundingClientRect();
    const paneClip = { x: lr.x + 24, y: br.y, width: 48, height: Math.max(8, br.height) };
    const parsed = getComputedStyle(bubble).backgroundColor.match(/rgba?\(([^)]+)\)/)[1].split(",").map((n) => Number(n.trim()));
    return { paneClip, fill: parsed.slice(0, 3), alpha: parsed.length > 3 ? parsed[3] : 1 };
  });
  const panePng = await page.screenshot({ clip: measured.paneClip });
  const pane = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = "data:image/png;base64," + b64;
    await img.decode();
    const c = new OffscreenCanvas(img.width, img.height);
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    let r = 0, g2 = 0, b2 = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; g2 += d[i + 1]; b2 += d[i + 2]; n++; }
    return [r / n, g2 / n, b2 / n];
  }, panePng.toString("base64"));
  await browser.close();
  const composited = measured.fill.map((c, i) => c * measured.alpha + pane[i] * (1 - measured.alpha));
  const fillRatio = ratio(composited, pane);
  console.log(`user bubble fill vs pane: ${fillRatio.toFixed(2)}:1 (composited ${composited.map((n) => n.toFixed(1)).join(",")} over pane ${pane.map((n) => n.toFixed(1)).join(",")})`);
  assert.ok(fillRatio >= 1.2, `composited bubble fill vs pane ${fillRatio.toFixed(2)}:1`);
}

testCssHooks();
await testChatHooksAndContrast();
await testModelMenu();
await testCheckerAndThemeOff();
await testBubbleFillContrast();
console.log("signed-in-fixture.test.mjs: all checks passed");
