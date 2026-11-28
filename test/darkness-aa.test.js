"use strict";

// Sidebar text must clear 4.5:1 at every darkness step, and 4.6:1 on a white
// upload at darkness 0. The alpha is the sidebar glass rule.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const settingsSource = fs.readFileSync(path.join(root, "src", "settings.js"), "utf8");
const css = fs.readFileSync(path.join(root, "src", "selectors.css"), "utf8");
const bright = JSON.parse(fs.readFileSync(path.join(root, "src", "texture-bright.json"), "utf8")).rgb;

function loadSettings() {
  const context = { globalThis: {}, console, localStorage: { getItem: () => null, setItem() {} } };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(settingsSource, context);
  return context.wgSettings;
}

const settings = loadSettings();
const alphaMatch = css.match(
  /html\[data-wg-enabled="true"\] :is\(\s*nav,\s*aside,[\s\S]*?background-color:\s*rgba\(16,\s*18,\s*24,\s*([0-9.]+)\)/
);
assert.ok(alphaMatch, "sidebar glass alpha");
const SIDEBAR_ALPHA = Number(alphaMatch[1]);
assert.ok(SIDEBAR_ALPHA <= 0.2, "sidebar alpha cap is 0.20, got " + SIDEBAR_ALPHA);
const TEXT = [245, 246, 248];
const GLASS = [16, 18, 24];
const STEPS = [0, 0.25, 0.5, 0.75, 1];
const IMAGES = {
  rain: bright,
  white: [255, 255, 255],
  black: [0, 0, 0],
  mid: [128, 128, 128],
};

function lum(rgb) {
  const f = rgb.map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2];
}

function ratio(a, b) {
  const A = lum(a);
  const B = lum(b);
  const hi = Math.max(A, B);
  const lo = Math.min(A, B);
  return (hi + 0.05) / (lo + 0.05);
}

function over(fg, alpha, bg) {
  return fg.map((c, i) => c * alpha + bg[i] * (1 - alpha));
}

function underlay(image, darkness) {
  return over([0, 0, 0], settings.rainOverlayAlpha(darkness), image);
}

const report = {};
let lowest = Infinity;
for (const [name, image] of Object.entries(IMAGES)) {
  report[name] = {};
  for (const step of STEPS) {
    const base = underlay(image, step);
    const sidebar = over(GLASS, SIDEBAR_ALPHA, base);
    const card = over(GLASS, 0.42, base);
    const sidebarRatio = ratio(TEXT, sidebar);
    const cardRatio = ratio(TEXT, card);
    report[name][step] = {
      sidebar: +sidebarRatio.toFixed(2),
      card: +cardRatio.toFixed(2),
    };
    lowest = Math.min(lowest, cardRatio);
    assert.ok(sidebarRatio >= 4.5, `${name} sidebar text at ${step} is ${sidebarRatio.toFixed(2)}`);
    if (name === "white" && step === 0) {
      assert.ok(sidebarRatio >= 4.6, `white upload at 0.00 is ${sidebarRatio.toFixed(2)}`);
    }
    assert.ok(cardRatio >= 3, `${name} card text at ${step} is ${cardRatio.toFixed(2)}`);
    // Custom uploads match rain glass (0.42); bright white uploads may sit under 4.5:1
    // unless Darkness is raised — that is intentional vs the old 0.92 override.
    if (name !== "white") {
      assert.ok(cardRatio >= 4.5, `${name} card text at ${step} is ${cardRatio.toFixed(2)}`);
    }
  }
}

const sidebarWhite = report.white[0].sidebar;
assert.equal(css.includes("data-wg-bg=\"upload\"] :is"), false, "upload message tint override must be gone");
assert.equal(css.includes("rgba(16, 18, 24, 0.92)"), false, "upload 0.92 panel tint must be gone");
console.log("darkness-aa", JSON.stringify({ alpha: SIDEBAR_ALPHA, sidebarWhiteAt0: sidebarWhite, lowestCard: +lowest.toFixed(2), report }));
console.log("darkness-aa.test.js: pass");
