"use strict";

/**
 * A storage read or write that started before the latest slider edit
 * must not paint that older value back onto the controls.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");

function src(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function input(id, value) {
  const handlers = {};
  return {
    id,
    value: String(value),
    checked: true,
    addEventListener(name, fn) {
      handlers[name] = fn;
    },
    fire(name) {
      if (handlers[name]) handlers[name]();
    },
  };
}

function run(ext) {
  const blur = input("wg-blur", 0);
  const darkness = input("wg-darkness", 0);
  const enabled = input("wg-enabled", 0);
  const els = {
    "wg-blur": blur,
    "wg-darkness": darkness,
    "wg-enabled": enabled,
    "wg-reset": { addEventListener() {} },
    "wg-remove-image": { addEventListener() {}, disabled: true, hidden: true },
    "wg-blur-val": { textContent: "" },
    "wg-darkness-val": { textContent: "" },
  };
  const timers = [];
  const shell = { getBoundingClientRect: () => ({ height: 400 }) };
  const ctx = {
    console,
    document: {
      getElementById: (id) => els[id] ?? null,
      querySelector: (sel) => (sel === ".wg-shell" ? shell : null),
      documentElement: { classList: { add() {} }, scrollHeight: 400 },
      body: shell,
    },
    location: { search: "" },
    URLSearchParams,
    setTimeout,
    clearTimeout,
    wgPopupClock: {
      setTimeout(fn) {
        timers.push(fn);
        return timers.length;
      },
      clearTimeout(id) {
        timers[id - 1] = null;
      },
    },
    wgPopupTestHooks: {},
  };
  ctx.globalThis = ctx;
  ctx.wgExt = ext;
  vm.createContext(ctx);
  for (const file of ["src/settings.js", "src/storage-migrate.js", "popup/popup.js"]) {
    vm.runInContext(src(file), ctx);
  }
  return { blur, label: els["wg-blur-val"] };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function lateInitialRead() {
  const stored = { wgSchema: 3, wgEnabled: true, wgBlur: 32, wgDarkness: 0 };
  const gets = [];
  const ext = {
    storage: {
      sync: {
        get: () => {
          const snap = { ...stored };
          const pending = deferred();
          gets.push(() => pending.resolve(snap));
          return pending.promise;
        },
        set: (patch) => {
          Object.assign(stored, patch);
          return Promise.resolve();
        },
        remove: () => Promise.resolve(),
      },
    },
  };
  const { blur, label } = run(ext);
  gets.shift()();
  await tick();
  blur.value = "0";
  blur.fire("input");
  blur.fire("change");
  await tick();
  assert.equal(stored.wgBlur, 0, "user write stored");
  while (gets.length) {
    gets.shift()();
    await tick();
  }
  assert.equal(blur.value, "0", "late read must not move the slider back (got " + blur.value + ")");
  assert.equal(label.textContent !== undefined, true);
}

async function lateWriteEcho() {
  const stored = { wgSchema: 3, wgEnabled: true, wgBlur: 16, wgDarkness: 0 };
  const sets = [];
  const ext = {
    storage: {
      sync: {
        get: () => Promise.resolve({ ...stored }),
        set: (patch) => {
          Object.assign(stored, patch);
          const pending = deferred();
          sets.push(pending.resolve);
          return pending.promise;
        },
        remove: () => Promise.resolve(),
      },
    },
  };
  const { blur } = run(ext);
  await tick();
  await tick();
  blur.value = "32";
  blur.fire("input");
  blur.fire("change");
  blur.value = "0";
  blur.fire("input");
  blur.fire("change");
  sets[1]();
  await tick();
  sets[0]();
  await tick();
  assert.equal(blur.value, "0", "late write echo must not move the slider back (got " + blur.value + ")");
}

(async () => {
  await lateInitialRead();
  await lateWriteEcho();
  console.log("popup-race.test.js: all checks passed");
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
