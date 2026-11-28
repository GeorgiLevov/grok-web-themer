// Committed store zips must match the source files they were built from.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { collectRuntimeRelativePaths } from "../scripts/package.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const ZIPS = [
  { label: "Firefox", file: "grok-web-themer-firefox.zip", rewriteManifest: false },
  { label: "Chromium", file: "grok-web-themer-chromium.zip", rewriteManifest: true },
];

function listZipFiles(zipPath) {
  const text = execFileSync("unzip", ["-Z1", zipPath], { encoding: "utf8" });
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((name) => name && !name.endsWith("/"));
}

function zipEntry(zipPath, name) {
  return execFileSync("unzip", ["-p", zipPath, name]);
}

// Same rewrite as scripts/package.mjs for the Chromium (Edge) manifest:
// drop browser_specific_settings and use a service worker.
function chromiumManifestBytes(source) {
  const manifest = JSON.parse(source.toString("utf8"));
  delete manifest.browser_specific_settings;
  const scripts = manifest.background?.scripts || [];
  const worker = scripts.includes("src/background.js")
    ? "src/background.js"
    : manifest.background?.service_worker || scripts[0];
  if (worker) {
    manifest.background = { service_worker: worker };
  }
  return Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
}

const expected = collectRuntimeRelativePaths(ROOT);
assert.equal(expected.length, 24, "source runtime file count");

for (const zip of ZIPS) {
  const zipPath = path.join(ROOT, "downloads", zip.file);
  const entries = listZipFiles(zipPath);
  assert.equal(entries.length, 24, `${zip.label} zip file count`);
  const packed = new Set(entries);
  const wanted = new Set(expected);
  for (const rel of expected) {
    assert.ok(packed.has(rel), `${zip.label} zip missing source file: ${rel}`);
  }
  for (const rel of entries) {
    assert.ok(wanted.has(rel), `${zip.label} zip has unexpected file: ${rel}`);
    const srcPath = path.join(ROOT, rel);
    assert.equal(fs.existsSync(srcPath), true, `${zip.label} zip entry has no source file: ${rel}`);
    const fromZip = zipEntry(zipPath, rel);
    const fromSource = zip.rewriteManifest && rel === "manifest.json"
      ? chromiumManifestBytes(fs.readFileSync(srcPath))
      : fs.readFileSync(srcPath);
    assert.ok(
      fromZip.equals(fromSource),
      `${zip.label} zip bytes differ from source: ${rel}`
    );
  }
}

console.log("zip-source-drift.test.mjs: pass");
