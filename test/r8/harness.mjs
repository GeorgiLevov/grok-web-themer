// Offline fixture harness for grok-web-themer.
// Opens saved grok.com DOM snapshots in headless Chrome (scripts blocked, no grok.com
// navigation), injects the extension's content CSS as the manifest does, sets the same
// html vars the content script sets, and probes targets / runs the blur control.
//
// Usage:
//   node harness.mjs probe   <snapshot.html> [--blur 32] [--dark 0] [--scheme light|dark] [--off]
//   node harness.mjs blur    <snapshot.html> [--scheme light|dark] [--backdrop checker|rain] [--css extra.css --tag name]
//   node harness.mjs contrast <snapshot.html> [--scheme light|dark] [--css extra.css]
//   node harness.mjs shot    <snapshot.html> <out.png> [--blur N] [--dark N] [--off] [--css extra.css]
// Env: EXT_DIR (default ../r7b/edge-unpacked), CHROME (default /usr/bin/google-chrome)
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXT_DIR = process.env.EXT_DIR || path.join(HERE, "..", "r7b", "edge-unpacked");
const CHROME = process.env.CHROME || "/usr/bin/google-chrome";
const VIEWPORT = { width: 1280, height: 800 };

function manifestCss() {
  const m = JSON.parse(fs.readFileSync(path.join(EXT_DIR, "manifest.json"), "utf8"));
  const files = m.content_scripts.flatMap((c) => c.css || []);
  return files.map((f) => ({ file: f, text: fs.readFileSync(path.join(EXT_DIR, f), "utf8") }));
}

// Same math as src/settings.js (kept in sync by reading the file at runtime).
function loadSettings() {
  const src = fs.readFileSync(path.join(EXT_DIR, "src", "settings.js"), "utf8");
  const g = {};
  new Function("globalThis", "localStorage", src)(g, { getItem: () => null, setItem() {} });
  return g.wgSettings;
}

export function prepareHtml(file) {
  let html = fs.readFileSync(file, "utf8");
  html = html.replace(/<script\b[\s\S]*?<\/script>/gi, "");
  html = html.replace(/<link[^>]+as="script"[^>]*>/gi, "");
  html = html.replace(/<noscript\b[\s\S]*?<\/noscript>/gi, "");
  // The snapshot carries the live root inline vars; strip them so the harness sets its own.
  html = html.replace(/(<html\b[^>]*?)\sstyle="[^"]*"/i, "$1");
  html = html.replace(/(<html\b[^>]*?)\sdata-wg-enabled="[^"]*"/i, "$1");
  return html;
}

export async function openFixture(file, opts = {}) {
  const { scheme = "light", headless = true } = opts;
  const browser = opts.browser || (await chromium.launch({
    executablePath: CHROME,
    headless,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  }));
  const ctx = await browser.newContext({ viewport: VIEWPORT, colorScheme: scheme, javaScriptEnabled: true });
  const html = prepareHtml(file);
  const webp = fs.readFileSync(path.join(EXT_DIR, "assets", "rain-texture.webp"));
  const page = await ctx.newPage();
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = req.url();
    const type = req.resourceType();
    if (url === "https://grok.com/__fixture.html") return route.fulfill({ status: 200, contentType: "text/html", body: html });
    if (url === "https://grok.com/__wg/rain-texture.webp") return route.fulfill({ status: 200, contentType: "image/webp", body: webp });
    if (url === "https://grok.com/__wg/checker.png") return route.fulfill({ status: 200, contentType: "image/png", body: fs.readFileSync(path.join(HERE, "checker32.png")) });
    if (type === "script" || type === "xhr" || type === "fetch" || type === "websocket" || type === "eventsource") return route.abort();
    // Static CSS / fonts only from grok's public CDN. Everything else (avatars, analytics) is blocked.
    if (/^https:\/\/cdn\.grok\.com\//.test(url) && (type === "stylesheet" || type === "font")) return route.continue();
    return route.abort();
  });
  // Page JS is off for the document (scripts stripped + blocked); we drive it via evaluate only.
  await page.goto("https://grok.com/__fixture.html", { waitUntil: "load" });
  await page.waitForTimeout(500);
  return { browser, ctx, page };
}

export async function injectExtension(page) {
  const sheets = manifestCss();
  await page.evaluate((sheets) => {
    // Chromium/Firefox add content_scripts css as author sheets before page sheets in cascade order.
    for (const s of sheets.slice().reverse()) {
      const el = document.createElement("style");
      el.setAttribute("data-wg-ext", s.file);
      el.textContent = s.text;
      document.head.insertBefore(el, document.head.firstChild);
    }
  }, sheets);
}

export async function setTheme(page, { enabled = true, blur = 16, dark = 0 } = {}) {
  const S = loadSettings();
  const b = S.clampBlur(blur), d = S.clampDarkness(dark);
  const vars = {
    "--wg-texture": 'url("https://grok.com/__wg/rain-texture.webp")',
    "--wg-enabled": "1",
    "--wg-blur": `${b}px`,
    "--wg-blur-num": String(b),
    "--wg-darkness": String(d),
    "--wg-rain-overlay": String(S.rainOverlayAlpha(d)),
    "--wg-alpha-scale": String(S.alphaScale(d)),
    "--wg-glass-fill": String(S.glassFill(b)),
    "--wg-panel-alpha": "0.65",
  };
  const shell = S.shellBackgroundRgb(b);
  await page.evaluate(({ enabled, vars, shell }) => {
    const R = document.documentElement;
    for (const k of Object.keys(vars)) R.style.removeProperty(k);
    R.style.removeProperty("background-color");
    if (!enabled) { R.setAttribute("data-wg-enabled", "false"); document.body.style.removeProperty("background-color"); document.body.style.removeProperty("background"); return; }
    R.setAttribute("data-wg-enabled", "true");
    for (const [k, v] of Object.entries(vars)) R.style.setProperty(k, v);
    R.style.setProperty("background-color", `rgb(${shell.r}, ${shell.g}, ${shell.b})`);
    document.body.style.setProperty("background-color", "transparent", "important");
    document.body.style.setProperty("background", "transparent", "important");
  }, { enabled, vars, shell });
  await page.waitForTimeout(150);
}

// Named targets in the signed-in DOM. Locators use stable attributes only.
export const TARGETS = {
  userBubble: `[data-testid="user-message"]`,
  userMessageArticle: `[role="article"]:has([data-testid="user-message"])`,
  assistantMessage: `[data-testid="assistant-message"]`,
  composerForm: `form[data-composer]`,
  composerTextbox: `[data-testid="chat-input"] [role="textbox"], [role="textbox"][aria-label="Message Grok"]`,
  suggestionChips: `[data-slot="composer-pill-row"] button`,
  modelTrigger: `button[aria-label^="Model"]`,
  newChat: `#app-sidebar button[aria-keyshortcuts="Control+J"]`,
  connectApps: `#app-sidebar button[data-account-action]`,
  accountButton: `[aria-label^="Account menu for"]`,
  sidebar: `aside#app-sidebar`,
  sidebarScrollport: `[data-slot="sidebar-scrollport"]`,
  chatRow: `aside#app-sidebar [data-sidebar-item-label]`,
  modelMenu: `[role="menu"]`,
  modelMenuItem: `[role="menu"] [role="menuitemcheckbox"]`,
  popperWrapper: `[data-radix-popper-content-wrapper], [data-side]`,
  rightPane: `aside#right-pane`,
};

export async function probe(page, targets = TARGETS) {
  return page.evaluate((targets) => {
    const ext = [...document.querySelectorAll("style[data-wg-ext]")].map((s) => s.sheet);
    function splitSel(sel) {
      const out = []; let depth = 0, cur = "";
      for (const ch of sel) {
        if (ch === "(") depth++; if (ch === ")") depth--;
        if (ch === "," && depth === 0) { out.push(cur.trim()); cur = ""; } else cur += ch;
      }
      if (cur.trim()) out.push(cur.trim());
      return out;
    }
    function rulesFor(el) {
      const hits = [];
      const walk = (rules, media, file) => {
        for (const r of rules) {
          if (r.cssRules && r.media) { if (matchMedia(r.media.mediaText).matches) walk(r.cssRules, r.media.mediaText, file); continue; }
          if (!r.selectorText) continue;
          for (const s of splitSel(r.selectorText)) {
            let ok = false; try { ok = el.matches(s); } catch { ok = false; }
            if (ok) {
              const decl = {};
              for (const p of ["background", "background-color", "color", "backdrop-filter", "opacity", "filter", "transform", "isolation", "border", "box-shadow", "min-width", "min-height"]) {
                const v = r.style.getPropertyValue(p); if (v) decl[p] = v + (r.style.getPropertyPriority(p) ? " !important" : "");
              }
              hits.push({ file, media: media || undefined, selector: s, decl });
            }
          }
        }
      };
      ext.forEach((sh) => walk(sh.cssRules, null, sh.ownerNode.getAttribute("data-wg-ext")));
      return hits;
    }
    function attrs(el) {
      const o = {};
      for (const a of el.attributes) if (a.name === "id" || a.name === "role" || a.name.startsWith("aria-") || a.name.startsWith("data-") || a.name === "type" || a.name === "href") o[a.name] = a.value.slice(0, 80);
      return o;
    }
    function cs(el) {
      const c = getComputedStyle(el);
      return {
        backgroundColor: c.backgroundColor, backgroundImage: c.backgroundImage.slice(0, 80), color: c.color,
        backdropFilter: c.backdropFilter || c.webkitBackdropFilter, opacity: c.opacity, display: c.display,
        visibility: c.visibility, overflow: c.overflow, position: c.position, zIndex: c.zIndex,
        borderRadius: c.borderRadius, border: c.border, minWidth: c.minWidth,
      };
    }
    function rootish(el) {
      const c = getComputedStyle(el), why = [];
      if (c.filter !== "none") why.push("filter:" + c.filter);
      if (parseFloat(c.opacity) < 1) why.push("opacity:" + c.opacity);
      if ((c.mask && c.mask !== "none") || (c.maskImage && c.maskImage !== "none") || (c.webkitMaskImage && c.webkitMaskImage !== "none")) why.push("mask:" + (c.maskImage || c.webkitMaskImage));
      if (c.clipPath !== "none") why.push("clip-path:" + c.clipPath);
      if (c.mixBlendMode !== "normal") why.push("mix-blend-mode:" + c.mixBlendMode);
      if (c.willChange !== "auto") why.push("will-change:" + c.willChange);
      if (c.isolation !== "auto") why.push("isolation:" + c.isolation);
      if (c.transform !== "none") why.push("transform:" + c.transform);
      if (c.contain !== "none" && /paint|strict|content/.test(c.contain)) why.push("contain:" + c.contain);
      const bf = c.backdropFilter || c.webkitBackdropFilter;
      if (bf && bf !== "none") why.push("backdrop-filter:" + bf);
      return why;
    }
    function desc(el) {
      return el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + Object.entries(attrs(el)).filter(([k]) => k !== "id").map(([k, v]) => `[${k}="${v.slice(0, 40)}"]`).join("");
    }
    const out = {};
    for (const [name, sel] of Object.entries(targets)) {
      const els = [...document.querySelectorAll(sel)];
      if (!els.length) { out[name] = { selector: sel, found: 0 }; continue; }
      const el = els[0];
      const r = el.getBoundingClientRect();
      const anc = [];
      for (let p = el.parentElement; p; p = p.parentElement) { const w = rootish(p); if (w.length) anc.push({ el: desc(p), why: w, rules: rulesFor(p).map((h) => h.selector) }); }
      const firstChild = el.firstElementChild;
      out[name] = {
        selector: sel, found: els.length, tag: el.tagName.toLowerCase(), classes: el.className && el.className.baseVal === undefined ? String(el.className).slice(0, 120) : "",
        attrs: attrs(el), rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
        text: (el.innerText || "").trim().slice(0, 60),
        computed: cs(el), ownRoot: rootish(el), matchedRules: rulesFor(el), backdropRootAncestors: anc,
        firstChild: firstChild ? { el: desc(firstChild), computed: cs(firstChild), matchedRules: rulesFor(firstChild).map((h) => h.selector) } : null,
      };
    }
    return out;
  }, targets);
}

// Draw a 16px-cell black/white checkerboard (checker32.png; conic-gradient did not paint in headless Chrome) on the page background layer so backdrop-filter has texture.
export async function addCheckerboard(page) {
  await page.addStyleTag({ content: `
    html::after { background-image: url("https://grok.com/__wg/checker.png") !important; background-size: 32px 32px !important; background-repeat: repeat !important; background-position: 0 0 !important; transform: none !important; opacity: 1 !important; }
    html[data-wg-enabled="false"]::after, html:not([data-wg-enabled])::after { content: ""; position: fixed; inset: 0; z-index: 0; pointer-events: none; }
  ` });
}

export async function crop(page, sel) {
  const box = await page.locator(sel).first().boundingBox();
  if (!box) return null;
  // Inner crop avoids border/radius edges.
  const pad = 12;
  return { x: Math.max(0, box.x + pad), y: Math.max(0, box.y + pad), width: Math.max(4, Math.min(box.width - 2 * pad, 600)), height: Math.max(4, Math.min(box.height - 2 * pad, 200)) };
}

// Mean absolute error between two PNG buffers (same size), plus std-dev (texture) of each.
export async function compare(page, a, b) {
  return page.evaluate(async ({ a, b }) => {
    async function px(b64) {
      const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode();
      const c = new OffscreenCanvas(img.width, img.height); const g = c.getContext("2d"); g.drawImage(img, 0, 0);
      return g.getImageData(0, 0, img.width, img.height).data;
    }
    const A = await px(a), B = await px(b);
    let sum = 0, n = 0, sa = 0, sa2 = 0, sb = 0, sb2 = 0;
    for (let i = 0; i < A.length; i += 4) {
      for (let k = 0; k < 3; k++) { sum += Math.abs(A[i + k] - B[i + k]); n++; }
      const la = (A[i] + A[i + 1] + A[i + 2]) / 3, lb = (B[i] + B[i + 1] + B[i + 2]) / 3;
      sa += la; sa2 += la * la; sb += lb; sb2 += lb * lb;
    }
    const m = n / 3;
    const varA = Math.max(0, sa2 / m - (sa / m) ** 2);
    const varB = Math.max(0, sb2 / m - (sb / m) ** 2);
    return { mae: +(sum / n).toFixed(2), stdA: +Math.sqrt(varA).toFixed(2), stdB: +Math.sqrt(varB).toFixed(2), meanA: +(sa / m).toFixed(1), meanB: +(sb / m).toFixed(1) };
  }, { a: a.toString("base64"), b: b.toString("base64") });
}

// Blank (text-free) regions inside each glass surface at the 1280x800 fixture viewport.
// Element-relative so they survive small layout shifts; checked by eye in shots/.
const BLANK = {
  composer: { sel: `form[data-composer]`, fx: [0.36, 0.76], fy: [0.3, 0.7] },
  sidebar: { sel: `aside#app-sidebar`, abs: { x: 150, y: 395, width: 90, height: 30 } },
  userBubble: { sel: `[data-testid="user-message"]`, fx: [0.1, 0.9], fy: [0.15, 0.85] },
};

async function blankClip(page, spec) {
  const box = await page.locator(spec.sel).first().boundingBox();
  if (!box) return null;
  if (spec.abs) return spec.abs;
  return { x: box.x + box.width * spec.fx[0], y: box.y + box.height * spec.fy[0], width: box.width * (spec.fx[1] - spec.fx[0]), height: box.height * (spec.fy[1] - spec.fy[0]) };
}

// backdrop: "checker" (16px black/white cells) or "rain" (the extension texture, like the live gate).
export async function blurControl(file, { scheme = "light", outDir = path.join(HERE, "shots"), extraCss = null, tag = "", backdrop = "checker" } = {}) {
  const { browser, page } = await openFixture(file, { scheme });
  await injectExtension(page);
  if (extraCss) await page.addStyleTag({ content: extraCss });
  if (backdrop === "checker") await addCheckerboard(page);
  else await page.addStyleTag({ content: `html[data-wg-enabled="false"]::after{content:"";position:fixed;inset:0;z-index:0;pointer-events:none;background-image:url("https://grok.com/__wg/rain-texture.webp");background-size:360vw auto;background-position:54% 15%;background-repeat:no-repeat;transform:scaleX(-1)}` });
  const res = {};
  const shots = {};
  for (const [label, st] of [["b8", { blur: 8 }], ["b32", { blur: 32 }], ["off", { enabled: false }]]) {
    await setTheme(page, st);
    await page.screenshot({ path: path.join(outDir, `blur-${tag}${backdrop}-${scheme}-${label}.png`) });
    shots[label] = {};
    for (const [name, spec] of Object.entries(BLANK)) {
      const clip = await blankClip(page, spec);
      shots[label][name] = clip ? await page.screenshot({ clip }) : null;
    }
  }
  for (const name of Object.keys(BLANK)) {
    if (!shots.b8[name]) { res[name] = "not found"; continue; }
    res[name] = { b8_vs_b32: await compare(page, shots.b8[name], shots.b32[name]), b32_vs_off: await compare(page, shots.b32[name], shots.off[name]) };
  }
  await browser.close();
  return res;
}

async function main() {
  const [cmd, file, ...rest] = process.argv.slice(2);
  const flag = (n, d) => { const i = rest.indexOf("--" + n); return i >= 0 ? rest[i + 1] : d; };
  const has = (n) => rest.includes("--" + n);
  const scheme = flag("scheme", "light");
  if (cmd === "probe") {
    const { browser, page } = await openFixture(file, { scheme });
    await injectExtension(page);
    await setTheme(page, { enabled: !has("off"), blur: +flag("blur", 32), dark: +flag("dark", 0) });
    console.log(JSON.stringify(await probe(page), null, 1));
    await browser.close();
  } else if (cmd === "blur") {
    const extra = flag("css", null);
    console.log(JSON.stringify(await blurControl(file, { scheme, backdrop: flag("backdrop", "checker"), extraCss: extra ? fs.readFileSync(extra, "utf8") : null, tag: flag("tag", "") }), null, 1));
  } else if (cmd === "contrast") {
    const extra = flag("css", null);
    console.log(JSON.stringify(await contrastReport(file, { scheme, extraCss: extra ? fs.readFileSync(extra, "utf8") : null }), null, 1));
  } else if (cmd === "shot") {
    const out = rest[0];
    const { browser, page } = await openFixture(file, { scheme });
    await injectExtension(page);
    const extra = flag("css", null);
    if (extra) await page.addStyleTag({ content: fs.readFileSync(extra, "utf8") });
    await setTheme(page, { enabled: !has("off"), blur: +flag("blur", 32), dark: +flag("dark", 0) });
    await page.evaluate(() => { const m = document.querySelector('[role="menu"]'); if (m) m.parentElement.style.transform = "translate(820px, 561px)"; });
    await page.screenshot({ path: out });
    await browser.close();
  } else {
    console.error("usage: node harness.mjs probe|blur|shot <snapshot.html> ...");
    process.exit(2);
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exit(1); });

// Screenshot-based contrast: text color = computed color of the deepest element holding the
// element's first visible text; background = the most common pixel colour in the element's box.
export async function contrastOf(page, sel) {
  const loc = page.locator(sel).first();
  if (!(await loc.count())) return null;
  const box = await loc.boundingBox();
  if (!box || box.width < 2 || box.height < 2) return { sel, note: "zero box" };
  const fg = await loc.evaluate((el) => {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.textContent.trim() ? 1 : 3) });
    const n = w.nextNode(); const host = n ? n.parentElement : el;
    return { color: getComputedStyle(host).color, text: n ? n.textContent.trim().slice(0, 30) : "" };
  });
  const png = await page.screenshot({ clip: box });
  return page.evaluate(async ({ b64, fg, sel }) => {
    const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode();
    const c = new OffscreenCanvas(img.width, img.height); const g = c.getContext("2d"); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data; const hist = new Map();
    for (let i = 0; i < d.length; i += 4) { const k = (d[i] >> 3) + "," + (d[i + 1] >> 3) + "," + (d[i + 2] >> 3); hist.set(k, (hist.get(k) || 0) + 1); }
    const top = [...hist.entries()].sort((a, b) => b[1] - a[1])[0][0].split(",").map((v) => v * 8 + 4);
    const probe = document.createElement("div"); probe.style.color = fg.color; document.body.appendChild(probe);
    const cv = new OffscreenCanvas(1, 1).getContext("2d"); cv.fillStyle = getComputedStyle(probe).color; cv.fillRect(0, 0, 1, 1); probe.remove();
    const f = [...cv.getImageData(0, 0, 1, 1).data].slice(0, 3);
    const L = (rgb) => { const [r, g2, b] = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g2 + 0.0722 * b; };
    const a = L(f), b = L(top);
    return { sel, text: fg.text, fg: f, bg: top, ratio: +((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2) };
  }, { b64: png.toString("base64"), fg, sel });
}

export const CONTRAST_TARGETS = {
  newChat: `#app-sidebar button[aria-keyshortcuts="Control+J"]`,
  userBubble: `[data-testid="user-message"] [data-bubble-text]`,
  assistantText: `[data-testid="assistant-message"] [data-markdown-row] p`,
  responseAction: `[data-testid="response-footer-actions"] button`,
  modelMenuItem: `[role="menu"] [role="menuitemcheckbox"]`,
  sidebarRow: `#app-sidebar [data-sidebar-item-label]`,
};

export async function contrastReport(file, { scheme = "light", extraCss = null, menuAt = "translate(820px, 561px)" } = {}) {
  const { browser, page } = await openFixture(file, { scheme });
  await injectExtension(page);
  if (extraCss) await page.addStyleTag({ content: extraCss });
  await setTheme(page, { blur: 32 });
  // Snapshot menus were captured at another viewport; re-anchor above the composer model trigger.
  await page.evaluate((t) => { const m = document.querySelector('[role="menu"]'); if (m) m.parentElement.style.transform = t; }, menuAt);
  const out = {};
  for (const [k, s] of Object.entries(CONTRAST_TARGETS)) out[k] = await contrastOf(page, s);
  await browser.close();
  return out;
}
