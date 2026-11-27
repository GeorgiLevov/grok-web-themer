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
    wgBlur: 0,
    wgDarkness: 0,
  });
  assert.deepEqual(s.STORAGE_KEYS, ["wgEnabled", "wgBlur", "wgDarkness", "wgSchema"]);
}

function testClamps() {
  const s = loadWgSettings();
  assert.equal(s.MIN_BLUR, 0);
  assert.equal(s.clampBlur(0), 0, "blur 0 is allowed");
  assert.equal(s.clampBlur(3), 3, "blur below the old floor stays");
  assert.equal(s.clampBlur(-1), 0);
  assert.equal(s.clampBlur(100), 32);
  assert.equal(s.clampDarkness(-1), 0);
  assert.equal(s.clampDarkness(2), 1);
}

function testMapFromStorageClamps() {
  const s = loadWgSettings();
  const mapped = s.mapFromStorage({
    wgEnabled: false,
    wgBlur: 2,
    wgDarkness: 1.5,
    wgSchema: 3,
  });
  assert.equal(mapped.wgEnabled, false);
  assert.equal(mapped.wgBlur, 2);
  assert.equal(mapped.wgDarkness, 1);
}

function testMapFromStorageV1DarknessMigrate() {
  const s = loadWgSettings();
  const mapped = s.mapFromStorage({ wgDarkness: 0.72 });
  assert.equal(mapped.wgDarkness, 0);
}

function testMapForStorageWrite() {
  const s = loadWgSettings();
  const out = s.mapForStorage({
    wgEnabled: true,
    wgBlur: 7.2,
    wgDarkness: -0.5,
  });
  assert.equal(out.wgBlur, 7);
  assert.equal(out.wgDarkness, 0);
}

function testEmptyStorageUsesDefaults() {
  const s = loadWgSettings();
  assert.deepEqual(s.mapFromStorage({}), s.DEFAULTS);
  assert.equal(s.mapFromStorage({}).wgBlur, 0);
  assert.equal(s.mapFromStorage({ wgBlur: 16, wgSchema: 2 }).wgBlur, 16);
}

function testBlurZeroAcceptedAndSavedStays() {
  const s = loadWgSettings();
  assert.equal(s.mapFromStorage({ wgBlur: 0, wgSchema: 2 }).wgBlur, 0);
  assert.equal(s.clampBlur(0), 0);
  assert.equal(s.mapFromStorage({ wgBlur: 12, wgSchema: 2 }).wgBlur, 12);
  assert.equal(s.mapForStorage({ wgEnabled: true, wgBlur: 12, wgDarkness: 0 }).wgBlur, 12);
}

[
  testDefaults,
  testClamps,
  testMapFromStorageClamps,
  testMapFromStorageV1DarknessMigrate,
  testMapForStorageWrite,
  testEmptyStorageUsesDefaults,
  testBlurZeroAcceptedAndSavedStays,
].forEach((fn) => fn());

console.log("storage-settings.test.js: all checks passed");