/**
 * Build Firefox (AMO) and Edge store zip packages from runtime-referenced files only.
 * Local only — no network calls.
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");

const PACKAGE_DENY = new Set(["src/theme-math.mjs", "src/texture-bright.json"]);

/** @param {string} name */
function isDotPathSegment(name) {
  return name.startsWith(".");
}

/**
 * @param {string} dirAbs
 * @param {string} relPrefix
 * @param {string[]} out
 */
export function walkDir(dirAbs, relPrefix, out) {
  for (const name of fs.readdirSync(dirAbs).sort()) {
    if (isDotPathSegment(name)) {
      continue;
    }
    const abs = path.join(dirAbs, name);
    const rel = `${relPrefix}/${name}`;
    const st = fs.statSync(abs);
    if (st.isDirectory()) {
      walkDir(abs, rel, out);
    } else if (st.isFile()) {
      out.push(rel);
    }
  }
}

/**
 * @param {string} manifestPath absolute
 * @param {string} repoRoot
 * @returns {Set<string>} POSIX relative paths
 */
function pathsFromManifest(manifestPath, repoRoot) {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const paths = new Set(["manifest.json"]);

  for (const p of Object.values(manifest.icons || {})) {
    paths.add(p);
  }
  for (const p of Object.values(manifest.action?.default_icon || {})) {
    paths.add(p);
  }
  if (manifest.action?.default_popup) {
    paths.add(manifest.action.default_popup);
  }
  for (const entry of manifest.content_scripts || []) {
    for (const p of entry.js || []) {
      paths.add(p);
    }
    for (const p of entry.css || []) {
      paths.add(p);
    }
  }
  for (const block of manifest.web_accessible_resources || []) {
    for (const p of block.resources || []) {
      paths.add(p);
    }
  }
  if (manifest.background?.service_worker) {
    paths.add(manifest.background.service_worker);
  }
  for (const script of manifest.background?.scripts || []) {
    paths.add(script);
  }

  const queue = [...paths];
  while (queue.length) {
    const rel = queue.pop();
    const abs = path.join(repoRoot, rel);
    if (!fs.existsSync(abs)) {
      throw new Error(`Manifest references missing file: ${rel}`);
    }
    if (rel.endsWith(".html")) {
      for (const linked of pathsFromHtml(abs, repoRoot)) {
        if (!paths.has(linked)) {
          paths.add(linked);
          queue.push(linked);
        }
      }
    }
    if (rel.endsWith(".js")) {
      const text = fs.readFileSync(abs, "utf8");
      for (const match of text.matchAll(/importScripts\(\s*["']([^"']+)["']\s*\)/g)) {
        const imported = path.resolve(path.dirname(abs), match[1]);
        const linked = path.relative(repoRoot, imported).replace(/\\/g, "/");
        if (!paths.has(linked)) {
          paths.add(linked);
          queue.push(linked);
        }
      }
      for (const match of text.matchAll(/\.getURL\(\s*["']([^"']+)["']\s*\)/g)) {
        const ref = match[1];
        if (!ref || ref.includes("..") || ref.startsWith("/")) continue;
        const linked = path.normalize(ref).replace(/\\/g, "/");
        if (paths.has(linked) || !fs.existsSync(path.join(repoRoot, linked))) continue;
        paths.add(linked);
        queue.push(linked);
      }
    }
  }

  return paths;
}

/**
 * @param {string} htmlAbs
 * @param {string} repoRoot
 * @returns {string[]}
 */
function pathsFromHtml(htmlAbs, repoRoot) {
  const html = fs.readFileSync(htmlAbs, "utf8");
  const htmlDir = path.dirname(htmlAbs);
  const found = [];
  for (const m of html.matchAll(/(?:src|href)=["']([^"']+)["']/g)) {
    const ref = m[1];
    if (/^(?:https?:|\/\/|#)/.test(ref)) {
      continue;
    }
    const abs = path.resolve(htmlDir, ref);
    const rel = path.relative(repoRoot, abs).replace(/\\/g, "/");
    if (rel.startsWith("..")) {
      throw new Error(`Popup link escapes package root: ${ref} in ${htmlAbs}`);
    }
    found.push(rel);
  }
  return found;
}

/** @returns {string[]} paths relative to repo root, POSIX slashes */
export function collectRuntimeRelativePaths(repoRoot = root) {
  const manifestPath = path.join(repoRoot, "manifest.json");
  const paths = pathsFromManifest(manifestPath, repoRoot);
  const localesDir = path.join(repoRoot, "_locales");
  if (fs.existsSync(localesDir)) {
    const localeFiles = [];
    walkDir(localesDir, "_locales", localeFiles);
    for (const rel of localeFiles) {
      paths.add(rel);
    }
  }
  const list = [...paths].filter((p) => !PACKAGE_DENY.has(p)).sort();
  for (const denied of PACKAGE_DENY) {
    if (paths.has(denied)) {
      throw new Error(`Runtime collector must exclude package deny-list: ${denied}`);
    }
  }
  for (const rel of list) {
    if (!fs.existsSync(path.join(repoRoot, rel))) {
      throw new Error(`Missing runtime file: ${rel}`);
    }
  }
  return list;
}

/** @deprecated alias for tests */
export const collectAllowlistedRelativePaths = collectRuntimeRelativePaths;

/**
 * @param {string} rel POSIX relative path
 * @param {string} [repoRoot]
 */
export function isPathAllowlisted(rel, repoRoot = root) {
  const norm = rel.replace(/\\/g, "/").replace(/^\.\//, "");
  if (PACKAGE_DENY.has(norm)) {
    return false;
  }
  if (norm.split("/").some(isDotPathSegment)) {
    return false;
  }
  const allowed = new Set(collectRuntimeRelativePaths(repoRoot));
  return allowed.has(norm);
}

function copyTree(repoRoot, relPaths, destRoot) {
  for (const rel of relPaths) {
    const from = path.join(repoRoot, rel);
    const to = path.join(destRoot, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  }
}

function webExtBuild(stagingDir, artifactsDir, zipName) {
  const webExtJs = path.join(root, "node_modules", "web-ext", "bin", "web-ext.js");
  execFileSync(
    process.execPath,
    [
      webExtJs,
      "build",
      "--source-dir",
      stagingDir,
      "--artifacts-dir",
      artifactsDir,
      "--filename",
      zipName,
      "--overwrite-dest",
      "--no-input",
    ],
    { cwd: root, stdio: "inherit" }
  );
}

/**
 * @returns {{ version: string, firefoxZip: string, edgeZip: string, files: string[] }}
 */
export function packageExtension(repoRoot = root) {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(repoRoot, "manifest.json"), "utf8")
  );
  const version = manifest.version;
  const relPaths = collectRuntimeRelativePaths(repoRoot);
  const distDir = path.join(repoRoot, "dist");
  fs.mkdirSync(distDir, { recursive: true });

  const firefoxName = `grok-web-themer-firefox-${version}.zip`;
  const edgeName = `grok-web-themer-edge-${version}.zip`;
  const firefoxZip = path.join(distDir, firefoxName);
  const edgeZip = path.join(distDir, edgeName);

  const firefoxStaging = fs.mkdtempSync(path.join(os.tmpdir(), "wg-ff-stage-"));
  const edgeStaging = fs.mkdtempSync(path.join(os.tmpdir(), "wg-edge-stage-"));

  try {
    copyTree(repoRoot, relPaths, firefoxStaging);
    webExtBuild(firefoxStaging, distDir, firefoxName);

    copyTree(repoRoot, relPaths, edgeStaging);
    const edgeManifestPath = path.join(edgeStaging, "manifest.json");
    const edgeManifest = JSON.parse(fs.readFileSync(edgeManifestPath, "utf8"));
    delete edgeManifest.browser_specific_settings;
    const scripts = edgeManifest.background?.scripts || [];
    const worker = scripts.includes("src/background.js")
      ? "src/background.js"
      : edgeManifest.background?.service_worker || scripts[0];
    if (worker) {
      edgeManifest.background = { service_worker: worker };
    }
    fs.writeFileSync(edgeManifestPath, `${JSON.stringify(edgeManifest, null, 2)}\n`);
    webExtBuild(edgeStaging, distDir, edgeName);
  } finally {
    fs.rmSync(firefoxStaging, { recursive: true, force: true });
    fs.rmSync(edgeStaging, { recursive: true, force: true });
  }

  if (!fs.existsSync(firefoxZip)) {
    throw new Error(`Firefox package missing: ${firefoxZip}`);
  }
  if (!fs.existsSync(edgeZip)) {
    throw new Error(`Edge package missing: ${edgeZip}`);
  }

  return { version, firefoxZip, edgeZip, files: relPaths };
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const result = packageExtension();
  console.log(`Packaged Firefox: ${result.firefoxZip}`);
  console.log(`Packaged Edge: ${result.edgeZip}`);
  console.log(`${result.files.length} runtime files`);
}