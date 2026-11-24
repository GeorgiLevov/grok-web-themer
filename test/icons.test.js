"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const manifest = JSON.parse(
  fs.readFileSync(path.join(root, "manifest.json"), "utf8")
);

function collectIconPaths() {
  const paths = new Set();
  for (const value of Object.values(manifest.icons ?? {})) {
    paths.add(value);
  }
  for (const value of Object.values(manifest.action?.default_icon ?? {})) {
    paths.add(value);
  }
  return [...paths];
}

function readPngSize(filePath) {
  const buf = fs.readFileSync(filePath);
  assert.equal(buf.readUInt32BE(0), 0x89504e47);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function testIconFilesExistAndSizeMatches() {
  for (const rel of collectIconPaths()) {
    const full = path.join(root, rel);
    assert.ok(fs.existsSync(full), `missing icon ${rel}`);
    const match = rel.match(/icon-(\d+)\.png$/);
    assert.ok(match, `icon path must be icon-N.png: ${rel}`);
    const expected = Number(match[1]);
    const { width, height } = readPngSize(full);
    assert.equal(width, expected, `${rel} width`);
    assert.equal(height, expected, `${rel} height`);
  }
}

testIconFilesExistAndSizeMatches();
console.log("icons.test.js: all checks passed");