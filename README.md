# Grok Web Themer

Version 0.2.7

Firefox and Chromium theme for [grok.com](https://grok.com). You can upload your own background image.

Firefox Add-ons: https://addons.mozilla.org/en-US/firefox/addon/grok-web-themer/

## Screenshots

![Home with rain theme](media/home-rain.jpg)

![Chat with question card](media/chat-question.jpg)

![Settings with custom background](media/settings-custom.jpg)

## Features

- Enables theming on grok.com, only background image for now - accents coming soon
- Upload your own background (PNG, JPEG, WebP, AVIF, SVG, GIF up to 10 MB)
- Extension Toolbar settings: **Toggle ON**, **Blur**, **Darkness**, **Cover/Repeat**, **Remove image**, and **Reset**
- Backgrounds decode fully, there is support for reduced motion as well

Settings persist in browser sync storage. Uploaded images stay in extension IndexedDB on your device. Changes apply to open grok.com tabs without a full page reload.

## Install

### Firefox and Zen

- Listing: https://addons.mozilla.org/en-US/firefox/addon/grok-web-themer/
- Temporary load (dev): open `about:debugging`, choose **This Firefox**, click **Load Temporary Add-on**, and select `manifest.json` in this repository root. Or load `downloads/grok-web-themer-firefox.zip`. The temporary add-on lasts until you remove it or restart the browser.

### Chromium (Chrome and Edge)

Enable **Developer mode** on the browser extensions page (`chrome://extensions` or `edge://extensions`), click **Load unpacked**, and select this repository root (the folder that contains `manifest.json`). Packaged Chromium builds are also under `downloads/grok-web-themer-chromium.zip` (same contents as the Edge store zip from `npm run package`).

Store packages built by `npm run package` are zip archives under `dist/` for submission workflows. They contain only runtime extension files, not this README. Local unpacked loading uses the repository root, not the zip contents.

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

This extension is Unofficial. Not affiliated with or endorsed by xAI.

## License

MIT. See [LICENSE](LICENSE).