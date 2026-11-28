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
      /\n\/\* A custom image uses the same layer\. It is not mirrored\.\n {3}Rain and custom both wait for decode, then luxuriously fade in\. \*\/\nhtml\[data-wg-enabled="true"\]\[data-wg-bg="upload"\]::after \{\n {2}transform: none;\n\}\n\n/,
      "\n"
    )
    .replace(
      /\n\/\* Firefox image mode does not use the html overlay\. One group fades\.\n {3}The image is blurred on ::before\. The darkness gradient sits on ::after, unblurred\.\n {3}Opacity is driven by data-wg-bg-shown, same as Chromium\. \*\/\nhtml\[data-wg-enabled="true"\]\[data-wg-bg="upload"\]\[data-wg-bg-host="gecko"\]::after \{[\s\S]*?\}\n\nhtml\[data-wg-enabled="true"\]\[data-wg-bg="upload"\]\[data-wg-bg-host="gecko"\] div\[data-wg-bg-layer\] \{[\s\S]*?\}\n\nhtml\[data-wg-enabled="true"\]\[data-wg-bg-shown="1"\]\[data-wg-bg-host="gecko"\] div\[data-wg-bg-layer\] \{[\s\S]*?\}\n\nhtml\[data-wg-enabled="true"\]\[data-wg-bg="upload"\]\[data-wg-bg-host="gecko"\] div\[data-wg-bg-layer\]::before \{[\s\S]*?\}\n\nhtml\[data-wg-enabled="true"\]\[data-wg-bg="upload"\]\[data-wg-bg-host="gecko"\] div\[data-wg-bg-layer\]::after \{[\s\S]*?\}\n\n/,
      "\n"
    )
    .replace(
      /@media \(prefers-reduced-motion: reduce\) \{\n {2}html\[data-wg-enabled="true"\]::after,\n {2}html\[data-wg-enabled="true"\]\[data-wg-bg-host="gecko"\] div\[data-wg-bg-layer\] \{\n {4}transition: none !important;\n {2}\}\n\}/,
      "@media (prefers-reduced-motion: reduce) {\n  html[data-wg-enabled=\"true\"]::after {\n    transition: none !important;\n  }\n}"
    );
}

const stripped = stripUpload(current);
if (process.env.UPDATE_CSS_BASELINE === "1") {
  fs.writeFileSync(path.join(root, "test", "fixtures", "css-blur-baseline-selectors.css"), stripped);
  fs.writeFileSync(path.join(root, "test", "fixtures", "css-blur-baseline-rain-skin.css"), rain);
  console.log("updated CSS baselines");
}

assert.equal(rain, rainBase, "rain-skin.css stays on the blur baseline");
assert.equal(stripped, baseline, "selectors.css upload rules are the only change from the blur-plus-avatar baseline");
assert.match(current, /filter:\s*blur\(var\(--wg-blur, 0px\)\)/);
assert.match(current, /data-bot-mark-mirror/);
console.log("bg-baseline.test.js: all checks passed");
