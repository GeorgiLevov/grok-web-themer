"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const css = fs.readFileSync(path.join(__dirname, "..", "src", "selectors.css"), "utf8");

function testRainPseudosBehindApp() {
  const before = css.match(/html\[data-wg-enabled="true"\]::before\s*\{([^}]+)\}/s)?.[1] ?? "";
  const after = css.match(/html\[data-wg-enabled="true"\]::after\s*\{([^}]+)\}/s)?.[1] ?? "";
  assert.match(before, /z-index:\s*-2/, "::before rain must use z-index -2");
  assert.match(after, /z-index:\s*-1/, "::after rain must use z-index -1");
  assert.ok(!/filter:\s*brightness/i.test(before), "::before must not use brightness filter");
  assert.ok(!/filter:\s*brightness/i.test(after), "::after must not use brightness filter");
  assert.match(before, /linear-gradient/, "::before uses darken overlay gradient");
}

testRainPseudosBehindApp();
console.log("rain-stack.test.js: all checks passed");