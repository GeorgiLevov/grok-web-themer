"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const messagesPath = path.join(root, "_locales", "en", "messages.json");
const messages = JSON.parse(fs.readFileSync(messagesPath, "utf8"));

function walk(dir, out) {
  if (!fs.existsSync(dir)) {
    return;
  }
  for (const name of fs.readdirSync(dir)) {
    const abs = path.join(dir, name);
    if (fs.statSync(abs).isDirectory()) {
      walk(abs, out);
    } else if (/\.(js|html|css)$/.test(name)) {
      out.push(abs);
    }
  }
}

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\])\/\/.*$/gm, "$1");
}

/**
 * Non-text values that are allowed to stay in source.
 * Selectors, CSS properties, storage keys, paths, and booleans are not UI copy.
 */
function isNonText(value) {
  // Selectors, color functions, and CSS lengths are not labels.
  if (/[[\]>#*=]/.test(value) || value.includes(",") || value.includes("${")) return true;
  if (/^rgba?\(/.test(value)) return true;
  if (value.includes("/") || value.startsWith("--") || value.startsWith("url(")) return true;
  if (/^wg[A-Z]/.test(value) || value.startsWith("data-")) return true;
  if (/^(true|false|important|transparent|none|auto|fixed|stable|opaque|panel|viewport|shell|sync|style|class|filter|background|background-color|px)$/.test(value)) {
    return true;
  }
  return false;
}

function stringLiterals(src) {
  const out = [];
  const re = /(["'`])(?:\\.|(?!\1)[\s\S])*?\1/g;
  let m;
  while ((m = re.exec(src))) {
    out.push(m[0].slice(1, -1));
  }
  return out;
}

function testNoHardcodedUiStrings() {
  const files = [];
  walk(path.join(root, "src"), files);
  walk(path.join(root, "popup"), files);
  walk(path.join(root, "options"), files);

  const problems = [];
  for (const file of files) {
    const rel = path.relative(root, file);
    const raw = fs.readFileSync(file, "utf8");
    if (file.endsWith(".html")) {
      const withoutScripts = raw.replace(/<script[\s\S]*?<\/script>/gi, "");
      const text = withoutScripts.replace(/<[^>]+>/g, "\n");
      for (const line of text.split("\n")) {
        if (/[A-Za-z]/.test(line)) {
          problems.push(`${rel}: html text "${line.trim()}"`);
        }
      }
      const attr = /(?:^|\s)(?:title|aria-label|placeholder|alt)="([^"]*)"/g;
      let m;
      while ((m = attr.exec(withoutScripts))) {
        if (/[A-Za-z]/.test(m[1])) {
          problems.push(`${rel}: attribute "${m[1]}"`);
        }
      }
    }
    if (file.endsWith(".css")) {
      const contentValues = raw.match(/content\s*:\s*(["'][^"']*["'])/g) || [];
      for (const decl of contentValues) {
        const value = decl.replace(/content\s*:\s*/, "").replace(/^["']|["']$/g, "");
        if (/[A-Za-z]/.test(value)) {
          problems.push(`${rel}: css content "${value}"`);
        }
      }
    }
    if (file.endsWith(".js")) {
      for (const value of stringLiterals(stripComments(raw))) {
        if (/[A-Za-z]/.test(value) && /\s/.test(value) && !isNonText(value)) {
          problems.push(`${rel}: "${value}"`);
        }
      }
    }
  }
  assert.deepEqual(problems, [], `hard-coded UI strings:\n${problems.join("\n")}`);
}

function usedKeys() {
  const files = [path.join(root, "manifest.json")];
  walk(path.join(root, "src"), files);
  walk(path.join(root, "popup"), files);
  walk(path.join(root, "options"), files);
  const used = new Set();
  const patterns = [
    /__MSG_([A-Za-z0-9_]+)__/g,
    /data-i18n(?:-title|-aria-label)?="([A-Za-z0-9_]+)"/g,
    /(?:\bgetMessage|\bmessage)\(\s*["']([A-Za-z0-9_]+)["']/g,
  ];
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    for (const re of patterns) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) {
        used.add(m[1]);
      }
    }
  }
  return used;
}

function testLocaleKeysMatchUsage() {
  const used = usedKeys();
  const defined = new Set(Object.keys(messages));
  const missing = [...used].filter((key) => !defined.has(key)).sort();
  const unused = [...defined].filter((key) => !used.has(key)).sort();
  assert.deepEqual(missing, [], "keys used in code must exist in messages.json");
  assert.deepEqual(unused, [], "messages.json must not contain unused keys");
  for (const [key, entry] of Object.entries(messages)) {
    assert.equal(typeof entry.message, "string", `${key} message`);
    assert.equal(typeof entry.description, "string", `${key} description`);
    assert.ok(entry.description.length > 0, `${key} description`);
  }
}

testNoHardcodedUiStrings();
testLocaleKeysMatchUsage();
console.log("i18n.test.js: all checks passed");
