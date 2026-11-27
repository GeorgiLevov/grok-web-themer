/**
 * Bot request cards. Synthetic fixture only. No hashed class hooks.
 * Card glass, AA text, a focus ring, and a Messaged-chip avatar that stays put.
 */
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FIX = path.join(ROOT, "test", "fixtures", "bot-cards-synthetic.html");

process.env.EXT_DIR = process.env.EXT_DIR || ROOT;
process.env.CHROME = process.env.CHROME || "/usr/bin/google-chrome";

const { openFixture, injectExtension, setTheme } = await import("./r8/harness.mjs");

function paintScript() {
  const lum = (rgb) => {
    const f = rgb.map((v) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2];
  };
  const parse = (text) => {
    const m = String(text).match(/[\d.]+/g);
    if (!m) return [0, 0, 0, 0];
    const n = m.map(Number);
    return [n[0], n[1], n[2], n.length > 3 ? n[3] : 1];
  };
  const bgOf = (el) => {
    let node = el;
    while (node) {
      const p = parse(getComputedStyle(node).backgroundColor);
      if (p[3] >= 0.5) return p.slice(0, 3);
      node = node.parentElement;
    }
    return [44, 44, 43];
  };
  const ratio = (el) => {
    const fg = parse(getComputedStyle(el).color);
    const bg = bgOf(el);
    const a = lum(fg.slice(0, 3));
    const b = lum(bg);
    return +((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2);
  };
  const card = document.querySelector('section[data-state="live"]');
  const cardBg = parse(getComputedStyle(card).backgroundColor);
  const close = card.querySelector("[data-slot='request-card-header'] button");
  close.focus({ focusVisible: true });
  const ring = getComputedStyle(close);
  const gaze = document.querySelector("button[aria-label^='View messages with'] [data-bot-gaze-mark]");
  const mark = document.querySelector("button[aria-label^='View messages with'] span[aria-hidden='true']");
  return {
    cardBg: getComputedStyle(card).backgroundColor,
    cardAlpha: cardBg[3],
    cardBlur: getComputedStyle(card).backdropFilter || getComputedStyle(card).webkitBackdropFilter,
    cardShadow: getComputedStyle(card).boxShadow,
    title: ratio(card.querySelector("[data-slot='request-card-title']")),
    row: ratio(card.querySelector("[role='group'] > div span:not([aria-hidden])")),
    badge: ratio(card.querySelector("[role='group'] > div > span[aria-hidden='true']")),
    detail: ratio(document.querySelector("[data-state='running'] [data-slot='request-card-detail']")),
    running: ratio(document.querySelector("[data-variant='running']")),
    success: ratio(document.querySelector("[data-variant='success']")),
    dismissed: getComputedStyle(document.querySelector("section[data-state='dismissed']")).backgroundColor,
    outline: ring.outlineStyle + " " + ring.outlineWidth + " " + ring.outlineColor,
    gaze: getComputedStyle(gaze).color,
    mark: getComputedStyle(mark).color,
  };
}

const opened = await openFixture(FIX, { scheme: "light" });
await injectExtension(opened.page);
await setTheme(opened.page, { enabled: false, blur: 0, dark: 0 });
const off = await opened.page.evaluate(paintScript);
await setTheme(opened.page, { enabled: true, blur: 16, dark: 0 });
const on = await opened.page.evaluate(paintScript);
const states = await opened.page.evaluate(() => {
  const parse = (text) => {
    const m = String(text).match(/[\d.]+/g);
    if (!m) return [0, 0, 0, 1];
    const n = m.map(Number);
    return [n[0], n[1], n[2], n.length > 3 ? n[3] : 1];
  };
  const over = (fg, bg) => {
    const a = fg[3] == null ? 1 : fg[3];
    return [
      Math.round(fg[0] * a + bg[0] * (1 - a)),
      Math.round(fg[1] * a + bg[1] * (1 - a)),
      Math.round(fg[2] * a + bg[2] * (1 - a)),
    ];
  };
  const lum = (rgb) => {
    const f = rgb.map((v) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2];
  };
  const ratio = (a, b) => {
    const A = lum(a);
    const B = lum(b);
    return +((Math.max(A, B) + 0.05) / (Math.min(A, B) + 0.05)).toFixed(2);
  };
  const row = document.querySelector('section[data-state="live"] [role="group"] > div');
  const card = parse(getComputedStyle(row.parentElement.closest("section")).backgroundColor);
  const rest = over(parse(getComputedStyle(row).backgroundColor), card.slice(0, 3).concat([1]));
  const close = document.querySelector("[data-slot='request-card-header'] button");
  const closeColor = parse(getComputedStyle(close).color);
  return { rest, card: card.slice(0, 3), close: ratio(closeColor.slice(0, 3), card.slice(0, 3)) };
});
await opened.page.hover('section[data-state="live"] [role="group"] > div');
const hoverBg = await opened.page.evaluate(() => getComputedStyle(document.querySelector('section[data-state="live"] [role="group"] > div')).backgroundColor);
const backdropRatios = await opened.page.evaluate(() => {
  const parse = (text) => {
    const m = String(text).match(/[\d.]+/g);
    if (!m) return [0, 0, 0, 1];
    const n = m.map(Number);
    return [n[0], n[1], n[2], n.length > 3 ? n[3] : 1];
  };
  const over = (fg, bg) => {
    const a = fg[3] == null ? 1 : fg[3];
    return [
      Math.round(fg[0] * a + bg[0] * (1 - a)),
      Math.round(fg[1] * a + bg[1] * (1 - a)),
      Math.round(fg[2] * a + bg[2] * (1 - a)),
    ];
  };
  const lum = (rgb) => {
    const f = rgb.map((v) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2];
  };
  const ratio = (a, b) => {
    const A = lum(a);
    const B = lum(b);
    return +((Math.max(A, B) + 0.05) / (Math.min(A, B) + 0.05)).toFixed(2);
  };
  const rows = document.querySelectorAll('section[data-state="live"] [role="group"] > div');
  const card = parse(getComputedStyle(rows[0].closest("section")).backgroundColor);
  const rest = parse(getComputedStyle(rows[1]).backgroundColor);
  const hover = parse(getComputedStyle(rows[0]).backgroundColor);
  const text = parse(getComputedStyle(rows[0]).color).slice(0, 3);
  const names = { white: [255, 255, 255], "mid-rain": [90, 100, 110], black: [0, 0, 0] };
  const out = {};
  for (const [name, backdrop] of Object.entries(names)) {
    const cardPx = over(card, backdrop.concat([1]));
    const restPx = over(rest, cardPx.concat([1]));
    const hoverPx = over(hover, cardPx.concat([1]));
    out[name] = { hover: ratio(hoverPx, restPx), text: ratio(text, hoverPx) };
  }
  return out;
});
await opened.page.locator('section[data-state="live"] [role="group"] > div[tabindex="0"]').focus();
const rowRing = await opened.page.evaluate(() => {
  const row = document.querySelector('section[data-state="live"] [role="group"] > div');
  const ring = getComputedStyle(row);
  return ring.outlineStyle + " " + ring.outlineWidth + " " + ring.outlineColor;
});
await opened.browser.close();

const chat = await openFixture(path.join(ROOT, "test", "fixtures", "chat-signed-in-redacted.html"), { scheme: "light" });
await injectExtension(chat.page);
await setTheme(chat.page, { enabled: true, blur: 0, dark: 0 });
const newBadge = await chat.page.evaluate(() => {
  const el = [...document.querySelectorAll('[data-slot="badge"]')].find((node) => node.textContent.trim() === "New");
  return el ? getComputedStyle(el).backgroundColor : "missing";
});
await chat.browser.close();

const fails = [];
if (!(on.cardAlpha >= 0.9)) fails.push("card root transparent ON " + on.cardBg);
if (!String(on.cardBlur).includes("blur(24px)")) fails.push("card blur " + on.cardBlur);
if (!String(on.cardShadow).includes("1px")) fails.push("card border " + on.cardShadow);
if (on.dismissed === "rgba(0, 0, 0, 0)") fails.push("dismissed card transparent " + on.dismissed);
for (const key of ["title", "row", "badge", "detail", "running", "success"]) {
  if (!(on[key] >= 4.5)) fails.push(key + " contrast " + on[key]);
}
if (!on.outline.includes("solid") || !on.outline.includes("rgb(142, 182, 255)")) fails.push("focus ring " + on.outline);
if (on.gaze !== off.gaze) fails.push("chip gaze ON " + on.gaze + " OFF " + off.gaze);
if (on.mark !== off.mark) fails.push("chip mark ON " + on.mark + " OFF " + off.mark);
const hp = hoverBg.match(/[\d.]+/g).map(Number);
const hoverAlpha = hp.length > 3 ? hp[3] : 1;
const hover = [0, 1, 2].map((i) => Math.round(hp[i] * hoverAlpha + states.card[i] * (1 - hoverAlpha)));
const hoverRatio = (() => {
  const lum = (rgb) => {
    const f = rgb.slice(0, 3).map((v) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2];
  };
  const A = lum(hover);
  const B = lum(states.rest);
  return +((Math.max(A, B) + 0.05) / (Math.min(A, B) + 0.05)).toFixed(2);
})();
if (!(hoverRatio >= 3)) fails.push("row hover vs rest " + hoverRatio + " hover " + hoverBg);
for (const [name, row] of Object.entries(backdropRatios)) {
  if (!(row.hover >= 3)) fails.push(name + " hover vs rest " + row.hover);
  if (!(row.text >= 4.5)) fails.push(name + " text on hover " + row.text);
}
if (!(states.close >= 3)) fails.push("close X vs card " + states.close);
if (!rowRing.includes("solid") || !rowRing.includes("rgb(142, 182, 255)")) fails.push("row focus ring " + rowRing);
if (newBadge !== "rgba(0, 0, 0, 0)") fails.push("New badge bg " + newBadge);

console.log("bot-cards", JSON.stringify({ on, offGaze: off.gaze, offMark: off.mark, hoverRatio, backdrops: backdropRatios, close: states.close, rowRing, newBadge }));
if (fails.length) {
  for (const line of fails) console.log("bot-fail", line);
  assert.equal(fails.length, 0, fails.join("\n"));
}
console.log("bot-cards.test.mjs: pass");
