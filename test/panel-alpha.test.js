"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

async function main() {
  const mathPath = pathToFileURL(
    path.join(__dirname, "..", "src", "theme-math.mjs")
  ).href;
  const {
    DEFAULT_DARKNESS,
    SURFACES,
    surfaceAlpha,
  } = await import(mathPath);

  const keys = ["sidebar", "assistant", "user", "composer"];
  for (const key of keys) {
    const alpha = surfaceAlpha(DEFAULT_DARKNESS, SURFACES[key].multiplier);
    assert.ok(
      alpha >= 0.6 && alpha <= 0.7,
      `${key} default alpha ${alpha.toFixed(3)} must be in [0.60, 0.70]`
    );
  }

  console.log("panel-alpha.test.js: all checks passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});