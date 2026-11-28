"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const settingsSource = fs.readFileSync(path.join(root, "src", "settings.js"), "utf8");
const popupSource = fs.readFileSync(path.join(root, "popup", "popup.js"), "utf8");
const migrateSource = fs.readFileSync(path.join(root, "src", "storage-migrate.js"), "utf8");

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

function makeButton(id) {
  const handlers = {};
  return {
    id,
    addEventListener(name, fn) {
      handlers[name] = fn;
    },
    click() {
      handlers.click?.();
    },
  };
}

function runPopup(env) {
  const enabled = makeInput("wg-enabled", "checkbox", { checked: true });
  const blur = makeInput("wg-blur", "range", { value: "16" });
  const darkness = makeInput("wg-darkness", "range", { value: "0" });
  const reset = makeButton("wg-reset");
  const els = {
    "wg-enabled": enabled,
    "wg-blur": blur,
    "wg-darkness": darkness,
    "wg-reset": reset,
    "wg-blur-val": makeValueEl("wg-blur-val"),
    "wg-darkness-val": makeValueEl("wg-darkness-val"),
  };

  const shell = { getBoundingClientRect: () => ({ height: 400 }) };
  const context = {
    document: {
      getElementById(id) {
        return els[id] ?? null;
      },
      querySelector(sel) {
        return sel === ".wg-shell" ? shell : null;
      },
      documentElement: { classList: { add() {} }, scrollHeight: 400 },
      body: shell,
    },
    location: { search: "" },
    URLSearchParams,
    console,
    setTimeout,
    clearTimeout,
    globalThis: {},
    wgPopupClock: env.clock,
    wgPopupTestHooks: {},
    ...env.extWrap,
  };
  context.globalThis = context;
  context.wgExt = env.ext;

  vm.createContext(context);
  vm.runInContext(settingsSource, context);
  vm.runInContext(migrateSource, context);
  vm.runInContext(popupSource, context);

  return {
    context,
    inputs: { enabled, blur, darkness, reset },
    labels: { blur: els["wg-blur-val"], darkness: els["wg-darkness-val"] },
    hooks: context.wgPopupTestHooks,
  };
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
    wgSchema: 3,
    wgEnabled: true,
    wgBlur: 16,
    wgDarkness: 0,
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
        remove() {
          return Promise.resolve();
        },
      },
    },
  };

  const { inputs } = runPopup({ clock, ext });
  await drain();

  setCalls = 0;
  for (let i = 0; i < 50; i += 1) {
    inputs.darkness.value = String(i / 49);
    inputs.darkness.fire("input");
    clock.advance(36);
  }
  clock.advance(100);
  await drain();

  assert.ok(setCalls <= 3, `expected <= 3 set() calls, got ${setCalls}`);
  assert.ok(lastSet, "expected a stored payload");
  assert.ok(Math.abs(lastSet.wgDarkness - Number(inputs.darkness.value)) < 0.01);
}

async function testSetFailureRereadsStorage() {
  const stored = {
    wgSchema: 3,
    wgEnabled: true,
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
        remove() {
          return Promise.resolve();
        },
      },
    },
  };

  const { inputs, hooks } = runPopup({ clock: new FakeClock(), ext });
  await drain();

  inputs.blur.value = "28";
  hooks.persistNow();
  await drain();

  assert.equal(setAttempts, 1);
  assert.equal(inputs.blur.value, "20");
  assert.equal(inputs.darkness.value, "0.4");
}

async function testChangeFlushesImmediately() {
  const clock = new FakeClock();
  let setCalls = 0;

  const ext = {
    storage: {
      sync: {
        get: () => Promise.resolve({ wgSchema: 3, wgBlur: 16 }),
        set: (patch) => {
          setCalls += 1;
          return Promise.resolve(patch);
        },
        remove: () => Promise.resolve(),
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

function messagesApi() {
  const messages = JSON.parse(
    fs.readFileSync(path.join(root, "_locales", "en", "messages.json"), "utf8")
  );
  return {
    getMessage(key, substitution) {
      let text = messages[key].message;
      if (substitution !== undefined) {
        text = text.replace("$1", String(substitution));
      }
      return text;
    },
  };
}

async function testResetWritesDefaults() {
  const sets = [];
  const ext = {
    i18n: messagesApi(),
    storage: {
      sync: {
        get: () => Promise.resolve({ wgSchema: 3, wgEnabled: false, wgBlur: 24, wgDarkness: 0.6 }),
        set: (patch) => {
          sets.push({ ...patch });
          return Promise.resolve();
        },
        remove: () => Promise.resolve(),
      },
    },
  };
  const { hooks, context } = runPopup({ clock: new FakeClock(), ext });
  await drain();
  sets.length = 0;
  hooks.resetToDefaults();
  await drain();
  assert.equal(sets.length, 1, "reset writes storage once");
  const written = sets[0];
  const defaults = context.wgSettings.DEFAULTS;
  assert.deepEqual(
    { wgEnabled: written.wgEnabled, wgBlur: written.wgBlur, wgDarkness: written.wgDarkness },
    { wgEnabled: defaults.wgEnabled, wgBlur: defaults.wgBlur, wgDarkness: defaults.wgDarkness }
  );
  for (const key of context.wgSettings.STORAGE_KEYS) {
    assert.ok(Object.prototype.hasOwnProperty.call(written, key), key);
  }
}

async function testResetCancelsPendingDebounce() {
  const clock = new FakeClock();
  const sets = [];
  const ext = {
    i18n: messagesApi(),
    storage: {
      sync: {
        get: () => Promise.resolve({ wgSchema: 3, wgEnabled: true, wgBlur: 0, wgDarkness: 0 }),
        set: (patch) => {
          sets.push({ ...patch });
          return Promise.resolve();
        },
        remove: () => Promise.resolve(),
      },
    },
  };
  const { inputs, hooks } = runPopup({ clock, ext });
  await drain();
  sets.length = 0;
  inputs.blur.value = "24";
  inputs.darkness.value = "0.6";
  inputs.blur.fire("input");
  assert.equal(clock.timers.length, 1);
  hooks.resetToDefaults();
  assert.equal(clock.timers.length, 0, "reset clears the slider timer");
  clock.advance(100);
  await drain();
  assert.equal(sets.length, 1, "the cancelled slider write must not land");
  assert.equal(sets[0].wgBlur, 0);
  assert.equal(sets[0].wgDarkness, 0);
  assert.equal(sets[0].wgEnabled, true);
}

async function testPopupUiShowsDefaultsAfterReset() {
  const ext = {
    i18n: messagesApi(),
    storage: {
      sync: {
        get: () => Promise.resolve({ wgSchema: 3, wgEnabled: true, wgBlur: 24, wgDarkness: 0.6 }),
        set: () => Promise.resolve(),
        remove: () => Promise.resolve(),
      },
    },
  };
  const { inputs, labels, hooks, context } = runPopup({ clock: new FakeClock(), ext });
  await drain();
  inputs.enabled.checked = true;
  inputs.blur.value = "24";
  inputs.darkness.value = "0.6";
  hooks.resetToDefaults();
  await drain();
  assert.equal(inputs.enabled.checked, context.wgSettings.DEFAULTS.wgEnabled);
  assert.equal(inputs.blur.value, String(context.wgSettings.DEFAULTS.wgBlur));
  assert.equal(inputs.darkness.value, String(context.wgSettings.DEFAULTS.wgDarkness));
  assert.equal(labels.blur.textContent, "0px");
  assert.equal(labels.darkness.textContent, "0.00");
}

function testResetLabelInEveryLocale() {
  const dir = path.join(root, "_locales");
  const locales = fs.readdirSync(dir).filter((name) => fs.statSync(path.join(dir, name)).isDirectory());
  assert.ok(locales.length >= 1);
  for (const locale of locales) {
    const messages = JSON.parse(fs.readFileSync(path.join(dir, locale, "messages.json"), "utf8"));
    assert.equal(typeof messages.popupReset?.message, "string", locale);
    assert.ok(messages.popupReset.description.length > 0, locale);
  }
}

(async () => {
  await testThrottledWrites();
  await testSetFailureRereadsStorage();
  await testResetWritesDefaults();
  await testResetCancelsPendingDebounce();
  await testPopupUiShowsDefaultsAfterReset();
  testResetLabelInEveryLocale();
  await testChangeFlushesImmediately();
  console.log("popup-storage.test.js: all checks passed");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});