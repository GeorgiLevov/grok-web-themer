/**
 * Signed-in fixture blur check. Chrome and Firefox, 1920x1080 and 2560x1440.
 * Saves crops under /cursor/stores/self/r8-025/shots. Not part of npm test.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { chromium, firefox } from "playwright";

const ROOT = "/agent/repos/grok-web-themer";
const FIXTURE = path.join(ROOT, "test/fixtures/chat-signed-in-redacted.html");
const OUT = "/cursor/stores/self/r8-025/shots";
const WEBP = fs.readFileSync(path.join(ROOT, "assets/rain-texture.webp"));

function gitFile(rel) {
  return execFileSync("git", ["show", `HEAD:${rel}`], { cwd: ROOT });
}

const PHASES = {
  before: {
    selectors: gitFile("src/selectors.css").toString("utf8"),
    rain: gitFile("src/rain-skin.css").toString("utf8"),
    glass(blur) {
      const b = Math.round(Math.min(32, Math.max(0, Number(blur) || 0)));
      return Math.min(0.88, Math.max(0.28, 0.32 + 0.032 * b));
    },
  },
  after: {
    selectors: fs.readFileSync(path.join(ROOT, "src/selectors.css"), "utf8"),
    rain: fs.readFileSync(path.join(ROOT, "src/rain-skin.css"), "utf8"),
    glass() {
      return 0.32;
    },
  },
};

function prepareHtml(file) {
  let html = fs.readFileSync(file, "utf8");
  html = html.replace(/<script\b[\s\S]*?<\/script>/gi, "");
  html = html.replace(/<link[^>]+as="script"[^>]*>/gi, "");
  html = html.replace(/<noscript\b[\s\S]*?<\/noscript>/gi, "");
  html = html.replace(/(<html\b[^>]*?)\sstyle="[^"]*"/i, "$1");
  html = html.replace(/(<html\b[^>]*?)\sdata-wg-enabled="[^"]*"/i, "$1");
  return html;
}

const HTML = prepareHtml(FIXTURE);

function texOf(data, width, height) {
  let sum = 0;
  let n = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width - 1; x += 1) {
      const i = (y * width + x) * 3;
      const j = i + 3;
      sum +=
        (Math.abs(data[i] - data[j]) +
          Math.abs(data[i + 1] - data[j + 1]) +
          Math.abs(data[i + 2] - data[j + 2])) /
        3;
      n += 1;
    }
  }
  return n ? sum / n : 0;
}

function meanLuma(data, width, height, x0, y0, x1, y1) {
  let sum = 0;
  let n = 0;
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const i = (y * width + x) * 3;
      sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      n += 1;
    }
  }
  return n ? sum / n : 0;
}

async function raw(buf) {
  const { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

async function launch(name) {
  if (name === "chrome") {
    return chromium.launch({
      executablePath: "/usr/bin/google-chrome",
      headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
  }
  return firefox.launch({ headless: true });
}

async function openPage(browser, viewport) {
  const ctx = await browser.newContext({ viewport, colorScheme: "light" });
  const page = await ctx.newPage();
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = req.url();
    const type = req.resourceType();
    if (url === "https://grok.com/__fixture.html") {
      return route.fulfill({ status: 200, contentType: "text/html", body: HTML });
    }
    if (url === "https://grok.com/__wg/rain-texture.webp") {
      return route.fulfill({ status: 200, contentType: "image/webp", body: WEBP });
    }
    if (type === "script" || type === "xhr" || type === "fetch" || type === "websocket") {
      return route.abort();
    }
    if (/^https:\/\/cdn\.grok\.com\//.test(url) && (type === "stylesheet" || type === "font")) {
      return route.continue();
    }
    return route.abort();
  });
  await page.goto("https://grok.com/__fixture.html", { waitUntil: "load" });
  await page.waitForTimeout(400);
  return { ctx, page };
}

async function apply(page, phase, blur) {
  const glass = phase.glass(blur);
  await page.evaluate(
    ({ selectors, rain, blur, glass }) => {
      for (const el of document.querySelectorAll("style[data-wg-shot]")) el.remove();
      for (const text of [rain, selectors]) {
        const el = document.createElement("style");
        el.setAttribute("data-wg-shot", "1");
        el.textContent = text;
        document.head.insertBefore(el, document.head.firstChild);
      }
      const R = document.documentElement;
      R.setAttribute("data-wg-enabled", "true");
      R.style.setProperty("--wg-texture", 'url("https://grok.com/__wg/rain-texture.webp")');
      R.style.setProperty("--wg-enabled", "1");
      R.style.setProperty("--wg-blur", `${blur}px`);
      R.style.setProperty("--wg-blur-num", String(blur));
      R.style.setProperty("--wg-darkness", "0");
      R.style.setProperty("--wg-rain-overlay", "0");
      R.style.setProperty("--wg-alpha-scale", "0.62");
      R.style.setProperty("--wg-glass-fill", String(glass));
      R.style.setProperty("--wg-panel-alpha", "0.65");
      R.style.setProperty("background-color", "rgb(18, 20, 26)");
      document.body.style.setProperty("background-color", "transparent", "important");
      document.body.style.setProperty("background", "transparent", "important");
    },
    { selectors: phase.selectors, rain: phase.rain, blur, glass }
  );
  await page.waitForTimeout(200);
}

async function measure(page) {
  const styles = await page.evaluate(() => {
    const after = getComputedStyle(document.documentElement, "::after");
    const pick = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const c = getComputedStyle(el);
      return {
        backgroundColor: c.backgroundColor,
        opacity: c.opacity,
        backdropFilter: c.backdropFilter || c.webkitBackdropFilter || "",
      };
    };
    return {
      filter: after.filter,
      panels: {
        sidebar: pick("aside#app-sidebar"),
        composer: pick("form[data-composer]"),
        pane: pick("[class*='pane-card']"),
        userBubble: pick('[data-testid="user-message"]'),
        menu: pick('[role="menu"]'),
      },
    };
  });
  const ui = await page.screenshot();
  await page.evaluate(() => {
    const s = document.createElement("style");
    s.id = "wg-hide-ui";
    s.textContent = "body * { visibility: hidden !important; }";
    document.head.appendChild(s);
  });
  await page.waitForTimeout(50);
  const open = await page.screenshot();
  await page.evaluate(() => document.getElementById("wg-hide-ui")?.remove());
  return { styles, ui, open };
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const report = {};
  for (const browserName of ["chrome", "firefox"]) {
    const browser = await launch(browserName);
    try {
      for (const [w, h] of [
        [1920, 1080],
        [2560, 1440],
      ]) {
        const { ctx, page } = await openPage(browser, { width: w, height: h });
        const key = `${browserName}-${w}x${h}`;
        report[key] = {};
        for (const phaseName of ["before", "after"]) {
          const phase = PHASES[phaseName];
          const byBlur = {};
          for (const blur of [0, 32]) {
            await apply(page, phase, blur);
            const { styles, ui, open } = await measure(page);
            const tag = `${key}-${phaseName}-blur${blur}`;
            fs.writeFileSync(path.join(OUT, `${tag}-ui.png`), ui);
            const openRaw = await raw(open);
            const crop = await sharp(open)
              .extract({
                left: Math.floor(w * 0.45),
                top: Math.floor(h * 0.15),
                width: 240,
                height: 160,
              })
              .png()
              .toBuffer();
            fs.writeFileSync(path.join(OUT, `${tag}-open.png`), crop);
            const right = meanLuma(openRaw.data, openRaw.width, openRaw.height, w - 10, 40, w, 200);
            const inner = meanLuma(openRaw.data, openRaw.width, openRaw.height, w - 80, 40, w - 20, 200);
            const top = meanLuma(openRaw.data, openRaw.width, openRaw.height, 400, 0, 700, 10);
            const below = meanLuma(openRaw.data, openRaw.width, openRaw.height, 400, 20, 700, 80);
            byBlur[blur] = {
              filter: styles.filter,
              panels: styles.panels,
              tex: +texOf(openRaw.data, openRaw.width, openRaw.height).toFixed(3),
              edge: {
                right: +right.toFixed(2),
                inner: +inner.toFixed(2),
                top: +top.toFixed(2),
                below: +below.toFixed(2),
                rightDelta: +(right - inner).toFixed(2),
                topDelta: +(top - below).toFixed(2),
              },
            };
          }
          const t0 = byBlur[0].tex;
          const t32 = byBlur[32].tex;
          report[key][phaseName] = {
            ...byBlur,
            texRatio: t0 ? +(t32 / t0).toFixed(4) : null,
            panelsEqual: JSON.stringify(byBlur[0].panels) === JSON.stringify(byBlur[32].panels),
          };
        }
        await ctx.close();
        console.log("done", key);
      }
    } finally {
      await browser.close();
    }
  }
  fs.writeFileSync(path.join(OUT, "metrics.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
