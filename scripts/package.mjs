/**
 * Build Firefox (AMO) and Edge store zip packages from an allowlisted file set.
 * Local only — no network calls.
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");

/** @returns {string[]} paths relative to repo root, POSIX slashes */
export function collectAllowlistedRelativePaths(repoRoot = root) {
  const files = ["manifest.json"];

  for (const dir of ["src", "popup"]) {
    const abs = path.join(repoRoot, dir);
    if (!fs.existsSync(abs)) {
      throw new Error(`Missing allowlisted directory: ${dir}/`);
    }
    walkDir(abs, dir, files);
  }

  const webp = "assets/wet-glass.webp";
  if (!fs.existsSync(path.join(repoRoot, webp))) {
    throw new Error(`Missing allowlisted file: ${webp}`);
  }
  files.push(webp);

  const iconsDir = path.join(repoRoot, "assets/icons");
  for (const name of fs.readdirSync(iconsDir).sort()) {
    if (name.endsWith(".png")) {
      files.push(`assets/icons/${name}`);
    }
  }

  return files.sort();
}

/**
 * @param {string} rel POSIX relative path
 */
export function isPathAllowlisted(rel) {
  const norm = rel.replace(/\\/g, "/").replace(/^\.\//, "");
  if (norm === "manifest.json") {
    return true;
  }
  if (norm.startsWith("src/")) {
    return true;
  }
  if (norm.startsWith("popup/")) {
    return true;
  }
  if (norm === "assets/wet-glass.webp") {
    return true;
  }
  if (/^assets\/icons\/[^/]+\.png$/.test(norm)) {
    return true;
  }
  return false;
}

/** @param {string} dirAbs @param {string} relPrefix @param {string[]} out */
function walkDir(dirAbs, relPrefix, out) {
  for (const name of fs.readdirSync(dirAbs).sort()) {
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

function copyTree(repoRoot, relPaths, destRoot) {
  for (const rel of relPaths) {
    const from = path.join(repoRoot, rel);
    const to = path.join(destRoot, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  }
}

function zipDirectory(sourceDir, zipPath) {
  const parent = path.dirname(zipPath);
  fs.mkdirSync(parent, { recursive: true });
  if (fs.existsSync(zipPath)) {
    fs.unlinkSync(zipPath);
  }
  execFileSync("zip", ["-r", "-q", zipPath, "."], { cwd: sourceDir, stdio: "pipe" });
}

function webExtBuild(stagingDir, artifactsDir, zipName) {
  const webExtBin = path.join(root, "node_modules", ".bin", "web-ext");
  execFileSync(
    webExtBin,
    [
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
  const relPaths = collectAllowlistedRelativePaths(repoRoot);
  const distDir = path.join(repoRoot, "dist");
  fs.mkdirSync(distDir, { recursive: true });

  const firefoxName = `grok-wet-glass-firefox-${version}.zip`;
  const edgeName = `grok-wet-glass-edge-${version}.zip`;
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
    fs.writeFileSync(edgeManifestPath, `${JSON.stringify(edgeManifest, null, 2)}\n`);

    zipDirectory(edgeStaging, edgeZip);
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
  console.log(`${result.files.length} allowlisted files`);
}