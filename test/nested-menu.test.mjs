// Nested Base UI menus + checked menuitems share opaque glass and highlight rules.
// Popper/portal wrappers must stay filter-free so nested submenus can position.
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
const html = fs
  .readFileSync(path.join(ROOT, "test", "fixtures", "nested-menu-synthetic.html"), "utf8")
  .replace("<html>", '<html data-wg-enabled="true">');
const SHELL = [11, 13, 18];

const browser = await chromium.launch({ executablePath: chrome, headless: true });
try {
  const page = await browser.newPage();
  await page.setContent(html);
  await page.addStyleTag({ content: css });

  const report = await page.evaluate((SHELL) => {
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

    const menus = [...document.querySelectorAll('[data-base-ui-portal] [role="menu"]')];
    const parent = menus[0];
    const nested = menus[1];
    const parentBg = getComputedStyle(parent).backgroundColor;
    const nestedBg = getComputedStyle(nested).backgroundColor;
    const restRow = parent.querySelector('[role="menuitemcheckbox"][aria-checked="false"]');
    const checkedRow = parent.querySelector('[role="menuitemcheckbox"][aria-checked="true"]');
    const highlighted = nested.querySelector('[role="menuitem"][data-highlighted]');
    const shell = SHELL.concat([1]);
    const menuPx = over(parse(parentBg), shell);
    const restPx = over(parse(getComputedStyle(restRow).backgroundColor), menuPx.concat([1]));
    const checkedPx = over(parse(getComputedStyle(checkedRow).backgroundColor), menuPx.concat([1]));
    const highlightPx = over(parse(getComputedStyle(highlighted).backgroundColor), over(parse(nestedBg), shell).concat([1]));
    const nestedRest = nested.querySelector('[role="menuitem"]:not([data-highlighted])');
    const nestedRestPx = over(
      parse(getComputedStyle(nestedRest).backgroundColor),
      over(parse(nestedBg), shell).concat([1])
    );

    const parentWrap = document.getElementById("parent-wrapper");
    const nestedWrap = document.getElementById("nested-wrapper");
    const wrapStyle = getComputedStyle(parentWrap);
    const nestedWrapStyle = getComputedStyle(nestedWrap);
    const wrapBlur = wrapStyle.backdropFilter || wrapStyle.webkitBackdropFilter || "none";
    const nestedWrapBlur = nestedWrapStyle.backdropFilter || nestedWrapStyle.webkitBackdropFilter || "none";

    return {
      parentBg,
      nestedBg,
      checkedVsRest: ratio(checkedPx, restPx),
      highlightVsRest: ratio(highlightPx, nestedRestPx),
      blur: getComputedStyle(parent).backdropFilter || getComputedStyle(parent).webkitBackdropFilter,
      wrapBlur,
      nestedWrapBlur,
      wrapOverflow: wrapStyle.overflow,
      nestedWrapOverflow: nestedWrapStyle.overflow,
    };
  }, SHELL);

  console.log("nested-menu", JSON.stringify(report));
  assert.match(report.parentBg, /0\.9[0-9]?|0\.98/);
  assert.match(report.nestedBg, /0\.9[0-9]?|0\.98/);
  assert.ok(report.checkedVsRest >= 3, "checked vs rest " + report.checkedVsRest);
  assert.ok(report.highlightVsRest >= 3, "nested highlight vs rest " + report.highlightVsRest);
  assert.match(String(report.blur), /blur\(/);
  assert.match(String(report.wrapBlur), /^(none)?$/i);
  assert.match(String(report.nestedWrapBlur), /^(none)?$/i);
  assert.equal(report.wrapOverflow, "visible");
  assert.equal(report.nestedWrapOverflow, "visible");
  console.log("nested-menu.test.mjs: pass");
} finally {
  await browser.close();
}
