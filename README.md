# Grok Web Themer

Firefox and Chromium theme for [grok.com](https://grok.com). Rain is the default skin. Custom backgrounds are planned (https://github.com/GeorgiLevov/grok-web-themer/issues/9).

<!-- Screenshot: docs/screenshot.png (to be added) -->

## Features

- Rain glass background texture on grok.com (frosted panels and high-contrast type)
- Toolbar popup with **Theme on** (master on/off)
- **Blur** — panel backdrop blur (8–32 px)
- **Darkness** — rain dimming (0 = former max; 1 = twice as dark)

Settings persist in browser sync storage and apply to open grok.com tabs without a full page reload.

## Install

### Firefox and Zen

- Firefox Add-ons listing: coming soon
- Temporary load: open `about:debugging`, choose **This Firefox**, click **Load Temporary Add-on**, and select `manifest.json` in this repository root. The add-on lasts until you remove it or restart the browser.

### Chromium (Chrome and Edge)

Enable **Developer mode** on the browser extensions page (`chrome://extensions` or `edge://extensions`), click **Load unpacked**, and select this repository root (the folder that contains `manifest.json`).

Store packages built by `npm run package` are zip archives under `dist/` for submission workflows. They contain only runtime extension files, not this README. Local unpacked loading uses the repository root, not the zip contents.

## How it works

On `https://grok.com/*`, content scripts at `document_start` inject `src/rain-skin.css` and `src/selectors.css`. A fixed full-viewport rain layer on `html::before` and a mirrored `::after` cover sit behind the app (fixed density). After hydration, high-specificity CSS makes grok.com shell layers translucent (blur and tint). `src/surface-guard.js` tags stable shell hooks on DOM changes; full opaque scans run at start, after `window` load, at +1s/+3s/+6s, on route change, and on resize (idle-scheduled), not on every chat mutation. `src/content.js` re-applies root `data-wg-enabled` and `--wg-*` if hydration clears them, and migrates legacy settings to schema v2 (darkness rescale, removes density). Scripts at `document_idle` read `storage.sync`, set CSS custom properties, and react to popup changes. Turning **Theme on** off removes overrides and disconnects the observer so grok.com returns to its stock theme.

The popup writes the same keys to `storage.sync`.

Declared permissions: `storage` only. There are no host permissions. The extension does not perform network requests; the rain texture is loaded from packaged assets via `web_accessible_resources`.

## Build (optional)

```bash
npm install
npm run package
```

Artifacts are written to `dist/` as `grok-web-themer-firefox-<version>.zip` and `grok-web-themer-edge-<version>.zip`.

## Privacy

No usage data is collected. Nothing is sent to third-party servers.

## Disclaimer

Unofficial. Not affiliated with or endorsed by xAI.

## License

MIT. See [LICENSE](LICENSE).