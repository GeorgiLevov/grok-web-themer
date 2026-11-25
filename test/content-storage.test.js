"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const contentSource = fs.readFileSync(path.join(root, "src", "content.js"), "utf8");
const guardSource = fs.readFileSync(path.join(root, "src", "surface-guard.js"), "utf8");
const settingsSource = fs.readFileSync(path.join(root, "src", "settings.js"), "utf8");

const VARS = [
  "--wg-texture",
  "--wg-enabled",
  "--wg-density",
  "--wg-blur",
  "--wg-darkness",
  "--wg-panel-alpha",
];

function makeDocumentElement() {
  const attrs = {};
  const props = {};
  const localStorage = {
    _data: {},
    setItem(k, v) {
      this._data[k] = String(v);
    },
    getItem(k) {
      return this._data[k] ?? null;
    },
  };
  return {
    attrs,
    props,
    localStorage,
    root: {
      attributes: attrs,
      style: {
        _props: props,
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
    },
  };
}

function runContentScript(contextExtras) {
  const doc = makeDocumentElement();
  const listeners = [];
  const context = {
    document: { documentElement: doc.root },
    localStorage: doc.localStorage,
    console,
    ...contextExtras,
  };
  context.globalThis = context;
  vm.createContext(context);
  context.wgExt = contextExtras.wgExt ?? contextExtras.browser ?? contextExtras.chrome;
  vm.runInContext(settingsSource, context);
  vm.runInContext(guardSource, context);
  vm.runInContext(contentSource, context);

  const ext = context.wgExt;
  if (ext?.storage?.onChanged?.addListener) {
    const orig = ext.storage.onChanged.addListener.bind(ext.storage.onChanged);
    ext.storage.onChanged.addListener = (fn) => {
      listeners.push(fn);
      orig(fn);
    };
  }

  return { root: doc.root, listeners, localStorage: doc.localStorage, context };
}

async function drainPromises() {
  await Promise.resolve();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
}

async function testFirefoxPromiseOnlyStorage() {
  const stored = {
    wgDensity: 0.8,
    wgBlur: 22,
    wgDarkness: 0.55,
  };
  const { root } = runContentScript({
    browser: {
      storage: {
        sync: {
          get(_keys) {
            return Promise.resolve({ ...stored });
          },
        },
        onChanged: { addListener() {} },
      },
      runtime: {
        getURL: (p) => `moz-extension://test/${p}`,
      },
    },
  });
  await drainPromises();

  assert.equal(root.getAttribute("data-wg-enabled"), "true");
  assert.equal(root.style.getPropertyValue("--wg-density"), "0.8");
  assert.equal(root.style.getPropertyValue("--wg-blur"), "22px");
  assert.equal(root.style.getPropertyValue("--wg-darkness"), "0.55");
  assert.match(
    root.style.getPropertyValue("--wg-texture"),
    /moz-extension:\/\//
  );
}

async function testChromePromiseStorage() {
  const stored = {
    wgDensity: 1.2,
    wgBlur: 18,
    wgDarkness: 0.8,
  };
  const { root } = runContentScript({
    chrome: {
      storage: {
        sync: {
          get(_keys) {
            return Promise.resolve({ ...stored });
          },
        },
        onChanged: { addListener() {} },
      },
      runtime: {
        getURL: (p) => `chrome-extension://test/${p}`,
      },
    },
  });
  await drainPromises();

  assert.equal(root.getAttribute("data-wg-enabled"), "true");
  assert.equal(root.style.getPropertyValue("--wg-density"), "1.2");
  assert.equal(root.style.getPropertyValue("--wg-blur"), "18px");
  assert.equal(root.style.getPropertyValue("--wg-darkness"), "0.8");
}

async function testDisabledClearsAllSixVars() {
  const live = makeLiveStorage({}, "firefox");
  const { root } = runContentScript({ browser: live.ext });
  await drainPromises();

  for (const name of VARS) {
    assert.notEqual(
      root.style.getPropertyValue(name),
      "",
      `${name} should be set when enabled`
    );
  }

  live.setAndNotify({ wgEnabled: false });
  await drainPromises();

  assert.equal(root.getAttribute("data-wg-enabled"), "false");
  for (const name of VARS) {
    assert.equal(
      root.style.getPropertyValue(name),
      "",
      `${name} should be removed when disabled`
    );
  }
}

async function testCatchAppliesDefaults() {
  const { root } = runContentScript({
    browser: {
      storage: {
        sync: {
          get() {
            return Promise.reject(new Error("storage unavailable"));
          },
        },
        onChanged: { addListener() {} },
      },
      runtime: { getURL: (p) => `moz-extension://test/${p}` },
    },
  });
  await drainPromises();

  assert.equal(root.getAttribute("data-wg-enabled"), "true");
  assert.equal(root.style.getPropertyValue("--wg-density"), "1");
  assert.equal(root.style.getPropertyValue("--wg-blur"), "16px");
  assert.equal(root.style.getPropertyValue("--wg-darkness"), "0.72");
}

async function testClampsOnRead() {
  const { root } = runContentScript({
    browser: {
      storage: {
        sync: {
          get() {
            return Promise.resolve({
              wgDensity: 0.1,
              wgBlur: 1,
              wgDarkness: 9,
            });
          },
        },
        onChanged: { addListener() {} },
      },
      runtime: { getURL: (p) => `moz-extension://test/${p}` },
    },
  });
  await drainPromises();
  assert.equal(root.style.getPropertyValue("--wg-density"), "0.5");
  assert.equal(root.style.getPropertyValue("--wg-blur"), "8px");
  assert.equal(root.style.getPropertyValue("--wg-darkness"), "1");
}

async function testFirefoxMockIgnoresCallback() {
  const { root } = runContentScript({
    browser: {
      storage: {
        sync: {
          get(_keys, callback) {
            if (typeof callback === "function") {
              callback({ wgDensity: 99 });
            }
            return Promise.resolve({ wgDensity: 0.55 });
          },
        },
        onChanged: { addListener() {} },
      },
      runtime: { getURL: (p) => `moz-extension://test/${p}` },
    },
  });
  await drainPromises();
  assert.equal(
    root.style.getPropertyValue("--wg-density"),
    "0.55",
    "must use Promise result, not callback path"
  );
}

function makeLiveStorage(initial, engine) {
  let data = { ...initial };
  const listeners = [];
  const storage = {
    sync: {
      get(keys) {
        if (Array.isArray(keys)) {
          const out = {};
          for (const k of keys) {
            if (data[k] !== undefined) {
              out[k] = data[k];
            }
          }
          return Promise.resolve(out);
        }
        return Promise.resolve({ ...data });
      },
    },
    onChanged: {
      addListener(fn) {
        listeners.push(fn);
      },
    },
  };
  function setAndNotify(patch) {
    const changes = {};
    for (const [key, value] of Object.entries(patch)) {
      changes[key] = { oldValue: data[key], newValue: value };
      data[key] = value;
    }
    for (const fn of listeners) {
      fn(changes, "sync");
    }
  }
  const ext = {
    storage,
    runtime: {
      getURL: (p) =>
        `${engine === "firefox" ? "moz" : "chrome"}-extension://test/${p}`,
    },
  };
  return { ext, setAndNotify, getData: () => ({ ...data }) };
}

async function testLiveApplyFirefox() {
  const live = makeLiveStorage({ wgDensity: 1 }, "firefox");
  const { root } = runContentScript({ browser: live.ext });
  await drainPromises();
  assert.equal(root.style.getPropertyValue("--wg-density"), "1");

  live.setAndNotify({ wgDensity: 1.75 });
  await drainPromises();
  assert.equal(root.style.getPropertyValue("--wg-density"), "1.75");
}

async function testLiveApplyChrome() {
  const live = makeLiveStorage({ wgBlur: 16 }, "chrome");
  const { root } = runContentScript({ chrome: live.ext });
  await drainPromises();
  assert.equal(root.style.getPropertyValue("--wg-blur"), "16px");

  live.setAndNotify({ wgBlur: 24 });
  await drainPromises();
  assert.equal(root.style.getPropertyValue("--wg-blur"), "24px");
}

async function testEnabledCacheWritten() {
  const { localStorage } = runContentScript({
    browser: {
      storage: {
        sync: {
          get() {
            return Promise.resolve({ wgEnabled: false });
          },
        },
        onChanged: { addListener() {} },
      },
      runtime: { getURL: (p) => `moz-extension://test/${p}` },
    },
  });
  await drainPromises();
  assert.equal(localStorage.getItem("grok-rainy-glass:enabled"), "false");
}

(async () => {
  await testFirefoxPromiseOnlyStorage();
  await testChromePromiseStorage();
  await testDisabledClearsAllSixVars();
  await testCatchAppliesDefaults();
  await testClampsOnRead();
  await testFirefoxMockIgnoresCallback();
  await testLiveApplyFirefox();
  await testLiveApplyChrome();
  await testEnabledCacheWritten();
  console.log("content-storage.test.js: all checks passed");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});