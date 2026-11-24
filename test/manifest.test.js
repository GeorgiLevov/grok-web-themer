"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const manifestPath = path.join(__dirname, "..", "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

function testManifestVersion() {
  assert.equal(manifest.manifest_version, 3, "manifest_version must be 3");
}

function testMatches() {
  const scripts = manifest.content_scripts;
  assert.ok(Array.isArray(scripts) && scripts.length >= 1, "content_scripts required");
  for (const entry of scripts) {
    assert.deepEqual(
      entry.matches,
      ["https://grok.com/*"],
      "content_scripts must match grok.com only"
    );
  }
}

function testPermissions() {
  assert.deepEqual(manifest.permissions, ["storage"], 'permissions must be ["storage"] only');
  assert.equal(manifest.host_permissions, undefined, "no host_permissions key in PR1");
}

function testNoRemoteCode() {
  assert.equal(manifest.background, undefined, "no background service worker");
  assert.equal(manifest.action, undefined, "no action popup in PR1");
  for (const key of ["content_scripts", "web_accessible_resources"]) {
    const block = JSON.stringify(manifest[key]);
    assert.ok(
      !block.includes(".js?") && !block.includes("http://") && !/https:\/\/(?!grok\.com)/.test(block),
      `${key} must not load remote code`
    );
  }
}

function testContentScriptAssets() {
  assert.equal(manifest.content_scripts.length, 2, "two content_script entries");
  const start = manifest.content_scripts.find((e) => e.run_at === "document_start");
  const idle = manifest.content_scripts.find((e) => e.run_at === "document_idle");
  assert.ok(start.js.includes("src/content-start.js"), "content-start.js at document_start");
  assert.ok(idle.js.includes("src/content.js"), "content.js at document_idle");
  assert.ok(
    idle.css.some((p) => p.includes("selectors.css")),
    "selectors.css is injected"
  );
  assert.ok(
    idle.css.some((p) => p.includes("wet-glass.css")),
    "wet-glass.css is injected"
  );
}

function testWebAccessibleResources() {
  const war = manifest.web_accessible_resources;
  assert.ok(Array.isArray(war) && war.length === 1, "one web_accessible_resources block");
  assert.ok(
    war[0].resources.includes("assets/wet-glass-texture.svg"),
    "texture is web accessible"
  );
  assert.deepEqual(war[0].matches, ["https://grok.com/*"], "WAR limited to grok.com");
}

[
  testManifestVersion,
  testMatches,
  testPermissions,
  testNoRemoteCode,
  testContentScriptAssets,
  testWebAccessibleResources,
].forEach((fn) => fn());

console.log("manifest.test.js: all checks passed");