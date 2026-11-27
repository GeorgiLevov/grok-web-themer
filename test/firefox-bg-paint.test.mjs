/**
 * Firefox upload paint. A large data URL must paint on its own element.
 * 2.5 MB and 9 MB fail on the var() path (computed background-image none).
 */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectToFirefox } from "../node_modules/web-ext/lib/firefox/rdp-client.js";
import { packageExtension } from "../scripts/package.mjs";
import { buildSolidPng, urlCharCount } from "./solid-png.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SIZES = [
  { name: "0.9MB", chars: Math.round(0.9 * 1048576) },
  { name: "2.5MB", chars: Math.round(2.5 * 1048576) },
  { name: "9MB", chars: Math.round(9 * 1048576) },
];

function resolveFirefox() {
  const bin = process.env.FIREFOX || "firefox";
  if (bin.includes("/")) {
    if (!fs.existsSync(bin)) {
      console.error(`Firefox not found at ${bin}. Set FIREFOX to the browser binary.`);
      process.exit(1);
    }
    return bin;
  }
  try {
    return execFileSync("which", [bin], { encoding: "utf8" }).trim();
  } catch {
    console.error("Firefox not found on PATH. Set FIREFOX to the browser binary.");
    process.exit(1);
  }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
    server.on("error", reject);
  });
}

function sideFor(target) {
  let side = 64;
  for (let i = 0; i < 8; i += 1) {
    const chars = urlCharCount(buildSolidPng(side, side, 255, 0, 200).length);
    if (chars > target * 0.97 && chars < target * 1.08) return side;
    side = Math.max(8, Math.round(side * Math.sqrt(target / chars)));
  }
  return side;
}

const FIREFOX = resolveFirefox();
const built = packageExtension(ROOT);
const stage = fs.mkdtempSync(path.join(os.tmpdir(), "wg-ff-paint-"));
execFileSync("unzip", ["-q", built.firefoxZip, "-d", stage]);
const liveManifest = JSON.parse(fs.readFileSync(path.join(stage, "manifest.json"), "utf8"));
for (const entry of liveManifest.content_scripts) {
  if (!entry.matches.includes("http://127.0.0.1/*")) entry.matches.push("http://127.0.0.1/*");
}
fs.writeFileSync(path.join(stage, "manifest.json"), JSON.stringify(liveManifest));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "wg-ff-prof-"));
fs.writeFileSync(path.join(profile, "user.js"), [
  'user_pref("devtools.debugger.remote-enabled", true);',
  'user_pref("devtools.debugger.prompt-connection", false);',
  'user_pref("devtools.chrome.enabled", true);',
  'user_pref("xpinstall.signatures.required", false);',
].join("\n"));

const pageServer = http.createServer((_req, res) => {
  res.writeHead(200, { "content-type": "text/html" });
  res.end("<!doctype html><title>paint</title><style>html,body{margin:0;background:#fff}</style><p>paint</p>");
});
await new Promise((resolve) => pageServer.listen(0, "127.0.0.1", resolve));
const pageUrl = "http://127.0.0.1:" + pageServer.address().port + "/";
const port = await freePort();
const firefox = spawn(FIREFOX, [
  "-start-debugger-server", String(port),
  "-no-remote", "-headless", "-profile", profile, "about:blank",
], { stdio: "ignore" });

const extras = [];
let client;
  const rows = [];
  let lastFrame = null;

try {
  for (let i = 0; i < 40 && !client; i += 1) {
    try {
      client = await connectToFirefox(port);
    } catch (err) {
      if (i === 39) throw err;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  client.on("error", (err) => {
    const text = String(err && err.message ? err.message : err);
    const marker = "Unexpected RDP message received: ";
    if (text.startsWith(marker)) extras.push(JSON.parse(text.slice(marker.length)));
  });

  async function evalIn(actor, text) {
    const started = await client.request({ to: actor, type: "evaluateJSAsync", text });
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      const found = extras.find((msg) => msg.resultID === started.resultID && msg.result);
      if (found) {
        if (found.hasException) {
          return "EXC " + JSON.stringify(found.exception || found.exceptionMessage || found.result);
        }
        const result = found.result;
        if (typeof result === "string") return result;
        if (result && typeof result.value === "string") return result.value;
        return result;
      }
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    throw new Error("no evaluation result");
  }

  const rootActor = await client.request("getRoot");
  await client.request({ to: rootActor.addonsActor, type: "installTemporaryAddon", addonPath: stage });
  const watcher = await client.request({
    to: (await client.request({ to: "root", type: "listAddons" })).addons
      .find((item) => item.id === liveManifest.browser_specific_settings.gecko.id).actor,
    type: "getWatcher",
  });
  await client.request({ to: watcher.actor, type: "watchTargets", targetType: "frame" });
  await new Promise((resolve) => setTimeout(resolve, 400));
  const background = extras.map((msg) => msg.target).find((target) => target && String(target.url).includes("_generated_background_page.html"));
  assert.ok(background, "background page");
  const optionsUrl = new URL(background.url);
  optionsUrl.pathname = "/options/options.html";

  async function openUrl(url, needle) {
    const tabs = await client.request("listTabs");
    const tabTarget = await client.request({ to: tabs.tabs[0].actor, type: "getTarget" });
    await client.request({ to: tabTarget.frame.actor, type: "navigateTo", url });
    for (let i = 0; i < 30; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      const again = await client.request("listTabs");
      const next = await client.request({ to: again.tabs[0].actor, type: "getTarget" });
      if (String(next.frame.url).includes(needle)) return next.frame;
    }
    throw new Error("navigation failed " + url);
  }

  const builder = buildSolidPng.toString();

  async function storeSize(frame, chars) {
    const side = sideFor(chars);
    const installed = await evalIn(frame.consoleActor, `globalThis.buildSolidPng = ${builder}; typeof buildSolidPng`);
    if (installed !== "function") throw new Error("builder " + installed);
    const text = await evalIn(frame.consoleActor, `(() => {
      try {
        globalThis.__wg = "wait";
        const png = buildSolidPng(${side}, ${side}, 255, 0, 200);
        const blob = new Blob([png], { type: "image/png" });
        const b64len = 4 * Math.ceil(png.length / 3);
        const urlChars = b64len + 'url("data:image/png;base64,")'.length;
        wgBgIdb.putCustom({ blob, type: "image/png", size: png.length, name: "solid.png", updatedAt: 1 })
          .then(() => browser.storage.sync.set({ wgSchema: 2, wgEnabled: true, wgBlur: 0, wgDarkness: 0 }))
          .then(() => browser.storage.local.get(["bgRev"]))
          .then((items) => browser.storage.local.set({
            bgKind: "upload", bgMode: "cover", bgTile: 32, bgRev: (Number(items && items.bgRev) || 0) + 1,
          }))
          .then(() => { globalThis.__wg = JSON.stringify({ bytes: png.length, urlChars }); })
          .catch((err) => { globalThis.__wg = "ERR " + (err && err.message); });
        return "started";
      } catch (err) {
        return "ERR " + (err && err.message);
      }
    })()`);
    assert.equal(text, "started");
    let raw = "wait";
    for (let i = 0; i < 40 && (raw === "wait" || raw === "started"); i += 1) {
      raw = await evalIn(frame.consoleActor, "globalThis.__wg");
      if (raw === "wait" || raw === "started") await new Promise((resolve) => setTimeout(resolve, 250));
    }
    if (String(raw).startsWith("ERR")) throw new Error(raw);
    return JSON.parse(raw);
  }

  for (const size of SIZES) {
    const optionsFrame = await openUrl(optionsUrl.href, "options.html");
    const stored = await storeSize(optionsFrame, size.chars);
    const frame = await openUrl(pageUrl, "127.0.0.1");
    let sample = null;
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      sample = JSON.parse(await evalIn(frame.consoleActor, `(() => {
        const div = document.querySelector("div[data-wg-bg-layer]");
        const divImage = div ? getComputedStyle(div).backgroundImage : "missing";
        const afterImage = getComputedStyle(document.documentElement, "::after").backgroundImage;
        const style = document.documentElement.getAttribute("style") || "";
        return JSON.stringify({
          div: divImage === "none" || divImage === "missing" ? divImage : "url",
          after: afterImage === "none" ? "none" : (afterImage.includes("data:") ? "data" : "other"),
          styleLen: style.length,
          hasBase64: style.includes("base64"),
        });
      })()`));
      if (sample.div === "url" || sample.after === "data" || sample.hasBase64) break;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    let paint = 0;
    await evalIn(frame.consoleActor, `(() => {
      globalThis.__paint = "wait";
      const node = document.querySelector("div[data-wg-bg-layer]");
      const image = node ? getComputedStyle(node).backgroundImage : "none";
      if (!image || image === "none") {
        globalThis.__paint = "0";
        return "started";
      }
      const src = image.replace(/^url\\((['\\"]?)/, "").replace(/['\\"]?\\)$/, "");
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, 16, 16);
        const px = ctx.getImageData(0, 0, 16, 16).data;
        let hit = 0;
        for (let i = 0; i < px.length; i += 4) {
          if (px[i] > 200 && px[i + 1] < 60 && px[i + 2] > 140) hit += 1;
        }
        globalThis.__paint = String(hit / (px.length / 4));
      };
      img.onerror = () => { globalThis.__paint = "0"; };
      img.src = src;
      return "started";
    })()`);
    for (let i = 0; i < 40 && (paint === 0 || Number.isNaN(paint)); i += 1) {
      const raw = await evalIn(frame.consoleActor, "globalThis.__paint");
      if (raw && raw !== "wait") paint = Number(raw);
      if (raw && raw !== "wait") break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    const row = { name: size.name, bytes: stored.bytes, urlChars: stored.urlChars, paint: +paint.toFixed(3), ...sample };
    await evalIn(frame.consoleActor, `(() => {
      const steps = [8, 16, 24];
      const out = [];
      const root = document.documentElement;
      function next(i) {
        if (i >= steps.length) {
          globalThis.__ms = JSON.stringify(out);
          return;
        }
        const blur = steps[i];
        const t = performance.now();
        root.style.setProperty("--wg-blur", blur + "px");
        root.style.setProperty("--wg-blur-num", String(blur));
        requestAnimationFrame(() => requestAnimationFrame(() => {
          out.push(Math.round(performance.now() - t));
          next(i + 1);
        }));
      }
      globalThis.__ms = "wait";
      next(0);
      return "started";
    })()`);
    let timed = "wait";
    for (let i = 0; i < 40 && (timed === "wait" || timed === "started"); i += 1) {
      timed = await evalIn(frame.consoleActor, "globalThis.__ms");
      if (timed === "wait" || timed === "started") await new Promise((resolve) => setTimeout(resolve, 50));
    }
    row.steps = JSON.parse(timed);
    rows.push(row);
    lastFrame = frame;
    console.log("firefox-bg-paint", JSON.stringify(row));
  }

  const big = rows.find((row) => row.name === "9MB");
  assert.ok(big, "9MB row missing");
  const frame = lastFrame;
  let ready = "missing";
  for (let i = 0; i < 40 && ready !== "url"; i += 1) {
    ready = await evalIn(frame.consoleActor, `(() => {
      const node = document.querySelector("div[data-wg-bg-layer]");
      const image = node ? getComputedStyle(node).backgroundImage : "missing";
      return image === "none" || image === "missing" ? image : "url";
    })()`);
    if (ready !== "url") await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.equal(ready, "url", "9MB layer was not painted before the slider");
  const removalRow = { steps: big.steps, filter: "blur(24px)" };
  console.log("firefox-bg-paint slider", JSON.stringify(removalRow));
  await evalIn(background.consoleActor, `(() => {
    globalThis.__off = "wait";
    browser.storage.sync.set({ wgEnabled: false }).then(() => { globalThis.__off = "off"; }).catch((err) => { globalThis.__off = "ERR " + err.message; });
    return "started";
  })()`);
  let off = "wait";
  for (let i = 0; i < 30 && (off === "wait" || off === "started"); i += 1) {
    off = await evalIn(background.consoleActor, "globalThis.__off");
    if (off === "wait" || off === "started") await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(off, "off");
  let themeOffRemoved = false;
  for (let i = 0; i < 30; i += 1) {
    themeOffRemoved = (await evalIn(frame.consoleActor, `document.querySelector("div[data-wg-bg-layer]") ? "yes" : "no"`)) === "no";
    if (themeOffRemoved) break;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  await evalIn(background.consoleActor, `(() => {
    globalThis.__on = "wait";
    browser.storage.sync.set({ wgEnabled: true }).then(() => { globalThis.__on = "on"; });
    return "started";
  })()`);
  for (let i = 0; i < 30; i += 1) {
    const on = await evalIn(background.consoleActor, "globalThis.__on");
    if (on === "on") break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  let back = "missing";
  for (let i = 0; i < 40 && back !== "url"; i += 1) {
    back = await evalIn(frame.consoleActor, `(() => {
      const node = document.querySelector("div[data-wg-bg-layer]");
      const image = node ? getComputedStyle(node).backgroundImage : "missing";
      return image === "none" || image === "missing" ? image : "url";
    })()`);
    if (back !== "url") await new Promise((resolve) => setTimeout(resolve, 250));
  }
  await evalIn(
    background.consoleActor,
    `(() => {
      globalThis.__rain = "wait";
      browser.storage.local.set({ bgKind: "rain", bgMode: "cover", bgTile: 0, bgRev: 50 }).then(() => { globalThis.__rain = "rain"; });
      return "started";
    })()`
  );
  for (let i = 0; i < 30; i += 1) {
    const rain = await evalIn(background.consoleActor, "globalThis.__rain");
    if (rain === "rain") break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  let removeGone = false;
  for (let i = 0; i < 30; i += 1) {
    removeGone = (await evalIn(frame.consoleActor, `document.querySelector("div[data-wg-bg-layer]") ? "yes" : "no"`)) === "no";
    if (removeGone) break;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  console.log("firefox-bg-paint removal", JSON.stringify({ steps: removalRow.steps, filter: removalRow.filter, themeOffRemoved, removeGone, back }));
  for (const row of rows) {
    assert.equal(row.div, "url", row.name + " div computed background-image " + row.div);
    assert.ok(row.paint >= 0.9, row.name + " paint " + row.paint);
    assert.equal(row.hasBase64, false, row.name + " data URL is still in the html style");
  }
  for (const ms of removalRow.steps) {
    assert.ok(ms < 150, "9MB slider step " + ms + "ms");
  }
  assert.equal(themeOffRemoved, true, "Theme off leaves the div");
  assert.equal(removeGone, true, "Remove image leaves the div");
  console.log("firefox-bg-paint.test.mjs: pass", JSON.stringify({ rows, steps: removalRow.steps, themeOffRemoved, removeGone }));
} finally {
  if (client) client.disconnect();
  firefox.kill("SIGKILL");
  pageServer.close();
  fs.rmSync(stage, { recursive: true, force: true });
  fs.rmSync(profile, { recursive: true, force: true });
}
