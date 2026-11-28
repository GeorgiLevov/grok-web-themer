/**
 * Firefox background loads bg-idb.js before background.js and never calls importScripts.
 * Chromium's packaged worker is src/background.js.
 * A headless Firefox install answers getCustomBackground.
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

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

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

const FIREFOX = resolveFirefox();

function zipManifest(zipPath) {
  return JSON.parse(execFileSync("unzip", ["-p", zipPath, "manifest.json"], { encoding: "utf8" }));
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

const built = packageExtension(ROOT);
const firefoxManifest = zipManifest(built.firefoxZip);
const edgeManifest = zipManifest(built.edgeZip);
assert.deepEqual(firefoxManifest.background.scripts, ["src/bg-idb.js", "src/background.js"]);
assert.ok(
  firefoxManifest.background.scripts.indexOf("src/bg-idb.js") <
    firefoxManifest.background.scripts.indexOf("src/background.js"),
  "Firefox loads bg-idb.js before background.js"
);
assert.equal(edgeManifest.background.service_worker, "src/background.js");
assert.equal(edgeManifest.background.scripts, undefined);
assert.deepEqual(firefoxManifest.permissions, ["storage"]);
assert.deepEqual(edgeManifest.permissions, ["storage"]);

const stage = fs.mkdtempSync(path.join(os.tmpdir(), "wg-ff-live-"));
execFileSync("unzip", ["-q", built.firefoxZip, "-d", stage]);
const liveManifest = JSON.parse(fs.readFileSync(path.join(stage, "manifest.json"), "utf8"));
for (const entry of liveManifest.content_scripts) {
  if (!entry.matches.includes("http://127.0.0.1/*")) {
    entry.matches.push("http://127.0.0.1/*");
  }
}
fs.writeFileSync(path.join(stage, "manifest.json"), JSON.stringify(liveManifest, null, 2));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "wg-ff-prof-"));
fs.writeFileSync(
  path.join(profile, "user.js"),
  [
    'user_pref("devtools.debugger.remote-enabled", true);',
    'user_pref("devtools.debugger.prompt-connection", false);',
    'user_pref("devtools.chrome.enabled", true);',
    'user_pref("xpinstall.signatures.required", false);',
  ].join("\n")
);

const port = await freePort();
const pageServer = http.createServer((_req, res) => {
  res.writeHead(200, { "content-type": "text/html" });
  res.end("<!doctype html><title>layer</title><p>layer</p>");
});
await new Promise((resolve) => pageServer.listen(0, "127.0.0.1", resolve));
const pageUrl = "http://127.0.0.1:" + pageServer.address().port + "/";
const firefox = spawn(FIREFOX, [
  "-start-debugger-server", String(port),
  "-no-remote",
  "-headless",
  "-profile", profile,
  "about:blank",
], { stdio: "ignore" });

const extras = [];
let client;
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

  const root = await client.request("getRoot");
  await client.request({ to: root.addonsActor, type: "installTemporaryAddon", addonPath: stage });
  const listed = await client.request({ to: "root", type: "listAddons" });
  const addon = listed.addons.find((item) => item.id === firefoxManifest.browser_specific_settings.gecko.id);
  assert.ok(addon, "temporary add-on is installed");
  const watcher = await client.request({ to: addon.actor, type: "getWatcher" });
  await client.request({ to: watcher.actor, type: "watchTargets", targetType: "frame" });
  await new Promise((resolve) => setTimeout(resolve, 400));
  const background = extras
    .map((msg) => msg.target)
    .find((target) => target && String(target.url).includes("_generated_background_page.html"));
  assert.ok(background, "Firefox background page loaded");

  async function evalIn(actor, text) {
    const started = await client.request({ to: actor, type: "evaluateJSAsync", text });
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline) {
      const found = extras.find((msg) => msg.resultID === started.resultID && msg.result);
      if (found) {
        const result = found.result;
        if (typeof result === "string") return result;
        if (typeof result.value === "string") return result.value;
        return result;
      }
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    throw new Error("no evaluation result");
  }

  const state = JSON.parse(await evalIn(
    background.consoleActor,
    `JSON.stringify({ idb: typeof wgBgIdb, scripts: [...document.scripts].map((s) => s.src) })`
  ));
  console.log("firefox background state", JSON.stringify(state));
  assert.equal(state.idb, "object");
  assert.ok(state.scripts.some((src) => src.endsWith("/src/bg-idb.js")));
  assert.ok(state.scripts.some((src) => src.endsWith("/src/background.js")));
  assert.ok(
    state.scripts.findIndex((src) => src.endsWith("/src/bg-idb.js")) <
      state.scripts.findIndex((src) => src.endsWith("/src/background.js"))
  );

  const popupUrl = new URL(background.url);
  popupUrl.pathname = "/popup/popup.html";
  const tabs = await client.request("listTabs");
  const tabTarget = await client.request({ to: tabs.tabs[0].actor, type: "getTarget" });
  await client.request({ to: tabTarget.frame.actor, type: "navigateTo", url: popupUrl.href });
  let page = null;
  for (let i = 0; i < 25 && !page; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    const again = await client.request("listTabs");
    const next = await client.request({ to: again.tabs[0].actor, type: "getTarget" });
    if (String(next.frame.url).includes("popup.html")) page = next.frame;
  }
  assert.ok(page, "popup opened");
  await evalIn(
    page.consoleActor,
    `globalThis.__wg = "wait";
    const png = ${JSON.stringify(PNG_B64)};
    const bin = atob(png);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: "image/png" });
    wgBgIdb.putCustom({ blob: blob, type: "image/png", size: bytes.length, name: "dot.png", updatedAt: 1 })
      .then(() => browser.storage.local.get(["bgRev"]))
      .then((items) => {
        const rev = Number(items && items.bgRev) || 0;
        return browser.storage.local.set({ bgKind: "upload", bgMode: "cover", bgTile: 32, bgRev: rev + 1 });
      })
      .then(() => browser.runtime.sendMessage({ type: "getCustomBackground" }))
      .then((res) => {
        globalThis.__wg = JSON.stringify({
          ok: !!(res && res.ok),
          mime: res && res.mime,
          size: res && res.size,
          base64: res && res.base64,
        });
      })
      .catch((err) => { globalThis.__wg = "ERR " + (err && err.message); });
    "started"`
  );
  let roundTrip = "wait";
  for (let i = 0; i < 20 && roundTrip === "wait"; i += 1) {
    roundTrip = await evalIn(page.consoleActor, "globalThis.__wg");
    if (roundTrip === "wait") await new Promise((resolve) => setTimeout(resolve, 150));
  }
  console.log("firefox upload round-trip", roundTrip);
  const payload = JSON.parse(roundTrip);
  assert.equal(payload.ok, true);
  assert.equal(payload.mime, "image/png");
  assert.equal(payload.base64, PNG_B64);
  assert.equal(Buffer.from(payload.base64, "base64").length, Buffer.from(PNG_B64, "base64").length);

  await client.request({ to: page.actor, type: "navigateTo", url: pageUrl });
  let layer = "";
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline && !layer.includes("blob:")) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    const again = await client.request("listTabs");
    const tab = again.tabs.find((item) => String(item.url).includes("127.0.0.1")) || again.tabs[0];
    const next = await client.request({ to: tab.actor, type: "getTarget" });
    if (!String(next.frame.url).includes("127.0.0.1")) continue;
    layer = await evalIn(
      next.frame.consoleActor,
      `(() => {
        const node = document.querySelector("div[data-wg-bg-layer]");
        const image = node ? node.style.backgroundImage : "";
        const html = document.documentElement.getAttribute("style") || "";
        const shown = document.documentElement.getAttribute("data-wg-bg-shown");
        return JSON.stringify({ image, htmlHasData: html.includes("base64"), shown });
      })()`
    );
  }
  const painted = JSON.parse(layer || "{}");
  console.log("firefox content layer", String(painted.image || "").slice(0, 80));
  assert.match(painted.image || "", /^url\("blob:/);
  assert.equal(painted.shown, "1", "shared reveal marks the layer shown");
  assert.equal(painted.htmlHasData, false, "the image is not in the html style");
  console.log("firefox-background.test.mjs: pass");
} finally {
  if (client) client.disconnect();
  firefox.kill("SIGKILL");
  pageServer.close();
  fs.rmSync(stage, { recursive: true, force: true });
  fs.rmSync(profile, { recursive: true, force: true });
}
