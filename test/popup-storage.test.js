"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const settingsSource = fs.readFileSync(path.join(root, "src", "settings.js"), "utf8");
const popupSource = fs.readFileSync(path.join(root, "popup", "popup.js"), "utf8");

class FakeClock {
  constructor() {
    this.nowMs = 0;
    this.timers = [];
    this.nextId = 1;
  }

  setTimeout(fn, ms) {
    const id = this.nextId++;
    this.timers.push({ id, at: this.nowMs + ms, fn });
    this.timers.sort((a, b) => a.at - b.at);
    return id;
  }

  clearTimeout(id) {
    this.timers = this.timers.filter((t) => t.id !== id);
  }

  advance(ms) {
    this.nowMs += ms;
    const due = this.timers.filter((t) => t.at <= this.nowMs);
    this.timers = this.timers.filter((t) => t.at > this.nowMs);
    for (const t of due) {
      t.fn();
    }
  }
}

function makeInput(id, type, initial) {
  const handlers = {};
  const el = {
    id,
    type,
    checked: initial?.checked ?? false,
    value: String(initial?.value ?? ""),
    addEventListener(name, fn) {
      handlers[name] = fn;
    },
    fire(name) {
      handlers[name]?.();
    },
  };
  return el;
}

function makeValueEl(id) {
  return { id, textContent: "" };
}

function runPopup(env) {
  const enabled = makeInput("wg-enabled", "checkbox", { checked: true });
  const density = makeInput("wg-density", "range", { value: "1" });
  const blur = makeInput("wg-blur", "range", { value: "16" });
  const darkness = makeInput("wg-darkness", "range", { value: "0.72" });
  const els = {
    "wg-enabled": enabled,
    "wg-density": density,
    "wg-blur": blur,
    "wg-darkness": darkness,
    "wg-enabled-val": makeValueEl("wg-enabled-val"),
    "wg-density-val": makeValueEl("wg-density-val"),
    "wg-blur-val": makeValueEl("wg-blur-val"),
    "wg-darkness-val": makeValueEl("wg-darkness-val"),
  };

  const context = {
    document: {
      getElementById(id) {
        return els[id] ?? null;
      },
    },
    console,
    globalThis: {},
    wgPopupClock: env.clock,
    wgPopupTestHooks: {},
    ...env.extWrap,
  };
  context.globalThis = context;
  context.wgExt = env.ext;

  vm.createContext(context);
  vm.runInContext(settingsSource, context);
  vm.runInContext(popupSource, context);

  return { context, inputs: { enabled, density, blur, darkness }, hooks: context.wgPopupTestHooks };
}

async function drain() {
  await Promise.resolve();
  await new Promise((r) => setImmediate(r));
}

async function testThrottledWrites() {
  const clock = new FakeClock();
  let setCalls = 0;
  let lastSet = null;
  const stored = {
    wgEnabled: true,
    wgDensity: 1,
    wgBlur: 16,
    wgDarkness: 0.72,
  };

  const ext = {
    storage: {
      sync: {
        get() {
          return Promise.resolve({ ...stored });
        },
        set(patch) {
          setCalls += 1;
          lastSet = { ...patch };
          Object.assign(stored, patch);
          return Promise.resolve();
        },
      },
    },
  };

  const { inputs } = runPopup({ clock, ext });
  await drain();

  setCalls = 0;
  for (let i = 0; i < 50; i += 1) {
    inputs.density.value = String(0.5 + (i / 49) * 1.5);
    inputs.density.fire("input");
    clock.advance(36);
  }
  clock.advance(600);
  await drain();

  assert.ok(setCalls <= 3, `expected <= 3 set() calls, got ${setCalls}`);
  assert.ok(lastSet, "expected a stored payload");
  assert.ok(Math.abs(lastSet.wgDensity - Number(inputs.density.value)) < 0.01);
}

async function testSetFailureRereadsStorage() {
  const stored = {
    wgEnabled: true,
    wgDensity: 1.55,
    wgBlur: 20,
    wgDarkness: 0.4,
  };
  let setAttempts = 0;

  const ext = {
    storage: {
      sync: {
        get() {
          return Promise.resolve({ ...stored });
        },
        set() {
          setAttempts += 1;
          return Promise.reject(new Error("quota"));
        },
      },
    },
  };

  const { inputs, hooks } = runPopup({ clock: new FakeClock(), ext });
  await drain();

  inputs.density.value = "1.9";
  hooks.persistNow();
  await drain();

  assert.equal(setAttempts, 1);
  assert.equal(inputs.density.value, "1.55");
  assert.equal(inputs.blur.value, "20");
}

async function testChangeFlushesImmediately() {
  const clock = new FakeClock();
  let setCalls = 0;

  const ext = {
    storage: {
      sync: {
        get: () => Promise.resolve({ wgDensity: 1 }),
        set: (patch) => {
          setCalls += 1;
          return Promise.resolve(patch);
        },
      },
    },
  };

  const { inputs } = runPopup({ clock, ext });
  await drain();
  setCalls = 0;

  inputs.blur.value = "24";
  inputs.blur.fire("input");
  inputs.blur.fire("change");
  await drain();

  assert.equal(setCalls, 1);
  assert.equal(clock.timers.length, 0, "pending trailing write should be cancelled");
}

(async () => {
  await testThrottledWrites();
  await testSetFailureRereadsStorage();
  await testChangeFlushesImmediately();
  console.log("popup-storage.test.js: all checks passed");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});