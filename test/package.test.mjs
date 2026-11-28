"use strict";

import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import {
  packageExtension,
  isPathAllowlisted,
  collectRuntimeRelativePaths,
  walkDir,
} from "../scripts/package.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");

const PACKAGE_DENY = ["src/theme-math.mjs", "src/texture-bright.json"];
const WET_GLASS_RE = /wet[- ]?glass/i;
const GECKO_ID = ["grok", "rainy", "glass", "web", "theme"].join("-") + "@gl-games";
const ENABLED_CACHE_KEY = "grok-web-themer:enabled";
const EXPECTED_ICON_BYTES = {
  "assets/icons/icon-16.png": 426,
  "assets/icons/icon-32.png": 986,
  "assets/icons/icon-48.png": 2488,
  "assets/icons/icon-128.png": 8187,
};

/** @returns {string[]} zip entry paths (no trailing slash on dirs) */
function listZipEntries(zipPath) {
  const out = execFileSync("unzip", ["-l", zipPath], { encoding: "utf8" });
  const entries = [];
  for (const line of out.split("\n")) {
    const m = line.match(/^\s*\d+\s+\d{2,}-\d{2}-\d{2}\s+\d{2}:\d{2}\s+(.+)$/);
    if (!m) {
      continue;
    }
    const name = m[1].trim();
    if (name && !name.endsWith("/")) {
      entries.push(name);
    }
  }
  return entries;
}

function readManifestFromZip(zipPath) {
  const raw = execFileSync("unzip", ["-p", zipPath, "manifest.json"], { encoding: "utf8" });
  return JSON.parse(raw);
}

function collectManifestPaths(manifest) {
  const paths = new Set();
  if (manifest.icons) {
    for (const p of Object.values(manifest.icons)) {
      paths.add(p);
    }
  }
  if (manifest.action?.default_icon) {
    for (const p of Object.values(manifest.action.default_icon)) {
      paths.add(p);
    }
  }
  if (manifest.action?.default_popup) {
    paths.add(manifest.action.default_popup);
  }
  for (const entry of manifest.content_scripts || []) {
    for (const p of entry.js || []) {
      paths.add(p);
    }
    for (const p of entry.css || []) {
      paths.add(p);
    }
  }
  for (const block of manifest.web_accessible_resources || []) {
    for (const p of block.resources || []) {
      paths.add(p);
    }
  }
  return paths;
}

const built = packageExtension(root);
const { firefoxZip, edgeZip } = built;

function testAllowlistedZips() {
  for (const [label, zipPath] of [
    ["Firefox", firefoxZip],
    ["Edge", edgeZip],
  ]) {
    const entries = listZipEntries(zipPath);
    assert.ok(entries.includes("manifest.json"), `${label}: manifest.json must be at zip root`);
    for (const denied of PACKAGE_DENY) {
      assert.ok(!entries.includes(denied), `${label}: test-only file must not ship: ${denied}`);
    }
    for (const entry of entries) {
      assert.ok(
        isPathAllowlisted(entry, root),
        `${label}: disallowed path in zip: ${entry}`
      );
    }
    const expected = collectRuntimeRelativePaths(root);
    for (const rel of expected) {
      assert.ok(entries.includes(rel), `${label}: missing runtime file: ${rel}`);
    }
  }
}

function isBinaryZipEntry(entry) {
  return /\.(webp|png)$/i.test(entry);
}

function assertZipNoWetGlass(zipPath, label) {
  for (const entry of listZipEntries(zipPath)) {
    assert.ok(!WET_GLASS_RE.test(entry), `${label}: path matches wet-glass: ${entry}`);
    if (!isBinaryZipEntry(entry)) {
      const text = execFileSync("unzip", ["-p", zipPath, entry], { encoding: "utf8" });
      assert.ok(!WET_GLASS_RE.test(text), `${label}: text in ${entry} matches wet-glass`);
    }
  }
}

function testFirefoxManifestKeepsGecko() {
  const manifest = readManifestFromZip(firefoxZip);
  assert.equal(
    manifest.browser_specific_settings?.gecko?.id,
    GECKO_ID,
    "Firefox zip gecko id"
  );
  assert.deepEqual(manifest.background.scripts, ["src/bg-idb.js", "src/background.js"]);
  assert.ok(
    manifest.background.scripts.indexOf("src/bg-idb.js") < manifest.background.scripts.indexOf("src/background.js"),
    "Firefox loads bg-idb.js before background.js"
  );
}

function testEdgeManifestMv3() {
  const manifest = readManifestFromZip(edgeZip);
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, "__MSG_extensionName__");
  assert.equal(manifest.default_locale, "en");
  assert.equal(manifest.version, "0.2.7");
  assert.ok(manifest.action, "action required");
  assert.ok(Array.isArray(manifest.content_scripts) && manifest.content_scripts.length >= 1);
  assert.deepEqual(manifest.permissions, ["storage"]);
  assert.equal(manifest.browser_specific_settings, undefined);
  assert.equal(manifest.background.service_worker, "src/background.js");
  assert.equal(manifest.background.scripts, undefined);
  const block = JSON.stringify(manifest);
  assert.ok(!block.includes('"gecko"'), "Edge zip manifest must not contain gecko keys");

  const entries = new Set(listZipEntries(edgeZip));
  for (const p of collectManifestPaths(manifest)) {
    assert.ok(entries.has(p), `Edge zip missing path from manifest: ${p}`);
  }
}

function testWalkDirSkipsDotfiles() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wg-walk-"));
  fs.mkdirSync(path.join(tmp, "a"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "a", "ok.txt"), "1");
  fs.writeFileSync(path.join(tmp, "a", ".hidden"), "1");
  fs.mkdirSync(path.join(tmp, "a", ".dir"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "a", ".dir", "x"), "1");
  const out = [];
  walkDir(tmp, "fixture", out);
  assert.deepEqual(out, ["fixture/a/ok.txt"]);
  fs.rmSync(tmp, { recursive: true, force: true });
}

function testDotfilesNotPackaged() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wg-pkg-dot-"));
  for (const rel of ["manifest.json", "src", "popup", "upload", "assets", "_locales"]) {
    const from = path.join(root, rel);
    const to = path.join(tmp, rel);
    if (fs.statSync(from).isDirectory()) {
      fs.cpSync(from, to, { recursive: true });
    } else {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
    }
  }
  fs.writeFileSync(path.join(tmp, "src", ".hidden"), "secret");
  fs.mkdirSync(path.join(tmp, "popup", ".dir"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "popup", ".dir", "x"), "x");

  const { firefoxZip: ff, edgeZip: ed } = packageExtension(tmp);
  for (const [label, zipPath] of [
    ["Firefox", ff],
    ["Edge", ed],
  ]) {
    const entries = listZipEntries(zipPath);
    for (const entry of entries) {
      const parts = entry.split("/");
      assert.ok(
        !parts.some((p) => p.startsWith(".")),
        `${label}: dotfile path must not be packaged: ${entry}`
      );
    }
    assert.ok(!entries.includes("src/.hidden"), `${label}: src/.hidden must not ship`);
    assert.ok(!entries.includes("popup/.dir/x"), `${label}: popup/.dir/x must not ship`);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}

function testCacheKeyInZips() {
  for (const [label, zipPath] of [
    ["Firefox", firefoxZip],
    ["Edge", edgeZip],
  ]) {
    const settings = execFileSync("unzip", ["-p", zipPath, "src/settings.js"], {
      encoding: "utf8",
    });
    assert.ok(
      settings.includes(`"${ENABLED_CACHE_KEY}"`),
      `${label}: settings.js must define ${ENABLED_CACHE_KEY}`
    );
  }
}

function testNoWetGlassInZips() {
  assertZipNoWetGlass(firefoxZip, "Firefox");
  assertZipNoWetGlass(edgeZip, "Edge");
}

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

function testDownloadsNotPackaged() {
  const downloadsDir = path.join(root, "downloads");
  const committed = fs
    .readdirSync(downloadsDir)
    .filter((name) => name.endsWith(".zip"))
    .sort();
  const expectedNames = ["grok-web-themer-chromium.zip", "grok-web-themer-firefox.zip"];
  if (committed.length > 0) {
    assert.deepEqual(committed, expectedNames, "downloads zips must use the grok-web-themer names");
  }
  const before = Object.fromEntries(
    committed.map((name) => [name, sha256File(path.join(downloadsDir, name))])
  );

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wg-pkg-downloads-"));
  for (const rel of ["manifest.json", "src", "popup", "upload", "assets", "downloads", "_locales"]) {
    const from = path.join(root, rel);
    const to = path.join(tmp, rel);
    if (fs.statSync(from).isDirectory()) {
      fs.cpSync(from, to, { recursive: true });
    } else {
      fs.copyFileSync(from, to);
    }
  }
  const builtAway = packageExtension(tmp);
  try {
    for (const [label, zipPath] of [
      ["Firefox", builtAway.firefoxZip],
      ["Edge", builtAway.edgeZip],
    ]) {
      for (const entry of listZipEntries(zipPath)) {
        assert.ok(
          !entry.startsWith("downloads/") && entry !== "downloads",
          `${label}: downloads entry must not ship: ${entry}`
        );
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  const after = Object.fromEntries(
    committed.map((name) => [name, sha256File(path.join(downloadsDir, name))])
  );
  assert.deepEqual(after, before, "packaging must not modify downloads/*.zip");
}

function testRuntimeFileCount() {
  const files = collectRuntimeRelativePaths(root);
  assert.equal(files.length, 24, "runtime file count includes settings modal, popup panel, background, and image helpers");
  assert.ok(files.includes("_locales/en/messages.json"));
  assert.ok(files.includes("popup/i18n.js"));
  assert.ok(files.includes("src/settings-modal.js"));
  assert.ok(!files.includes("upload/upload.html"), "upload tab removed; upload is in-panel");
  for (const [label, zipPath] of [
    ["Firefox", firefoxZip],
    ["Edge", edgeZip],
  ]) {
    const entries = listZipEntries(zipPath);
    assert.equal(entries.length, 24, `${label} zip file count`);
    assert.ok(entries.includes("_locales/en/messages.json"), `${label} locale file`);
  }
}

function testIconBytesInZips() {
  for (const [label, zipPath] of [
    ["Firefox", firefoxZip],
    ["Edge", edgeZip],
  ]) {
  for (const [rel, bytes] of Object.entries(EXPECTED_ICON_BYTES)) {
      const listing = execFileSync("unzip", ["-l", zipPath, rel], { encoding: "utf8" });
      const m = listing.match(/^\s*(\d+)\s+/m);
      assert.ok(m, `${label}: ${rel} missing from zip`);
      assert.equal(Number(m[1]), bytes, `${label}: ${rel} byte size in zip`);
    }
  }
}

testAllowlistedZips();
testFirefoxManifestKeepsGecko();
testEdgeManifestMv3();
testWalkDirSkipsDotfiles();
testDotfilesNotPackaged();
testCacheKeyInZips();
testNoWetGlassInZips();
testDownloadsNotPackaged();
testRuntimeFileCount();
testIconBytesInZips();

console.log("package.test.mjs: all checks passed");