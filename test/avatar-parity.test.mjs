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
    if (!el) return null;
    const c = getComputedStyle(el);
    return {
      bg: c.backgroundColor,
      bi: c.backgroundImage,
      color: c.color,
      fill: c.fill,
      webkit: c.webkitTextFillColor,
    };
  };
  const accountSpan = document.querySelector("#app-sidebar [data-account-trigger] span:has(> img)");
  const accountImg = accountSpan && accountSpan.querySelector("img");
  const bots = [...document.querySelectorAll("#app-sidebar [data-bot-gaze-mark]")].map((mark) => {
    const svg = mark.querySelector("svg");
    const body = svg && svg.querySelector('use[fill="currentColor"]');
    return { mark: read(mark), svg: read(svg), body: read(body) };
  });
  const settingsSpan = document.querySelector("#settings-mount [data-settings-row] span:has(> img)");
  const settingsImg = settingsSpan && settingsSpan.querySelector("img");
  const probeBtn = document.querySelector("#avatar-scope-probe [data-account-trigger]");
  const probeSpan = document.querySelector("#avatar-scope-probe [data-account-trigger] span:has(> img)");
  const probeSvg = document.querySelector("#avatar-scope-probe [data-bot-gaze-mark] svg");
  const tabSvg = document.querySelector('#settings-mount nav button[data-settings-tab="appearance"] svg');
  const connect = document.querySelector("#app-sidebar [data-account-action]");
  return {
    accountSpan: read(accountSpan),
    accountImg: read(accountImg),
    bots,
    settingsSpan: read(settingsSpan),
    settingsImg: read(settingsImg),
    probeBtn: read(probeBtn),
    probeSpan: read(probeSpan),
    probeSvg: read(probeSvg),
    tabSvg: read(tabSvg),
    connect: read(connect),
  };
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

console.log("avatar-off", JSON.stringify(off, null, 2));
console.log("avatar-on", JSON.stringify(on, null, 2));

assert.ok(off.accountSpan, "account photo span from chat-signed-in-redacted");
assert.deepEqual(on.accountSpan, off.accountSpan, "account span fill/color");
assert.deepEqual(on.accountImg, off.accountImg, "account img");
assert.equal(off.bots.length, 3, "three bot marks in the signed-in capture");
for (let i = 0; i < off.bots.length; i++) {
  assert.deepEqual(on.bots[i], off.bots[i], `bot ${i}`);
}
assert.ok(off.settingsSpan, "settings photo span from settings-redacted");
assert.deepEqual(on.settingsSpan, off.settingsSpan, "settings span fill/color");
assert.deepEqual(on.settingsImg, off.settingsImg, "settings img");
assert.equal(on.probeBtn.bg, off.probeBtn.bg, "nav-mounted account button background (633 button rule)");
assert.equal(on.probeBtn.bi, off.probeBtn.bi);
assert.deepEqual(on.probeSpan, off.probeSpan, "nav-mounted account photo span");
assert.deepEqual(on.probeSvg, off.probeSvg, "nav-mounted bot svg (633 svg rule)");

assert.equal(on.tabSvg.fill, "rgb(245, 246, 248)", "non-avatar nav icon stays recolored");
assert.notEqual(on.tabSvg.fill, off.tabSvg.fill);
assert.equal(on.connect.color, "rgb(245, 246, 248)", "non-avatar sidebar control stays light");
assert.notEqual(on.connect.color, off.connect.color);

console.log("avatar-parity.test.mjs: pass");
