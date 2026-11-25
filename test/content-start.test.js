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
  const classList = {
    _classes: new Set(),
    add(name) {
      this._classes.add(name);
    },
    remove(name) {
      this._classes.delete(name);
    },
    contains(name) {
      return this._classes.has(name);
    },
  };
  const documentElement = {
    attributes: attrs,
    classList,
    className: "",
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
  return { root: documentElement, props, classList };
}

function testCachedFalseSkipsTheme() {
  const { root, props } = runStart({ "grok-rainy-glass:enabled": "false" }, {
    runtime: { getURL: (p) => `moz-extension://x/${p}` },
  });
  assert.equal(root.getAttribute("data-wg-enabled"), "false");
  assert.equal(props["--wg-texture"], undefined);
}

function testNoCacheBootstraps() {
  const { root, props, classList } = runStart({}, {
    runtime: { getURL: (p) => `moz-extension://x/${p}` },
  });
  assert.equal(root.getAttribute("data-wg-enabled"), "true");
  assert.equal(props["--wg-darkness"], "0");
  assert.equal(props["--wg-rain-overlay"], "0.32");
  assert.equal(classList.contains("dark"), false);
  assert.equal(classList.contains("light"), false);
  assert.match(props["--wg-texture"], /moz-extension/);
}

testCachedFalseSkipsTheme();
testNoCacheBootstraps();

console.log("content-start.test.js: all checks passed");