"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { pathToFileURL } = require("node:url");

const root = path.join(__dirname, "..");
const settingsSource = fs.readFileSync(path.join(root, "src", "settings.js"), "utf8");

function loadWgSettings() {
  const context = { globalThis: {}, console };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(settingsSource, context);
  return context.wgSettings;
}

const MIGRATION_TABLE = [
  { old: 0, new: 0 },
  { old: 0.5, new: 0 },
  { old: 0.72, new: 0 },
  { old: 0.99, new: 0 },
  { old: 1, new: 0 },
  { old: 1.5, new: 0.5 },
  { old: 2, new: 1 },
];

function testDarknessMigrationTable() {
  const s = loadWgSettings();
  for (const row of MIGRATION_TABLE) {
    const mapped = s.migrateDarknessOldToNew(row.old);
    assert.equal(
      mapped,
      row.new,
      `old darkness ${row.old} should map to ${row.new}, got ${mapped}`
    );
  }
}

async function testRainBrightnessPreservesAtOldMax() {
  const mathPath = pathToFileURL(path.join(root, "src", "theme-math.mjs")).href;
  const { migrateDarknessOldToNew, rainOverlayAlpha, rainBrightnessV1 } = await import(mathPath);
  const oldAtMax = 1;
  const newMapped = migrateDarknessOldToNew(oldAtMax);
  assert.equal(newMapped, 0);
  const v1Bright = rainBrightnessV1(oldAtMax);
  const overlayAtNew0 = rainOverlayAlpha(newMapped);
  assert.equal(v1Bright, 0.75, "old max maps to 0.75 filter brightness");
  assert.equal(overlayAtNew0, 0.5, "new 0 overlay matches old darkness 1");
  assert.equal(rainOverlayAlpha(1), 0.75, "new max overlay alpha is 0.75");
}

function testSchemaConstants() {
  const s = loadWgSettings();
  assert.equal(s.SCHEMA_VERSION, 3);
  assert.equal(s.SCHEMA_KEY, "wgSchema");
  assert.deepEqual([...s.STORAGE_KEYS], ["wgEnabled", "wgBlur", "wgDarkness", "wgSchema"]);
  assert.deepEqual({ ...s.DEFAULTS }, { wgEnabled: true, wgBlur: 0, wgDarkness: 0 });
}

async function main() {
  testDarknessMigrationTable();
  await testRainBrightnessPreservesAtOldMax();
  testSchemaConstants();
  console.log("darkness-migration.test.js: all checks passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});