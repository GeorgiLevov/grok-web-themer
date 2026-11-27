"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));

const FORBIDDEN_PATTERNS = [
  { name: "wg-gate", re: /wg-gate/i },
  { name: "postMessage", re: /\bpostMessage\b/ },
  { name: "window message listener", re: /addEventListener\s*\(\s*["']message["']/ },
];

const STORAGE_WRITE_RE = /storage\s*\.\s*sync\s*\.\s*(set|remove|clear)\s*\(/;

function contentScriptJsFiles() {
  const files = new Set();
  for (const block of manifest.content_scripts || []) {
    for (const rel of block.js || []) {
      files.add(rel);
    }
  }
  return [...files];
}

function readText(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function testSrcTreeHasNoForbiddenSignals() {
  const srcDir = path.join(root, "src");
  for (const name of fs.readdirSync(srcDir)) {
    const abs = path.join(srcDir, name);
    if (!abs.endsWith(".js") && !abs.endsWith(".css")) {
      continue;
    }
    const text = fs.readFileSync(abs, "utf8");
    for (const { name: label, re } of FORBIDDEN_PATTERNS) {
      assert.ok(!re.test(text), `src/${name} must not contain ${label}`);
    }
  }
}

function testContentScriptsNeverWriteSync() {
  for (const rel of contentScriptJsFiles()) {
    const text = readText(rel);
    assert.ok(
      !STORAGE_WRITE_RE.test(text),
      `${rel} must not write storage.sync (read-only in content)`
    );
    assert.ok(
      !/runSchemaMigration\s*\(/.test(text),
      `${rel} must not invoke runSchemaMigration`
    );
  }
  assert.ok(
    fs.existsSync(path.join(root, "src/storage-migrate.js")),
    "storage-migrate.js exists for popup"
  );
  const migrateText = readText("src/storage-migrate.js");
  assert.ok(
    migrateText.includes("runSchemaMigration"),
    "popup migration lives in storage-migrate.js"
  );
}

function testPackagedZipsHaveNoForbiddenSignals() {
  const zipPath = path.join(root, "dist", `grok-web-themer-firefox-${manifest.version}.zip`);
  assert.ok(fs.existsSync(zipPath), `run npm run package first: ${zipPath}`);
  const entries = execFileSync("unzip", ["-l", zipPath], { encoding: "utf8" })
    .split("\n")
    .map((line) => {
      const m = line.match(/^\s*\d+\s+\d{2,}-\d{2}-\d{2}\s+\d{2}:\d{2}\s+(.+)$/);
      return m ? m[1].trim() : null;
    })
    .filter((e) => e && e.endsWith(".js"));
  for (const entry of entries) {
    if (!entry.startsWith("src/") && !entry.startsWith("popup/")) {
      continue;
    }
    const text = execFileSync("unzip", ["-p", zipPath, entry], { encoding: "utf8" });
    for (const { name: label, re } of FORBIDDEN_PATTERNS) {
      assert.ok(!re.test(text), `zip ${entry} must not contain ${label}`);
    }
    if (contentScriptJsFiles().includes(entry)) {
      assert.ok(
        !STORAGE_WRITE_RE.test(text),
        `zip ${entry} must not write storage.sync in content bundle`
      );
      assert.ok(
        !/runSchemaMigration\s*\(/.test(text),
        `zip ${entry} must not invoke runSchemaMigration`
      );
    }
    assert.ok(
      !entry.includes("storage-migrate.js") || !contentScriptJsFiles().includes(entry),
      "storage-migrate.js must not ship in content_scripts"
    );
  }
}

testSrcTreeHasNoForbiddenSignals();
testContentScriptsNeverWriteSync();
testPackagedZipsHaveNoForbiddenSignals();

console.log("content-script-policy.test.js: all checks passed");