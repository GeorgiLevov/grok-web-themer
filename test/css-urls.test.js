"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const srcDir = path.join(__dirname, "..", "src");
const cssFiles = fs
  .readdirSync(srcDir)
  .filter((f) => f.endsWith(".css"))
  .map((f) => path.join(srcDir, f));

function testNoRelativeUrlsInCss() {
  const relativeUrl = /url\s*\(\s*['"]?(?!\s*var\()([^'")]+)['"]?\s*\)/gi;
  for (const file of cssFiles) {
    const content = fs.readFileSync(file, "utf8");
    let match;
    while ((match = relativeUrl.exec(content)) !== null) {
      const value = match[1].trim();
      assert.ok(
        !value.startsWith(".") && !value.startsWith("/") && !/^https?:/i.test(value),
        `${path.basename(file)} must not use relative url(): ${value}`
      );
    }
  }
}

function testTextureUsesVar() {
  const selectors = fs.readFileSync(
    path.join(srcDir, "selectors.css"),
    "utf8"
  );
  assert.ok(
    selectors.includes("background-image: var(--wg-texture)"),
    "texture must use --wg-texture"
  );
}

[testNoRelativeUrlsInCss, testTextureUsesVar].forEach((fn) => fn());

console.log("css-urls.test.js: all checks passed");