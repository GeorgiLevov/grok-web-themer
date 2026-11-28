"use strict";

// Remove image with no grok tab open leaves hasCustom true.
// The next load must paint rain on the first frame and must not take the shell path.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const stale = {
  "grok-web-themer:enabled": "true",
  "grok-web-themer:vars": JSON.stringify({
    wgBlur: 8,
    wgDarkness: 0,
    wgSchema: 3,
    hasCustom: true,
  }),
};

function page(localStorage) {
  const props = {};
  const attrs = {};
  const holds = [];
  const rootEl = {
    style: {
      setProperty(name, value) { props[name] = value; },
      removeProperty(name) { delete props[name]; },
      getPropertyValue(name) { return props[name] ?? ""; },
    },
    setAttribute(name, value) {
      if (name === "data-wg-hold") holds.push(value);
      attrs[name] = value;
    },
    getAttribute(name) { return attrs[name] ?? null; },
    removeAttribute(name) { delete attrs[name]; },
    appendChild() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
  return { props, attrs, holds, rootEl, localStorage };
}

function runStart(localStorage) {
  const view = page(localStorage);
  const ctx = {
    document: { documentElement: view.rootEl },
    localStorage,
    wgExt: { runtime: { getURL: (p) => "chrome-extension://x/" + p } },
    console,
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("src/settings.js"), ctx);
  vm.runInContext(read("src/content-start.js"), ctx);
  return view;
}

function runContent(localStorage, meta) {
  const view = page(localStorage);
  const asked = [];
  const ctx = {
    document: {
      documentElement: view.rootEl,
      body: { style: { setProperty() {}, removeProperty() {} }, className: "" },
      createElement() { return { style: {}, setAttribute() {}, getAttribute() { return null; }, remove() {} }; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
    },
    localStorage,
    console,
    URL: { createObjectURL() { return "blob:x"; }, revokeObjectURL() {} },
    atob: (b64) => Buffer.from(b64, "base64").toString("binary"),
    Blob: class Blob {},
    Uint8Array,
    Image: class Image {},
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame(fn) { fn(); },
    MutationObserver: function MutationObserver() { this.observe = () => {}; this.disconnect = () => {}; },
    queueMicrotask,
    wgExt: {
      runtime: {
        getURL: (p) => "chrome-extension://x/" + p,
        sendMessage: () => Promise.resolve({ ok: false }),
      },
      storage: {
        sync: { get: () => Promise.resolve({ wgSchema: 3, wgEnabled: true, wgBlur: 8, wgDarkness: 0 }) },
        local: {
          get: (keys) => {
            asked.push(keys);
            return Promise.resolve(meta);
          },
        },
        onChanged: { addListener() {} },
      },
    },
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("src/settings.js"), ctx);
  vm.runInContext(read("src/content.js"), ctx);
  return { ...view, asked };
}

async function drain() {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve();
    await new Promise((r) => setImmediate(r));
  }
}

async function main() {
  const store = {
    _data: { ...stale },
    getItem(k) { return this._data[k] ?? null; },
    setItem(k, v) { this._data[k] = String(v); },
  };
  const removed = { bgKind: "rain", bgMode: "cover", bgTile: 0, bgRev: 5 };

  const first = runStart(store);
  assert.match(first.props["--wg-texture"], /rain-texture\.webp/, "reload paints rain on the first frame");
  assert.equal(first.attrs["data-wg-hold"], undefined, "the first frame does not take the shell path");
  assert.equal(first.holds.length, 0);
  assert.equal(JSON.parse(store.getItem("grok-web-themer:vars")).hasCustom, true, "document_start does not need a tab to leave the stale flag");

  const loaded = runContent(store, removed);
  await drain();
  assert.equal([].map.call(loaded.asked[0], String).join(","), "bgKind,bgMode,bgTile,bgRev");
  assert.match(loaded.props["--wg-texture"], /rain-texture\.webp/);
  assert.equal(loaded.attrs["data-wg-hold"], undefined, "storage with no image does not take the shell path");
  assert.equal(loaded.holds.length, 0);
  assert.equal(loaded.attrs["data-wg-bg"], undefined);
  const cached = JSON.parse(store.getItem("grok-web-themer:vars"));
  assert.equal(cached.hasCustom, false, "a reload with no stored image clears the stale flag");

  console.log("stale-has-custom.test.js: pass");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
