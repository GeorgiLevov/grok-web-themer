"use strict";

const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const css = fs.readFileSync(path.join(__dirname, "..", "src", "selectors.css"), "utf8");
const glass = fs.readFileSync(path.join(__dirname, "..", "src", "rainy-glass.css"), "utf8");

function testRainPseudosBelowBody() {
  const before = css.match(/html\[data-wg-enabled="true"\]::before\s*\{([^}]+)\}/s)?.[1] ?? "";
  const after = css.match(/html\[data-wg-enabled="true"\]::after\s*\{([^}]+)\}/s)?.[1] ?? "";
  assert.match(before, /z-index:\s*0/, "::before rain at z-index 0");
  assert.match(after, /z-index:\s*0/, "::after rain at z-index 0");
  assert.ok(!/filter:\s*brightness/i.test(before), "::before must not use brightness filter");
  assert.ok(!/z-index:\s*-/.test(before + after), "rain must not use negative z-index");
  assert.match(glass, /body\s*\{[^}]*z-index:\s*1/s, "body must stack above rain");
}

testRainPseudosBelowBody();
console.log("rain-stack.test.js: all checks passed");