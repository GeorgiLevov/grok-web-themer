"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const cssPath = path.join(__dirname, "..", "src", "selectors.css");
const css = fs.readFileSync(cssPath, "utf8");

const REQUIRED_HOOKS = [
  "nav[aria-label]",
  '[role="main"]',
  '[class*="pane-card"]',
  '[data-wg-glass="',
  '[data-message-author="user"]',
  '[data-message-author="assistant"]',
  '[data-wg-hook="composer"]',
  '[data-wg-enabled="true"]',
];

function testRequiredHooksPresent() {
  for (const hook of REQUIRED_HOOKS) {
    assert.ok(css.includes(hook), `missing hook in selectors.css: ${hook}`);
  }
}

function testEachRuleHasTargetComment() {
  const blocks = css.split(/(?=\/\* ---)/);
  const styledBlocks = blocks.filter((b) => b.includes("{"));
  assert.ok(styledBlocks.length >= 8, "expected multiple selector sections");
  for (const block of styledBlocks) {
    assert.match(
      block,
      /TARGET:/,
      `block must document TARGET (snippet: ${block.slice(0, 80)}...)`
    );
    assert.match(block, /STABLE:/, "block must document STABLE");
  }
}

function testNoKeyframesOrAnimation() {
  assert.ok(!/@keyframes/i.test(css), "selectors.css must not define keyframes");
  assert.ok(!/animation\s*:/i.test(css), "selectors.css must not animate");
}

function testFixtureHooks() {
  const fixturePath = path.join(__dirname, "fixture.html");
  const fixture = fs.readFileSync(fixturePath, "utf8");
  const fixtureHooks = [
    'data-wg-hook="sidebar"',
    'data-wg-hook="message-user"',
    'data-wg-hook="message-assistant"',
    'data-wg-hook="composer"',
    'aria-label="Primary"',
  ];
  for (const hook of fixtureHooks) {
    assert.ok(fixture.includes(hook), `fixture missing ${hook}`);
  }
}

function testSelectorEntriesCount() {
  const targetCount = (css.match(/TARGET:/g) || []).length;
  assert.ok(targetCount >= 10, "expected at least 10 documented selector targets");
}

[
  testRequiredHooksPresent,
  testEachRuleHasTargetComment,
  testNoKeyframesOrAnimation,
  testFixtureHooks,
  testSelectorEntriesCount,
].forEach((fn) => fn());

console.log("selectors.test.js: all checks passed");