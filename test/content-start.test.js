"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const startSource = fs.readFileSync(path.join(root, "src", "content-start.js"), "utf8");
const settingsSource = fs.readFileSync(path.join(root, "src", "settings.js"), "utf8");

function runStart(localStorageData, runtime) {
  const attrs = {};
  const props = {};
  const localStorage = {
    _data: { ...localStorageData },
    setItem(k, v) {
      this._data[k] = String(v);
    },
    getItem(k) {
      return this._data[k] ?? null;
    },
  };
  const documentElement = {
    attributes: attrs,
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
  const context = {
    document: { documentElement },
    localStorage,
    wgExt: runtime,
    globalThis: {},
    console,
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(settingsSource, context);
  vm.runInContext(startSource, context);
  return { root: documentElement, props };
}

function testCachedFalseSkipsTheme() {
  const { root, props } = runStart({ "grok-rainy-glass:enabled": "false" }, {
    runtime: { getURL: (p) => `moz-extension://x/${p}` },
  });
  assert.equal(root.getAttribute("data-wg-enabled"), "false");
  assert.equal(props["--wg-density"], undefined);
  assert.equal(props["--wg-texture"], undefined);
}

function testNoCacheBootstraps() {
  const { root, props } = runStart({}, {
    runtime: { getURL: (p) => `moz-extension://x/${p}` },
  });
  assert.equal(root.getAttribute("data-wg-enabled"), "true");
  assert.equal(props["--wg-density"], "1");
  assert.match(props["--wg-texture"], /moz-extension/);
}

testCachedFalseSkipsTheme();
testNoCacheBootstraps();

console.log("content-start.test.js: all checks passed");