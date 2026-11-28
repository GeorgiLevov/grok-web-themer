"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const source = fs.readFileSync(path.join(root, "src", "settings-modal.js"), "utf8");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
const popupHtml = fs.readFileSync(path.join(root, "popup", "popup.html"), "utf8");

assert.equal(manifest.action?.default_popup, undefined);
assert.ok(
  (manifest.content_scripts || []).some((e) => (e.js || []).includes("src/settings-modal.js"))
);
assert.doesNotMatch(popupHtml, /<details/);
assert.match(popupHtml, /id="wg-bg"/);
assert.match(popupHtml, /popupReplaceImage|wg-image-name/);

const created = [];
const dialogListeners = {};
const dialog = {
  id: "wg-settings-dialog",
  open: false,
  style: {},
  children: [],
  appendChild(child) {
    this.children.push(child);
    return child;
  },
  setAttribute() {},
  addEventListener(type, fn) {
    dialogListeners[type] = fn;
  },
  showModal() {
    this.open = true;
  },
  close() {
    this.open = false;
  },
};

const documentMock = {
  getElementById(id) {
    if (id === "wg-settings-dialog" && created.includes("dialog")) return dialog;
    if (id === "wg-settings-frame") return dialog.children[0] || null;
    return null;
  },
  createElement(tag) {
    if (tag === "dialog") {
      created.push("dialog");
      return dialog;
    }
    return {
      tag,
      style: {},
      id: "",
      title: "",
      src: "",
      textContent: "",
      setAttribute() {},
      appendChild(child) {
        return child;
      },
    };
  },
  documentElement: {
    appendChild(el) {
      created.push(el.tag || "node");
      return el;
    },
  },
};

const listeners = [];
const ext = {
  i18n: { getMessage: () => "Grok Web Themer" },
  runtime: {
    getURL(p) {
      return "chrome-extension://id/" + p;
    },
    onMessage: {
      addListener(fn) {
        listeners.push(fn);
      },
    },
  },
};

const ctx = {
  console,
  document: documentMock,
  window: { innerHeight: 900 },
  globalThis: {},
  wgExt: ext,
};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(source, ctx);

assert.ok(ctx.wgSettingsModal);
ctx.wgSettingsModal.openModal();
assert.equal(dialog.open, true);
assert.ok(dialog.children[0].src.includes("popup/popup.html?wgModal=1"));
assert.equal(dialog.style.top, "16px");
assert.equal(dialog.style.right, "16px");
assert.equal(dialog.style.left, "auto");
assert.equal(dialog.style.width, "280px");
assert.notEqual(dialog.children[0].style.height, "520px");
assert.equal(dialog.children[0].style.overflow, "hidden");
assert.match(source, /::backdrop[\s\S]*background:\s*transparent/);
assert.doesNotMatch(source, /backdrop-filter:\s*blur\(6px\)/);
assert.doesNotMatch(source, /rgba\(8,\s*10,\s*14,\s*0\.55\)/);

let painted = null;
ctx.wgThemeApplyOptimistic = (vars) => {
  painted = vars;
};
assert.equal(listeners.length, 1);
listeners[0](
  { type: "wgOptimisticPaint", vars: { wgBlur: 12, wgDarkness: 0.4, wgEnabled: true } },
  {},
  () => {}
);
assert.deepEqual(painted, { wgBlur: 12, wgDarkness: 0.4, wgEnabled: true });

listeners[0]({ type: "wgSettingsFrameHeight", height: 480 }, {}, () => {});
assert.equal(dialog.children[0].style.height, "480px");

listeners[0]({ type: "closeSettingsModal" }, {}, () => {});
assert.equal(dialog.open, false);

ctx.wgSettingsModal.openModal();
assert.equal(dialog.open, true);
assert.equal(typeof dialogListeners.cancel, "function");
const cancelEvent = { preventDefault() { this.prevented = true; }, prevented: false };
dialogListeners.cancel(cancelEvent);
assert.equal(cancelEvent.prevented, true);
assert.equal(dialog.open, false);

const popup = fs.readFileSync(path.join(root, "popup", "popup.js"), "utf8");
assert.match(popup, /WRITE_THROTTLE_MS\s*=\s*100/);
assert.match(popup, /postOptimistic/);
assert.match(popup, /onControlInput/);
assert.match(popup, /wgSettingsFrameHeight/);
assert.match(popup, /popupReplaceImage/);
assert.doesNotMatch(popup, /height\s*\+\s*8/);

const popupCss = fs.readFileSync(path.join(root, "popup", "popup.css"), "utf8");
assert.match(popupCss, /\*:not\(dialog\)\s*\{\s*margin:\s*0;/);
assert.match(popupCss, /html\.wg-modal body[\s\S]*?background:\s*transparent/);
assert.match(popupCss, /html\.wg-modal body[\s\S]*?padding:\s*0/);
assert.doesNotMatch(popupCss, /html\.wg-modal body[\s\S]*?padding:\s*24px/);

const bg = fs.readFileSync(path.join(root, "src", "background.js"), "utf8");
assert.match(bg, /action\.onClicked|browserAction\.onClicked/);
assert.match(bg, /openSettingsModal/);
assert.match(bg, /putCustomBackground/);
assert.match(bg, /wgOptimisticPaint/);
assert.match(bg, /wgSettingsFrameHeight/);
assert.doesNotMatch(source, /\bpostMessage\b/);
assert.doesNotMatch(source, /addEventListener\s*\(\s*["']message["']/);

const css = fs.readFileSync(path.join(root, "src", "selectors.css"), "utf8");
assert.match(css, /data-wg-settings-dialog/);
assert.match(css, /questionnaire-choice/);
assert.match(css, /\[data-testid="assistant-message"\][\s\S]*?background:\s*transparent/);

console.log("settings-modal.test.js: pass");
