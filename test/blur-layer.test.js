"use strict";

/**
 * Blur gate (spec lock 2026-11-27).
 * The Blur slider blurs ONLY the rain background image.
 * It must not change any panel alpha, opacity, or backdrop-filter.
 * Static check on src/*.css and src/settings.js. No browser.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = process.env.EXT_DIR || path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");
const CSS = {
  "src/selectors.css": stripComments(read("src/selectors.css")),
  "src/rain-skin.css": stripComments(read("src/rain-skin.css")),
};

/** Flat list of { file, selector, body } (handles one @media nesting level). */
function rules(file, css) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    out.push({ file, selector: m[1].trim().replace(/^@media[^{]*\{/, "").trim(), body: m[2] });
  }
  return out;
}
const ALL = Object.entries(CSS).flatMap(([f, c]) => rules(f, c));

/** Declarations of one rule body. */
function decls(body) {
  return body
    .split(";")
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => {
      const i = d.indexOf(":");
      return { prop: d.slice(0, i).trim().toLowerCase(), value: d.slice(i + 1).trim() };
    });
}

const BLUR_VAR = /var\(\s*--wg-blur(-num)?\b/;

// 1. The rain layer: the rule that paints var(--wg-texture).
const rainLayers = ALL.filter((r) => /background(-image)?\s*:[^;]*var\(\s*--wg-texture/.test(r.body));
const uploadLayers = ALL.filter((r) => /\[data-wg-bg-layer\]/.test(r.selector) && /blur\(\s*var\(\s*--wg-blur/.test(r.body));
assert.equal(uploadLayers.length, 1, "Firefox upload layer rule missing");
const blurLayers = rainLayers.concat(uploadLayers);
assert.ok(rainLayers.length >= 1, "no rule paints var(--wg-texture)");
for (const layer of blurLayers) {
  const d = decls(layer.body);
  const filter = d.find((x) => x.prop === "filter");
  assert.ok(
    filter && /blur\(\s*var\(\s*--wg-blur\b/.test(filter.value),
    `rain layer "${layer.selector}" (${layer.file}) must carry filter: blur(var(--wg-blur)); got ${filter ? filter.value : "none"}`
  );
  const position = d.find((x) => x.prop === "position");
  assert.equal(position && position.value.replace(/\s*!important/, ""), "fixed", "rain layer must be position: fixed");
  const inset = d.find((x) => x.prop === "inset");
  assert.ok(
    inset && /calc\(\s*-\s*\d*(\.\d+)?\s*\*?\s*var\(\s*--wg-blur\b|calc\(\s*var\(\s*--wg-blur[^)]*\)\s*\*\s*-/.test(inset.value),
    `rain layer must bleed past the viewport by the blur (inset: calc(-2 * var(--wg-blur))); got ${inset ? inset.value : "none"}`
  );
  assert.ok(/pointer-events\s*:\s*none/.test(layer.body), "rain layer must be pointer-events: none");
}

// 2. The blur variable feeds NOTHING except the rain layer filter/inset.
const offenders = [];
for (const r of ALL) {
  const isLayer = blurLayers.includes(r);
  for (const d of decls(r.body)) {
    if (!BLUR_VAR.test(d.value)) continue;
    if (isLayer && (d.prop === "filter" || d.prop === "inset")) continue;
    if (d.prop === "--wg-blur" || d.prop === "--wg-blur-num") continue; // token default
    offenders.push(`${r.file}: ${r.selector.slice(0, 70)} { ${d.prop}: ${d.value.slice(0, 60)} }`);
  }
}
assert.deepEqual(offenders, [], `blur var must not feed panels (backdrop-filter, alpha, opacity):\n${offenders.join("\n")}`);

// 3. Panel fill tokens must not derive from blur (CSS side).
for (const r of ALL) {
  for (const d of decls(r.body)) {
    if (/^--wg-(glass-fill|alpha-scale|panel-alpha)$/.test(d.prop)) {
      assert.ok(!BLUR_VAR.test(d.value), `${d.prop} must not use --wg-blur (${r.file})`);
    }
  }
}

// 4. Panel alpha identical at 0px vs 32px (JS side: settings.js tokens).
const ctx = { console };
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(read("src/settings.js"), ctx);
const s = ctx.wgSettings;
for (const dark of [0, 0.5, 1]) {
  const at = (blur) => JSON.stringify({
    glass: typeof s.glassFill === "function" ? s.glassFill(blur, dark) : null,
    scale: s.alphaScale(dark),
    shell: s.shellBackgroundRgb(blur),
  });
  assert.equal(at(0), at(32), `panel tokens differ between blur 0 and 32 at darkness ${dark}`);
}

// 5. Content scripts must not pass the blur value into panel tokens.
for (const f of ["src/content.js", "src/content-start.js"]) {
  const src = read(f);
  assert.ok(!/glassFill\(\s*[^)]*[Bb]lur/.test(src), `${f} must not compute glass fill from blur`);
}

for (const r of ALL) {
  for (const part of r.selector.split(",")) {
    const sel = part.trim();
    if (/::|:(before|after)\b/.test(sel)) continue;
    const last = sel.split(/\s+/).pop();
    if (!/^(html|body)(?![-\w])/.test(last)) continue;
    const filter = decls(r.body).find((d) => d.prop === "filter");
    if (!filter) continue;
    const value = filter.value.replace(/\s*!important/, "").trim();
    assert.equal(value, "none", `${r.file} sets a filter on ${sel}: ${filter.value}`);
  }
}

console.log("blur-layer.test.js: all checks passed");
