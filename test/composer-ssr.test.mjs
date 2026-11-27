// POP-14: before hydration grok.com renders the composer as form[data-composer] with a <textarea>
// (no role=textbox). It must get the same glass as the hydrated composer on the first frame.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const css = fs.readFileSync(path.join(ROOT, "src", "rain-skin.css"), "utf8") + fs.readFileSync(path.join(ROOT, "src", "selectors.css"), "utf8");
// Markup from real grok.com with page scripts blocked (2026-11-27, guest home), classes removed.
const form = (field) => `<form data-composer="" data-composer-surface="true" data-composer-layout="inline" data-composer-variant="default" style="background-color: rgb(254, 254, 252)"><div><div data-composer-surface="true" data-composer-field=""><div>${field}</div></div></div></form>`;
const SSR = form('<textarea dir="auto" placeholder="Ask, create images, or build anything…" aria-label="Ask Grok anything" rows="1"></textarea>');
const HYD = form('<div data-testid="chat-input"><div contenteditable="true" role="textbox" aria-label="Message Grok"><p><br></p></div></div>');
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true });
try {
  const page = await browser.newPage();
  const read = async (body) => { await page.setContent(`<!DOCTYPE html><html data-wg-enabled="true" style="--wg-alpha-scale:0.62;--wg-panel-blur:0px"><body>${body}</body></html>`); await page.addStyleTag({ content: css });
    return page.evaluate(() => { const c = getComputedStyle(document.querySelector("form")); return { bg: c.backgroundColor, border: c.borderTopColor, text: getComputedStyle(document.querySelector("textarea, [role=textbox]")).color }; }); };
  const ssr = await read(SSR); const hyd = await read(HYD);
  console.log("composer-ssr", JSON.stringify({ ssr, hyd }));
  assert.equal(hyd.bg, "rgba(16, 18, 24, 0.42)");
  assert.equal(ssr.bg, hyd.bg, `pre-hydration composer bg ${ssr.bg} must equal hydrated ${hyd.bg}`);
  assert.equal(ssr.border, hyd.border);
  console.log("composer-ssr.test.mjs: pass");
} finally { await browser.close(); }
