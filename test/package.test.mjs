"use strict";

import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import {
  packageExtension,
  isPathAllowlisted,
  collectAllowlistedRelativePaths,
} from "../scripts/package.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");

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
    for (const entry of entries) {
      assert.ok(
        isPathAllowlisted(entry),
        `${label}: disallowed path in zip: ${entry}`
      );
    }
    const expected = collectAllowlistedRelativePaths(root);
    for (const rel of expected) {
      assert.ok(entries.includes(rel), `${label}: missing allowlisted file: ${rel}`);
    }
  }
}

function testFirefoxManifestKeepsGecko() {
  const manifest = readManifestFromZip(firefoxZip);
  assert.ok(manifest.browser_specific_settings?.gecko?.id, "Firefox zip must keep gecko block");
}

function testEdgeManifestMv3() {
  const manifest = readManifestFromZip(edgeZip);
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, "Grok Wet Glass");
  assert.equal(manifest.version, "0.2.0");
  assert.ok(manifest.action, "action required");
  assert.ok(Array.isArray(manifest.content_scripts) && manifest.content_scripts.length >= 1);
  assert.deepEqual(manifest.permissions, ["storage"]);
  assert.equal(manifest.browser_specific_settings, undefined);
  const block = JSON.stringify(manifest);
  assert.ok(!block.includes('"gecko"'), "Edge zip manifest must not contain gecko keys");

  const entries = new Set(listZipEntries(edgeZip));
  for (const p of collectManifestPaths(manifest)) {
    assert.ok(entries.has(p), `Edge zip missing path from manifest: ${p}`);
  }
}

testAllowlistedZips();
testFirefoxManifestKeepsGecko();
testEdgeManifestMv3();

console.log("package.test.mjs: all checks passed");