"use strict";

// POP-14 / POP-15: document_start paints the stored Blur and Darkness.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

function makeStorage(data) {
  return {
    _data: { ...data },
    setItem(key, value) {
      this._data[key] = String(value);
    },
    getItem(key) {
      return this._data[key] ?? null;
    },
    removeItem(key) {
      delete this._data[key];
    },
  };
}

function runStart(localStorage) {
  const props = {};
  const attrs = {};
  const documentElement = {
    style: {
      setProperty(name, value) {
        props[name] = value;
      },
      removeProperty(name) {
        delete props[name];
      },
      getPropertyValue(name) {
        return props[name] ?? "";
      },
    },
    setAttribute(name, value) {
      attrs[name] = value;
    },
    getAttribute(name) {
      return attrs[name] ?? null;
    },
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
  return { props, attrs, settings: ctx.wgSettings };
}

{
  const ls = makeStorage({
    "grok-web-themer:enabled": "true",
    "grok-web-themer:vars": JSON.stringify({ wgBlur: 16, wgDarkness: 0.5, wgSchema: 3 }),
  });
  const { props, attrs, settings } = runStart(ls);
  assert.equal(attrs["data-wg-enabled"], "true");
  assert.equal(props["--wg-blur"], "16px", "first frame blur (got " + props["--wg-blur"] + ")");
  assert.equal(props["--wg-darkness"], "0.5", "first frame darkness (got " + props["--wg-darkness"] + ")");
  assert.equal(props["--wg-rain-overlay"], String(settings.rainOverlayAlpha(0.5)));
  assert.equal(props["--wg-alpha-scale"], String(settings.alphaScale(0.5)));
  settings.cacheVarsOnPage({ wgEnabled: true, wgBlur: 8, wgDarkness: 1 });
  const again = runStart(ls);
  assert.equal(again.props["--wg-blur"], "8px");
  assert.equal(again.props["--wg-darkness"], "1");
}

{
  let painted = runStart(makeStorage({}));
  assert.equal(painted.props["--wg-blur"], "0px");
  assert.equal(painted.props["--wg-darkness"], "0");
  painted = runStart(makeStorage({ "grok-web-themer:vars": "{bad" }));
  assert.equal(painted.props["--wg-blur"], "0px");
  painted = runStart(makeStorage({
    "grok-web-themer:vars": JSON.stringify({ wgBlur: 99, wgDarkness: -3 }),
  }));
  assert.equal(painted.props["--wg-blur"], "32px");
  assert.equal(painted.props["--wg-darkness"], "0");
}

{
  const off = runStart(makeStorage({
    "grok-web-themer:enabled": "false",
    "grok-web-themer:vars": JSON.stringify({ wgBlur: 16, wgDarkness: 0.5, wgSchema: 3 }),
  }));
  assert.equal(off.attrs["data-wg-enabled"], "false", "theme off wins");
  assert.equal(off.props["--wg-blur"], undefined, "theme off does not paint blur");
}

{
  const src = read("src/content.js");
  assert.match(src, /cacheVarsOnPage\(/, "content.js must cache the applied Blur/Darkness for the next document_start");
}

console.log("first-paint-vars.test.js: all checks passed");
