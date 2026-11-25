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
  const classSet = new Set();
  return {
    attrs,
    props,
    localStorage,
    root: {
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
      removeAttribute(name) {
        delete attrs[name];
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
  context.wgContentTestHooks = {};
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

  return {
    root: doc.root,
    listeners,
    localStorage: doc.localStorage,
    context,
    hooks: context.wgContentTestHooks,
  };
}

async function drainPromises() {
  await Promise.resolve();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
}

function schemaV2(extra = {}) {
  return { wgSchema: 2, ...extra };
}

async function testFirefoxPromiseOnlyStorage() {
  const stored = schemaV2({
    wgBlur: 22,
    wgDarkness: 0.55,
  });
  const { root } = runContentScript({
    browser: {
      storage: {
        sync: {
          get(_keys) {
            return Promise.resolve({ ...stored });
          },
          set() {
            return Promise.resolve();
          },
          remove() {
            return Promise.resolve();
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
  assert.equal(root.style.getPropertyValue("--wg-blur"), "22px");
  assert.equal(root.style.getPropertyValue("--wg-darkness"), "0.55");
  assert.match(root.style.getPropertyValue("--wg-texture"), /moz-extension:\/\//);
}

async function testChromePromiseStorage() {
  const stored = schemaV2({
    wgBlur: 18,
    wgDarkness: 0.8,
  });
  const { root } = runContentScript({
    chrome: {
      storage: {
        sync: {
          get(_keys) {
            return Promise.resolve({ ...stored });
          },
          set() {
            return Promise.resolve();
          },
          remove() {
            return Promise.resolve();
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
  assert.equal(root.style.getPropertyValue("--wg-blur"), "18px");
  assert.equal(root.style.getPropertyValue("--wg-darkness"), "0.8");
}

async function testDisabledClearsAllVars() {
  const live = makeLiveStorage(schemaV2(), "firefox");
  const { root, hooks } = runContentScript({ browser: live.ext });
  await drainPromises();

  for (const name of VARS) {
    assert.notEqual(
      root.style.getPropertyValue(name),
      "",
      `${name} should be set when enabled`
    );
  }

  await live.ext.storage.sync.set({ wgEnabled: false });
  await hooks.loadAndApply();
  await drainPromises();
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
  assert.equal(root.style.getPropertyValue("--wg-blur"), "16px");
  assert.equal(root.style.getPropertyValue("--wg-darkness"), "0");
}

async function testClampsOnRead() {
  const { root } = runContentScript({
    browser: {
      storage: {
        sync: {
          get() {
            return Promise.resolve(
              schemaV2({
                wgBlur: 1,
                wgDarkness: 9,
              })
            );
          },
          set() {
            return Promise.resolve();
          },
          remove() {
            return Promise.resolve();
          },
        },
        onChanged: { addListener() {} },
      },
      runtime: { getURL: (p) => `moz-extension://test/${p}` },
    },
  });
  await drainPromises();
  assert.equal(root.style.getPropertyValue("--wg-blur"), "8px");
  assert.equal(root.style.getPropertyValue("--wg-darkness"), "1");
}

async function testV1MigrationOnLoad() {
  let removed = null;
  let migrated = null;
  const { root } = runContentScript({
    browser: {
      storage: {
        sync: {
          get() {
            return Promise.resolve({ wgDarkness: 1, wgDensity: 1.2 });
          },
          set(patch) {
            migrated = patch;
            return Promise.resolve();
          },
          remove(keys) {
            removed = keys;
            return Promise.resolve();
          },
        },
        onChanged: { addListener() {} },
      },
      runtime: { getURL: (p) => `moz-extension://test/${p}` },
    },
  });
  await drainPromises();
  assert.equal(migrated.wgSchema, 2);
  assert.equal(migrated.wgDarkness, 0);
  assert.deepEqual([...(removed ?? [])], ["wgDensity"]);
  assert.equal(root.style.getPropertyValue("--wg-darkness"), "0");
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
      set(patch) {
        Object.assign(data, patch);
        return Promise.resolve();
      },
      remove(keys) {
        for (const k of keys) {
          delete data[k];
        }
        return Promise.resolve();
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
  const live = makeLiveStorage(schemaV2({ wgBlur: 16 }), "firefox");
  const { root } = runContentScript({ browser: live.ext });
  await drainPromises();
  assert.equal(root.style.getPropertyValue("--wg-blur"), "16px");

  live.setAndNotify({ wgBlur: 24 });
  await drainPromises();
  assert.equal(root.style.getPropertyValue("--wg-blur"), "24px");
}

async function testLiveApplyChrome() {
  const live = makeLiveStorage(schemaV2({ wgBlur: 16 }), "chrome");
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
            return Promise.resolve(schemaV2({ wgEnabled: false }));
          },
          set() {
            return Promise.resolve();
          },
          remove() {
            return Promise.resolve();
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
  await testDisabledClearsAllVars();
  await testCatchAppliesDefaults();
  await testClampsOnRead();
  await testV1MigrationOnLoad();
  await testLiveApplyFirefox();
  await testLiveApplyChrome();
  await testEnabledCacheWritten();
  console.log("content-storage.test.js: all checks passed");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});