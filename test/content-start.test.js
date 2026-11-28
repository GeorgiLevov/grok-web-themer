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

function legacyCacheKey() {
  return ["grok", "rainy", "glass"].join("-") + ":enabled";
}

function testCachedFalseSkipsTheme() {
  const { root, props } = runStart({ "grok-web-themer:enabled": "false" }, {
    runtime: { getURL: (p) => `moz-extension://x/${p}` },
  });
  assert.equal(root.getAttribute("data-wg-enabled"), "false");
  assert.equal(props["--wg-texture"], undefined);
}

function testLegacyCacheKeyFallsBackOnce() {
  const store = { [legacyCacheKey()]: "false" };
  const localStorage = {
    _data: store,
    setItem(k, v) {
      this._data[k] = String(v);
    },
    getItem(k) {
      return this._data[k] ?? null;
    },
    removeItem(k) {
      delete this._data[k];
    },
  };
  const attrs = {};
  const documentElement = {
    attributes: attrs,
    classList: { add() {}, remove() {}, contains() { return false; } },
    style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ""; } },
    setAttribute(name, value) { attrs[name] = value; },
    getAttribute(name) { return attrs[name] ?? null; },
  };
  const context = {
    document: { documentElement },
    localStorage,
    wgExt: { runtime: { getURL: (p) => `moz-extension://x/${p}` } },
    globalThis: {},
    console,
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(settingsSource, context);
  vm.runInContext(startSource, context);
  assert.equal(documentElement.getAttribute("data-wg-enabled"), "false");
  assert.equal(localStorage.getItem("grok-web-themer:enabled"), "false");
  assert.equal(localStorage.getItem(legacyCacheKey()), null);
}

function testNoCacheBootstraps() {
  const { root, props, classList } = runStart({}, {
    runtime: { getURL: (p) => `moz-extension://x/${p}` },
  });
  assert.equal(root.getAttribute("data-wg-enabled"), "true");
  assert.equal(props["--wg-darkness"], "0");
  assert.equal(props["--wg-rain-overlay"], "0.5");
  assert.equal(classList.contains("dark"), false);
  assert.equal(classList.contains("light"), false);
  assert.equal(props["--wg-texture"], undefined, "shell holds until content decodes rain");
  assert.equal(root.getAttribute("data-wg-hold"), "image");
}

testCachedFalseSkipsTheme();
testLegacyCacheKeyFallsBackOnce();
testNoCacheBootstraps();

console.log("content-start.test.js: all checks passed");