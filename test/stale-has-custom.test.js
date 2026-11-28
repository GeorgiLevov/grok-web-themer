"use strict";

// hasCustom paints the shell first. Storage then keeps the image or clears the flag.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function memory(data) {
  return {
    _data: { ...data },
    getItem(k) { return this._data[k] ?? null; },
    setItem(k, v) { this._data[k] = String(v); },
  };
}

function runStart(localStorage) {
  const props = {};
  const attrs = {};
  const documentElement = {
    style: {
      setProperty(name, value) { props[name] = value; },
      removeProperty(name) { delete props[name]; },
      getPropertyValue(name) { return props[name] ?? ""; },
    },
    setAttribute(name, value) { attrs[name] = value; },
    getAttribute(name) { return attrs[name] ?? null; },
    removeAttribute(name) { delete attrs[name]; },
  };
  const ctx = {
    document: { documentElement },
    localStorage,
    wgExt: { runtime: { getURL: (p) => "chrome-extension://x/" + p } },
    console,
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("src/settings.js"), ctx);
  vm.runInContext(read("src/content-start.js"), ctx);
  return { props, attrs };
}

function runContent(localStorage, meta, payload) {
  const props = {};
  const attrs = {};
  const rainFrames = [];
  const marks = [];
  const t0 = process.hrtime.bigint();
  function stamp() {
    return Number(process.hrtime.bigint() - t0) / 1e6;
  }
  const rootEl = {
    style: {
      setProperty(name, value) {
        props[name] = value;
        if (name === "--wg-texture" && String(value).includes("rain-texture")) {
          rainFrames.push(stamp());
        }
      },
      removeProperty(name) { delete props[name]; },
      getPropertyValue(name) { return props[name] ?? ""; },
    },
    setAttribute(name, value) {
      attrs[name] = value;
      if (name === "data-wg-hold" && value === "image") marks.push({ shell: stamp() });
    },
    getAttribute(name) { return attrs[name] ?? null; },
    removeAttribute(name) { delete attrs[name]; },
    appendChild() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
  const ctx = {
    document: {
      documentElement: rootEl,
      body: { style: { setProperty() {}, removeProperty() {} }, className: "" },
      createElement() {
        return { style: {}, setAttribute() {}, getAttribute() { return null; }, remove() {} };
      },
      querySelector() { return null; },
      querySelectorAll() { return []; },
    },
    localStorage,
    console,
    URL: { createObjectURL() { return "blob:stored"; }, revokeObjectURL() {} },
    atob: (b64) => Buffer.from(b64, "base64").toString("binary"),
    Blob: class Blob {},
    Uint8Array,
    Image: class FakeImage {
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
    getComputedStyle: () => ({ opacity: "0" }),
    wgExt: {
      runtime: {
        getURL: (p) => "chrome-extension://x/" + p,
        sendMessage: () => Promise.resolve(payload),
      },
      storage: {
        sync: { get: () => Promise.resolve({ wgSchema: 3, wgEnabled: true, wgBlur: 8, wgDarkness: 0 }) },
        local: { get: () => Promise.resolve(meta) },
        onChanged: { addListener() {} },
      },
    },
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("src/settings.js"), ctx);
  vm.runInContext(read("src/content.js"), ctx);
  return { props, attrs, rainFrames, marks };
}

async function drain() {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve();
    await new Promise((r) => setImmediate(r));
  }
}

function varsOf(store) {
  return JSON.parse(store.getItem("grok-web-themer:vars"));
}

async function main() {
  {
    const store = memory({
      "grok-web-themer:enabled": "true",
      "grok-web-themer:vars": JSON.stringify({ wgBlur: 8, wgDarkness: 0, wgSchema: 3, hasCustom: true }),
    });
    const first = runStart(store);
    assert.equal(first.props["--wg-texture"], undefined, "stored flag: frame 1 is the shell");
    assert.equal(first.attrs["data-wg-hold"], "image");
    const loaded = runContent(
      store,
      { bgKind: "upload", bgMode: "cover", bgTile: 0, bgRev: 2 },
      { ok: true, mime: "image/png", base64: PNG_B64 }
    );
    await drain();
    assert.equal(loaded.rainFrames.length, 0, "stored image: 0 rain frames before the fade");
    assert.equal(loaded.attrs["data-wg-hold"], undefined, "hold clears after reveal");
    assert.equal(loaded.attrs["data-wg-bg-shown"], "1");
    assert.equal(varsOf(store).hasCustom, true);
  }

  let staleMs = 0;
  {
    const store = memory({
      "grok-web-themer:enabled": "true",
      "grok-web-themer:vars": JSON.stringify({ wgBlur: 8, wgDarkness: 0, wgSchema: 3, hasCustom: true }),
    });
    const first = runStart(store);
    assert.equal(first.attrs["data-wg-hold"], "image", "stale flag: frame 1 is the shell");
    assert.equal(first.props["--wg-texture"], undefined);
    const loaded = runContent(store, { bgKind: "rain", bgMode: "cover", bgTile: 0, bgRev: 5 }, { ok: false });
    await drain();
    assert.equal(loaded.rainFrames.length, 1, "stale flag paints rain after the shell");
    assert.ok(loaded.marks.length > 0, "the shell is set before rain");
    staleMs = loaded.rainFrames[0] - loaded.marks[0].shell;
    assert.ok(staleMs >= 0, "shell-to-rain time is measured");
    assert.equal(loaded.attrs["data-wg-hold"], undefined);
    assert.equal(loaded.attrs["data-wg-bg-shown"], "1");
    assert.equal(varsOf(store).hasCustom, false, "stale flag is cleared");
    const next = runStart(store);
    assert.equal(next.props["--wg-texture"], undefined, "next load holds shell until decode");
    assert.equal(next.attrs["data-wg-hold"], "image");
  }

  {
    const store = memory({ "grok-web-themer:enabled": "true" });
    const first = runStart(store);
    assert.equal(first.props["--wg-texture"], undefined, "no flag: shell until decode");
    assert.equal(first.attrs["data-wg-hold"], "image");
  }

  console.log("stale-shell-to-rain-ms " + staleMs.toFixed(3));
  console.log("stale-has-custom.test.js: pass");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
