"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const manifestPath = path.join(__dirname, "..", "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

function testManifestVersion() {
  assert.equal(manifest.manifest_version, 3, "manifest_version must be 3");
  assert.equal(manifest.version, "0.2.7");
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
  assert.equal(manifest.host_permissions, undefined, "no host_permissions");
  assert.equal(manifest.optional_host_permissions, undefined, "no optional_host_permissions");
  assert.equal(
    manifest.permissions.includes("unlimitedStorage"),
    false,
    "no unlimitedStorage"
  );
}

function testNoRemoteCode() {
  assert.deepEqual(manifest.background.scripts, ["src/bg-idb.js", "src/background.js"]);
  assert.equal(manifest.background.service_worker, undefined);
  assert.equal(manifest.options_ui, undefined, "settings live in the in-page modal / standalone popup");
  assert.ok(!JSON.stringify(manifest.background).includes("http"), "background stays local");
  assert.equal(manifest.action?.default_popup, undefined, "toolbar click opens in-page modal via action.onClicked");
  assert.ok(
    (manifest.content_scripts || []).some((entry) =>
      (entry.js || []).includes("src/settings-modal.js")
    ),
    "settings-modal content script required"
  );
  assert.ok(
    (manifest.web_accessible_resources || []).some((block) =>
      (block.resources || []).includes("popup/popup.html")
    ),
    "popup.html must be web-accessible for the modal iframe"
  );
  assert.equal(manifest.default_locale, "en");
  assert.equal(manifest.action.default_title, "__MSG_extensionName__");
  assert.equal(manifest.name, "__MSG_extensionName__");
  assert.equal(manifest.description, "__MSG_extensionDescription__");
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
  assert.ok(start.js.includes("src/ext.js"), "ext.js at document_start");
  assert.ok(start.js.includes("src/settings.js"), "settings.js at document_start");
  assert.ok(start.js.includes("src/content-start.js"), "content-start.js at document_start");
  assert.ok(idle.js.includes("src/ext.js"), "ext.js at document_idle");
  assert.ok(idle.js.includes("src/settings.js"), "settings.js at document_idle");
  assert.ok(idle.js.includes("src/surface-guard.js"), "surface-guard.js at document_idle");
  assert.ok(idle.js.includes("src/content.js"), "content.js at document_idle");
  assert.ok(
    start.css.some((p) => p.includes("selectors.css")),
    "selectors.css at document_start"
  );
  assert.ok(
    start.css.some((p) => p.includes("rain-skin.css")),
    "rain-skin.css at document_start"
  );
  assert.equal(idle.css, undefined, "CSS must not stay on document_idle entry");
}

function testGeckoBlock() {
  const gecko = manifest.browser_specific_settings?.gecko;
  assert.ok(gecko, "gecko browser_specific_settings required");
  assert.equal(gecko.id, ["grok", "rainy", "glass", "web", "theme"].join("-") + "@gl-games");
  assert.equal(gecko.strict_min_version, "140.0");
  assert.deepEqual(gecko.data_collection_permissions?.required, ["none"]);
}

function testChromiumIgnoresGeckoKeys() {
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.content_scripts?.length >= 1);
  assert.deepEqual(manifest.permissions, ["storage"]);
}

function testWebAccessibleResources() {
  const war = manifest.web_accessible_resources;
  assert.ok(Array.isArray(war) && war.length === 1, "one web_accessible_resources block");
  assert.ok(war[0].resources.includes("assets/rain-texture.webp"), "rain texture WAR");
  assert.ok(war[0].resources.includes("popup/popup.html"), "settings modal iframe WAR");
  assert.deepEqual(war[0].matches, ["https://grok.com/*"], "WAR limited to grok.com");
}

function testIconsDeclared() {
  assert.ok(manifest.icons?.["128"], "manifest icons required");
  assert.ok(manifest.action?.default_icon?.["48"], "action.default_icon required");
}

[
  testManifestVersion,
  testMatches,
  testPermissions,
  testNoRemoteCode,
  testContentScriptAssets,
  testGeckoBlock,
  testChromiumIgnoresGeckoKeys,
  testWebAccessibleResources,
  testIconsDeclared,
].forEach((fn) => fn());

console.log("manifest.test.js: all checks passed");