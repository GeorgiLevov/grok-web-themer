/**
 * Finds the 99.9th-percentile brightest RGB after an 8px blur on assets/rain-texture.webp.
 * Writes src/texture-bright.json for the contrast gate.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const texturePath = path.join(root, "assets", "rain-texture.webp");
const outPath = path.join(root, "src", "texture-bright.json");
const BLUR_SIGMA = 8;

function pixelLuminance(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

async function main() {
  const { data, info } = await sharp(texturePath)
    .blur(BLUR_SIGMA)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const pixels = [];
  const ch = info.channels;
  for (let i = 0; i < data.length; i += ch) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    pixels.push({ r, g, b, l: pixelLuminance(r, g, b) });
  }
  pixels.sort((a, b) => a.l - b.l);
  const idx = Math.min(
    pixels.length - 1,
    Math.floor(pixels.length * 0.999)
  );
  const pick = pixels[idx];
  const rgb = [pick.r, pick.g, pick.b];
  const payload = {
    rgb,
    percentile: 99.9,
    blurSigma: BLUR_SIGMA,
    source: "assets/rain-texture.webp",
    measuredAt: new Date().toISOString().slice(0, 10),
  };
  fs.writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`);
  console.log(
    `TEXTURE_BRIGHT_BG (99.9th pct after ${BLUR_SIGMA}px blur): rgb(${rgb.join(", ")})`
  );
  console.log(`Wrote ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});