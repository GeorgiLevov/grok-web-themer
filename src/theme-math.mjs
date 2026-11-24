/**
 * Shared panel alpha and contrast math for CSS and tests.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const textureBright = JSON.parse(
  fs.readFileSync(path.join(__dirname, "texture-bright.json"), "utf8")
);

export const DEFAULT_DARKNESS = 0.72;
export const MIN_DARKNESS = 0;
export const PANEL_ALPHA_BASE = 0.65;

/** @param {number} darkness */
export function alphaScale(darkness) {
  const raw = 0.45 + 0.278 * darkness;
  return Math.min(0.85, Math.max(0.45, raw));
}

export const SURFACES = {
  sidebar: { rgb: [22, 24, 30], text: [232, 234, 237], multiplier: 0.969 },
  assistant: { rgb: [24, 26, 34], text: [236, 236, 236], multiplier: 1 },
  user: { rgb: [28, 30, 38], text: [245, 245, 245], multiplier: 1.031 },
  composer: { rgb: [20, 22, 28], text: [240, 240, 240], multiplier: 1.075 },
};

/** 99.9th-percentile brightest pixel on rainy-glass.webp after 8px blur (see scripts/measure-texture-bright.mjs). */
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