// GRK-09: model picker rows need a hover fill. The menu is role=menu aria-label=Model.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const chrome = process.env.CHROME || "/usr/bin/google-chrome";
const css =
  fs.readFileSync(path.join(ROOT, "src", "rain-skin.css"), "utf8") +
  fs.readFileSync(path.join(ROOT, "src", "selectors.css"), "utf8");
const html = fs.readFileSync(path.join(ROOT, "test", "fixtures", "model-menu-hover-redacted.html"), "utf8")
  .replace("<html>", '<html data-wg-enabled="true">');
const SHELL = [11, 13, 18];

const browser = await chromium.launch({ executablePath: chrome, headless: true });
try {
  const page = await browser.newPage();
  await page.setContent(html);
  await page.addStyleTag({ content: css });
  const read = (hover) => page.evaluate((mode) => {
    const menu = document.querySelector('[role="menu"][aria-label="Model"]');
    const row = [...menu.querySelectorAll('[role="menuitemcheckbox"]')].find((el) => (el.textContent || "").trim().startsWith("Expert"));
    row.removeAttribute("data-highlighted");
    if (mode === "highlight") row.setAttribute("data-highlighted", "");
    const rowStyle = getComputedStyle(row);
    const textNode = row.querySelector("span") || row;
    return {
      menu: getComputedStyle(menu).backgroundColor,
      bg: rowStyle.backgroundColor,
      text: getComputedStyle(textNode).color,
      highlighted: row.hasAttribute("data-highlighted"),
    };
  }, hover);

  await page.hover("body");
  const rest = await read("rest");
  await page.hover('[role="menu"][aria-label="Model"] [role="menuitemcheckbox"]:has-text("Expert")');
  const hover = await read("hover");
  await page.hover("body");
  const highlighted = await read("highlight");
  await page.locator('[role="menu"][aria-label="Model"] [role="menuitemcheckbox"]:has-text("Expert")').focus();
  const focused = await read("focus");

  const report = await page.evaluate(({ rest, hover, highlighted, focused, SHELL }) => {
    const parse = (text) => {
      const matched = String(text).match(/[\d.]+/g);
      if (!matched) return [0, 0, 0, 0];
      const n = matched.map(Number);
      return [n[0], n[1], n[2], n.length > 3 ? n[3] : 1];
    };
    const over = (fg, bg) => {
      const a = fg[3] == null ? 1 : fg[3];
      return [
        Math.round(fg[0] * a + bg[0] * (1 - a)),
        Math.round(fg[1] * a + bg[1] * (1 - a)),
        Math.round(fg[2] * a + bg[2] * (1 - a)),
      ];
    };
    const lum = (rgb) => {
      const f = rgb.map((v) => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2];
    };
    const ratio = (a, b) => {
      const A = lum(a);
      const B = lum(b);
      return +((Math.max(A, B) + 0.05) / (Math.min(A, B) + 0.05)).toFixed(2);
    };
    const menu = parse(rest.menu);
    const base = over(menu, SHELL.concat([1]));
    const text = parse(hover.text).slice(0, 3);
    const paint = (sample) => over(parse(sample.bg), base);
    const restPx = paint(rest);
    const states = { hover, highlighted, focus: focused };
    const out = { menu: rest.menu, rest: rest.bg, base: restPx };
    for (const [name, sample] of Object.entries(states)) {
      const px = paint(sample);
      out[name] = { bg: sample.bg, vsRest: ratio(px, restPx), text: ratio(text, px) };
    }
    return out;
  }, { rest, hover, highlighted, focused, SHELL });

  console.log("model-menu-hover", JSON.stringify(report));
  for (const name of ["hover", "highlighted", "focus"]) {
    const sample = report[name];
    const shown = Number(sample.vsRest.toFixed(2));
    assert.ok(sample.vsRest >= 3, name + " hover vs rest " + shown);
    assert.ok(sample.text >= 4.5, name + " text " + sample.text);
  }
  assert.match(report.menu, /0\.8/);
  console.log("model-menu-hover.test.mjs: pass");
} finally {
  await browser.close();
}
