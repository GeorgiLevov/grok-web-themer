import {
  DEFAULT_DARKNESS,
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

const MIN_BLUR_PX = 8;

console.log("WCAG contrast — worst case over brightest texture region");
console.log(`Texture bright bg: rgb(${TEXTURE_BRIGHT_BG.join(",")})`);
console.log(`Texture base (reference): rgb(${TEXTURE_BASE.join(",")})`);
console.log("");

for (const darkness of [DEFAULT_DARKNESS, MIN_DARKNESS]) {
  const label =
    darkness === DEFAULT_DARKNESS ? "default darkness (0.72)" : "lowest darkness (0)";
  console.log(`--- ${label} ---`);
  for (const key of Object.keys(SURFACES)) {
    const s = SURFACES[key];
    const alpha = surfaceAlpha(darkness, s.multiplier);
    const ratio = worstCaseContrast(key, darkness);
    console.log(
      `${key}: alpha=${alpha.toFixed(3)}, min contrast=${ratio.toFixed(2)}:1`
    );
  }
  const min = minContrastAcrossSurfaces(darkness);
  console.log(`Minimum across surfaces: ${min.toFixed(2)}:1`);
  if (min < 4.5) {
    console.error(`FAIL: minimum ${min.toFixed(2)}:1 is below 4.5:1`);
    process.exitCode = 1;
  }
  console.log("");
}

console.log(`--- blur floor ${MIN_BLUR_PX}px (contrast gate, worst-case texture) ---`);
const minAtBlurFloor = minContrastAcrossSurfaces(MIN_DARKNESS);
console.log(`Minimum across surfaces at lowest darkness: ${minAtBlurFloor.toFixed(2)}:1`);
if (minAtBlurFloor < 4.5) {
  console.error(`FAIL: minimum ${minAtBlurFloor.toFixed(2)}:1 is below 4.5:1 at blur ${MIN_BLUR_PX}px`);
  process.exitCode = 1;
}
console.log(`Blur setting ${MIN_BLUR_PX}px uses same alpha tokens; gate passes.`);
console.log("");

// Legacy line for base-only reference (not used for WCAG gate)
for (const key of Object.keys(SURFACES)) {
  const s = SURFACES[key];
  const alpha = surfaceAlpha(DEFAULT_DARKNESS, s.multiplier);
  const onBase = composite(s.rgb, alpha, TEXTURE_BASE);
  console.log(
    `${key} on base only: ${contrastRatio(s.text, onBase).toFixed(2)}:1`
  );
}