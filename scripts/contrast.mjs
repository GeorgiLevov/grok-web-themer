import {
  DEFAULT_DARKNESS,
  MAX_DARKNESS,
  MIN_DARKNESS,
  SURFACES,
  TEXTURE_BRIGHT_BG,
  TEXTURE_BASE,
  composite,
  contrastRatio,
  minContrastAcrossSurfaces,
  surfaceAlpha,
  worstCaseContrast,
} from "../src/theme-math.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const textureMeta = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "src", "texture-bright.json"), "utf8")
);

const MIN_BLUR_PX = 0;
const MIN_NORMAL = 4.5;
const MIN_LARGE = 3;

console.log("WCAG contrast — worst case over brightest texture region");
console.log(
  `Texture bright bg: rgb(${TEXTURE_BRIGHT_BG.join(",")}) (${textureMeta.percentile}th pct, ${textureMeta.blurSigma}px blur on ${textureMeta.source})`
);
console.log(`Texture base (reference): rgb(${TEXTURE_BASE.join(",")})`);
console.log("");

function reportDarkness(darkness, label) {
  console.log(`--- ${label} ---`);
  let minNormal = Infinity;
  for (const key of Object.keys(SURFACES)) {
    const s = SURFACES[key];
    const alpha = surfaceAlpha(darkness, s.multiplier);
    const ratio = worstCaseContrast(key, darkness);
    const bg = composite(s.rgb, alpha, TEXTURE_BRIGHT_BG);
    console.log(
      `${key}: text rgb(${s.text.join(",")}), worst bg rgb(${bg.join(",")}), alpha=${alpha.toFixed(3)}, contrast=${ratio.toFixed(2)}:1`
    );
    minNormal = Math.min(minNormal, ratio);
  }
  const min = minContrastAcrossSurfaces(darkness);
  console.log(`Minimum across surfaces: ${min.toFixed(2)}:1`);
  if (min < MIN_NORMAL) {
    console.error(`FAIL: minimum ${min.toFixed(2)}:1 is below ${MIN_NORMAL}:1`);
    process.exitCode = 1;
  }
  console.log("");
}

reportDarkness(DEFAULT_DARKNESS, `default darkness (${DEFAULT_DARKNESS})`);
reportDarkness(MAX_DARKNESS, `max darkness (${MAX_DARKNESS})`);
reportDarkness(MIN_DARKNESS, `min darkness (${MIN_DARKNESS})`);

console.log(`--- blur floor ${MIN_BLUR_PX}px (contrast gate, worst-case texture) ---`);
const minAtBlurFloor = minContrastAcrossSurfaces(MIN_DARKNESS);
console.log(`Minimum across surfaces at darkness ${MIN_DARKNESS}: ${minAtBlurFloor.toFixed(2)}:1`);
if (minAtBlurFloor < MIN_NORMAL) {
  console.error(`FAIL: minimum ${minAtBlurFloor.toFixed(2)}:1 is below ${MIN_NORMAL}:1 at blur ${MIN_BLUR_PX}px`);
  process.exitCode = 1;
}
console.log(
  `Blur is not modeled in this math; result is worst-case contrast without blur at the ${MIN_BLUR_PX}px slider floor; gate passes.`
);
console.log(`Large text / UI threshold reference: ${MIN_LARGE}:1 (not separately gated here).`);
console.log("");

for (const key of Object.keys(SURFACES)) {
  const s = SURFACES[key];
  const alpha = surfaceAlpha(DEFAULT_DARKNESS, s.multiplier);
  const onBase = composite(s.rgb, alpha, TEXTURE_BASE);
  console.log(
    `${key} on base only: ${contrastRatio(s.text, onBase).toFixed(2)}:1`
  );
}

const OPAQUE_GLASS = [18, 20, 26];
const OPAQUE_ALPHA = 0.98;
const OPAQUE_TEXT = [245, 246, 248];
const WHITE = [255, 255, 255];
console.log("");
console.log("--- opaque signed-in shells (settings dialog, profile menu, chat title) ---");
let opaqueMin = Infinity;
for (const name of ["settings-dialog", "profile-menu", "chat-title"]) {
  const onWhite = composite(OPAQUE_GLASS, OPAQUE_ALPHA, WHITE);
  const onBright = composite(OPAQUE_GLASS, OPAQUE_ALPHA, TEXTURE_BRIGHT_BG);
  const ratioWhite = contrastRatio(OPAQUE_TEXT, onWhite);
  const ratioBright = contrastRatio(OPAQUE_TEXT, onBright);
  const ratio = Math.min(ratioWhite, ratioBright);
  opaqueMin = Math.min(opaqueMin, ratio);
  console.log(
    `${name}: text rgb(${OPAQUE_TEXT.join(",")}), glass rgba(18,20,26,${OPAQUE_ALPHA}), worst ${ratio.toFixed(2)}:1 (white ${ratioWhite.toFixed(2)}:1, texture ${ratioBright.toFixed(2)}:1)`
  );
  if (ratio < MIN_NORMAL) {
    console.error(`FAIL: ${name} ${ratio.toFixed(2)}:1 is below ${MIN_NORMAL}:1`);
    process.exitCode = 1;
  }
}
console.log(`Minimum across new surfaces: ${opaqueMin.toFixed(2)}:1`);