/**
 * Run web-ext lint on the Firefox store zip (unpacked to a temp dir).
 * Exits non-zero unless errors and warnings are both 0.
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");

function findFirefoxZip(distDir) {
  const names = fs.readdirSync(distDir).filter(
    (n) => n.startsWith("grok-rainy-glass-web-theme-firefox-") && n.endsWith(".zip")
  );
  if (names.length !== 1) {
    throw new Error(`Expected one Firefox zip in ${distDir}, found: ${names.join(", ") || "none"}`);
  }
  return path.join(distDir, names[0]);
}

function unzipTo(zipPath, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  execFileSync("unzip", ["-q", "-o", zipPath, "-d", destDir], { stdio: "pipe" });
}

function main() {
  const distDir = path.join(root, "dist");
  if (!fs.existsSync(distDir)) {
    throw new Error("dist/ missing — run npm run package first");
  }
  const zipPath = findFirefoxZip(distDir);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wg-lint-zip-"));
  try {
    unzipTo(zipPath, tmpDir);
    const webExtBin = path.join(root, "node_modules", ".bin", "web-ext");
    const raw = execFileSync(
      webExtBin,
      ["lint", "--source-dir", tmpDir, "--output", "json", "--warnings-as-errors", "--self-hosted", "--no-input"],
      { cwd: root, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }
    );
    const data = JSON.parse(raw);
    const summary = data.summary || data.metadata?.summary || {};
    const errors = summary.errors ?? summary.errorCount ?? 0;
    const warnings = summary.warnings ?? summary.warningCount ?? 0;
    console.log(`web-ext lint (Firefox zip): ${errors} errors, ${warnings} warnings`);
    if (errors !== 0 || warnings !== 0) {
      if (data.text) {
        console.error(data.text);
      } else {
        console.error(JSON.stringify(data, null, 2));
      }
      process.exit(1);
    }
    console.log("lint:zip passed");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();