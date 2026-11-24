"use strict";

const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const settingsSource = fs.readFileSync(path.join(root, "src", "settings.js"), "utf8");

function loadWgSettings() {
  const context = { globalThis: {}, console };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(settingsSource, context);
  return context.wgSettings;
}

function testDefaults() {
  const s = loadWgSettings();
  assert.deepEqual(s.DEFAULTS, {
    wgEnabled: true,
    wgDensity: 1,
    wgBlur: 16,
    wgDarkness: 0.72,
  });
  assert.deepEqual(s.STORAGE_KEYS, [
    "wgEnabled",
    "wgDensity",
    "wgBlur",
    "wgDarkness",
  ]);
}

function testClamps() {
  const s = loadWgSettings();
  assert.equal(s.clampDensity(0.1), 0.5);
  assert.equal(s.clampDensity(99), 2);
  assert.equal(s.clampBlur(3), 8, "blur floor 8px");
  assert.equal(s.clampBlur(100), 32);
  assert.equal(s.clampDarkness(-1), 0);
  assert.equal(s.clampDarkness(2), 1);
}

function testMapFromStorageClamps() {
  const s = loadWgSettings();
  const mapped = s.mapFromStorage({
    wgEnabled: false,
    wgDensity: 0.1,
    wgBlur: 2,
    wgDarkness: 1.5,
  });
  assert.equal(mapped.wgEnabled, false);
  assert.equal(mapped.wgDensity, 0.5);
  assert.equal(mapped.wgBlur, 8);
  assert.equal(mapped.wgDarkness, 1);
}

function testMapForStorageWrite() {
  const s = loadWgSettings();
  const out = s.mapForStorage({
    wgEnabled: true,
    wgDensity: 3,
    wgBlur: 7.2,
    wgDarkness: -0.5,
  });
  assert.equal(out.wgDensity, 2);
  assert.equal(out.wgBlur, 8);
  assert.equal(out.wgDarkness, 0);
}

function testEmptyStorageUsesDefaults() {
  const s = loadWgSettings();
  assert.deepEqual(s.mapFromStorage({}), s.DEFAULTS);
}

[
  testDefaults,
  testClamps,
  testMapFromStorageClamps,
  testMapForStorageWrite,
  testEmptyStorageUsesDefaults,
].forEach((fn) => fn());

console.log("storage-settings.test.js: all checks passed");