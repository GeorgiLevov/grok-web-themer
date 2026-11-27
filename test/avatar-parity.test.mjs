/**
 * Avatar parity. Theme on must leave photo disks and bot marks as they are with the theme off.
 * Nodes come from the redacted captures. No hashed grok-* class hooks.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FIX = path.join(ROOT, "test", "fixtures");
const CHAT = path.join(FIX, "chat-signed-in-redacted.html");
const SETTINGS = path.join(FIX, "settings-redacted.html");

process.env.EXT_DIR = ROOT;
process.env.CHROME = process.env.CHROME || "/usr/bin/google-chrome";

const { openFixture, injectExtension, setTheme } = await import("./r8/harness.mjs");

function paintScript() {
  const read = (el) => {
    const c = getComputedStyle(el);
    return {
      bg: c.backgroundColor,
      bi: c.backgroundImage,
      color: c.color,
      fill: c.fill,
      stroke: c.stroke,
      webkit: c.webkitTextFillColor,
    };
  };
  const nameOf = (el) => {
    const bits = [el.tagName.toLowerCase()];
    for (const attr of ["role", "aria-label", "alt", "data-testid", "data-bot-gaze-mark", "data-bot-gaze-head", "data-icon-size-owner"]) {
      if (el.hasAttribute(attr)) bits.push(attr + "=" + (el.getAttribute(attr) || "").slice(0, 40));
    }
    const href = el.getAttribute("href");
    if (href) bits.push(href.slice(0, 48));
    return bits.join(" ");
  };
  const tree = (root) => {
    if (!root) return null;
    const nodes = [root, ...root.querySelectorAll("span, svg, path, circle, use, g, img")];
    return nodes.map((el) => ({ name: nameOf(el), ...read(el) }));
  };
  const account = document.querySelector("#app-sidebar [data-account-trigger] span:has(> img)");
  const botCluster = (owner) => {
    const parts = [owner.querySelector("[data-bot-gaze-mark]"), owner.querySelector('[role="img"][aria-label="Primary Bot"]')].filter(Boolean);
    const nodes = [];
    for (const part of parts) nodes.push(part, ...part.querySelectorAll("span, svg, path, circle, use, g, img"));
    return nodes.map((el) => ({ name: nameOf(el), ...read(el) }));
  };
  const bots = [...document.querySelectorAll("#app-sidebar [data-icon-size-owner]:has([data-bot-gaze-mark])")].map(botCluster);
  const settings = document.querySelector("#settings-mount [data-settings-row] span:has(> img)");
  const probeBtn = document.querySelector("#avatar-scope-probe [data-account-trigger]");
  const probeAccount = document.querySelector("#avatar-scope-probe [data-account-trigger] span:has(> img)");
  const probeOwner = document.querySelector("#avatar-scope-probe [data-icon-size-owner]:has([data-bot-gaze-mark])");
  const probeBot = probeOwner ? botCluster(probeOwner) : null;
  const tabSvg = document.querySelector('#settings-mount nav button[data-settings-tab="appearance"] svg');
  const connect = document.querySelector("#app-sidebar [data-account-action]");
  return {
    account: tree(account),
    bots,
    settings: tree(settings),
    probeAccount: tree(probeAccount),
    probeBot,
    probeBtn: probeBtn ? { bg: read(probeBtn).bg, bi: read(probeBtn).bi } : null,
    tabSvg: tabSvg ? read(tabSvg) : null,
    connect: connect ? read(connect) : null,
  };
}

function assertTree(onNodes, offNodes, label) {
  assert.ok(offNodes && offNodes.length, label + " missing");
  assert.equal(onNodes.length, offNodes.length, label + " node count");
  const fails = [];
  for (let i = 0; i < offNodes.length; i++) {
    const off = offNodes[i];
    const on = onNodes[i];
    for (const key of ["bg", "bi", "color", "fill", "stroke", "webkit"]) {
      if (on[key] !== off[key]) fails.push(label + " " + off.name + " " + key + " ON " + on[key] + " OFF " + off[key]);
    }
  }
  assert.equal(fails.length, 0, fails.join("\n"));
}

const { browser, page } = await openFixture(CHAT, { scheme: "light" });
await injectExtension(page);
const settingsHtml = fs.readFileSync(SETTINGS, "utf8");
await page.evaluate((html) => {
  const mount = document.createElement("div");
  mount.id = "settings-mount";
  mount.innerHTML = html;
  document.body.appendChild(mount);
  const nav = document.createElement("nav");
  nav.id = "avatar-scope-probe";
  nav.setAttribute("aria-label", "REDACTED");
  const account = document.querySelector("#app-sidebar [data-account-trigger]");
  const botBtn = document.querySelector("#app-sidebar [data-bot-gaze-mark]").closest("button");
  nav.append(account.cloneNode(true), botBtn.cloneNode(true));
  document.body.appendChild(nav);
}, settingsHtml);

await setTheme(page, { enabled: false, blur: 0, dark: 0 });
const off = await page.evaluate(paintScript);
await setTheme(page, { enabled: true, blur: 16, dark: 0 });
const on = await page.evaluate(paintScript);
await browser.close();

console.log("avatar-off bots", off.bots.map((b) => b.length), "account", off.account.length);
console.log("avatar-on first bot badge", JSON.stringify(on.bots[0].filter((n) => /Primary Bot|star/.test(n.name)), null, 2));

assert.equal(off.bots.length, 3, "three bot marks in the signed-in capture");
assertTree(on.account, off.account, "account avatar");
for (let i = 0; i < off.bots.length; i++) assertTree(on.bots[i], off.bots[i], "bot " + i);
assertTree(on.settings, off.settings, "settings avatar");
assertTree(on.probeAccount, off.probeAccount, "nav probe account");
assertTree(on.probeBot, off.probeBot, "nav probe bot");
assert.equal(on.probeBtn.bg, off.probeBtn.bg, "nav-mounted account button background (633 button rule)");
assert.equal(on.probeBtn.bi, off.probeBtn.bi);

assert.equal(on.tabSvg.fill, "rgb(245, 246, 248)", "non-avatar nav icon stays recolored");
assert.notEqual(on.tabSvg.fill, off.tabSvg.fill);
assert.equal(on.connect.color, "rgb(245, 246, 248)", "non-avatar sidebar control stays light");
assert.notEqual(on.connect.color, off.connect.color);

const STATES = path.join(FIX, "sidebar-bot-states-synthetic.html");
const statePaint = () => {
  const read = (el) => {
    const c = getComputedStyle(el);
    return {
      bg: c.backgroundColor,
      bi: c.backgroundImage,
      color: c.color,
      fill: c.fill,
      stroke: c.stroke,
      webkit: c.webkitTextFillColor,
    };
  };
  const nameOf = (el) => {
    const bits = [el.tagName.toLowerCase()];
    for (const attr of ["role", "aria-label", "data-bot-gaze-mark", "data-bot-mark-mirror", "data-icon-size-owner"]) {
      if (el.hasAttribute(attr)) bits.push(attr + "=" + (el.getAttribute(attr) || "").slice(0, 24));
    }
    const href = el.getAttribute("href");
    if (href) bits.push(href.slice(0, 40));
    return bits.join(" ");
  };
  const rows = [...document.querySelectorAll("#app-sidebar :is(button, a):has([data-sidebar-item-label])")];
  return {
    working: rows.filter((row) => row.querySelector('[role="img"][aria-label="Working"]')).length,
    current: rows.filter((row) => row.getAttribute("aria-current") === "page").length,
    rows: rows.map((row) => {
      const owner = row.querySelector(":scope > [data-icon-size-owner]");
      const nodes = owner ? [...owner.querySelectorAll("span, svg, path, circle, use, g, img, [role=img]")] : [];
      return {
        row: row.getAttribute("data-row"),
        nodes: nodes.map((el) => ({ name: nameOf(el), ...read(el) })),
      };
    }),
    pin: read(document.querySelector('#app-sidebar [data-slot="sidebar-item-trailing"][aria-label="Pinned"]')),
    unread: read(document.querySelector('#app-sidebar [data-row="unread"] [role="img"][aria-label="Unread"]')),
  };
};
const diffRows = (left, right) => {
  const fails = [];
  for (let i = 0; i < left.rows.length; i++) {
    const a = left.rows[i];
    const b = right.rows[i];
    const bits = [];
    for (let n = 0; n < a.nodes.length; n++) {
      for (const key of ["bg", "bi", "color", "fill", "stroke", "webkit"]) {
        if (a.nodes[n][key] !== b.nodes[n][key]) bits.push(a.nodes[n].name + " " + key + " ON " + b.nodes[n][key] + " OFF " + a.nodes[n][key]);
      }
    }
    if (bits.length) fails.push(a.row + ": " + bits.join(" | "));
  }
  return fails;
};
const named = (row, pred) => (row.nodes || []).find(pred);

const opened = await openFixture(STATES, { scheme: "light" });
await injectExtension(opened.page);
await setTheme(opened.page, { enabled: false, blur: 0, dark: 0 });
const stateOff = await opened.page.evaluate(statePaint);
await setTheme(opened.page, { enabled: true, blur: 16, dark: 0 });
const stateOn = await opened.page.evaluate(statePaint);
const hoverIds = ["idle-hover", "working-hover"];
const hoverOff = [];
const hoverOn = [];
for (const id of hoverIds) {
  await opened.page.hover('#app-sidebar [data-row="' + id + '"]');
  await setTheme(opened.page, { enabled: false, blur: 0, dark: 0 });
  hoverOff.push((await opened.page.evaluate(statePaint)).rows.find((row) => row.row === id));
  await setTheme(opened.page, { enabled: true, blur: 16, dark: 0 });
  hoverOn.push((await opened.page.evaluate(statePaint)).rows.find((row) => row.row === id));
}
await opened.browser.close();

assert.ok(stateOff.working >= 1, "fixture has no Working row");
assert.ok(stateOff.current >= 1, "fixture has no current-page row");
const restOff = { rows: stateOff.rows.filter((row) => !hoverIds.includes(row.row)) };
const restOn = { rows: stateOn.rows.filter((row) => !hoverIds.includes(row.row)) };
const restFails = diffRows(restOff, restOn);
const hoverFails = diffRows({ rows: hoverOff }, { rows: hoverOn });
const stateFails = restFails.concat(hoverFails);
const watched = stateOff.rows.filter((row) => row.row && row.row.startsWith("working"));
assert.ok(watched.length >= 1, "fixture has no Working row");
for (let i = 0; i < watched.length; i++) {
  const offRow = watched[i];
  const onRow = [...stateOn.rows, ...hoverOn].find((row) => row.row === offRow.row);
  const dotOff = named(offRow, (node) => node.name === "span");
  const dots = offRow.nodes.filter((node) => node.name === "span" && node.bg === "rgb(32, 192, 96)");
  assert.ok(dots.length === 1, offRow.row + " missing the 6x6 status dot");
  const dotOn = onRow.nodes[offRow.nodes.indexOf(dots[0])];
  if (dotOn.bg !== dots[0].bg) stateFails.push(offRow.row + " status-dot bg ON " + dotOn.bg + " OFF " + dots[0].bg);
  const svgOff = named(offRow, (node) => node.name === "svg");
  const svgOn = onRow.nodes[offRow.nodes.indexOf(svgOff)];
  if (!svgOff || svgOn.color === "rgb(245, 245, 245)" || svgOn.color !== svgOff.color) {
    stateFails.push(offRow.row + " working-svg color ON " + (svgOn && svgOn.color) + " OFF " + (svgOff && svgOff.color));
  }
}
console.log("sidebar-bot-states rows", stateOff.rows.length, "failing", stateFails.length);
for (const line of stateFails) console.log("state-fail", line);
assert.equal(stateFails.length, 0, stateFails.join("\n"));
assert.notEqual(stateOn.pin.color, stateOff.pin.color, "Pinned icon must stay recolored");
assert.match(stateOn.pin.color, /rgb\(245, 24[56], 24[568]\)/, "Pinned icon stays light, got " + stateOn.pin.color);
assert.ok(stateOff.unread, "fixture has no Unread dot");
assert.equal(stateOn.unread.bg, stateOff.unread.bg, "Unread dot bg ON " + stateOn.unread.bg + " OFF " + stateOff.unread.bg);
assert.equal(stateOn.unread.color, stateOff.unread.color, "Unread dot color ON " + stateOn.unread.color + " OFF " + stateOff.unread.color);

const chipFile = path.join(FIX, "bot-cards-synthetic.html");
const chip = await openFixture(chipFile, { scheme: "light" });
await injectExtension(chip.page);
const chipPaint = () => {
  const read = (el) => {
    const c = getComputedStyle(el);
    return { bg: c.backgroundColor, color: c.color, fill: c.fill, webkit: c.webkitTextFillColor };
  };
  const root = document.querySelector("button[aria-label^='View messages with'] span[aria-hidden='true']");
  return {
    mark: read(root),
    gaze: read(root.querySelector("[data-bot-gaze-mark]")),
  };
};
await setTheme(chip.page, { enabled: false, blur: 0, dark: 0 });
const chipOff = await chip.page.evaluate(chipPaint);
await setTheme(chip.page, { enabled: true, blur: 16, dark: 0 });
const chipOn = await chip.page.evaluate(chipPaint);
await chip.browser.close();
for (const key of ["bg", "color", "fill", "webkit"]) {
  assert.equal(chipOn.mark[key], chipOff.mark[key], "chip avatar " + key + " ON " + chipOn.mark[key] + " OFF " + chipOff.mark[key]);
  assert.equal(chipOn.gaze[key], chipOff.gaze[key], "chip gaze " + key + " ON " + chipOn.gaze[key] + " OFF " + chipOff.gaze[key]);
}

console.log("avatar-parity.test.mjs: pass");
