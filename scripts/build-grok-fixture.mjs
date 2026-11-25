import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const outDir = path.join(root, "test", "fixtures");
const outFile = path.join(outDir, "grok-live-shell.html");

const STRIP_PATTERNS = [
  [/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ""],
  [/sentry-public_key=[^,]+/gi, "sentry-public_key=REDACTED"],
  [/sentry-trace_id=[^,]+/gi, "sentry-trace_id=REDACTED"],
  [/nonce="[^"]+"/gi, 'nonce="REDACTED"'],
];

function sanitize(html) {
  let out = html;
  for (const [re, rep] of STRIP_PATTERNS) {
    out = out.replace(re, rep);
  }
  return out;
}

function extractSidebarChunk(html) {
  const idx = html.indexOf("sidebar-wrapper");
  if (idx < 0) {
    return "";
  }
  const start = html.lastIndexOf("<", idx);
  return html.slice(start, start + 6000);
}

function extractMainChunk(html) {
  const idx = html.indexOf('role="main"');
  if (idx < 0) {
    return "";
  }
  const start = html.lastIndexOf("<", idx);
  return html.slice(start, start + 6000);
}

async function fetchShell() {
  const res = await fetch("https://grok.com/", {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; wg-fixture/1.0)" },
  });
  if (!res.ok) {
    throw new Error(`fetch grok.com failed: ${res.status}`);
  }
  const raw = await res.text();
  const html = sanitize(raw);
  const sidebar = extractSidebarChunk(html);
  const main = extractMainChunk(html);
  fs.mkdirSync(outDir, { recursive: true });

  const wrapped = `<!DOCTYPE html>
<html lang="en" data-wg-enabled="true" class="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>grok-live-shell fixture</title>
  <link rel="stylesheet" href="../../src/rainy-glass.css" />
  <link rel="stylesheet" href="../../src/selectors.css" />
  <style>
    body { margin: 0; min-height: 100vh; display: flex; background: #111; color: #eee; font-family: system-ui, sans-serif; }
    .fixture-layout { display: flex; width: 100%; min-height: 100vh; }
  </style>
</head>
<body>
  <div class="fixture-layout" role="application">
    ${sidebar || '<div class="group/sidebar-wrapper flex flex-col h-svh w-[280px]"><nav aria-label="Primary"><a href="#">New chat</a></nav></div>'}
    ${main || '<div role="main" class="flex-1 flex flex-col justify-end"><h1>What is on the agenda today?</h1></div>'}
    <footer style="position:fixed;bottom:24px;left:50%;transform:translateX(-50%);width:min(720px,90vw);">
      <form role="search">
        <div class="bg-surface-base rounded-full px-4 py-3">
          <div role="textbox" contenteditable="true" aria-label="Message Grok" class="tiptap ProseMirror" style="min-height:24px;color:#f0f0f0;">Ask, Imagine, build anything...</div>
        </div>
      </form>
    </footer>
  </div>
</body>
</html>`;

  fs.writeFileSync(outFile, wrapped);
  console.log(
    `Wrote ${outFile} (${wrapped.length} bytes, sidebar=${Boolean(sidebar)}, main=${Boolean(main)})`
  );
}

fetchShell().catch((err) => {
  console.error(err);
  process.exit(1);
});