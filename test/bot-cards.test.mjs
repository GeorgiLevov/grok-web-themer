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
await opened.browser.close();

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

console.log("bot-cards", JSON.stringify({ on, offGaze: off.gaze, offMark: off.mark }));
if (fails.length) {
  for (const line of fails) console.log("bot-fail", line);
  assert.equal(fails.length, 0, fails.join("\n"));
}
console.log("bot-cards.test.mjs: pass");
