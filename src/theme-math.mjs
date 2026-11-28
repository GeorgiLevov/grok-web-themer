/**
 * Shared panel alpha, rain brightness, and contrast math for CSS and tests.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const textureBright = JSON.parse(
  fs.readFileSync(path.join(__dirname, "texture-bright.json"), "utf8")
);

export const DEFAULT_DARKNESS = 0;
export const MIN_DARKNESS = 0;
export const MAX_DARKNESS = 1;
export const PANEL_ALPHA_BASE = 0.728;

/** @param {number} darkness v2 slider 0..1 */
export function alphaScale(darkness) {
  const raw = 0.728 + 0.222 * darkness;
  return Math.min(0.95, Math.max(0.45, raw));
}

/** Black overlay. New 0 is alpha 0.5 (old darkness 1). New 1 is alpha 0.75. */
export function rainOverlayAlpha(darkness) {
  const d = Math.min(MAX_DARKNESS, Math.max(MIN_DARKNESS, Number(darkness) || 0));
  return 0.5 + 0.25 * d;
}

/** @deprecated v1 filter brightness (migration reference). */
export function rainBrightness(darkness) {
  return 0.75 - 0.25 * darkness;
}

/** Legacy v1 brightness for migration tests. */
export function rainBrightnessV1(darkness) {
  return 0.75 + 0.25 * (1 - darkness);
}

/**
 * v1 → v2 darkness migration (mirrors src/settings.js).
 * @param {number} oldDarkness
 */
export function migrateDarknessOldToNew(oldDarkness) {
  const n = Number(oldDarkness);
  if (!Number.isFinite(n)) {
    return DEFAULT_DARKNESS;
  }
  if (n < 1) {
    return 0;
  }
  return Math.min(MAX_DARKNESS, Math.max(MIN_DARKNESS, n - 1));
}

export const SURFACES = {
  sidebar: { rgb: [18, 20, 26], text: [245, 245, 245], multiplier: 0.97 },
  assistant: { rgb: [22, 24, 32], text: [245, 245, 245], multiplier: 1.02 },
  user: { rgb: [26, 28, 36], text: [245, 245, 245], multiplier: 1.05 },
  composer: { rgb: [16, 18, 24], text: [245, 245, 245], multiplier: 1.08 },
  suggestion: { rgb: [20, 22, 28], text: [232, 234, 237], multiplier: 0.95 },
};

/** 99.9th-percentile brightest pixel on rain-texture.webp after 8px blur (see scripts/measure-texture-bright.mjs). */
export const TEXTURE_BRIGHT_BG = textureBright.rgb;

export const TEXTURE_BASE = [11, 13, 18];

export function surfaceAlpha(darkness, multiplier) {
  return alphaScale(darkness) * multiplier;
}

export function composite(fgRgb, fgAlpha, bgRgb) {
  return fgRgb.map((c, i) => Math.round(c * fgAlpha + bgRgb[i] * (1 - fgAlpha)));
}

export function luminance(rgb) {
  const [r, g, b] = rgb.map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(fg, bg) {
  const l1 = luminance(fg);
  const l2 = luminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Worst-case readable text: panel over brightest texture pixel, then text on that.
 */
export function worstCaseContrast(surfaceKey, darkness) {
  const s = SURFACES[surfaceKey];
  const alpha = surfaceAlpha(darkness, s.multiplier);
  const afterTexture = composite(s.rgb, alpha, TEXTURE_BRIGHT_BG);
  return contrastRatio(s.text, afterTexture);
}

export function minContrastAcrossSurfaces(darkness) {
  return Math.min(
    ...Object.keys(SURFACES).map((k) => worstCaseContrast(k, darkness))
  );
}