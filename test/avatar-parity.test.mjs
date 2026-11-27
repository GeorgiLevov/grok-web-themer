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

console.log("avatar-parity.test.mjs: pass");
