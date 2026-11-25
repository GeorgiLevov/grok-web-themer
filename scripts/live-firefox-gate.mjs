import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Builder } from "selenium-webdriver";
import firefox from "selenium-webdriver/firefox.js";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const geckoPath = require("geckodriver").path;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const zipPath = path.join(root, "dist", "grok-rainy-glass-web-theme-firefox-0.2.2.zip");
const logPath = "/cursor/stores/self/pr7-diagnose-live.json";
const shotsDir = "/cursor/stores/self/pr7-shots-r2";

const PROBE_JS = `
const done = arguments[arguments.length - 1];
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(12000);
  const root = document.documentElement;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const center = document.elementFromPoint(Math.floor(w/2), Math.floor(h/2));
  const textbox = document.querySelector('[role="textbox"]');
  const main = document.querySelector('[role="main"]');
  let composerHit = null;
  if (textbox) {
    const r = textbox.getBoundingClientRect();
    composerHit = document.elementFromPoint(Math.floor(r.left + r.width/2), Math.floor(r.top + r.height/2));
  }
  const pick = (el) => el ? { tag: el.tagName, role: el.getAttribute?.('role'), class: String(el.className||'').slice(0,80) } : null;
  const rainBefore = getComputedStyle(root, '::before');
  const rainAfter = getComputedStyle(root, '::after');
  const bodyCs = getComputedStyle(document.body);
  const mainCs = main ? getComputedStyle(main) : null;
  const tbCs = textbox ? getComputedStyle(textbox) : null;
  done({
    url: location.href,
    dataWgEnabled: root.getAttribute('data-wg-enabled'),
    center: pick(center),
    composerHit: pick(composerHit),
    wgVars: {
      darkness: root.style.getPropertyValue('--wg-darkness') || getComputedStyle(root).getPropertyValue('--wg-darkness'),
      blur: root.style.getPropertyValue('--wg-blur') || getComputedStyle(root).getPropertyValue('--wg-blur'),
      overlay: getComputedStyle(root).getPropertyValue('--wg-rain-overlay'),
      texture: root.style.getPropertyValue('--wg-texture')?.slice(0, 80) || null,
    },
    rainBefore: { zIndex: rainBefore.zIndex, opacity: rainBefore.opacity, filter: rainBefore.filter },
    rainAfter: { zIndex: rainAfter.zIndex, opacity: rainAfter.opacity, filter: rainAfter.filter },
    body: { opacity: bodyCs.opacity, visibility: bodyCs.visibility, color: bodyCs.color, filter: bodyCs.filter },
    main: main ? { opacity: mainCs.opacity, visibility: mainCs.visibility } : null,
    textbox: textbox ? { color: tbCs.color, opacity: tbCs.opacity } : null,
    sidebar: (() => {
      const el = document.querySelector('[class*="sidebar-wrapper"]');
      if (!el) return null;
      const cs = getComputedStyle(el);
      return { opacity: cs.opacity, visibility: cs.visibility, backdrop: cs.backdropFilter || cs.webkitBackdropFilter };
    })(),
  });
})();
`;

async function runGate() {
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  fs.mkdirSync(shotsDir, { recursive: true });

  if (!fs.existsSync(zipPath)) {
    throw new Error(`Missing ${zipPath} — run npm run package first`);
  }

  const options = new firefox.Options();
  options.addArguments("-headless");
  options.setPreference("xpinstall.signatures.required", false);

  const driver = await new Builder()
    .forBrowser("firefox")
    .setFirefoxOptions(options)
    .setFirefoxService(new firefox.ServiceBuilder(geckoPath))
    .build();

  try {
    await driver.installAddon(zipPath, true);
    await driver.get("https://grok.com/");
    const probe = await driver.executeAsyncScript(PROBE_JS);
    probe.capturedAt = new Date().toISOString();
    fs.writeFileSync(logPath, JSON.stringify(probe, null, 2));
    console.log("Probe:", JSON.stringify(probe, null, 2));

    const snap = async (name) => {
      const png = await driver.takeScreenshot();
      fs.writeFileSync(path.join(shotsDir, name), Buffer.from(png, "base64"));
      console.log(`Wrote ${path.join(shotsDir, name)} (live grok.com)`);
    };
    await snap("live-grok-theme-on-cold.png");

    const setVars = async (darkness, blur) => {
      await driver.executeScript(
        (d, b) => {
          const html = document.documentElement;
          html.style.setProperty("--wg-darkness", String(d));
          html.style.setProperty("--wg-blur", `${b}px`);
          html.style.setProperty("--wg-blur-num", String(b));
        },
        darkness,
        blur
      );
      await driver.sleep(400);
    };

    await setVars(0, 8);
    await snap("live-grok-blur-8.png");
    await setVars(0, 32);
    await snap("live-grok-blur-32.png");
    await setVars(0, 16);
    await snap("live-grok-darkness-0.png");
    await setVars(1, 16);
    await snap("live-grok-darkness-1.png");

    const fail = [];
    if (!probe.composerHit || probe.composerHit.tag === "HTML" || probe.composerHit.tag === "BODY") {
      fail.push("composer elementFromPoint not inside app");
    }
    if (probe.main && parseFloat(probe.main.opacity) <= 0) {
      fail.push("main opacity 0");
    }
    if (probe.textbox && probe.textbox.color === "rgba(0, 0, 0, 0)") {
      fail.push("textbox transparent color");
    }
    if (fail.length) {
      throw new Error(`live-firefox gate failed: ${fail.join("; ")}`);
    }
    console.log("live-firefox-gate: PASS");
  } finally {
    await driver.quit();
  }
}

runGate().catch((err) => {
  console.error(err);
  process.exit(1);
});