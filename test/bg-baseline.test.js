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
      /    var\(--wg-bg-image, var\(--wg-texture\)\);\n  background-size: 100% 100%, var\(--wg-bg-size, cover\);\n  background-position: center, var\(--wg-bg-position, center\);\n  background-repeat: no-repeat, var\(--wg-bg-repeat, no-repeat\);/,
      "    var(--wg-texture);\n  background-size: cover;\n  background-position: center;\n  background-repeat: no-repeat;"
    )
    .replace(
      /\n\/\* A custom image uses the same layer\. It is not mirrored\. \*\/\nhtml\[data-wg-enabled="true"\]\[data-wg-bg="upload"\]::after \{\n  transform: none;\n\}\n\n/,
      "\n"
    )
    .replace(
      /\n\/\* Custom background: fixed minimum panel tint so text stays AA over a light image\.\n   This does not use the Blur slider\. \*\/\nhtml\[data-wg-enabled="true"\]\[data-wg-bg="upload"\] :is\(\n  aside,\n  nav\[aria-label\],\n  form,\n  \[data-testid="user-message"\],\n  \[data-testid="assistant-message"\],\n  \[data-wg-hook="sidebar"\],\n  \[data-wg-hook="composer"\],\n  \[data-wg-hook="message-user"\],\n  \[data-wg-hook="message-assistant"\]\n\) \{\n  background-color: rgba\(16, 18, 24, 0\.92\) !important;\n\}\n?$/,
      ""
    );
}

assert.equal(rain, rainBase, "rain-skin.css stays on the blur baseline");
assert.equal(stripUpload(current), baseline, "selectors.css upload rules are the only change from the blur-plus-avatar baseline");
assert.match(current, /filter:\s*blur\(var\(--wg-blur, 0px\)\)/);
assert.match(current, /data-bot-mark-mirror/);
console.log("bg-baseline.test.js: all checks passed");
