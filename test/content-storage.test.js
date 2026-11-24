"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const contentPath = path.join(__dirname, "..", "src", "content.js");
const contentSource = fs.readFileSync(contentPath, "utf8");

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
  return {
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
  };
}

function runContentScript(contextExtras) {
  const root = makeDocumentElement();
  const context = {
    document: { documentElement: root },
    console,
    ...contextExtras,
  };
  if (contextExtras.wgExt === undefined) {
    context.wgExt = contextExtras.browser ?? contextExtras.chrome;
  }
  vm.createContext(context);
  vm.runInContext(contentSource, context);
  return root;
}

async function drainPromises() {
  await Promise.resolve();
  await new Promise((r) => setImmediate(r));
}

async function testFirefoxPromiseOnlyStorage() {
  const stored = {
    wgDensity: 0.8,
    wgBlur: 22,
    wgDarkness: 0.55,
  };
  const root = runContentScript({
    browser: {
      storage: {
        sync: {
          get(_keys) {
            return Promise.resolve({ ...stored });
          },
        },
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
  const root = runContentScript({
    chrome: {
      storage: {
        sync: {
          get(_keys) {
            return Promise.resolve({ ...stored });
          },
        },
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

async function testDisabledClearsVars() {
  const root = runContentScript({
    browser: {
      storage: {
        sync: {
          get() {
            return Promise.resolve({ wgEnabled: false });
          },
        },
      },
      runtime: { getURL: (p) => `moz-extension://test/${p}` },
    },
  });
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
  const root = runContentScript({
    browser: {
      storage: {
        sync: {
          get() {
            return Promise.reject(new Error("storage unavailable"));
          },
        },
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

async function testFirefoxMockIgnoresCallback() {
  const root = runContentScript({
    browser: {
      storage: {
        sync: {
          get(_keys, callback) {
            if (typeof callback === "function") {
              callback({ wgDensity: 99 });
            }
            return Promise.resolve({ wgDensity: 0.42 });
          },
        },
      },
      runtime: { getURL: (p) => `moz-extension://test/${p}` },
    },
  });
  await drainPromises();
  assert.equal(
    root.style.getPropertyValue("--wg-density"),
    "0.42",
    "must use Promise result, not callback path"
  );
}

(async () => {
  await testFirefoxPromiseOnlyStorage();
  await testChromePromiseStorage();
  await testDisabledClearsVars();
  await testCatchAppliesDefaults();
  await testFirefoxMockIgnoresCallback();
  console.log("content-storage.test.js: all checks passed");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});