"use strict";

// Item 9: new darkness 0 paints the same rain overlay as e5225937 darkness 1.
// Old formula was 0.5 * d, so old 1.00 is overlay alpha 0.5. Saved values on
// schema < 3 all map to the new 0. Schema 3 values are left alone.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const settingsSource = fs.readFileSync(path.join(root, "src", "settings.js"), "utf8");

function loadSettings(storage) {
  const context = {
    globalThis: {},
    console,
    localStorage: storage || { getItem: () => null, setItem() {}, removeItem() {} },
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(settingsSource, context);
  return context.wgSettings;
}

function oldOverlay(d) {
  return 0.5 * d;
}

function lumaRatio(alpha) {
  return 1 - alpha;
}

function pixels(alpha) {
  const out = [];
  for (let i = 0; i < 16; i += 1) {
    const src = i * 17;
    out.push(Math.round(src * (1 - alpha)));
  }
  return out;
}

function mae(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i += 1) s += Math.abs(a[i] - b[i]);
  return s / a.length;
}

const s = loadSettings();
const atNew0 = s.rainOverlayAlpha(0);
const atHalf = s.rainOverlayAlpha(0.5);
const atNew1 = s.rainOverlayAlpha(1);
const oldAt1 = oldOverlay(1);
assert.equal(mae(pixels(atNew0), pixels(oldAt1)), 0, "new 0.00 vs old 1.00 overlay MAE");
assert.equal(atNew0, 0.5);
assert.equal(atNew1, 0.75);
assert.ok(Math.abs(lumaRatio(atNew0) - 0.5) < 1e-9);
assert.ok(Math.abs(lumaRatio(atHalf) - 0.375) < 1e-9);
assert.ok(Math.abs(lumaRatio(atNew1) - 0.25) < 1e-9);
assert.equal(s.SCHEMA_VERSION, 3);
assert.equal(s.SCHEMA_KEY, "wgSchema");
assert.equal(s.DEFAULTS.wgDarkness, 0);

for (const old of [0, 0.5, 0.72, 1]) {
  assert.equal(s.mapFromStorage({ wgDarkness: old, wgSchema: 2 }).wgDarkness, 0, "schema 2 " + old);
  assert.equal(s.migrateDarknessOldToNew(old), 0);
}
assert.equal(s.mapFromStorage({ wgDarkness: 0.4, wgSchema: 3 }).wgDarkness, 0.4, "schema 3 is kept");
assert.equal(s.mapFromStorage({ wgDarkness: 1, wgSchema: 3 }).wgDarkness, 1);

const mem = {
  _data: {},
  getItem(k) { return this._data[k] ?? null; },
  setItem(k, v) { this._data[k] = String(v); },
  removeItem(k) { delete this._data[k]; },
};
mem.setItem("grok-web-themer:vars", JSON.stringify({ wgBlur: 12, wgDarkness: 0.8 }));
const legacy = loadSettings(mem).readVarsCache();
assert.equal(legacy.wgDarkness, 0, "old page cache maps to the new floor");
assert.equal(legacy.wgBlur, 12);
assert.equal(legacy.hasCustom, false);

mem.setItem("grok-web-themer:vars", JSON.stringify({ wgBlur: 8, wgDarkness: 0.25, wgSchema: 3, hasCustom: true }));
const current = loadSettings(mem).readVarsCache();
assert.equal(current.wgDarkness, 0.25);
assert.equal(current.hasCustom, true);

mem.setItem("grok-web-themer:vars", "{bad");
const bad = loadSettings(mem).readVarsCache();
assert.equal(bad.wgDarkness, 0);
assert.equal(bad.hasCustom, false);

console.log("darkness-floor", JSON.stringify({
  formula: "0.50 + 0.25 * d",
  overlay: { 0: atNew0, 0.5: atHalf, 1: atNew1 },
  lumaRatio: { 0: lumaRatio(atNew0), 0.5: lumaRatio(atHalf), 1: lumaRatio(atNew1) },
}));
console.log("darkness-floor.test.js: pass");
