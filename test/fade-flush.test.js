"use strict";

// The hidden opacity is flushed before the shown state, on both paint paths.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function runPaint(origin) {
  const order = [];
  const attrs = {};
  const layers = [];
  const rootEl = {
    style: {
      setProperty() {},
      removeProperty() {},
      getPropertyValue() { return ""; },
    },
    setAttribute(name, value) {
      if (name === "data-wg-bg-shown" && value === "1") order.push("shown");
      attrs[name] = value;
    },
    getAttribute(name) { return attrs[name] ?? null; },
    removeAttribute(name) { delete attrs[name]; },
    appendChild(el) { el.parentNode = rootEl; layers.push(el); },
  };
  const ctx = {
    document: {
      documentElement: rootEl,
      body: { style: { setProperty() {}, removeProperty() {} }, className: "" },
      createElement() {
        const style = {};
        Object.defineProperty(style, "opacity", {
          get() { return this._opacity || ""; },
          set(value) {
            this._opacity = value;
            if (value === "1") order.push("image");
          },
        });
        return {
          style,
          parentNode: null,
          setAttribute() {},
          getAttribute() { return null; },
          remove() { this.parentNode = null; },
        };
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
    getComputedStyle(el, pseudo) {
      const gecko = origin.startsWith("moz-extension:");
      if (pseudo === "::after") {
        if (gecko) {
          assert.equal(attrs["data-wg-bg-shown"], "1", "Firefox flush runs after the overlay turns on");
        } else {
          assert.notEqual(attrs["data-wg-bg-shown"], "1", "Chromium flush runs before shown");
        }
        order.push("flush-after");
        return { opacity: gecko ? "1" : "0" };
      }
      assert.equal(el.style.opacity, "0", "the Firefox layer is still hidden when flushed");
      order.push("flush-layer");
      return { opacity: "0" };
    },
    localStorage: {
      _data: {},
      getItem(k) { return this._data[k] ?? null; },
      setItem(k, v) { this._data[k] = String(v); },
    },
    console,
    URL: {
      createObjectURL() { return "blob:fade"; },
      revokeObjectURL() {},
    },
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
    wgExt: {
      runtime: {
        getURL: (p) => origin + p,
        sendMessage: () => Promise.resolve({ ok: true, mime: "image/png", base64: PNG_B64 }),
      },
      storage: {
        sync: { get: () => Promise.resolve({ wgSchema: 3, wgEnabled: true, wgBlur: 0, wgDarkness: 0 }) },
        local: { get: () => Promise.resolve({ bgKind: "upload", bgMode: "cover", bgTile: 0, bgRev: 2 }) },
        onChanged: { addListener() {} },
      },
    },
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("src/settings.js"), ctx);
  vm.runInContext(read("src/content.js"), ctx);
  return { order, attrs };
}

async function drain() {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve();
    await new Promise((r) => setImmediate(r));
  }
}

async function main() {
  const css = read("src/selectors.css");
  assert.match(css, /transition:\s*opacity\s+400ms\s+ease/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);

  const chromium = runPaint("chrome-extension://x/");
  await drain();
  assert.equal(chromium.attrs["data-wg-bg-shown"], "1");
  assert.ok(chromium.order.indexOf("flush-after") >= 0, "Chromium flushes ::after");
  assert.ok(
    chromium.order.indexOf("flush-after") < chromium.order.indexOf("shown"),
    "Chromium flush runs before shown"
  );
  assert.equal(chromium.order.includes("flush-layer"), false, "Chromium has no layer to flush");

  const firefox = runPaint("moz-extension://x/");
  await drain();
  assert.equal(firefox.attrs["data-wg-bg-shown"], "1");
  assert.ok(firefox.order.indexOf("flush-after") >= 0, "Firefox flushes ::after");
  assert.ok(firefox.order.indexOf("flush-layer") >= 0, "Firefox flushes the layer");
  assert.ok(
    firefox.order.indexOf("shown") < firefox.order.indexOf("flush-after"),
    "Firefox turns the overlay on before the flush"
  );
  assert.ok(
    firefox.order.indexOf("flush-layer") < firefox.order.indexOf("image"),
    "Firefox flush runs before the image fade starts"
  );

  console.log("fade-flush.test.js: pass");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
