/**
 * GRK-04: sidebar row hover and focus must read against the row at rest.
 * The fill or the 1px inset rim has to clear 3:1 on dark pane, mid rain,
 * white, and black. The active row keeps its own fill and uses the rim.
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

const liveRows = fs.readFileSync(path.join(ROOT, "test/fixtures/sidebar-current-chat-synthetic.html"), "utf8");
assert.match(liveRows, /data-selected="true"/);
assert.match(liveRows, /aria-current="true"/);
assert.equal(liveRows.includes("grok-"), false);

const browser = await chromium.launch({ executablePath: chrome, headless: true });
try {
  const page = await browser.newPage();
  await page.setContent(`<!DOCTYPE html><html data-wg-enabled="true"><body>
    <aside id="app-sidebar" aria-label="App navigation" style="background-color: rgba(18, 20, 26, 0.98)">
      ${liveRows}
      <button id="rest" type="button">Rest</button>
      <button id="hover" type="button">Hover</button>
      <button id="focus" type="button">Focus</button>
      <button id="active" type="button" aria-current="page">Active</button>
      <button id="data-active" type="button" data-active="true">Marked</button>
      <button id="active-hover" type="button" aria-current="page">Active hover</button>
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
      shadow: getComputedStyle(node).boxShadow,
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
  await page.hover("#active-hover");
  const activeHover = await read("active-hover");
  const pill = await read("pill");
  await page.hover("#pill");
  const pillHover = await read("pill");
  const live = await read("live-current");
  const selectedOnly = await read("live-selected");
  const ariaOnly = await read("live-aria");
  const liveOther = await read("live-other");
  const liveFalse = await read("live-false");

  const report = await page.evaluate(({ rest, hover, focus, active, marked, activeHover, pill, pillHover, live, selectedOnly, ariaOnly, liveOther, liveFalse }) => {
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
    const rimOf = (shadow, fillPx) => {
      const matched = String(shadow).match(/rgba?\([^)]+\)/);
      if (!matched) return fillPx;
      return over(parse(matched[0]), fillPx);
    };
    const pane = parse(rest.pane);
    const restFill = parse(rest.bg);
    const text = parse(rest.text).slice(0, 3);
    const under = (rgb, darkness) => {
      const keep = 1 - (0.5 + 0.25 * darkness);
      return rgb.map((v) => Math.round(v * keep));
    };
    const names = {
      "dark-pane": [18, 20, 26],
      white: [255, 255, 255],
      "mid-rain": [84, 93, 103],
      black: [0, 0, 0],
      "white-upload-d0": [128, 128, 128],
      "white-upload-d05": under([255, 255, 255], 0.5),
      "white-upload-d1": under([255, 255, 255], 1),
      "white-d0": under([255, 255, 255], 0),
      "white-d05": under([255, 255, 255], 0.5),
      "white-d1": under([255, 255, 255], 1),
      "mid-rain-d0": under([84, 93, 103], 0),
      "mid-rain-d05": under([84, 93, 103], 0.5),
      "mid-rain-d1": under([84, 93, 103], 1),
      "black-d0": under([0, 0, 0], 0),
      "black-d05": under([0, 0, 0], 0.5),
      "black-d1": under([0, 0, 0], 1),
    };
    const rows = {
      hover,
      focus,
      active,
      dataActive: marked,
      live,
      selectedOnly,
      ariaOnly,
    };
    const backdrops = {};
    for (const [name, backdrop] of Object.entries(names)) {
      const panePx = over(pane, backdrop.concat([1]));
      const restPx = over(restFill, panePx.concat([1]));
      const entry = {};
      for (const [key, sample] of Object.entries(rows)) {
        const fill = parse(sample.bg);
        const fillPx = over(fill, panePx.concat([1]));
        const rimPx = rimOf(sample.shadow, fillPx);
        entry[key] = {
          fillVsRest: ratio(fillPx, restPx),
          rimVsRest: ratio(rimPx, restPx),
          text: ratio(text, fillPx),
        };
      }
      backdrops[name] = entry;
    }
    return {
      backdrops,
      colors: {
        rest: rest.bg,
        hover: hover.bg,
        hoverShadow: hover.shadow,
        focus: focus.bg,
        focusShadow: focus.shadow,
        active: active.bg,
        activeShadow: active.shadow,
        dataActive: marked.bg,
        activeHover: activeHover.bg,
        activeHoverShadow: activeHover.shadow,
        pill: pill.bg,
        pillShadow: pill.shadow,
        pillHover: pillHover.bg,
        pillHoverShadow: pillHover.shadow,
        text: rest.text,
        pane: rest.pane,
        live: live.bg,
        liveShadow: live.shadow,
        selectedOnly: selectedOnly.bg,
        ariaOnly: ariaOnly.bg,
        liveOther: liveOther.bg,
        liveFalse: liveFalse.bg,
      },
    };
  }, { rest, hover, focus, active, marked, activeHover, pill, pillHover, live, selectedOnly, ariaOnly, liveOther, liveFalse });

  console.log("sidebar-hover", JSON.stringify(report));
  console.log("new-chat-pill", JSON.stringify({
    rest: report.colors.pill,
    shadow: report.colors.pillShadow,
    hover: report.colors.pillHover,
    hoverShadow: report.colors.pillHoverShadow,
  }));
  const tableNames = [
    "white-upload-d0", "white-d0", "mid-rain-d0", "black-d0",
    "white-upload-d05", "white-d05", "mid-rain-d05", "black-d05",
    "white-upload-d1", "white-d1", "mid-rain-d1", "black-d1",
  ];
  for (const name of tableNames) {
    const row = report.backdrops[name];
    console.log("sidebar-table", name, JSON.stringify({
      hoverFill: row.hover.fillVsRest,
      hoverRim: row.hover.rimVsRest,
      activeFill: row.active.fillVsRest,
      activeRim: row.active.rimVsRest,
      activeText: row.active.text,
    }));
  }
  const failures = [];
  const check = (ok, message) => { if (!ok) failures.push(message); };
  for (const [name, row] of Object.entries(report.backdrops)) {
    for (const key of ["hover", "focus"]) {
      const sample = row[key];
      check(sample.text >= 4.5, name + " text on " + key + " " + sample.text);
      const seen = Math.max(sample.fillVsRest, sample.rimVsRest);
      check(seen >= 3, name + " " + key + " max(fill " + sample.fillVsRest + ", rim " + sample.rimVsRest + ")");
    }
  }
  for (const name of ["dark-pane", "mid-rain"]) {
    check(report.backdrops[name].active.rimVsRest >= 3, name + " active rim " + report.backdrops[name].active.rimVsRest);
    check(report.backdrops[name].dataActive.rimVsRest >= 3, name + " data-active rim " + report.backdrops[name].dataActive.rimVsRest);
  }
  for (const name of Object.keys(report.backdrops)) {
    for (const key of ["active", "dataActive", "live", "selectedOnly", "ariaOnly"]) {
      if (!name.startsWith("white-upload") && key !== "live" && key !== "selectedOnly" && key !== "ariaOnly") continue;
      if (!name.startsWith("white-upload") && (key === "active" || key === "dataActive")) continue;
      const sample = report.backdrops[name][key];
      const seen = Math.max(sample.fillVsRest, sample.rimVsRest);
      check(sample.text >= 4.5, name + " " + key + " text " + sample.text);
      check(seen >= 3, name + " " + key + " max(fill " + sample.fillVsRest + ", rim " + sample.rimVsRest + ")");
    }
  }
  check(report.colors.live === "rgba(16, 18, 24, 0.78)", "live row fill " + report.colors.live);
  check(report.colors.selectedOnly === report.colors.live, "selected wrapper fill " + report.colors.selectedOnly);
  check(report.colors.ariaOnly === report.colors.live, "aria-current fill " + report.colors.ariaOnly);
  check(report.colors.liveOther === "rgba(0, 0, 0, 0)", "other row fill " + report.colors.liveOther);
  check(report.colors.liveFalse === "rgba(0, 0, 0, 0)", "aria-current false fill " + report.colors.liveFalse);
  if (failures.length) assert.fail(failures.join("\n"));
  assert.notEqual(report.colors.active, report.colors.hover, "active row matches hover");
  assert.equal(report.colors.activeHover, report.colors.hover, "hover on the active row");
  assert.equal(report.colors.pill, "rgba(255, 255, 255, 0.12)");
  assert.equal(report.colors.pillHover, "rgba(255, 255, 255, 0.12)");
  assert.match(report.colors.pillShadow, /rgba\(255, 255, 255, 0\.22\)/);
  console.log("sidebar-hover.test.mjs: pass");
} finally {
  await browser.close();
}
