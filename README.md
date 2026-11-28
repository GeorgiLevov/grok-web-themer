# Grok Web Themer

Version 0.2.7.

Firefox and Chromium theme for [grok.com](https://grok.com). Rain is the default skin. You can upload your own background image.

Firefox Add-ons: https://addons.mozilla.org/en-US/firefox/addon/grok-web-themer/

## Features

- Full rain photo on grok.com, cover, centered, and mirrored
- Upload your own background (PNG, JPEG, WebP, AVIF, SVG, GIF up to 10 MB)
- Toolbar opens an in-page settings modal on grok.com: **Theme on**, **Blur** (0–32, live while dragging), **Darkness** (0–1, live while dragging), Cover/Repeat, **Remove image**, and **Reset to defaults**
- Backgrounds decode fully, then fade in (instant when reduced motion is preferred)

Settings persist in browser sync storage. Uploaded images stay in extension IndexedDB on your device. Changes apply to open grok.com tabs without a full page reload.

## Install

### Firefox and Zen

- Listing: https://addons.mozilla.org/en-US/firefox/addon/grok-web-themer/
- Temporary load (dev): open `about:debugging`, choose **This Firefox**, click **Load Temporary Add-on**, and select `manifest.json` in this repository root. Or load `downloads/grok-web-themer-firefox.zip`. The temporary add-on lasts until you remove it or restart the browser.

### Chromium (Chrome and Edge)

Enable **Developer mode** on the browser extensions page (`chrome://extensions` or `edge://extensions`), click **Load unpacked**, and select this repository root (the folder that contains `manifest.json`). Packaged Chromium builds are also under `downloads/grok-web-themer-chromium.zip` (same contents as the Edge store zip from `npm run package`).

Store packages built by `npm run package` are zip archives under `dist/` for submission workflows. They contain only runtime extension files, not this README. Local unpacked loading uses the repository root, not the zip contents.

## How it works

On `https://grok.com/*`, content scripts at `document_start` inject `src/rain-skin.css` and `src/selectors.css` and hold a shell colour so stock Grok does not flash. `src/content.js` decides rain vs custom upload, waits until that image is decoded, then reveals it with a short fade. High-specificity CSS makes grok.com shell layers translucent (blur and tint). `src/surface-guard.js` tags stable shell hooks on DOM changes; full opaque scans run at start, after `window` load, at +1s/+3s/+6s, on route change, and on resize (idle-scheduled), not on every chat mutation. Turning **Theme on** off removes overrides and disconnects the observer so grok.com returns to its stock theme.

Declared permissions: `storage` only. There are no host permissions. The extension does not perform network requests; the rain texture is loaded from packaged assets via `web_accessible_resources`.

## Build (optional)

```bash
npm install
npm run package
```

Artifacts are written to `dist/` as `grok-web-themer-firefox-<version>.zip` and `grok-web-themer-edge-<version>.zip`. See [docs/STORE.md](docs/STORE.md) for refreshing `downloads/` and store submission.

## Privacy

See [docs/copy/privacy.md](docs/copy/privacy.md).

## Disclaimer

Unofficial. Not affiliated with or endorsed by xAI.

## License

MIT. See [LICENSE](LICENSE).
