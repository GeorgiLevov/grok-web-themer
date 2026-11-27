"use strict";

/**
 * Popup Reset keeps an uploaded image. Remove image deletes it.
 * Sliders and the image are separate.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const settingsSource = fs.readFileSync(path.join(root, "src", "settings.js"), "utf8");
const popupSource = fs.readFileSync(path.join(root, "popup", "popup.js"), "utf8");
const migrateSource = fs.readFileSync(path.join(root, "src", "storage-migrate.js"), "utf8");
const contentSource = fs.readFileSync(path.join(root, "src", "content.js"), "utf8");
const guardSource = fs.readFileSync(path.join(root, "src", "surface-guard.js"), "utf8");
const css = fs.readFileSync(path.join(root, "src", "selectors.css"), "utf8");

const PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function makeInput(id, type, initial) {
  const handlers = {};
  return {
    id,
    type,
    checked: initial?.checked ?? false,
    value: String(initial?.value ?? ""),
    disabled: false,
    addEventListener(name, fn) {
      handlers[name] = fn;
    },
    fire(name) {
      handlers[name]?.();
    },
  };
}

function makeButton(id) {
  const handlers = {};
  return {
    id,
    disabled: false,
    addEventListener(name, fn) {
      handlers[name] = fn;
    },
    click() {
      handlers.click?.();
    },
  };
}

async function drain() {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve();
    await new Promise((r) => setImmediate(r));
  }
}

function runPopup({ sync, local, idb, blur, darkness }) {
  const els = {
    "wg-enabled": makeInput("wg-enabled", "checkbox", { checked: true }),
    "wg-blur": makeInput("wg-blur", "range", { value: String(blur) }),
    "wg-darkness": makeInput("wg-darkness", "range", { value: String(darkness) }),
    "wg-reset": makeButton("wg-reset"),
    "wg-remove-image": makeButton("wg-remove-image"),
    "wg-customize": makeButton("wg-customize"),
    "wg-blur-val": { id: "wg-blur-val", textContent: "" },
    "wg-darkness-val": { id: "wg-darkness-val", textContent: "" },
  };
  const context = {
    document: { getElementById: (id) => els[id] ?? null },
    console,
    globalThis: {},
    wgPopupTestHooks: {},
    wgBgIdb: idb,
    wgExt: {
      i18n: { getMessage: () => "" },
      runtime: { openOptionsPage() {} },
      storage: { sync, local },
    },
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(settingsSource, context);
  vm.runInContext(migrateSource, context);
  vm.runInContext(popupSource, context);
  return { els, hooks: context.wgPopupTestHooks };
}

function memoryIdb(seed) {
  const box = { record: seed };
  return {
    box,
    putCustom(record) {
      box.record = record;
      return Promise.resolve();
    },
    getCustom() {
      return Promise.resolve(box.record);
    },
    deleteCustom() {
      box.record = null;
      return Promise.resolve();
    },
  };
}

function memoryArea(initial) {
  const data = { ...initial };
  const listeners = [];
  return {
    data,
    listeners,
    get(keys) {
      if (!keys) return Promise.resolve({ ...data });
      const out = {};
      for (const key of [].concat(keys)) out[key] = data[key];
      return Promise.resolve(out);
    },
    set(patch) {
      const changes = {};
      for (const [key, value] of Object.entries(patch)) {
        changes[key] = { oldValue: data[key], newValue: value };
        data[key] = value;
      }
      for (const fn of listeners) fn(changes, this.area);
      return Promise.resolve();
    },
  };
}

function runContent({ local, message, scheme = "moz-extension:" }) {
  const props = {};
  const attrs = {};
  const listeners = [];
  const layerNodes = [];
  const root = {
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
    removeAttribute(name) {
      delete attrs[name];
    },
    appendChild(el) {
      el.parentNode = root;
      layerNodes.push(el);
    },
    classList: { add() {}, remove() {}, contains: () => false },
    className: "",
  };
  function makeLayer() {
    const elAttrs = {};
    const el = {
      parentNode: null,
      style: { backgroundImage: "", backgroundSize: "", backgroundRepeat: "", backgroundPosition: "" },
      setAttribute(name, value) {
        elAttrs[name] = String(value);
      },
      getAttribute(name) {
        return elAttrs[name] ?? null;
      },
      remove() {
        el.parentNode = null;
        const at = layerNodes.indexOf(el);
        if (at >= 0) layerNodes.splice(at, 1);
      },
    };
    return el;
  }
  const context = {
    document: {
      documentElement: root,
      body: {
        style: { setProperty() {}, removeProperty() {} },
        className: "",
      },
      createElement() {
        return makeLayer();
      },
      querySelector(sel) {
        if (sel !== "div[data-wg-bg-layer]") return null;
        return layerNodes.find((el) => el.parentNode) || null;
      },
      querySelectorAll(sel) {
        if (sel !== "div[data-wg-bg-layer]") return [];
        return layerNodes.filter((el) => el.parentNode);
      },
    },
    localStorage: { setItem() {}, getItem: () => null },
    console,
    URL,
    atob,
    Blob,
    Uint8Array,
    MutationObserver: function MutationObserver() {
      this.observe = () => {};
      this.disconnect = () => {};
    },
    queueMicrotask,
    wgContentTestHooks: {},
    wgExt: {
      runtime: {
        getURL: (p) => `${scheme}//test/${p}`,
        sendMessage: (msg) => Promise.resolve(message(msg)),
      },
      storage: {
        sync: { get: () => Promise.resolve({ wgSchema: 2, wgEnabled: true, wgBlur: 16, wgDarkness: 0.4 }) },
        local: {
          get: (keys) => local.get(keys),
        },
        onChanged: {
          addListener(fn) {
            listeners.push(fn);
            local.listeners.push((changes) => fn(changes, "local"));
          },
        },
      },
    },
    globalThis: null,
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(settingsSource, context);
  vm.runInContext(guardSource, context);
  vm.runInContext(contentSource, context);
  return { props, attrs, hooks: context.wgContentTestHooks, listeners, document: context.document };
}

function testCssUsesSameLayer() {
  const after = css.match(/html\[data-wg-enabled="true"\]::after\s*\{([^}]+)\}/s)[1];
  assert.match(after, /var\(\s*--wg-bg-image\s*,\s*var\(\s*--wg-texture\s*\)\s*\)/);
  assert.match(after, /filter:\s*blur\(\s*var\(\s*--wg-blur/);
  assert.match(css, /html\[data-wg-enabled="true"\]\[data-wg-bg="upload"\]::after[\s\S]*transform:\s*none/);
}

async function testResetKeepsImageAndStillPaints() {
  const sync = memoryArea({ wgSchema: 2, wgEnabled: true, wgBlur: 24, wgDarkness: 0.6 });
  sync.area = "sync";
  const local = memoryArea({ bgKind: "upload", bgMode: "cover", bgTile: 80, bgRev: 4 });
  local.area = "local";
  const idb = memoryIdb({
    blob: new Blob(["png"]),
    type: "image/png",
    size: 8,
    name: "a.png",
    updatedAt: 1,
  });
  const popup = runPopup({ sync, local, idb, blur: 24, darkness: 0.6 });
  await drain();
  popup.els["wg-reset"].click();
  await drain();

  assert.equal(sync.data.wgBlur, 0, "Reset restores blur");
  assert.equal(sync.data.wgDarkness, 0, "Reset restores darkness");
  assert.equal(sync.data.wgEnabled, true, "Reset turns the theme on");
  assert.equal(local.data.bgKind, "upload", "Reset keeps image settings");
  assert.equal(local.data.bgRev, 4, "Reset does not bump the image revision");
  assert.ok(idb.box.record, "Reset keeps the IndexedDB bytes");

  const content = runContent({
    local,
    message(msg) {
      assert.equal(msg.type, "getCustomBackground");
      return { ok: true, mime: "image/png", size: 8, name: "a.png", base64: PNG_B64 };
    },
  });
  await drain();
  assert.equal(content.attrs["data-wg-bg"], "upload");
  assert.equal(content.props["--wg-bg-image"], undefined);
  const layer = content.document.querySelector("div[data-wg-bg-layer]");
  assert.match(layer.style.backgroundImage, /^url\("data:image\/png;base64,/);
  assert.match(content.props["--wg-texture"], /rain-texture\.webp/);
}

async function testRemoveImageRestoresRainAndKeepsSliders() {
  const sync = memoryArea({ wgSchema: 2, wgEnabled: true, wgBlur: 16, wgDarkness: 0.4 });
  sync.area = "sync";
  const local = memoryArea({ bgKind: "upload", bgMode: "repeat", bgTile: 64, bgRev: 2 });
  local.area = "local";
  const idb = memoryIdb({
    blob: new Blob(["png"]),
    type: "image/png",
    size: 8,
    name: "b.png",
    updatedAt: 2,
  });
  const popup = runPopup({ sync, local, idb, blur: 16, darkness: 0.4 });
  await drain();
  assert.equal(popup.els["wg-remove-image"].disabled, false, "Remove image is enabled when an image is set");
  popup.els["wg-remove-image"].click();
  await drain();

  assert.equal(sync.data.wgBlur, 16, "Remove image does not change blur");
  assert.equal(sync.data.wgDarkness, 0.4, "Remove image does not change darkness");
  assert.equal(idb.box.record, null, "Remove image deletes the bytes");
  assert.equal(local.data.bgKind, "rain", "Remove image clears the image setting");

  const content = runContent({
    local,
    message() {
      return { ok: false };
    },
  });
  await drain();
  assert.equal(content.attrs["data-wg-bg"], undefined);
  assert.equal(content.props["--wg-bg-image"], undefined);
  assert.match(content.props["--wg-texture"], /rain-texture\.webp/);
  assert.equal(content.props["--wg-blur"], "16px");
}

async function testSliderChangeDoesNotRefetch() {
  let calls = 0;
  const local = memoryArea({ bgKind: "upload", bgMode: "cover", bgTile: 80, bgRev: 4 });
  const content = runContent({
    local,
    message() {
      calls += 1;
      return { ok: true, mime: "image/png", size: 8, name: "a.png", base64: PNG_B64 };
    },
  });
  await drain();
  const layer = content.document.querySelector("div[data-wg-bg-layer]");
  const image = layer.style.backgroundImage;
  const afterLoad = calls;
  content.listeners[0]({ wgBlur: { oldValue: 16, newValue: 8 } }, "sync");
  await drain();
  assert.equal(afterLoad, 1, "the first paint fetches the image once");
  assert.equal(calls, 1, "a slider change refetched the image (" + calls + ")");
  assert.equal(content.document.querySelector("div[data-wg-bg-layer]").style.backgroundImage, image, "the painted image stays");
}

async function testFirefoxPaintsDataUrl() {
  const local = memoryArea({ bgKind: "upload", bgMode: "cover", bgTile: 80, bgRev: 4 });
  const content = runContent({
    local,
    scheme: "moz-extension:",
    message() {
      return { ok: true, mime: "image/png", size: 8, name: "a.png", base64: PNG_B64 };
    },
  });
  await drain();
  const layer = content.document.querySelector("div[data-wg-bg-layer]");
  assert.equal(content.props["--wg-bg-image"], undefined, "Firefox does not put the image in a CSS variable");
  assert.equal(
    layer.style.backgroundImage,
    `url("data:image/png;base64,${PNG_B64}")`,
    "Firefox paints a data URL on the layer element"
  );
}

async function testChromiumPaintsBlob() {
  const local = memoryArea({ bgKind: "upload", bgMode: "cover", bgTile: 80, bgRev: 4 });
  const content = runContent({
    local,
    scheme: "chrome-extension:",
    message() {
      return { ok: true, mime: "image/png", size: 8, name: "a.png", base64: PNG_B64 };
    },
  });
  await drain();
  assert.equal(content.document.querySelector("div[data-wg-bg-layer]"), null);
  assert.match(content.props["--wg-bg-image"], /^url\("blob:/, "Chromium paints a blob URL");
}

async function main() {
  testCssUsesSameLayer();
  await testResetKeepsImageAndStillPaints();
  await testRemoveImageRestoresRainAndKeepsSliders();
  await testSliderChangeDoesNotRefetch();
  await testFirefoxPaintsDataUrl();
  await testChromiumPaintsBlob();
  console.log("custom-bg-reset.test.js: all checks passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
