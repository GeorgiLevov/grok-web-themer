"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "src", "bg-validate.js"), "utf8");
const context = { globalThis: {}, Uint8Array };
context.globalThis = context;
vm.createContext(context);
vm.runInContext(source, context);
const { validateBytes, MAX_BYTES } = context.wgBgValidate;

function bytesFrom(list) {
  return Uint8Array.from(list);
}

function testCap() {
  assert.equal(MAX_BYTES, 10485760);
  const exact = new Uint8Array(MAX_BYTES);
  exact[0] = 0x89;
  exact[1] = 0x50;
  exact[2] = 0x4e;
  exact[3] = 0x47;
  assert.equal(validateBytes(exact).ok, true);
  const over = new Uint8Array(MAX_BYTES + 1);
  const overResult = validateBytes(over);
  assert.equal(overResult.ok, false);
  assert.equal(overResult.code, "size");
}

function testTypes() {
  assert.equal(validateBytes(bytesFrom([0x89, 0x50, 0x4e, 0x47, 0x0d])).mime, "image/png");
  assert.equal(validateBytes(bytesFrom([0xff, 0xd8, 0xff, 0x00])).mime, "image/jpeg");
  assert.equal(validateBytes(bytesFrom([0x47, 0x49, 0x46, 0x38, 0x39, 0x61])).mime, "image/gif");
  assert.equal(validateBytes(bytesFrom([0x47, 0x49, 0x46, 0x38, 0x37, 0x61])).mime, "image/gif");
  const webp = bytesFrom([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  assert.equal(validateBytes(webp).mime, "image/webp");
  const avif = new Uint8Array(32);
  avif.set([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66], 0);
  assert.equal(validateBytes(avif).mime, "image/avif");
  const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>");
  assert.equal(validateBytes(svg).mime, "image/svg+xml");
  assert.equal(validateBytes(bytesFrom([1, 2, 3, 4])).code, "type");
}

testCap();
testTypes();
console.log("bg-validate.test.js: all checks passed");
