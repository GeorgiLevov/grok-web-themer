/**
 * WCAG 2.x contrast for text on composited glass panels over the dark base.
 */

function luminance(rgb) {
  const [r, g, b] = rgb.map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(fg, bg) {
  const l1 = luminance(fg);
  const l2 = luminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function composite(fgRgb, fgAlpha, bgRgb) {
  return fgRgb.map((c, i) => Math.round(c * fgAlpha + bgRgb[i] * (1 - fgAlpha)));
}

const base = [11, 13, 18];
const panels = [
  {
    name: "assistant bubble (#ececec on glass)",
    text: [236, 236, 236],
    panel: [24, 26, 34],
    alpha: 0.66 * 0.72,
  },
  {
    name: "user bubble (#f5f5f5 on glass)",
    text: [245, 245, 245],
    panel: [28, 30, 38],
    alpha: 0.68 * 0.72,
  },
  {
    name: "sidebar chrome (#e8eaed)",
    text: [232, 234, 237],
    panel: [22, 24, 30],
    alpha: 0.62 * 0.72,
  },
];

for (const p of panels) {
  const effective = composite(p.panel, p.alpha, base);
  const ratio = contrast(p.text, effective);
  console.log(`${p.name}: ${ratio.toFixed(2)}:1 (effective bg rgb ${effective.join(",")})`);
}