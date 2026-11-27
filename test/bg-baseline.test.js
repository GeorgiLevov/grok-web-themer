"use strict";

/**
 * AT-23: with no custom-background rules, glass and rain CSS match the
 * blur-plus-avatar baseline. Upload rules are the only allowed additions.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const current = fs.readFileSync(path.join(root, "src", "selectors.css"), "utf8");
const baseline = fs.readFileSync(
  path.join(root, "test", "fixtures", "css-blur-baseline-selectors.css"),
  "utf8"
);
const rain = fs.readFileSync(path.join(root, "src", "rain-skin.css"), "utf8");
const rainBase = fs.readFileSync(
  path.join(root, "test", "fixtures", "css-blur-baseline-rain-skin.css"),
  "utf8"
);

function stripUpload(css) {
  return css
    .replace(
      / {4}var\(--wg-bg-image, var\(--wg-texture\)\);\n {2}background-size: 100% 100%, var\(--wg-bg-size, cover\);\n {2}background-position: center, var\(--wg-bg-position, center\);\n {2}background-repeat: no-repeat, var\(--wg-bg-repeat, no-repeat\);/,
      "    var(--wg-texture);\n  background-size: cover;\n  background-position: center;\n  background-repeat: no-repeat;"
    )
    .replace(
      /\n\/\* A custom image uses the same layer\. It is not mirrored\.\n {3}It fades in after it has decoded\. Until then the shell colour shows\. \*\/\nhtml\[data-wg-enabled="true"\]\[data-wg-bg="upload"\]::after \{\n {2}transform: none;\n {2}transition: opacity 400ms ease;\n\}\n\n[\s\S]*?(?=\n\/\* TARGET: App shell)/,
      ""
    )
    .replace(
      /\n\/\* Custom background: fixed minimum panel tint so text stays AA over a light image\.\n {3}This does not use the Blur slider\. The sidebar is not in this list: it keeps\n {3}the same glass as over the rain, so the upload shows through it\. \*\/\nhtml\[data-wg-enabled="true"\]\[data-wg-bg="upload"\] :is\(\n {2}form,\n {2}\[data-testid="user-message"\],\n {2}\[data-testid="assistant-message"\],\n {2}\[data-wg-hook="composer"\],\n {2}\[data-wg-hook="message-user"\],\n {2}\[data-wg-hook="message-assistant"\]\n\) \{\n {2}background-color: rgba\(16, 18, 24, 0\.92\) !important;\n\}\n?$/,
      ""
    );
}

assert.equal(rain, rainBase, "rain-skin.css stays on the blur baseline");
assert.equal(stripUpload(current), baseline, "selectors.css upload rules are the only change from the blur-plus-avatar baseline");
assert.match(current, /filter:\s*blur\(var\(--wg-blur, 0px\)\)/);
assert.match(current, /data-bot-mark-mirror/);
console.log("bg-baseline.test.js: all checks passed");
