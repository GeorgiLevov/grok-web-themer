"use strict";

// The fade starts only after decode. Reduced motion swaps with no transition.
// hasCustom paints the shell at document_start, not the rain.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const settingsSource = read("src/settings.js");
const startSource = read("src/content-start.js");
const contentSource = read("src/content.js");
const css = read("src/selectors.css");

const PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function runStart(data) {
  const props = {};
  const attrs = {};
  const localStorage = {
    _data: { ...data },
    getItem(k) { return this._data[k] ?? null; },
    setItem(k, v) { this._data[k] = String(v); },
  };
  const documentElement = {
    style: {
      setProperty(name, value) { props[name] = value; },
      removeProperty(name) { delete props[name]; },
      getPropertyValue(name) { return props[name] ?? ""; },
    },
    setAttribute(name, value) { attrs[name] = value; },
    getAttribute(name) { return attrs[name] ?? null; },
  };
  const ctx = {
    document: { documentElement },
    localStorage,
    wgExt: { runtime: { getURL: (p) => "chrome-extension://x/" + p } },
    console,
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(settingsSource, ctx);
  vm.runInContext(startSource, ctx);
  return { props, attrs };
}

{
  const flagged = runStart({
    "grok-web-themer:enabled": "true",
    "grok-web-themer:vars": JSON.stringify({ wgBlur: 0, wgDarkness: 0, wgSchema: 3, hasCustom: true }),
  });
  assert.equal(flagged.props["--wg-texture"], undefined, "a stored image must not paint rain at document_start");
  assert.equal(flagged.attrs["data-wg-hold"], "image");
  assert.equal(flagged.attrs["data-wg-enabled"], "true");
  assert.match(flagged.props["background-color"], /rgb\(18,\s*20,\s*26\)/);
  assert.equal(flagged.props["--wg-panel-alpha"], "0.65");
}

{
  const rain = runStart({ "grok-web-themer:enabled": "true" });
  assert.equal(rain.props["--wg-texture"], undefined, "rain waits for decode before first paint");
  assert.equal(rain.attrs["data-wg-hold"], "image", "shell holds until content reveals rain");
}

{
  const off = runStart({
    "grok-web-themer:enabled": "false",
    "grok-web-themer:vars": JSON.stringify({ hasCustom: true, wgSchema: 3 }),
  });
  assert.equal(off.attrs["data-wg-enabled"], "false");
  assert.equal(off.props["--wg-texture"], undefined);
  assert.equal(off.attrs["data-wg-hold"], undefined);
}

assert.match(css, /prefers-reduced-motion:\s*reduce/);
assert.match(css, /transition:\s*none\s*!important/);
assert.match(css, /transition:\s*opacity\s+400ms\s+ease/);
assert.match(css, /data-wg-hold="image"/);

function runContent({ reduced, decodeGate }) {
  const props = {};
  const attrs = {};
  const layers = [];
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
  const images = [];
  class FakeImage {
    constructor() { images.push(this); }
    set src(value) {
      this._src = value;
      queueMicrotask(() => { if (this.onload) this.onload(); });
    }
    get src() { return this._src; }
    decode() { return decodeGate.promise; }
  }
  const ctx = {
    document: {
      documentElement: rootEl,
      body: { style: { setProperty() {}, removeProperty() {} }, className: "" },
      createElement() {
        const el = { style: {}, parentNode: null, setAttribute() {}, getAttribute: () => null, remove() { el.parentNode = null; } };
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
    URL: {
      createObjectURL() {
        const url = "blob:fade-" + ctx.urls.length;
        ctx.urls.push(url);
        return url;
      },
      revokeObjectURL(url) { ctx.revoked.push(url); },
    },
    atob: (b64) => Buffer.from(b64, "base64").toString("binary"),
    Blob: class Blob {},
    Uint8Array,
    Image: FakeImage,
    matchMedia: () => ({ matches: reduced }),
    requestAnimationFrame(fn) { fn(); },
    MutationObserver: function MutationObserver() { this.observe = () => {}; this.disconnect = () => {}; },
    queueMicrotask,
    urls: [],
    revoked: [],
    wgContentTestHooks: {},
    wgExt: {
      runtime: {
        getURL: (p) => "chrome-extension://x/" + p,
        sendMessage: () => Promise.resolve({ ok: true, mime: "image/png", base64: PNG_B64 }),
      },
      storage: {
        sync: { get: () => Promise.resolve({ wgSchema: 3, wgEnabled: true, wgBlur: 0, wgDarkness: 0 }) },
        local: { get: () => Promise.resolve({ bgKind: "upload", bgMode: "cover", bgTile: 0, bgRev: 1 }) },
        onChanged: { addListener() {} },
      },
    },
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(settingsSource, ctx);
  vm.runInContext(contentSource, ctx);
  return { props, attrs, images, storage: ctx.localStorage, urls: ctx.urls, revoked: ctx.revoked };
}

async function drain() {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve();
    await new Promise((r) => setImmediate(r));
  }
}

async function main() {
{
  let release;
  const decodeGate = { promise: new Promise((resolve) => { release = resolve; }) };
  const painted = runContent({ reduced: false, decodeGate });
  await drain();
  assert.equal(painted.images.length > 0, true, "decode uses an image");
  assert.equal(painted.props["--wg-bg-image"], undefined, "image is not applied before decode");
  assert.equal(painted.attrs["data-wg-bg-shown"], undefined, "fade does not start before decode");
  assert.equal(painted.props["--wg-texture"], undefined, "storage image suppresses rain");
  release();
  await drain();
  assert.equal(painted.urls.length, 1, "the decoded object URL is reused");
  assert.equal(painted.revoked.includes(painted.urls[0]), false, "the decoded object URL stays live");
  assert.equal(painted.props["--wg-bg-image"], `url("${painted.urls[0]}")`);
  assert.equal(painted.attrs["data-wg-bg-shown"], "1");
  const cached = JSON.parse(painted.storage.getItem("grok-web-themer:vars"));
  assert.equal(cached.hasCustom, true);
  assert.equal(typeof cached.hasCustom, "boolean");
  assert.equal(cached.wgSchema, 3);
}

{
  let release;
  const decodeGate = { promise: new Promise((resolve) => { release = resolve; }) };
  const painted = runContent({ reduced: true, decodeGate });
  await drain();
  assert.equal(painted.attrs["data-wg-bg-shown"], undefined);
  release();
  await drain();
  assert.equal(painted.attrs["data-wg-bg-shown"], "1");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*transition:\s*none !important/);
}

console.log("image-fade.test.js: pass");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
