"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const contentSource = fs.readFileSync(path.join(root, "src", "content.js"), "utf8");
const guardSource = fs.readFileSync(path.join(root, "src", "surface-guard.js"), "utf8");
const settingsSource = fs.readFileSync(path.join(root, "src", "settings.js"), "utf8");

function runScripts(contextExtras = {}) {
  const attrs = {};
  const props = {};
  const classSet = new Set();
  const html = {
    attributes: attrs,
    classList: {
      add(n) {
        classSet.add(n);
      },
      remove(n) {
        classSet.delete(n);
      },
      contains(n) {
        return classSet.has(n);
      },
    },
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
      attrs[name] = String(value);
    },
    getAttribute(name) {
      return attrs[name] ?? null;
    },
    className: "",
  };
  const body = { className: "", attributes: {}, setAttribute() {}, getAttribute: () => null };
  const context = {
    document: {
      documentElement: html,
      body,
      querySelectorAll: () => [],
    },
    localStorage: { setItem() {}, getItem: () => null },
    console,
    wgContentTestHooks: {},
    wgExt: {
      storage: {
        sync: { get: () => Promise.resolve({}), onChanged: { addListener() {} } },
      },
      runtime: { getURL: (p) => `moz-extension://test/${p}` },
    },
    MutationObserver: function () {
      this.observe = () => {};
      this.disconnect = () => {};
    },
    globalThis: null,
    ...contextExtras,
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(settingsSource, context);
  vm.runInContext(guardSource, context);
  vm.runInContext(contentSource, context);
  return { html, props, hooks: context.wgContentTestHooks, guard: context.wgSurfaceGuard };
}

async function drain() {
  await Promise.resolve();
  await new Promise((r) => setImmediate(r));
}

async function testRootRestoredAfterWipe() {
  const { html, props, hooks } = runScripts();
  await drain();
  assert.equal(html.getAttribute("data-wg-enabled"), "true");
  html.setAttribute("data-wg-enabled", "false");
  delete props["--wg-texture"];
  const restored = hooks.ensureRootState();
  assert.equal(restored, true);
  assert.equal(html.getAttribute("data-wg-enabled"), "true");
  assert.match(props["--wg-texture"], /moz-extension/);
}

function testHydrationRescansScheduledAndCancelOnStop() {
  const timerIds = [];
  const { guard } = runScripts({
    location: { pathname: "/" },
    history: { pushState() {}, replaceState() {} },
    window: {
      innerWidth: 1280,
      innerHeight: 800,
      addEventListener() {},
      removeEventListener() {},
    },
    setTimeout(fn, ms) {
      const id = timerIds.length + 1;
      timerIds.push({ id, ms });
      return id;
    },
    clearTimeout(id) {
      const idx = timerIds.findIndex((t) => t.id === id);
      if (idx >= 0) {
        timerIds.splice(idx, 1);
      }
    },
    setInterval() {
      return 88;
    },
    clearInterval() {},
    requestIdleCallback(fn) {
      fn();
      return 1;
    },
    cancelIdleCallback() {},
    document: {
      documentElement: {
        getAttribute: () => "true",
        setAttribute() {},
        style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => "" },
        className: "",
      },
      body: { children: [], className: "" },
      querySelectorAll: () => [],
      readyState: "loading",
    },
  });
  guard.start();
  assert.equal(
    guard.getHydrationRescansPending(),
    4,
    "load listener plus 3 delayed rescans"
  );
  guard.stop();
  assert.equal(guard.getHydrationRescansPending(), 0, "toggle off cancels hydration timers");
}

(async () => {
  await testRootRestoredAfterWipe();
  testHydrationRescansScheduledAndCancelOnStop();
  console.log("content-root-heal.test.js: all checks passed");
})();