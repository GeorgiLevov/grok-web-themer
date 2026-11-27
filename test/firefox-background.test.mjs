/**
 * Firefox background loads bg-idb.js before background.js and never calls importScripts.
 * Chromium's packaged worker is src/background.js.
 * A headless Firefox install answers getCustomBackground.
 */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectToFirefox } from "../node_modules/web-ext/lib/firefox/rdp-client.js";
import { packageExtension } from "../scripts/package.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FIREFOX = process.env.FIREFOX || "/home/ubuntu/.cache/ms-playwright/firefox-1572/firefox/firefox";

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

  const optionsUrl = new URL(background.url);
  optionsUrl.pathname = "/options/options.html";
  const tabs = await client.request("listTabs");
  const tabTarget = await client.request({ to: tabs.tabs[0].actor, type: "getTarget" });
  await client.request({ to: tabTarget.frame.actor, type: "navigateTo", url: optionsUrl.href });
  let page = null;
  for (let i = 0; i < 25 && !page; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    const again = await client.request("listTabs");
    const next = await client.request({ to: again.tabs[0].actor, type: "getTarget" });
    if (String(next.frame.url).includes("options.html")) page = next.frame;
  }
  assert.ok(page, "options page opened");
  await evalIn(
    page.consoleActor,
    `globalThis.__wg = "wait"; browser.runtime.sendMessage({ type: "getCustomBackground" }).then((res) => { globalThis.__wg = JSON.stringify(res); }).catch((err) => { globalThis.__wg = "ERR " + (err && err.message); }); "started"`
  );
  let roundTrip = "wait";
  for (let i = 0; i < 15 && roundTrip === "wait"; i += 1) {
    roundTrip = await evalIn(page.consoleActor, "globalThis.__wg");
    if (roundTrip === "wait") await new Promise((resolve) => setTimeout(resolve, 150));
  }
  console.log("firefox upload round-trip", roundTrip);
  assert.equal(roundTrip, JSON.stringify({ ok: false }));
  console.log("firefox-background.test.mjs: pass");
} finally {
  if (client) client.disconnect();
  firefox.kill("SIGKILL");
  fs.rmSync(stage, { recursive: true, force: true });
  fs.rmSync(profile, { recursive: true, force: true });
}
