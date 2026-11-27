// Items 2-4 and 7: upload lives in the popup. Extra controls stay hidden
// until an image is stored, and the tile size stays hidden until Repeat.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

assert.equal(fs.existsSync(path.join(ROOT, "options")), false, "options page is gone");
assert.equal(JSON.parse(read("manifest.json")).options_ui, undefined);
assert.equal(read("popup/popup.html").includes("wg-customize"), false);
assert.equal(read("popup/popup.js").includes("openOptionsPage"), false);

const chrome = process.env.CHROME || "/usr/bin/google-chrome";
const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: { width: 280, height: 640 } });
  await page.goto(pathToFileURL(path.join(ROOT, "popup", "popup.html")).href);
  await page.waitForTimeout(200);
  const box = await page.evaluate(() => {
    const body = document.body;
    const extra = document.getElementById("wg-bg-extra");
    const tile = document.getElementById("wg-tile-row");
    const file = document.getElementById("wg-file");
    const reset = document.getElementById("wg-reset");
    const resetBox = reset.getBoundingClientRect();
    const bodyBox = body.getBoundingClientRect();
    return {
      extra: getComputedStyle(extra).display,
      tile: getComputedStyle(tile).display,
      file: getComputedStyle(file).display,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      resetRight: resetBox.right,
      bodyRight: bodyBox.right,
      overflow: getComputedStyle(body).overflow,
    };
  });
  assert.equal(box.extra, "none", "fit, repeat, and remove stay hidden with no image");
  assert.equal(box.tile, "none", "tile size stays hidden until repeat");
  assert.notEqual(box.file, "none", "upload stays available");
  assert.ok(box.scrollWidth <= box.clientWidth + 1, "popup does not scroll sideways");
  assert.ok(box.resetRight <= box.bodyRight + 1, "reset is inside the popup");
  assert.notEqual(box.overflow, "hidden", "controls are not clipped by overflow");
  console.log("popup-upload layout", JSON.stringify(box));
} finally {
  await browser.close();
}

function runPopup(local) {
  const handlers = {};
  function input(id, extra) {
    return {
      id,
      className: extra?.className || "",
      checked: extra?.checked || false,
      value: extra?.value || "",
      disabled: false,
      hidden: false,
      files: extra?.files || null,
      addEventListener(name, fn) { handlers[id + ":" + name] = fn; },
    };
  }
  const els = {
    "wg-enabled": input("wg-enabled", { checked: true }),
    "wg-blur": input("wg-blur", { value: "0" }),
    "wg-darkness": input("wg-darkness", { value: "0" }),
    "wg-reset": input("wg-reset"),
    "wg-remove-image": input("wg-remove-image"),
    "wg-file": input("wg-file"),
    "wg-cover": input("wg-cover", { checked: true }),
    "wg-repeat": input("wg-repeat"),
    "wg-tile": input("wg-tile", { value: "32" }),
    "wg-tile-row": input("wg-tile-row", { className: "wg-tile wg-off" }),
    "wg-bg-extra": input("wg-extra", { className: "wg-off" }),
    "wg-error": { textContent: "" },
    "wg-blur-val": { textContent: "" },
    "wg-darkness-val": { textContent: "" },
  };
  const order = [];
  els["wg-file"].files = [{
    name: "dot.png",
    size: PNG.length,
    arrayBuffer() {
      order.push("read");
      return Promise.resolve(PNG.buffer.slice(PNG.byteOffset, PNG.byteOffset + PNG.byteLength));
    },
  }];
  const puts = [];
  const ctx = {
    document: { getElementById: (id) => els[id] || null },
    console,
    URL,
    Blob,
    Uint8Array,
    TextDecoder,
    TextEncoder,
    wgPopupTestHooks: {},
    wgBgValidate: null,
    wgBgIdb: {
      putCustom(record) {
        order.push("idb");
        puts.push(record);
        return Promise.resolve();
      },
    },
    wgExt: {
      i18n: { getMessage: () => "" },
      storage: {
        sync: {
          get: () => Promise.resolve({ wgSchema: 3, wgEnabled: true, wgBlur: 0, wgDarkness: 0 }),
          set: () => Promise.resolve(),
          remove: () => Promise.resolve(),
        },
        local,
      },
    },
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("src/bg-validate.js"), ctx);
  vm.runInContext(read("src/svg-sanitize.js"), ctx);
  vm.runInContext(read("src/settings.js"), ctx);
  vm.runInContext(read("src/storage-migrate.js"), ctx);
  vm.runInContext(read("popup/popup.js"), ctx);
  return { els, handlers, order, puts, local };
}

const stored = { bgKind: "rain", bgMode: "cover", bgTile: 0, bgRev: 1 };
const local = {
  get: () => Promise.resolve({ ...stored }),
  set: (patch) => {
    Object.assign(stored, patch);
    return Promise.resolve();
  },
};
const popup = runPopup(local);
popup.handlers["wg-file:change"]();
assert.equal(popup.order[0], "read", "the file is read in the change handler before anything else");
assert.equal(popup.order.includes("idb"), false, "IndexedDB write waits on the bytes");
await new Promise((r) => setImmediate(r));
await new Promise((r) => setImmediate(r));
assert.equal(popup.order[1], "idb");
assert.equal(stored.bgKind, "upload");
assert.equal(popup.puts[0].type, "image/png");
assert.equal(popup.els["wg-bg-extra"].className.includes("wg-off"), false, "fit and repeat show once an image is stored");
assert.equal(popup.els["wg-tile-row"].className.includes("wg-off"), true, "tile size stays hidden on cover");
popup.els["wg-repeat"].checked = true;
popup.handlers["wg-repeat:change"]();
await new Promise((r) => setImmediate(r));
assert.equal(popup.els["wg-tile-row"].className.includes("wg-off"), false, "tile size shows when repeat is on");
assert.equal(stored.bgMode, "repeat");

console.log("popup-upload.test.mjs: pass");
