// A Cover/Repeat or tile change keeps the image revision and the painted layer.
// Only a new upload bumps the revision. Bumping it repaints and drops the opacity.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

const localData = { bgKind: "upload", bgMode: "cover", bgTile: 32, bgRev: 4 };

function input(id, extra) {
  return {
    id,
    className: extra?.className || "",
    checked: extra?.checked || false,
    value: extra?.value || "",
    disabled: false,
    hidden: false,
    files: extra?.files || null,
    addEventListener(name, fn) { handlers[id + ":" + name] = fn; },
  };
}

const handlers = {};
const els = {
  "wg-enabled": input("wg-enabled", { checked: true }),
  "wg-blur": input("wg-blur", { value: "0" }),
  "wg-darkness": input("wg-darkness", { value: "0" }),
  "wg-reset": input("wg-reset"),
  "wg-remove-image": input("wg-remove-image"),
  "wg-file": input("wg-file"),
  "wg-cover": input("wg-cover", { checked: true }),
  "wg-repeat": input("wg-repeat"),
  "wg-tile": input("wg-tile", { value: "32" }),
  "wg-tile-row": input("wg-tile-row"),
  "wg-bg-extra": input("wg-extra"),
  "wg-error": { textContent: "" },
  "wg-blur-val": { textContent: "" },
  "wg-darkness-val": { textContent: "" },
};

const popup = {
  document: { getElementById: (id) => els[id] || null },
  console,
  URL,
  Blob,
  Uint8Array,
  TextDecoder,
  TextEncoder,
  wgPopupTestHooks: {},
  wgBgValidate: null,
  wgBgIdb: { putCustom: () => Promise.resolve(), deleteCustom: () => Promise.resolve() },
  wgExt: {
    i18n: { getMessage: () => "" },
    storage: {
      sync: {
        get: () => Promise.resolve({ wgSchema: 3, wgEnabled: true, wgBlur: 0, wgDarkness: 0 }),
        set: () => Promise.resolve(),
        remove: () => Promise.resolve(),
      },
      local: {
        get: () => Promise.resolve({ ...localData }),
        set: (patch) => {
          Object.assign(localData, patch);
          return Promise.resolve();
        },
      },
    },
  },
};
popup.globalThis = popup;
vm.createContext(popup);
vm.runInContext(read("src/bg-validate.js"), popup);
vm.runInContext(read("src/svg-sanitize.js"), popup);
vm.runInContext(read("src/settings.js"), popup);
vm.runInContext(read("src/storage-migrate.js"), popup);
vm.runInContext(read("popup/popup.js"), popup);

const opacityWrites = [];
const attrs = {};
const props = {};
const layers = [];
function makeStyle() {
  const style = {};
  let opacity = "";
  Object.defineProperty(style, "opacity", {
    enumerable: true,
    get() { return opacity; },
    set(value) {
      opacityWrites.push(String(value));
      opacity = String(value);
    },
  });
  return style;
}
const rootEl = {
  style: {
    setProperty(name, value) { props[name] = value; },
    removeProperty(name) { delete props[name]; },
    getPropertyValue(name) { return props[name] ?? ""; },
  },
  setAttribute(name, value) { attrs[name] = value; },
  getAttribute(name) { return attrs[name] ?? null; },
  removeAttribute(name) { delete attrs[name]; },
  appendChild(el) { el.parentNode = rootEl; layers.push(el); },
  querySelector() { return layers.find((el) => el.parentNode) || null; },
  querySelectorAll() { return layers.filter((el) => el.parentNode); },
};
const content = {
  document: {
    documentElement: rootEl,
    body: { style: { setProperty() {}, removeProperty() {} }, className: "" },
    createElement() {
      const el = {
        style: makeStyle(),
        parentNode: null,
        attrs: {},
        setAttribute(name, value) { el.attrs[name] = value; },
        getAttribute(name) { return el.attrs[name] ?? null; },
        remove() { el.parentNode = null; },
      };
      return el;
    },
    querySelector(sel) {
      if (sel !== "div[data-wg-bg-layer]") return null;
      return layers.find((el) => el.parentNode) || null;
    },
    querySelectorAll(sel) {
      if (sel !== "div[data-wg-bg-layer]") return [];
      return layers.filter((el) => el.parentNode);
    },
  },
  localStorage: {
    _data: {},
    getItem(k) { return this._data[k] ?? null; },
    setItem(k, v) { this._data[k] = String(v); },
  },
  console,
  URL: { createObjectURL: () => "blob:rev", revokeObjectURL() {} },
  atob: (b64) => Buffer.from(b64, "base64").toString("binary"),
  Blob: class Blob {},
  Uint8Array,
  Image: class Image {
    set src(value) {
      this._src = value;
      queueMicrotask(() => { if (this.onload) this.onload(); });
    }
    get src() { return this._src; }
    decode() { return Promise.resolve(); }
  },
  matchMedia: () => ({ matches: false }),
  requestAnimationFrame(fn) { fn(); },
  MutationObserver: function MutationObserver() { this.observe = () => {}; this.disconnect = () => {}; },
  queueMicrotask,
  wgContentTestHooks: {},
  wgExt: {
    runtime: {
      getURL: (p) => "moz-extension://x/" + p,
      sendMessage: () => Promise.resolve({
        ok: true,
        mime: "image/png",
        base64: PNG.toString("base64"),
      }),
    },
    storage: {
      sync: { get: () => Promise.resolve({ wgSchema: 3, wgEnabled: true, wgBlur: 0, wgDarkness: 0 }) },
      local: { get: () => Promise.resolve({ ...localData }) },
      onChanged: { addListener() {} },
    },
  },
};
content.globalThis = content;
vm.createContext(content);
vm.runInContext(read("src/settings.js"), content);
vm.runInContext(read("src/content.js"), content);

async function drain() {
  for (let i = 0; i < 12; i += 1) {
    await Promise.resolve();
    await new Promise((r) => setImmediate(r));
  }
}

await drain();
const layer = layers.find((el) => el.parentNode);
assert.equal(layer.style.opacity, "1", "the image is showing before the control change");
assert.equal(localData.bgRev, 4);

async function changeControl(id) {
  const mark = opacityWrites.length;
  handlers[id + ":change"]();
  await drain();
  await content.wgContentTestHooks.loadCustomBackground();
  await drain();
  return opacityWrites.slice(mark);
}

const failures = [];
els["wg-repeat"].checked = true;
const modeReset = await changeControl("wg-repeat");
if (localData.bgRev !== 4) failures.push("a mode change bumps bgRev to " + localData.bgRev);
if (localData.bgMode !== "repeat") failures.push("mode stayed " + localData.bgMode);
if (modeReset.length !== 0) failures.push("a mode change resets the layer opacity to " + modeReset.join(","));
if (layer.style.opacity !== "1") failures.push("layer opacity is " + layer.style.opacity);

els["wg-tile"].value = "64";
const tileRev = localData.bgRev;
const tileReset = await changeControl("wg-tile");
if (localData.bgRev !== tileRev) failures.push("a tile change bumps bgRev to " + localData.bgRev);
if (localData.bgTile !== 64) failures.push("tile stayed " + localData.bgTile);
if (tileReset.length !== 0) failures.push("a tile change resets the layer opacity to " + tileReset.join(","));
if (failures.length) assert.fail(failures.join("\n"));

els["wg-file"].files = [{
  name: "dot.png",
  size: PNG.length,
  arrayBuffer: () => Promise.resolve(PNG.buffer.slice(PNG.byteOffset, PNG.byteOffset + PNG.byteLength)),
}];
handlers["wg-file:change"]();
await drain();
assert.equal(localData.bgRev, 5, "a new upload bumps bgRev");

console.log("bg-rev.test.mjs: pass");
