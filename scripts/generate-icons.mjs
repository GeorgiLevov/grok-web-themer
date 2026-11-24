import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const srcSvg = path.join(root, "assets", "icons", "icon.svg");
const outDir = path.join(root, "assets", "icons");
const sizes = [16, 32, 48, 128];

async function main() {
  const svg = fs.readFileSync(srcSvg);
  fs.mkdirSync(outDir, { recursive: true });
  for (const size of sizes) {
    const out = path.join(outDir, `icon-${size}.png`);
    await sharp(svg).resize(size, size).png().toFile(out);
    console.log(`Wrote ${out}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});