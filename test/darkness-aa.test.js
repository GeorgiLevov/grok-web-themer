"use strict";

// Item 9: text contrast at the new darkness steps. Sidebar glass stays 0.08.
// A white upload at the new 0.00 is measured. No extra sidebar tint is added.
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
    const sidebar = over(GLASS, 0.08, base);
    const card = over(GLASS, name === "rain" ? 0.42 : 0.92, base);
    const sidebarRatio = ratio(TEXT, sidebar);
    const cardRatio = ratio(TEXT, card);
    report[name][step] = {
      sidebar: +sidebarRatio.toFixed(2),
      card: +cardRatio.toFixed(2),
    };
    lowest = Math.min(lowest, cardRatio);
    if (!(name === "white" && step === 0)) {
      assert.ok(sidebarRatio >= 4.5, `${name} sidebar text at ${step} is ${sidebarRatio.toFixed(2)}`);
    }
    assert.ok(cardRatio >= 3, `${name} card text at ${step} is ${cardRatio.toFixed(2)}`);
    assert.ok(cardRatio >= 4.5, `${name} card text at ${step} is ${cardRatio.toFixed(2)}`);
  }
}

const sidebarWhite = report.white[0].sidebar;
const uploadRule = css.slice(css.indexOf("data-wg-bg=\"upload\"] :is"));
assert.equal(uploadRule.includes("\n  aside,"), false, "sidebar must not gain a tint");
assert.equal(uploadRule.includes("[data-wg-hook=\"sidebar\"]"), false);
console.log("darkness-aa", JSON.stringify({ sidebarWhiteAt0: sidebarWhite, lowestCard: +lowest.toFixed(2), report }));
if (sidebarWhite < 4.5) {
  console.log(
    "SIDEBAR_WHITE_BELOW_AA",
    sidebarWhite,
    "at new darkness 0.00 on a white upload. No sidebar tint added."
  );
} else {
  assert.ok(sidebarWhite >= 4.5);
}
console.log("darkness-aa.test.js: pass");
