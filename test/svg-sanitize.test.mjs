/**
 * SVG sanitizer and the custom-image layer, in a real browser.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const chrome = process.env.CHROME || "/usr/bin/google-chrome";
const sanitizer = fs.readFileSync(path.join(root, "src", "svg-sanitize.js"), "utf8");
const selectors = fs.readFileSync(path.join(root, "src", "selectors.css"), "utf8");
const rain = fs.readFileSync(path.join(root, "src", "rain-skin.css"), "utf8");

const dirty = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:x="http://www.w3.org/1999/xlink" onload="alert(1)">
  <script>alert(1)</script>
  <a href="https://evil.example/"><text>x</text></a>
  <rect id="r" width="10" height="10" style="@import url(https://evil.example/a.css); fill: url(#ok);" fill="url(https://evil.example/p.png)" clip-path="url(#ok)" filter="\\75 rl(https://evil.example/q.png)"/>
  <use href="#r" xlink:href="https://evil.example/a.svg"/>
  <use x:href="https://e.x/f.svg#a"/>
</svg>`;

const browser = await chromium.launch({ executablePath: chrome, headless: true });
const page = await browser.newPage();
await page.setContent("<!DOCTYPE html><html><head></head><body></body></html>");
const cleaned = await page.evaluate(
  ([code, source]) => {
    window.eval(code);
    return window.wgSvgSanitize(source);
  },
  [sanitizer, dirty]
);
assert.ok(cleaned, "sanitizer returns a drawing");
assert.doesNotMatch(cleaned, /<script/i);
assert.doesNotMatch(cleaned, /onload/);
assert.doesNotMatch(cleaned, /https:\/\/evil/);
assert.doesNotMatch(cleaned, /https:\/\/e\.x/);
assert.doesNotMatch(cleaned, /@import/);
assert.match(cleaned, /href="#r"/);
assert.match(cleaned, /url\(#ok\)/);
assert.doesNotMatch(cleaned, /@import/);

await page.addStyleTag({ content: rain + selectors });
await page.evaluate(() => {
  const root = document.documentElement;
  root.setAttribute("data-wg-enabled", "true");
  root.setAttribute("data-wg-bg", "upload");
  root.style.setProperty("--wg-blur", "8px");
  root.style.setProperty("--wg-bg-image", "url(\"data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7\")");
  root.style.setProperty("--wg-bg-size", "64px auto");
  root.style.setProperty("--wg-bg-repeat", "repeat");
  root.style.setProperty("--wg-bg-position", "0 0");
});
const upload = await page.evaluate(() => {
  const style = getComputedStyle(document.documentElement, "::after");
  return { filter: style.filter, transform: style.transform, image: style.backgroundImage, size: style.backgroundSize };
});
assert.match(upload.filter, /blur\(8px\)/);
assert.equal(upload.transform, "none");
assert.match(upload.image, /data:image\/gif/);
assert.match(upload.size, /64px/);

await page.evaluate(() => {
  document.documentElement.removeAttribute("data-wg-bg");
});
const rainLayer = await page.evaluate(() => getComputedStyle(document.documentElement, "::after").transform);
assert.notEqual(rainLayer, "none");
await browser.close();
console.log("svg-sanitize.test.mjs: all checks passed");
