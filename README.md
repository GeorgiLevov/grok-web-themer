# grok-rainy-glass-web-theme

Zen Browser, Firefox, Chrome, and Edge Manifest V3 extension that skins [grok.com](https://grok.com) with a dark rainy-glass look: static droplet texture, frosted panels, and high-contrast type.

Zen and Firefox are the primary targets. Chromium browsers use the same codebase.

## Load temporary add-on (Zen or Firefox)

1. Clone this repository and check out the branch you want to test.
2. Open `about:debugging#/runtime/this-firefox` in Zen or Firefox.
3. Click **Load Temporary Add-on…**.
4. Select `manifest.json` in the repository root.

The add-on stays loaded until you remove it or restart the browser.

A permanent install needs a Mozilla (AMO) signed `.xpi`. An unsigned `.xpi` from disk needs Firefox Developer Edition, Nightly, or ESR with `xpinstall.signatures.required` set to `false` in `about:config`, per [Mozilla extension workshop](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/).

**Zen and unsigned permanent XPI:** Zen inherits Firefox signature rules. Temporary loading via `about:debugging` is the supported dev path ([Extension Workshop](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/)). Whether Zen honors `xpinstall.signatures.required=false` for **Install Add-on From File** is **unverified** here — community reports conflict ([zen-browser/desktop#138](https://github.com/zen-browser/desktop/issues/138), [discussion #8961](https://github.com/zen-browser/desktop/discussions/8961)).

## Load unpacked (Chrome)

1. Clone this repository and check out the branch you want to test.
2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked**.
5. Choose the repository root folder (the folder that contains `manifest.json`).

Chrome may log a warning about unknown `browser_specific_settings.gecko` keys. Loading must still succeed.

## Load unpacked (Microsoft Edge)

1. Clone this repository and check out the branch you want to test.
2. Open `edge://extensions`.
3. Turn on **Developer mode** (left sidebar).
4. Click **Load unpacked**.
5. Choose the repository root folder (the folder that contains `manifest.json`).

## Visual reference

See [docs/reference-rainy-glass-ui.jpg](docs/reference-rainy-glass-ui.jpg) for the target mood board.

Fixture screenshots: [docs/fixture-chrome.png](docs/fixture-chrome.png), [docs/fixture-firefox.png](docs/fixture-firefox.png). These pages do not load the real extension; the owner checks the live `moz-extension://` texture in Zen.

## Popup settings (PR 2)

Click the extension toolbar icon to open the popup. Controls persist in `storage.sync` and apply live on grok.com tabs without reload.

| Key | Range | Default | Meaning |
|-----|-------|---------|---------|
| `wgEnabled` | on/off | on | Master theme toggle |
| `wgDensity` | 0.5–2 | 1 | Base cover opacity below 1; mirrored cover layer above 1 |
| `wgBlur` | 8–32 px | 16 | Panel backdrop blur (8 px floor for contrast) |
| `wgDarkness` | 0–1 | 0.72 | Panel tint strength |

Turning the theme off clears all six `--wg-*` inline variables on `<html>` and sets `data-wg-enabled="false"`. The last enabled state is cached in grok.com `localStorage` as `grok-rainy-glass:enabled` so `document_start` can skip the theme flash when off.

CSS custom properties on the page:

| Variable | Default | Meaning |
|----------|---------|---------|
| `--wg-enabled` | `1` | `0` disables visual tokens (with `data-wg-enabled`) |
| `--wg-density` | `1` | Droplet layer scale |
| `--wg-blur` | `16px` | Panel backdrop blur |
| `--wg-darkness` | `0.72` | Panel tint strength |

## Local checks

```bash
npm install
npm run checks
npm run test:fixture-browsers   # writes docs/fixture-chrome.png and docs/fixture-firefox.png
npm run test:popup-screenshots  # popup, density, and art-default screenshots
npm run measure:texture-bright  # refresh src/texture-bright.json from assets/rainy-glass.webp
npm run generate:icons          # optional regen from icon.svg (final PNGs are designer-provided)
```

## Desktop app feasibility

See [docs/desktop-feasibility.md](docs/desktop-feasibility.md). Future exploration only; the browser extension is the main focus.