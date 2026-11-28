"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const guardSource = fs.readFileSync(path.join(root, "src", "surface-guard.js"), "utf8");

function selectorMatches(el, selector) {
  if (selector === "pre, code") {
    return el.tagName === "PRE" || el.tagName === "CODE";
  }
  if (selector.includes('[role="dialog"]') && el.attrs.role === "dialog") {
    return true;
  }
  if (selector.includes('[role="menu"]') && el.attrs.role === "menu") {
    return true;
  }
  if (selector.includes('[role="listbox"]') && el.attrs.role === "listbox") {
    return true;
  }
  if (selector.includes('[role="tooltip"]') && el.attrs.role === "tooltip") {
    return true;
  }
  if (selector.includes("[data-radix-popper-content-wrapper]") && el.attrs["data-radix-popper-content-wrapper"] !== undefined) {
    return true;
  }
  if (selector.includes('[class*="pane-card"]') && String(el.attrs.class || "").includes("pane-card")) {
    return true;
  }
  if (selector.includes('[class*="sidebar"]') && String(el.attrs.class || "").includes("sidebar")) {
    return true;
  }
  if (selector.includes('[class*="sidebar-wrapper"]') && String(el.attrs.class || "").includes("sidebar-wrapper")) {
    return true;
  }
  if (selector.includes('[class*="bg-surface-base"]') && String(el.attrs.class || "").includes("bg-surface-base")) {
    return true;
  }
  if (selector.includes('[role="main"]') && el.attrs.role === "main") {
    return true;
  }
  if (selector === `[data-wg-glass-origin="opaque"]`) {
    return el.attrs["data-wg-glass-origin"] === "opaque";
  }
  if (selector === "[data-wg-glass]") {
    return el.attrs["data-wg-glass"] !== undefined;
  }
  return false;
}

function walkAll(node, out = []) {
  if (node.nodeType !== 1) {
    return out;
  }
  out.push(node);
  for (const child of node.children || []) {
    walkAll(child, out);
  }
  return out;
}

function createMockDom() {
  const htmlAttrs = { "data-wg-enabled": "true" };

  function makeEl(tag, attrs = {}, opts = {}) {
    const el = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      attrs: { ...attrs },
      children: [],
      parent: null,
      _bg: opts.bg ?? "rgba(0,0,0,0)",
      _rect: opts.rect ?? { width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0 },
      appendChild(child) {
        child.parent = this;
        this.children.push(child);
        return child;
      },
      setAttribute(name, value) {
        this.attrs[name] = String(value);
      },
      getAttribute(name) {
        return this.attrs[name] ?? null;
      },
      removeAttribute(name) {
        delete this.attrs[name];
      },
      hasAttribute(name) {
        return Object.hasOwn(this.attrs, name);
      },
      matches(selector) {
        return selector.split(",").some((part) => selectorMatches(this, part.trim()));
      },
      closest(selectors) {
        let cur = this;
        const parts = selectors.split(",");
        while (cur) {
          if (parts.some((sel) => selectorMatches(cur, sel.trim()))) {
            return cur;
          }
          cur = cur.parent;
        }
        return null;
      },
      getBoundingClientRect() {
        return { ...this._rect };
      },
    };
    return el;
  }

  const body = makeEl("body");
  const html = {
    nodeType: 1,
    tagName: "HTML",
    attrs: htmlAttrs,
    setAttribute(n, v) {
      htmlAttrs[n] = String(v);
    },
    getAttribute(n) {
      return htmlAttrs[n] ?? null;
    },
  };

  function querySelectorAll(sel) {
    const all = walkAll(body);
    if (sel.includes(",")) {
      const found = new Set();
      for (const part of sel.split(",")) {
        for (const el of all) {
          if (selectorMatches(el, part.trim())) {
            found.add(el);
          }
        }
      }
      return [...found];
    }
    return all.filter((el) => selectorMatches(el, sel.trim()));
  }

  const mutations = [];
  const MutationObserver = function (cb) {
    this.cb = cb;
    this.observe = () => {};
    this.disconnect = () => {};
    mutations.push(cb);
  };

  const context = {
    document: {
      documentElement: html,
      body,
      querySelectorAll,
    },
    window: {
      innerWidth: 1280,
      innerHeight: 800,
      addEventListener() {},
      removeEventListener() {},
    },
    location: { pathname: "/chat/1" },
    history: {
      pushState() {},
      replaceState() {},
    },
    MutationObserver,
    console,
    requestIdleCallback(fn) {
      fn();
      return 1;
    },
    cancelIdleCallback() {},
    setTimeout(fn) {
      fn();
      return 1;
    },
    clearTimeout() {},
    setInterval(_fn, _ms) {
      return 99;
    },
    clearInterval() {},
    getComputedStyle(el) {
      return { backgroundColor: el._bg };
    },
    globalThis: null,
  };
  context.globalThis = context;
  return { context, body, makeEl, html, getMutationCallbacks: () => mutations };
}

function loadGuard(ctx) {
  vm.createContext(ctx);
  vm.runInContext(guardSource, ctx);
  return ctx.wgSurfaceGuard;
}

function buildLargeTree(body, makeEl, count) {
  let i = 0;
  function addBranch(parent, depth) {
    if (i >= count) {
      return;
    }
    const el = makeEl(
      "div",
      { class: i % 17 === 0 ? "pane-card" : "grok-x", role: i % 50 === 0 ? "main" : undefined },
      { bg: i % 5 === 0 ? "rgb(25,25,25)" : "rgba(0,0,0,0)", rect: { width: 600, height: 600, left: 0, top: 0, right: 600, bottom: 600 } }
    );
    parent.appendChild(el);
    i += 1;
    if (depth < 6 && i < count) {
      addBranch(el, depth + 1);
    }
  }
  while (i < count) {
    addBranch(body, 0);
  }
}

function testMutationLoadBounded() {
  const { context, body, makeEl } = createMockDom();
  buildLargeTree(body, makeEl, 2000);
  const guard = loadGuard(context);
  guard.resetCounters();
  guard.start({ skipHydrationRescans: true });
  assert.equal(guard.getOpaqueFullScanCount(), 1, "initial start runs one full scan");

  const records = [];
  for (let n = 0; n < 50; n += 1) {
    const node = makeEl("div", { class: "msg" }, {
      bg: "rgb(20,20,20)",
      rect: { width: 40, height: 20, left: 0, top: 0, right: 40, bottom: 20 },
    });
    body.appendChild(node);
    records.push({ addedNodes: [node] });
  }
  guard.handleMutations(records);
  assert.equal(
    guard.getOpaqueFullScanCount(),
    1,
    "50 mutations must not trigger additional full scans"
  );
}

function testOverlaySkipList() {
  const { context, body, makeEl } = createMockDom();
  const dialog = makeEl(
    "div",
    { role: "dialog" },
    { bg: "rgb(10,10,10)", rect: { width: 900, height: 700, left: 0, top: 0, right: 900, bottom: 700 } }
  );
  const menu = makeEl(
    "div",
    { role: "menu", "data-state": "open" },
    { bg: "rgb(15,15,15)", rect: { width: 300, height: 400, left: 0, top: 0, right: 300, bottom: 400 } }
  );
  const code = makeEl(
    "code",
    {},
    { bg: "rgb(5,5,5)", rect: { width: 500, height: 200, left: 0, top: 0, right: 500, bottom: 200 } }
  );
  const popper = makeEl(
    "div",
    { "data-radix-popper-content-wrapper": "" },
    { bg: "rgb(12,12,12)", rect: { width: 400, height: 300, left: 0, top: 0, right: 400, bottom: 300 } }
  );
  body.appendChild(dialog);
  body.appendChild(menu);
  body.appendChild(code);
  body.appendChild(popper);

  const guard = loadGuard(context);
  assert.equal(guard.isOverlaySubtree(dialog), true);
  assert.equal(guard.isOverlaySubtree(menu), true);
  assert.equal(guard.isOverlaySubtree(code), true);
  assert.equal(guard.isOverlaySubtree(popper), true);

  guard.runFullOpaqueScan();
  for (const el of [dialog, menu, code, popper]) {
    assert.equal(el.hasAttribute("data-wg-glass"), false, "overlay must not be glass-tagged");
  }
}

function testClearOpaquePreservesStable() {
  const { context, body, makeEl } = createMockDom();
  const stable = makeEl("div", { class: "pane-card" });
  const opaque = makeEl("div", { class: "grok-shell" });
  body.appendChild(stable);
  body.appendChild(opaque);

  const guard = loadGuard(context);
  setGlass(stable, "panel", guard.GLASS_ORIGIN_STABLE);
  setGlass(opaque, "viewport", guard.GLASS_ORIGIN_OPAQUE);

  guard.clearOpaqueGlassTags();
  assert.equal(stable.getAttribute("data-wg-glass-origin"), guard.GLASS_ORIGIN_STABLE);
  assert.equal(opaque.hasAttribute("data-wg-glass"), false, "opaque tags removed");
}

function testRouteChangeReschedulesFullScan() {
  const { context, body, makeEl } = createMockDom();
  body.appendChild(makeEl("div", { class: "grok-shell" }, { bg: "rgb(30,30,30)", rect: { width: 1200, height: 900, left: 0, top: 0, right: 1200, bottom: 900 } }));
  const guard = loadGuard(context);
  guard.start({ skipHydrationRescans: true });
  guard.resetCounters();
  guard.handleRouteChange();
  assert.equal(guard.getOpaqueFullScanCount(), 1, "route change runs one idle full scan");
}

function setGlass(el, kind, origin) {
  el.setAttribute("data-wg-glass", kind);
  el.setAttribute("data-wg-glass-origin", origin);
}

[
  testMutationLoadBounded,
  testOverlaySkipList,
  testClearOpaquePreservesStable,
  testRouteChangeReschedulesFullScan,
].forEach((fn) => fn());

console.log("surface-guard.test.js: all checks passed");