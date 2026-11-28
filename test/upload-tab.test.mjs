// The upload tab stores a good file and closes. A bad file stays open.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const messages = JSON.parse(read("_locales/en/messages.json"));
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);
const sentence = (key) => messages[key].message;

function runUpload(file) {
  const handlers = {};
  const stored = { bgKind: "rain", bgMode: "cover", bgTile: 0, bgRev: 3 };
  const puts = [];
  let closed = 0;
  const error = { textContent: "" };
  const input = {
    files: file ? [file] : null,
    addEventListener(name, fn) { handlers["file:" + name] = fn; },
  };
  const ctx = {
    document: {
      getElementById(id) {
        if (id === "wg-file") return input;
        if (id === "wg-error") return error;
        return null;
      },
      querySelectorAll: () => [],
    },
    console,
    URL,
    Blob,
    Uint8Array,
    TextDecoder,
    TextEncoder,
    close() { closed += 1; },
    wgExt: {
      i18n: { getMessage: (key) => sentence(key) },
      tabs: {
        getCurrent(cb) { cb({ id: 7 }); },
        remove() { closed += 1; },
      },
      storage: {
        sync: {
          get: () => Promise.resolve({ wgSchema: 3, wgEnabled: true, wgBlur: 0, wgDarkness: 0 }),
        },
        local: {
          get: () => Promise.resolve({ ...stored }),
          set: (patch) => {
            Object.assign(stored, patch);
            return Promise.resolve();
          },
        },
      },
    },
    wgBgIdb: {
      putCustom(record) {
        puts.push(record);
        return Promise.resolve();
      },
    },
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("src/settings.js"), ctx);
  vm.runInContext(read("src/bg-validate.js"), ctx);
  vm.runInContext(read("src/svg-sanitize.js"), ctx);
  vm.runInContext(read("upload/upload.js"), ctx);
  return { handlers, stored, puts, error, get closed() { return closed; } };
}

async function settle() {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve();
    await new Promise((r) => setImmediate(r));
  }
}

{
  const page = runUpload({
    name: "dot.png",
    size: PNG.length,
    arrayBuffer: () => Promise.resolve(PNG.buffer.slice(PNG.byteOffset, PNG.byteOffset + PNG.byteLength)),
  });
  page.handlers["file:change"]();
  await settle();
  assert.equal(page.puts.length, 1, "a good file is stored");
  assert.equal(page.puts[0].type, "image/png");
  assert.equal(page.stored.bgKind, "upload");
  assert.equal(page.stored.bgRev, 4, "a good file bumps bgRev");
  assert.equal(page.closed, 1, "the upload tab closes");
  assert.equal(page.error.textContent, "");
}

{
  const page = runUpload({
    name: "notes.txt",
    size: 5,
    arrayBuffer: () => {
      const bytes = Buffer.from("hello");
      return Promise.resolve(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    },
  });
  page.handlers["file:change"]();
  await settle();
  assert.equal(page.error.textContent, sentence("popupErrorType"));
  assert.equal(page.puts.length, 0);
  assert.equal(page.stored.bgRev, 3);
  assert.equal(page.closed, 0, "a bad type stays open");
}

{
  const page = runUpload({
    name: "big.png",
    size: 10485761,
    arrayBuffer: () => Promise.reject(new Error("should not read")),
  });
  page.handlers["file:change"]();
  await settle();
  assert.equal(page.error.textContent, sentence("popupErrorSize"));
  assert.equal(page.puts.length, 0);
  assert.equal(page.stored.bgKind, "rain");
  assert.equal(page.closed, 0, "an oversized file stays open");
}

{
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
  const page = runUpload({
    name: "mark.svg",
    size: svg.length,
    arrayBuffer: () => {
      const bytes = Buffer.from(svg);
      return Promise.resolve(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    },
  });
  page.handlers["file:change"]();
  await settle();
  assert.equal(page.error.textContent, sentence("popupErrorSanitize"));
  assert.equal(page.puts.length, 0, "an unsafe SVG is not stored");
  assert.equal(page.stored.bgRev, 3);
  assert.equal(page.closed, 0, "an unsafe SVG stays open");
}

assert.equal(JSON.parse(read("manifest.json")).options_ui, undefined);
assert.deepEqual(JSON.parse(read("manifest.json")).permissions, ["storage"]);
console.log("upload-tab.test.mjs: pass");
