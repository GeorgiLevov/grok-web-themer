# Grok Web Themer

Version **0.2.7**. Unofficial Firefox and Chromium theme for [grok.com](https://grok.com).

Rain is the default background. You can upload your own image. Blur and darkness adjust while you drag.

[Install on Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/grok-web-themer/)

## Screenshots

![Themed chat on grok.com](media/theme-chat.png)

![Default rain theme](media/theme-default.png)

![Settings panel](media/settings-popup.png)

## Install

This branch is the **download face** of the project (README + packaged zips). It does not contain extension source.

### Firefox and Zen

- Store: https://addons.mozilla.org/en-US/firefox/addon/grok-web-themer/
- Temporary / sideload: download [`downloads/grok-web-themer-firefox.zip`](downloads/grok-web-themer-firefox.zip), open `about:debugging` → **This Firefox** → **Load Temporary Add-on** → select the zip (or `manifest.json` inside an unzipped copy).

### Chrome and Edge

1. Download [`downloads/grok-web-themer-chromium.zip`](downloads/grok-web-themer-chromium.zip) and unzip it.
2. Open `chrome://extensions` or `edge://extensions`.
3. Enable **Developer mode** → **Load unpacked** → choose the unzipped folder.

See [`downloads/README.md`](downloads/README.md) for zip sizes and checksums.

## Features

- Full rain photo on grok.com (cover, centered, mirrored)
- Upload your own background (PNG, JPEG, WebP, AVIF, SVG, GIF up to 10 MB)
- Toolbar opens an in-page settings panel on grok.com: Theme on, Blur, Darkness, Cover/Repeat, Reset image, Reset settings
- Backgrounds decode, then fade in (instant when reduced motion is preferred)

Settings use browser sync storage. Uploaded images stay in IndexedDB on your device.

## Privacy

This extension does not collect data, does not send data to a server, and does not make network calls. Theme settings live in `browser.storage.sync`. Uploaded backgrounds stay in IndexedDB inside the extension on your device.

## Disclaimer

Unofficial. Not affiliated with or endorsed by xAI.

## License

MIT. See [LICENSE](LICENSE).
