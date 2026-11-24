"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const extSource = fs.readFileSync(
  path.join(__dirname, "..", "src", "ext.js"),
  "utf8"
);

function loadShim(env) {
  const context = {
  globalThis: {},
    console,
    ...env,
  };
  context.globalThis = context;
  if (env.browser !== undefined) {
    context.browser = env.browser;
  }
  if (env.chrome !== undefined) {
    context.chrome = env.chrome;
  }
  vm.createContext(context);
  vm.runInContext(extSource, context);
  return context.wgExt;
}

const fakeBrowser = { storage: { sync: {} } };
const fakeChrome = { storage: { sync: {} } };

assert.equal(loadShim({ browser: fakeBrowser, chrome: fakeChrome }), fakeBrowser);
assert.equal(loadShim({ chrome: fakeChrome }), fakeChrome);
assert.equal(
  loadShim({ browser: undefined, chrome: undefined }),
  undefined
);

console.log("ext-shim.test.js: all checks passed");