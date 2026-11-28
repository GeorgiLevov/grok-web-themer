/**
 * Remove image stays out of the layout until an upload is stored.
 * The button is hidden in the markup; .wg-reset must not override that.
 */
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const chrome = process.env.CHROME || "/usr/bin/google-chrome";
const browser = await chromium.launch({ executablePath: chrome, headless: true });
try {
  const page = await browser.newPage();
  await page.goto(pathToFileURL(path.join(ROOT, "popup", "popup.html")).href);
  await page.waitForTimeout(300);
  const shown = await page.evaluate(() => {
    const button = document.getElementById("wg-remove-image");
    return {
      hidden: button.hidden,
      disabled: button.disabled,
      display: getComputedStyle(button).display,
      h: button.getBoundingClientRect().height,
    };
  });
  assert.equal(shown.hidden, true, "hidden attribute");
  assert.equal(shown.disabled, true, "disabled");
  assert.equal(shown.display, "none", "computed display must be none when hidden (got " + shown.display + ")");
  assert.equal(shown.h, 0, "no layout box");
  await page.evaluate(() => {
    const button = document.getElementById("wg-remove-image");
    button.hidden = false;
    button.disabled = false;
  });
  const open = await page.evaluate(() => getComputedStyle(document.getElementById("wg-remove-image")).display);
  assert.equal(open, "block", "shown when an upload is stored");
  console.log("popup-remove-hidden.test.mjs: pass", JSON.stringify(shown));
} finally {
  await browser.close();
}
