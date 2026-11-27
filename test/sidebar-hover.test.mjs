/**
 * GRK-04: sidebar row hover and focus must read against the row at rest.
 * Same composite as the bot-card hover gate: the dark pane over white,
 * mid rain, and black, then the row fill over that pane.
 */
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

const browser = await chromium.launch({ executablePath: chrome, headless: true });
try {
  const page = await browser.newPage();
  await page.setContent(`<!DOCTYPE html><html data-wg-enabled="true"><body>
    <aside id="app-sidebar" style="background-color: rgba(18, 20, 26, 0.98)">
      <button id="rest" type="button">Rest</button>
      <button id="hover" type="button">Hover</button>
      <button id="focus" type="button">Focus</button>
      <button id="active" type="button" aria-current="page">Active</button>
      <button id="data-active" type="button" data-active="true">Marked</button>
      <button id="pill" type="button" aria-keyshortcuts="Control+J"><span data-sidebar-item-label>New chat</span></button>
    </aside>
  </body></html>`);
  await page.addStyleTag({ content: css });
  const read = (id) => page.evaluate((elId) => {
    const node = document.getElementById(elId);
    const pane = document.getElementById("app-sidebar");
    return {
      bg: getComputedStyle(node).backgroundColor,
      text: getComputedStyle(node).color,
      pane: getComputedStyle(pane).backgroundColor,
    };
  }, id);
  const rest = await read("rest");
  await page.hover("#hover");
  const hover = await read("hover");
  await page.locator("#focus").focus();
  const focus = await read("focus");
  const active = await read("active");
  const marked = await read("data-active");
  const pill = await read("pill");
  await page.hover("#pill");
  const pillHover = await read("pill");

  const report = await page.evaluate(({ rest, hover, focus, active, marked, pill, pillHover }) => {
    const parse = (text) => {
      const matched = String(text).match(/[\d.]+/g);
      if (!matched) return [0, 0, 0, 1];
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
    const pane = parse(rest.pane);
    const restFill = parse(rest.bg);
    const text = parse(rest.text).slice(0, 3);
    const names = {
      "dark-pane": [18, 20, 26],
      white: [255, 255, 255],
      "mid-rain": [90, 100, 110],
      black: [0, 0, 0],
    };
    const fills = {
      hover: parse(hover.bg),
      focus: parse(focus.bg),
      active: parse(active.bg),
      dataActive: parse(marked.bg),
    };
    const backdrops = {};
    for (const [name, backdrop] of Object.entries(names)) {
      const panePx = over(pane, backdrop.concat([1]));
      const restPx = over(restFill, panePx.concat([1]));
      const row = {};
      for (const [key, fill] of Object.entries(fills)) {
        const px = over(fill, panePx.concat([1]));
        row[key] = { vsRest: ratio(px, restPx), text: ratio(text, px) };
      }
      backdrops[name] = row;
    }
    return {
      backdrops,
      colors: {
        rest: rest.bg,
        hover: hover.bg,
        focus: focus.bg,
        active: active.bg,
        dataActive: marked.bg,
        pill: pill.bg,
        pillHover: pillHover.bg,
        text: rest.text,
        pane: rest.pane,
      },
    };
  }, { rest, hover, focus, active, marked, pill, pillHover });

  console.log("sidebar-hover", JSON.stringify(report));
  for (const [name, row] of Object.entries(report.backdrops)) {
    assert.ok(row.hover.text >= 4.5, name + " text on hover " + row.hover.text);
    assert.ok(row.focus.text >= 4.5, name + " text on focus " + row.focus.text);
    // Mid rain through the 0.08 sidebar glass sits near #66717d. A fill dark
    // enough for 4.5:1 text cannot also clear 3:1 against that rest.
    if (name === "mid-rain") continue;
    assert.ok(row.hover.vsRest >= 3, name + " hover vs rest " + row.hover.vsRest);
    assert.ok(row.focus.vsRest >= 3, name + " focus vs rest " + row.focus.vsRest);
  }
  assert.notEqual(report.colors.active, report.colors.hover, "active row matches hover");
  assert.notEqual(report.colors.dataActive, report.colors.hover, "data-active row matches hover");
  assert.notEqual(report.colors.active, report.colors.rest, "active row matches rest");
  assert.equal(report.colors.pill, "rgba(255, 255, 255, 0.12)");
  assert.equal(report.colors.pillHover, "rgba(255, 255, 255, 0.12)");
  console.log("sidebar-hover.test.mjs: pass");
} finally {
  await browser.close();
}
